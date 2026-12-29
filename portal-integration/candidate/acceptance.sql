-- Only fictional identities and points, on isolated PostgreSQL. No production data.
begin;
do $test$
declare local_i text:='https://vjzpljgenxmurntkymho.supabase.co/auth/v1'; portal_i text:='https://yvrrfedbaugqfgrvnmar.supabase.co/auth/v1'; local_id uuid:=gen_random_uuid(); portal_id uuid:=gen_random_uuid(); worker uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid(); rejected uuid:=gen_random_uuid(); corr uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); pa uuid; pb uuid; pc uuid; rid uuid:=gen_random_uuid(); j jsonb; r text;
begin
 select id into pa from farm_private.production_points where code='A';select id into pb from farm_private.production_points where code='B';select id into pc from farm_private.production_points where code='C';
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) values(local_i,local_id,'approved'),(portal_i,portal_id,'approved');
 insert into farm_private.protected_owner_bindings(binding_kind,identity_issuer,portal_user_id) values('module_owner',local_i,local_id),('module_owner',portal_i,portal_id);
 insert into auth.users(id,email_confirmed_at,is_anonymous) values(local_id,now(),false);
 insert into auth.sessions(id,user_id) values(sid,local_id);
 if not public.tcms3_owner_session_check(local_id,sid) or not public.tcms3_owner_independent_enabled() then raise exception 'Independent owner not preserved';end if;
 if not farm_private.same_actor(local_i,local_id,portal_i,portal_id) or farm_private.same_actor(portal_i,worker,portal_i,portal_id) then raise exception 'Alias comparison';end if;
 j:=public.tcms3_dispatch(portal_i,portal_id,false,'access.status','{}',corr);if j->>'ownerKind' is distinct from 'module_owner' or j->>'state' is distinct from 'approved' then raise exception 'Portal owner status: %',j;end if;
 j:=public.tcms3_dispatch(portal_i,portal_id,true,'access.status','{}',corr);if j->>'error' is distinct from 'GLOBAL_LOCKED' then raise exception 'Global lock';end if;
 j:=public.tcms3_dispatch(portal_i,portal_id,false,'points.read','{}',corr);if jsonb_array_length(j)<>3 then raise exception 'All points';end if;
 foreach r in array array['top_management','farm_technician','production_manager','administrator','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','driver','warehouse_assistant','cook','cleaning_assistant','farm_coordinator','production_point_supervisor','facilities_supervisor','maintenance_technician','system_auditor'] loop
   j:=public.tcms3_dispatch(portal_i,portal_id,false,'dashboard.snapshot',jsonb_build_object('role',r),corr);
   if j->>'role' is distinct from r or j->>'ownerOperationalWrites' is distinct from 'true' then raise exception 'Snapshot %: %',r,j;end if;
 end loop;
 j:=public.tcms3_dispatch(portal_i,worker,false,'dashboard.snapshot','{}',corr);if j->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Unassigned user bypass';end if;
 j:=public.tcms3_dispatch(portal_i,worker,false,'access.request','{}',corr);if j->>'state' is distinct from 'pending' then raise exception 'Request';end if;
 j:=public.tcms3_dispatch(portal_i,portal_id,false,'access.review','{}',corr);if not exists(select 1 from jsonb_array_elements(j) q where q->>'user_id'=worker::text) then raise exception 'Pending request not shown';end if;
 j:=public.tcms3_dispatch(portal_i,portal_id,false,'access.decide',jsonb_build_object('userId',worker,'version',1,'state','approved','role','farm_technician','productionPointIds',jsonb_build_array(pa),'reason','Synthetic test'),corr);if j->>'state' is distinct from 'approved' then raise exception 'Approve: %',j;end if;
 j:=public.tcms3_dispatch(portal_i,worker,false,'dashboard.snapshot','{}',corr);if j->>'role' is distinct from 'farm_technician' then raise exception 'Role assignment: %',j;end if;
 j:=public.tcms3_dispatch(portal_i,worker,false,'points.read','{}',corr);if jsonb_array_length(j)<>1 or j->0->>'code'<>'A' then raise exception 'Point scope: %',j;end if;
 j:=public.tcms3_dispatch(portal_i,portal_id,false,'access.decide',jsonb_build_object('userId',worker,'version',2,'state','approved','role','maintenance_technician','productionPointIds',jsonb_build_array(pb),'reason','Synthetic reassignment'),corr);if j->>'state' is distinct from 'approved' then raise exception 'Change role: %',j;end if;
 if farm_private.has_capability(portal_i,worker,'farm.points.read',pa) or not farm_private.has_capability(portal_i,worker,'farm.points.read',pb) or farm_private.has_capability(portal_i,worker,'farm.plots.create',pb) then raise exception 'Reassignment did not replace limited point grants';end if;
 j:=public.tcms3_dispatch(portal_i,portal_id,false,'access.review','{"includeExisting":true}',corr);if not exists(select 1 from jsonb_array_elements(j) q where q->>'user_id'=worker::text and q->>'role'='maintenance_technician' and q->>'state'='approved') then raise exception 'Existing member not listed: %',j;end if;
 j:=public.tcms3_dispatch(portal_i,rejected,false,'access.request','{}',corr);
 j:=public.tcms3_dispatch(portal_i,portal_id,false,'access.decide',jsonb_build_object('userId',rejected,'version',1,'state','rejected','reason','Synthetic rejection'),corr);if j->>'state' is distinct from 'rejected' then raise exception 'Reject: %',j;end if;
 j:=public.tcms3_dispatch(portal_i,rejected,false,'dashboard.snapshot','{}',corr);if j->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Rejected dashboard';end if;
 j:=public.tcms3_dispatch(portal_i,portal_id,false,'dashboard.record.submit',jsonb_build_object('collection','opsEntries','id',rid,'formId','trip_log','data','{"destination":"Synthetic","purpose":"Test","km":1,"fuelL":1}'::jsonb),corr);
 if j->'record'->>'submittedBy' is distinct from portal_id::text then raise exception 'Central owner submit: %',j;end if;
 j:=public.tcms3_dispatch(local_i,local_id,false,'dashboard.record.review',jsonb_build_object('collection','opsEntries','id',rid,'decision','approved','expectedVersion',1),corr);
 if j->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Cross-login self-approval bypass: %',j;end if;
 j:=public.tcms3_dispatch(portal_i,reviewer,false,'access.request','{}',corr);
 j:=public.tcms3_dispatch(portal_i,portal_id,false,'access.decide',jsonb_build_object('userId',reviewer,'version',1,'state','approved','role','operations_support_lead','productionPointIds',jsonb_build_array(pa),'reason','Synthetic reviewer'),corr);if j->>'state' is distinct from 'approved' then raise exception 'Reviewer role: %',j;end if;
 j:=public.tcms3_dispatch(portal_i,reviewer,false,'dashboard.record.review',jsonb_build_object('collection','opsEntries','id',rid,'decision','approved','expectedVersion',1),corr);if j->'record'->>'reviewStatus' is distinct from 'approved' then raise exception 'Distinct reviewer: %',j;end if;
 j:=public.tcms3_workspaces(portal_i,portal_id,false,'tasks.read','{"role":"production_manager"}',corr);if j?'error' then raise exception 'Tasks authorization: %',j;end if;
 j:=public.tcms3_workspaces(portal_i,portal_id,false,'environment.authorize','{"role":"production_manager"}',corr);if j->>'allowed' is distinct from 'true' then raise exception 'Environment authorization: %',j;end if;
 j:=public.tcms3_workspaces(portal_i,portal_id,false,'executive.summary','{"role":"top_management","from":"2026-12-01","to":"2026-12-31"}',corr);if j->>'module' is distinct from 'TCMS3' then raise exception 'Executive authorization: %',j;end if;
 if has_function_privilege('anon','public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid)','EXECUTE') or has_function_privilege('authenticated','public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid)','EXECUTE') then raise exception 'Public RPC grant';end if;
end $test$;
rollback;
select 'PASS: two owner identities, 17 role snapshots, request/decision/reassignment, point scopes, global lock, alias self-review denied, distinct review, task/weather/executive authorization and private RPC permissions' as result;
