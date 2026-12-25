-- Roll back all synthetic test rows. Verify using current database owner.
begin;
do $$
declare o record; result jsonb; manager uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); test_issuer text:='https://test.invalid/auth/v1'; item jsonb := '[{"id":"test","title":["Test","",""],"measure":["Test only","",""],"target":"","frequency":"monthly"}]';
begin
 select identity_issuer, portal_user_id into o from farm_private.protected_owner_bindings limit 1;
 if not found then raise exception 'No protected owner test binding'; end if;
 result:= public.tcms3_role_profiles(o.identity_issuer,o.portal_user_id,false,'role.profile.read','{}',gen_random_uuid());
 if jsonb_array_length(result->'editableRoles')<>17 then raise exception 'Owner catalogue not accessible'; end if;
 result:=public.tcms3_role_profiles(o.identity_issuer,o.portal_user_id,false,'role.profile.save',jsonb_build_object('role','facilities_supervisor','expectedVersion',0,'indicators',item),gen_random_uuid());
 if result->>'version'<>'1' then raise exception 'Initial save failed: %', result; end if;
 result:=public.tcms3_role_profiles(o.identity_issuer,o.portal_user_id,false,'role.profile.save',jsonb_build_object('role','facilities_supervisor','expectedVersion',0,'indicators',item),gen_random_uuid());
 if result->>'error'<>'CONFLICT' then raise exception 'Concurrent update not rejected'; end if;
 if not exists(select 1 from farm_private.role_kpi_revisions where role_name='facilities_supervisor' and version=1) then raise exception 'Revision missing'; end if;
 if public.tcms3_role_profiles('https://test.invalid/auth/v1',gen_random_uuid(),false,'role.profile.read','{}',gen_random_uuid())->>'error'<>'ACCESS_DENIED' then raise exception 'Unapproved actor not denied'; end if;

 insert into farm_private.memberships(identity_issuer,portal_user_id,state) values(test_issuer,manager,'approved'),(test_issuer,staff,'approved');
 insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values(test_issuer,manager,'production_manager'),(test_issuer,staff,'farm_technician');
 result:=public.tcms3_role_profiles(test_issuer,manager,false,'role.profile.read','{}',gen_random_uuid());
 if not (result->'editableRoles' ? 'farm_technician') or (result->'editableRoles' ? 'finance_compliance_lead') then raise exception 'Incorrect department scope'; end if;
 result:=public.tcms3_role_profiles(test_issuer,manager,false,'role.profile.save',jsonb_build_object('role','finance_compliance_lead','expectedVersion',0,'indicators',item),gen_random_uuid());
 if result->>'error'<>'ACCESS_DENIED' then raise exception 'Cross-department edit not denied'; end if;
 result:=public.tcms3_role_profiles(test_issuer,manager,false,'role.profile.save',jsonb_build_object('role','farm_technician','expectedVersion',0,'indicators',item),gen_random_uuid());
 if result->>'version'<>'1' then raise exception 'Department save failed'; end if;
 result:=public.tcms3_role_profiles(test_issuer,staff,false,'role.profile.read','{}',gen_random_uuid());
 if result->'profiles'->'farm_technician'->>'version'<>'1' or jsonb_array_length(result->'editableRoles')<>0 then raise exception 'Staff read failed'; end if;
 result:=public.tcms3_role_profiles(test_issuer,staff,false,'role.profile.save',jsonb_build_object('role','farm_technician','expectedVersion',1,'indicators',item),gen_random_uuid());
 if result->>'error'<>'ACCESS_DENIED' then raise exception 'Employee edit was allowed'; end if;
 if public.tcms3_role_profiles(test_issuer,manager,true,'role.profile.read','{}',gen_random_uuid())->>'error'<>'GLOBAL_LOCKED' then raise exception 'Global lock not enforced'; end if;
end $$;
rollback;
