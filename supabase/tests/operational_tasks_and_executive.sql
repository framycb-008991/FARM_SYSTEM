begin;
do $$
declare iss text:='https://test.invalid/auth/v1'; m uuid:=gen_random_uuid(); w uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); exec_actor uuid:=gen_random_uuid(); tid uuid:=gen_random_uuid(); corr uuid:=gen_random_uuid(); j jsonb;
begin
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) values(iss,m,'approved'),(iss,w,'approved'),(iss,o,'approved'),(iss,exec_actor,'approved');
 insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values(iss,m,'operations_support_lead'),(iss,w,'warehouse_assistant'),(iss,o,'cleaning_assistant'),(iss,exec_actor,'top_management');
 j:=public.tcms3_workspaces(iss,m,false,'tasks.read',jsonb_build_object('role','operations_support_lead'),corr);if j?'error' or not (j->'targetRoles' ? 'warehouse_assistant') then raise exception 'read manager: %',j; end if;
 j:=public.tcms3_workspaces(iss,m,false,'tasks.create',jsonb_build_object('role','operations_support_lead','id',tid,'title','Fictional transactional test','detail','test','targetRole','warehouse_assistant','startDate','2026-12-27','dueDate','2026-12-28','priority','normal','pointId',null,'assigneeId',null),corr);if j->'task'->>'status' is distinct from 'scheduled' then raise exception 'create: %',j;end if;
 j:=public.tcms3_workspaces(iss,o,false,'tasks.read',jsonb_build_object('role','cleaning_assistant'),corr);if exists(select 1 from jsonb_array_elements(j->'tasks') a where a->>'id'=tid::text) then raise exception 'cross role leak';end if;
 j:=public.tcms3_workspaces(iss,w,false,'tasks.transition',jsonb_build_object('role','warehouse_assistant','id',tid,'expectedVersion',1,'action','start'),corr);if j->'task'->>'status' is distinct from 'in_progress' then raise exception 'start: %',j;end if;
 j:=public.tcms3_workspaces(iss,w,false,'tasks.transition',jsonb_build_object('role','warehouse_assistant','id',tid,'expectedVersion',2,'action','submit','note','fictional result'),corr);if j->'task'->>'status' is distinct from 'submitted' then raise exception 'submit: %',j;end if;
 j:=public.tcms3_workspaces(iss,w,false,'tasks.transition',jsonb_build_object('role','operations_support_lead','id',tid,'expectedVersion',3,'action','complete'),corr);if j->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'spoof role';end if;
 j:=public.tcms3_workspaces(iss,w,false,'tasks.transition',jsonb_build_object('role','warehouse_assistant','id',tid,'expectedVersion',3,'action','complete'),corr);if j->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'self review';end if;
 j:=public.tcms3_workspaces(iss,m,false,'tasks.transition',jsonb_build_object('role','operations_support_lead','id',tid,'expectedVersion',3,'action','complete'),corr);if j->'task'->>'status' is distinct from 'completed' then raise exception 'complete: %',j;end if;
 j:=public.tcms3_workspaces(iss,m,true,'tasks.read',jsonb_build_object('role','operations_support_lead'),corr);if j->>'error' is distinct from 'GLOBAL_LOCKED' then raise exception 'lock';end if;
 j:=public.tcms3_workspaces(iss,exec_actor,false,'executive.summary',jsonb_build_object('role','top_management','from','2026-12-01','to','2026-12-31'),corr);if j->>'module' is distinct from 'TCMS3' or (j->'tasks'->>'completed')::int<1 then raise exception 'executive: %',j;end if;
 j:=public.tcms3_workspaces(iss,w,false,'executive.summary',jsonb_build_object('role','warehouse_assistant','from','2026-12-01','to','2026-12-31'),corr);if j->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'executive leak';end if;
end $$;
rollback;
select 'PASS task lifecycle, role isolation, self-review, lock and executive scope (rolled back)' as verification;
begin;
do $$
declare iss text:='https://test.invalid/auth/v1'; manager uuid:=gen_random_uuid(); worker uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); point1 uuid; point2 uuid; rid uuid:=gen_random_uuid(); corr uuid:=gen_random_uuid(); j jsonb; key text;
begin
 select id into point1 from farm_private.production_points where active order by code limit 1;
 select id into point2 from farm_private.production_points where active order by code limit 1 offset 1;
 if point1 is null or point2 is null then raise exception 'Need existing active production points';end if;
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) values(iss,manager,'approved'),(iss,worker,'approved'),(iss,outsider,'approved');
 insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values(iss,manager,'production_manager'),(iss,worker,'farm_technician'),(iss,outsider,'farm_technician');
 insert into farm_private.membership_grants(identity_issuer,portal_user_id,capability,production_point_id) values(iss,manager,'farm.points.read',point1),(iss,worker,'farm.points.read',point1),(iss,outsider,'farm.points.read',point2);
 j:=public.tcms3_workspaces(iss,manager,false,'tasks.read',jsonb_build_object('role','production_manager'),corr);
 key:='A-'||md5(jsonb_build_array(iss,worker)::text);
 if not exists(select 1 from jsonb_array_elements(j->'assignees') x where x->>'id'=key) then raise exception 'eligible account missing';end if;
 if exists(select 1 from jsonb_array_elements(j->'assignees') x where x->>'id'='A-'||md5(jsonb_build_array(iss,outsider)::text)) then raise exception 'out of scope account leaked';end if;
 j:=public.tcms3_workspaces(iss,manager,false,'tasks.create',jsonb_build_object('role','production_manager','id',rid,'title','Scoped synthetic task','detail','test','targetRole','farm_technician','pointId',point1,'startDate','2026-12-27','dueDate','2026-12-28','priority','high','assigneeId',key),corr);
 if j->'task'->>'assigned' is distinct from 'true' or j->'task'->>'assigneeLabel' is null then raise exception 'assignment failed: %',j;end if;
 j:=public.tcms3_workspaces(iss,manager,false,'tasks.transition',jsonb_build_object('role','production_manager','id',rid,'expectedVersion',1,'action','reschedule','startDate','2026-12-28','dueDate','2026-12-29'),corr);
 if j->'task'->>'dueDate' is distinct from '2026-12-29' then raise exception 'reschedule: %',j;end if;
 j:=public.tcms3_workspaces(iss,outsider,false,'tasks.read',jsonb_build_object('role','farm_technician'),corr);
 if exists(select 1 from jsonb_array_elements(j->'tasks') x where x->>'id'=rid::text) then raise exception 'production point leak';end if;
 j:=public.tcms3_workspaces(iss,worker,false,'tasks.transition',jsonb_build_object('role','farm_technician','id',rid,'expectedVersion',1,'action','start'),corr);
 if j->>'error' is distinct from 'CONFLICT' then raise exception 'stale version';end if;
 j:=public.tcms3_workspaces(iss,worker,false,'tasks.transition',jsonb_build_object('role','farm_technician','id',rid,'expectedVersion',2,'action','start'),corr);
 if j->'task'->>'status' is distinct from 'in_progress' then raise exception 'verified assigned worker cannot start';end if;
end $$;
rollback;
select 'PASS scoped individual assignment, rescheduling and stale-version rejection (rolled back)' as verification;
