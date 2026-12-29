-- Synthetic transaction; never test mutation on actual production identities.
begin;
do $test$
declare
 i constant text:='https://yvrrfedbaugqfgrvnmar.supabase.co/auth/v1';
 l constant text:='https://vjzpljgenxmurntkymho.supabase.co/auth/v1';
 owner_id uuid:=gen_random_uuid(); worker uuid:=gen_random_uuid(); rejected uuid:=gen_random_uuid(); suspended uuid:=gen_random_uuid(); fresh uuid:=gen_random_uuid(); corr uuid:=gen_random_uuid(); pa uuid; pb uuid; j jsonb; n integer; before_decisions jsonb; after_decisions jsonb;
begin
 select id into pa from farm_private.production_points where code='A' limit 1;
 select id into pb from farm_private.production_points where code='B' limit 1;
 if pa is null or pb is null then raise exception 'Synthetic points required';end if;
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) values(i,owner_id,'approved');
 insert into farm_private.protected_owner_bindings(binding_kind,identity_issuer,portal_user_id) values('module_owner',i,owner_id);
 -- Existing pending request, a protected owner and duplicate targets cannot be duplicated.
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) values(i,rejected,'pending'),(i,suspended,'suspended');
 n:=public.tcms3_stage_assignments(i,owner_id,array[worker,worker,rejected,suspended,owner_id]);if n<>1 then raise exception 'Expected exactly one newly staged assignment, got %',n;end if;
 if public.tcms3_stage_assignments(i,owner_id,array[worker,worker,owner_id])<>0 then raise exception 'Duplicate staging';end if;
 if exists(select 1 from farm_private.membership_grants where identity_issuer=i and portal_user_id=worker) then raise exception 'Auto grant';end if;
 j:=public.tcms3_dispatch(i,worker,false,'access.status','{}',corr);if j->>'state' is distinct from 'pending' then raise exception 'Expected pending %',j;end if;
 j:=public.tcms3_dispatch(i,worker,false,'dashboard.snapshot','{}',corr);if coalesce(j->>'error','') not in ('ACCESS_DENIED','ACCESS_PENDING') then raise exception 'Pending gained access %',j;end if;
 j:=public.tcms3_dispatch(i,owner_id,false,'access.review','{"includeExisting":true}',corr);if not exists(select 1 from jsonb_array_elements(j) r where r->>'user_id'=worker::text and r->>'state'='pending') then raise exception 'New assignment missing from review';end if;
 begin perform public.tcms3_stage_assignments(i,worker,array[fresh]);raise exception 'Nonowner staged';exception when insufficient_privilege then null;end;
 begin perform public.tcms3_stage_assignments(l,owner_id,array[fresh]);raise exception 'Wrong issuer staged';exception when insufficient_privilege then null;end;
 if has_function_privilege('anon','public.tcms3_stage_assignments(text,uuid,uuid[])','EXECUTE') or has_function_privilege('authenticated','public.tcms3_stage_assignments(text,uuid,uuid[])','EXECUTE') or not has_function_privilege('service_role','public.tcms3_stage_assignments(text,uuid,uuid[])','EXECUTE') then raise exception 'Unsafe direct RPC grants';end if;
 j:=public.tcms3_dispatch(i,owner_id,false,'access.decide',jsonb_build_object('userId',worker,'version',1,'state','approved','role','farm_technician','productionPointIds',jsonb_build_array(pa),'reason','Synthetic approval'),corr);if j->>'state' is distinct from 'approved' then raise exception 'Approval %',j;end if;
 j:=public.tcms3_dispatch(i,worker,false,'points.read','{}',corr);if jsonb_array_length(j)<>1 or j->0->>'id' is distinct from pa::text then raise exception 'Point A scope %',j;end if;
 j:=public.tcms3_dispatch(i,owner_id,false,'access.decide',jsonb_build_object('userId',worker,'version',2,'state','approved','role','production_manager','productionPointIds',jsonb_build_array(pb),'reason','Synthetic reassignment'),corr);if j->>'state'<>'approved' then raise exception 'Change role and point %',j;end if;
 if farm_private.has_capability(i,worker,'farm.points.read',pa) or not farm_private.has_capability(i,worker,'farm.points.read',pb) then raise exception 'Old point still available';end if;
 if public.tcms3_stage_assignments(i,owner_id,array[worker])<>0 or not exists(select 1 from farm_private.memberships where identity_issuer=i and portal_user_id=worker and state='approved' and version=3) or not farm_private.has_capability(i,worker,'farm.points.read',pb) then raise exception 'Approved role/point/version was changed by sync';end if;
 j:=public.tcms3_dispatch(i,owner_id,false,'access.decide',jsonb_build_object('userId',worker,'version',2,'state','revoked','reason','Synthetic stale'),corr);if j->>'error' is distinct from 'CONFLICT' then raise exception 'Stale decision %',j;end if;
 j:=public.tcms3_dispatch(i,owner_id,false,'access.decide',jsonb_build_object('userId',rejected,'version',1,'state','rejected','reason','Synthetic rejection'),corr);if j->>'state' is distinct from 'rejected' then raise exception 'Reject %',j;end if;
 j:=public.tcms3_dispatch(i,owner_id,false,'access.decide',jsonb_build_object('userId',worker,'version',3,'state','revoked','reason','Synthetic revoke'),corr);if j->>'state' is distinct from 'revoked' then raise exception 'Revoke %',j;end if;
 j:=public.tcms3_dispatch(i,worker,false,'dashboard.snapshot','{}',corr);if coalesce(j->>'error','') not in ('ACCESS_PENDING','ACCESS_DENIED') then raise exception 'Revoked dashboard not blocked %',j;end if;
 j:=public.tcms3_dispatch(i,worker,false,'points.read','{}',corr);if coalesce(j->>'error','') not in ('ACCESS_PENDING','ACCESS_DENIED') then raise exception 'Revoked point access not blocked %',j;end if;
 if exists(select 1 from farm_private.membership_grants where identity_issuer=i and portal_user_id=worker) then raise exception 'Revoked grants remain';end if;
 select jsonb_agg(to_jsonb(m) order by portal_user_id) into before_decisions from farm_private.memberships m where identity_issuer=i and portal_user_id=any(array[worker,rejected,suspended]);
 if public.tcms3_stage_assignments(i,owner_id,array[worker,rejected,suspended,fresh,fresh,owner_id])<>1 then raise exception 'New assignment was not staged exactly once';end if;
 select jsonb_agg(to_jsonb(m) order by portal_user_id) into after_decisions from farm_private.memberships m where identity_issuer=i and portal_user_id=any(array[worker,rejected,suspended]);
 if before_decisions is distinct from after_decisions then raise exception 'Previous decisions altered';end if;
 j:=public.tcms3_dispatch(i,owner_id,false,'access.review','{}',corr);if not exists(select 1 from jsonb_array_elements(j) r where r->>'user_id'=fresh::text and r->>'state'='pending') then raise exception 'Future assignment missing';end if;
 j:=public.tcms3_dispatch(i,owner_id,true,'access.review','{}',corr);if j->>'error' is distinct from 'GLOBAL_LOCKED' then raise exception 'Global lock bypass';end if;
end $test$;
rollback;
select 'PASS: staged existing/future assignments, no automatic access, duplicate/idempotent, approve/reject, role/point scope, version conflict, revoke and denial, previous decisions unchanged, protected owner and RPC permissions' as result;
