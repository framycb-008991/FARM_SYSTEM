-- Synthetic actors and writes are rolled back. Never change the live role assignment constraint.
begin;
do $$
declare owner_actor record; manager uuid:=gen_random_uuid(); worker uuid:=gen_random_uuid();
 test_issuer text:='https://test.invalid/auth/v1'; result jsonb; v bigint;
 item jsonb:='[{"id":"test","title":["Synthetic KPI","",""],"measure":["Test only","",""],"target":"","frequency":"monthly"}]';
begin
 select identity_issuer,portal_user_id into owner_actor from farm_private.protected_owner_bindings limit 1;
 if not found then raise exception 'No protected owner binding'; end if;
 result:=public.tcms3_role_profiles(owner_actor.identity_issuer,owner_actor.portal_user_id,false,'role.profile.read','{}',gen_random_uuid());
 if jsonb_array_length(result->'editableRoles') is distinct from 18 or not (result->'editableRoles' ? 'maintenance_technician') then raise exception 'New role not available to owner'; end if;
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) values(test_issuer,manager,'approved'),(test_issuer,worker,'approved');
 insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values(test_issuer,manager,'admin_manager'),(test_issuer,worker,'cleaning_assistant');
 result:=public.tcms3_role_profiles(test_issuer,manager,false,'role.profile.read','{}',gen_random_uuid());
 if not (result->'editableRoles' ? 'maintenance_technician') then raise exception 'Administration manager cannot configure maintenance role'; end if;
 v:=coalesce((result->'profiles'->'maintenance_technician'->>'version')::bigint,0);
 result:=public.tcms3_role_profiles(test_issuer,manager,false,'role.profile.save',jsonb_build_object('role','maintenance_technician','expectedVersion',v,'indicators',item),gen_random_uuid());
 if (result->>'version')::bigint is distinct from v+1 then raise exception 'Maintenance KPI save failed: %',result; end if;
 result:=public.tcms3_role_profiles(test_issuer,worker,false,'role.profile.save',jsonb_build_object('role','maintenance_technician','expectedVersion',v+1,'indicators',item),gen_random_uuid());
 if result->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Unapproved KPI write'; end if;
 if has_function_privilege('anon','public.tcms3_role_profiles(text,uuid,boolean,text,jsonb,uuid)','execute') or has_function_privilege('authenticated','public.tcms3_role_profiles(text,uuid,boolean,text,jsonb,uuid)','execute') or not has_function_privilege('service_role','public.tcms3_role_profiles(text,uuid,boolean,text,jsonb,uuid)','execute') then raise exception 'Invalid RPC grants'; end if;
end $$;
rollback;
