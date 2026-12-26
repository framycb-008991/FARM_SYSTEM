-- Task schedules are independent of existing submitted operational records.
-- All RPC calls come from a verified service-role gateway; no public table access.
create table farm_private.work_tasks (
 id uuid primary key,
 title text not null check(length(btrim(title)) between 2 and 120),
 detail text not null default '' check(length(detail)<=1000),
 target_role text not null check(target_role in ('top_management','farm_coordinator','production_manager','production_point_supervisor','farm_technician','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant','maintenance_technician','administrator','system_auditor')),
 point_id uuid references farm_private.production_points(id),
 starts_on date not null, due_on date not null check(due_on>=starts_on),
 priority text not null check(priority in ('normal','high','urgent')),
 state text not null default 'scheduled' check(state in ('scheduled','in_progress','submitted','completed','cancelled')),
 created_issuer text not null, created_actor uuid not null,
 assignee_issuer text, assignee_actor uuid,
 result_note text not null default '' check(length(result_note)<=1000),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 version bigint not null default 1 check(version>0),
 check((assignee_issuer is null)=(assignee_actor is null)),
 check(state not in ('in_progress','submitted','completed') or assignee_actor is not null)
);
alter table farm_private.work_tasks enable row level security;
revoke all on farm_private.work_tasks from public,anon,authenticated;
create index work_tasks_role_due on farm_private.work_tasks(target_role,due_on);
create index work_tasks_assignee on farm_private.work_tasks(assignee_issuer,assignee_actor);
create index work_tasks_point on farm_private.work_tasks(point_id);
-- Stable role hierarchy; manager access is limited to descendants, never peers.
create function farm_private.task_managed_roles(r text) returns text[] language sql immutable set search_path='' as $$
 select case r
 when 'top_management' then array['farm_coordinator','production_manager','production_point_supervisor','farm_technician','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant','maintenance_technician']
 when 'farm_coordinator' then array['production_manager','production_point_supervisor','farm_technician','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant','maintenance_technician']
 when 'production_manager' then array['production_point_supervisor','farm_technician']
 when 'production_point_supervisor' then array['farm_technician']
 when 'admin_manager' then array['finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant','maintenance_technician']
 when 'operations_support_lead' then array['driver','warehouse_assistant']
 when 'facilities_supervisor' then array['cleaning_assistant','maintenance_technician']
 else array[]::text[] end
$$;
revoke all on function farm_private.task_managed_roles(text) from public,anon,authenticated;
-- All task scope uses actual approved point grants for production. Non-production tasks are farm-wide.
create function farm_private.task_scope(p_issuer text,p_actor uuid,t_role text,p_point uuid,p_owner boolean) returns boolean language sql stable set search_path='' as $$
 select case when t_role in ('production_manager','production_point_supervisor','farm_technician') then p_point is not null and exists(select 1 from farm_private.production_points pp join farm_private.farms f on f.id=pp.farm_id where pp.id=p_point and pp.active and f.active) and (p_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',p_point))
 else p_point is null end
$$;
revoke all on function farm_private.task_scope(text,uuid,text,uuid,boolean) from public,anon,authenticated;
create function farm_private.task_json(r farm_private.work_tasks,issuer text,actor uuid,can_manage boolean,can_work boolean) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',r.id,'title',r.title,'detail',r.detail,'targetRole',r.target_role,'pointId',r.point_id,'pointName',(select pp.name from farm_private.production_points pp where pp.id=r.point_id),'startDate',r.starts_on,'dueDate',r.due_on,'priority',r.priority,'status',r.state,'version',r.version,'assigned',r.assignee_actor is not null,'mine',r.assignee_issuer=issuer and r.assignee_actor=actor,'canManage',can_manage,'canWork',can_work,'canReview',can_manage and r.assignee_actor is not null and not (r.assignee_issuer=issuer and r.assignee_actor=actor),'resultNote',r.result_note)
$$;
revoke all on function farm_private.task_json(farm_private.work_tasks,text,uuid,boolean,boolean) from public,anon,authenticated;
create function public.tcms3_workspaces(p_issuer text,p_actor uuid,p_global_locked boolean,p_operation text,p_payload jsonb,p_correlation uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 p jsonb:=coalesce(p_payload,'{}'::jsonb); effective_role text; assigned_role text; owner_kind text; is_owner boolean; targets text[]; all_roles text[]:=array['top_management','farm_coordinator','production_manager','production_point_supervisor','farm_technician','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant','maintenance_technician','administrator','system_auditor'];
 rid uuid; t farm_private.work_tasks%rowtype; target text; point uuid; due date; started date; recipient uuid; recipient_issuer text; recipient_key text; task_action text; can_manage boolean; can_work boolean; result jsonb; date_from date; date_to date; page_offset int;
begin
 if p_issuer is null or p_actor is null or p_global_locked is null or p_correlation is null or jsonb_typeof(p) is distinct from 'object' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
 if p_global_locked then return jsonb_build_object('error','GLOBAL_LOCKED');end if;
 if not exists(select 1 from farm_private.memberships m where m.identity_issuer=p_issuer and m.portal_user_id=p_actor and m.state='approved') then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select b.binding_kind into owner_kind from farm_private.protected_owner_bindings b where b.identity_issuer=p_issuer and b.portal_user_id=p_actor;is_owner:=owner_kind is not null;
 if p_issuer='https://vjzpljgenxmurntkymho.supabase.co/auth/v1' and (owner_kind is distinct from 'module_owner' or not public.tcms3_owner_independent_enabled()) then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select d.role_name into assigned_role from farm_private.dashboard_role_assignments d where d.identity_issuer=p_issuer and d.portal_user_id=p_actor;
 effective_role:=p->>'role';
 if effective_role is null or not(effective_role=any(all_roles)) or (not is_owner and effective_role is distinct from assigned_role) then return jsonb_build_object('error','ACCESS_DENIED');end if;
 targets:=case when is_owner and effective_role='administrator' then all_roles else farm_private.task_managed_roles(effective_role) end;
 if p_operation='tasks.read' then
  if exists(select 1 from jsonb_object_keys(p) k where k not in ('role','offset')) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  page_offset:=coalesce((p->>'offset')::int,0);if page_offset<0 or page_offset>100000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  select coalesce(jsonb_agg(farm_private.task_json(q.t,p_issuer,p_actor,q.managed,q.workable) order by (q.t).due_on,(q.t).id),'[]'::jsonb) into result
  from (select w t, w.target_role=any(targets) managed, (w.target_role=effective_role and (w.assignee_actor is null or (w.assignee_issuer=p_issuer and w.assignee_actor=p_actor))) workable
    from farm_private.work_tasks w
    where farm_private.task_scope(p_issuer,p_actor,w.target_role,w.point_id,is_owner) and (w.target_role=any(targets) or (w.target_role=effective_role and (w.assignee_actor is null or (w.assignee_issuer=p_issuer and w.assignee_actor=p_actor))))
    order by w.due_on,w.id limit 101 offset page_offset) q;
  return jsonb_build_object('tasks',result,'offset',page_offset,'targetRoles',to_jsonb(targets),'points',coalesce((select jsonb_agg(jsonb_build_object('id',pp.id,'name',pp.name) order by pp.code) from farm_private.production_points pp join farm_private.farms f on f.id=pp.farm_id where pp.active and f.active and (is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',pp.id))),'[]'::jsonb),
   'assignees',coalesce((select jsonb_agg(jsonb_build_object('id','A-'||md5(jsonb_build_array(a.identity_issuer,a.portal_user_id)::text),'role',a.role_name,'label','Account '||right(a.portal_user_id::text,8),'pointIds',coalesce((select jsonb_agg(distinct g.production_point_id) from farm_private.membership_grants g where g.identity_issuer=a.identity_issuer and g.portal_user_id=a.portal_user_id and g.capability='farm.points.read' and g.production_point_id is not null and (is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',g.production_point_id))),'[]'::jsonb)) order by a.role_name,a.portal_user_id)
    from (select d.* from farm_private.dashboard_role_assignments d join farm_private.memberships m using(identity_issuer,portal_user_id) where (d.identity_issuer=p_issuer or is_owner) and d.role_name=any(targets) and m.state='approved' and not exists(select 1 from farm_private.protected_owner_bindings b where b.identity_issuer=d.identity_issuer and b.portal_user_id=d.portal_user_id) and d.portal_user_id<>p_actor and (d.role_name not in ('production_manager','production_point_supervisor','farm_technician') or exists(select 1 from farm_private.membership_grants g where g.identity_issuer=d.identity_issuer and g.portal_user_id=d.portal_user_id and g.production_point_id is not null and g.capability='farm.points.read' and (is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',g.production_point_id)))) order by d.role_name,d.portal_user_id limit 250) a),'[]'::jsonb));
 elsif p_operation='tasks.create' then
  if exists(select 1 from jsonb_object_keys(p) k where k not in ('role','id','title','detail','targetRole','pointId','startDate','dueDate','priority','assigneeId')) or jsonb_typeof(p->'title') is distinct from 'string' or jsonb_typeof(p->'detail') is distinct from 'string' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  rid:=(p->>'id')::uuid; target:=p->>'targetRole';point:=nullif(p->>'pointId','')::uuid;started:=(p->>'startDate')::date;due:=(p->>'dueDate')::date;recipient_key:=nullif(p->>'assigneeId','');
  if rid is null or target is null or not(target=any(targets)) or not farm_private.task_scope(p_issuer,p_actor,target,point,is_owner) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if started is null or due is null or due<started or due>started+3650 or length(btrim(p->>'title')) not between 2 and 120 or length(p->>'detail')>1000 or p->>'priority' is null or p->>'priority' not in ('normal','high','urgent') then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  if recipient_key is not null then
   if recipient_key !~ '^A-[0-9a-f]{32}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select d.portal_user_id,d.identity_issuer into recipient,recipient_issuer from farm_private.dashboard_role_assignments d join farm_private.memberships m using(identity_issuer,portal_user_id)
   where (is_owner or d.identity_issuer=p_issuer) and d.role_name=target and m.state='approved' and 'A-'||md5(jsonb_build_array(d.identity_issuer,d.portal_user_id)::text)=recipient_key
   and not (d.identity_issuer=p_issuer and d.portal_user_id=p_actor) and not exists(select 1 from farm_private.protected_owner_bindings b where b.identity_issuer=d.identity_issuer and b.portal_user_id=d.portal_user_id)
   and farm_private.task_scope(d.identity_issuer,d.portal_user_id,target,point,false);
   if recipient is null then return jsonb_build_object('error','ACCESS_DENIED');end if;
  end if;
  insert into farm_private.work_tasks(id,title,detail,target_role,point_id,starts_on,due_on,priority,created_issuer,created_actor,assignee_issuer,assignee_actor) values(rid,btrim(p->>'title'),p->>'detail',target,point,started,due,p->>'priority',p_issuer,p_actor,recipient_issuer,recipient) on conflict(id) do nothing returning * into t;
  if t.id is null then
   select * into t from farm_private.work_tasks where id=rid;
   if t.created_issuer is distinct from p_issuer or t.created_actor is distinct from p_actor or t.target_role is distinct from target or t.point_id is distinct from point or t.title is distinct from btrim(p->>'title') or t.detail is distinct from p->>'detail' or t.starts_on is distinct from started or t.due_on is distinct from due or t.priority is distinct from p->>'priority' or t.assignee_actor is distinct from recipient or t.assignee_issuer is distinct from recipient_issuer then return jsonb_build_object('error','CONFLICT');end if;
  else insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,t.id::text,'success',p_correlation);end if;
  return jsonb_build_object('task',farm_private.task_json(t,p_issuer,p_actor,true,false));
 elsif p_operation='tasks.transition' then
  if exists(select 1 from jsonb_object_keys(p) k where k not in ('role','id','expectedVersion','action','note','startDate','dueDate')) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  rid:=(p->>'id')::uuid;task_action:=p->>'action';if rid is null or p->>'expectedVersion' is null or task_action is null or task_action not in ('start','submit','complete','return','cancel','reschedule') or length(coalesce(p->>'note',''))>1000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  select * into t from farm_private.work_tasks w where w.id=rid for update;
  if t.id is null then return jsonb_build_object('error','NOT_FOUND');end if;
  can_manage:=t.target_role=any(targets) and farm_private.task_scope(p_issuer,p_actor,t.target_role,t.point_id,is_owner);
  can_work:=t.target_role=effective_role and farm_private.task_scope(p_issuer,p_actor,t.target_role,t.point_id,is_owner) and (t.assignee_actor is null or (t.assignee_issuer=p_issuer and t.assignee_actor=p_actor));
  if not(can_manage or can_work) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if t.version<>(p->>'expectedVersion')::bigint then return jsonb_build_object('error','CONFLICT');end if;
  if task_action='reschedule' and can_manage and t.state='scheduled' then
   started:=(p->>'startDate')::date;due:=(p->>'dueDate')::date;
   if started is null or due is null or due<started or due>started+3650 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   update farm_private.work_tasks set starts_on=started,due_on=due,version=version+1,updated_at=now() where id=rid returning * into t;
  elsif task_action='start' and can_work and t.state='scheduled' then
   update farm_private.work_tasks set state='in_progress',assignee_issuer=p_issuer,assignee_actor=p_actor,version=version+1,updated_at=now() where id=rid returning * into t;
  elsif task_action='submit' and can_work and t.assignee_actor=p_actor and t.assignee_issuer=p_issuer and t.state='in_progress' then
   update farm_private.work_tasks set state='submitted',result_note=coalesce(p->>'note',''),version=version+1,updated_at=now() where id=rid returning * into t;
  elsif task_action in ('complete','return') and can_manage and t.state='submitted' and t.assignee_actor is not null and not(t.assignee_issuer=p_issuer and t.assignee_actor=p_actor) then
   update farm_private.work_tasks set state=case when task_action='complete' then 'completed' else 'in_progress' end,version=version+1,updated_at=now() where id=rid returning * into t;
  elsif task_action='cancel' and can_manage and t.state in ('scheduled','in_progress') and not(t.assignee_issuer is not distinct from p_issuer and t.assignee_actor is not distinct from p_actor) then
   update farm_private.work_tasks set state='cancelled',version=version+1,updated_at=now() where id=rid returning * into t;
  else return jsonb_build_object('error','ACCESS_DENIED');end if;
  insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,'tasks.'||task_action,t.id::text,'success',p_correlation);
  return jsonb_build_object('task',farm_private.task_json(t,p_issuer,p_actor,can_manage,can_work));
 elsif p_operation='executive.summary' then
  if effective_role not in ('top_management','farm_coordinator') or exists(select 1 from jsonb_object_keys(p) k where k not in ('role','from','to')) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  date_from:=(p->>'from')::date;date_to:=(p->>'to')::date;
  if date_from is null or date_to is null or date_to<date_from or date_to>date_from+366 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  -- Department-wide non-personal aggregate only; verified rows, approved production and paid payments.
  with r as (select * from farm_private.dashboard_records where import_state='verified'),
  pr as (select * from r where collection='fieldReports' and data->>'reportType'='harvest' and data->>'reviewStatus'='approved' and coalesce(data->>'harvestDate',data->>'date') between date_from::text and date_to::text and (is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',production_point_id))),
  b as (select * from r where collection='opsBudgetLines' and data->>'period' between to_char(date_from,'YYYY-MM') and to_char(date_to,'YYYY-MM')),
  pay as (select * from r where collection='opsPayments' and data->>'status'='v.pago' and data->>'date' between date_from::text and date_to::text),
  req as (select * from r where collection='opsProcurementRequests' and data->>'date' between date_from::text and date_to::text),
  inventory as (select * from r where collection='opsInventory'),
  work as (select * from farm_private.work_tasks where due_on between date_from and date_to and target_role=any(targets) and farm_private.task_scope(p_issuer,p_actor,target_role,point_id,is_owner)),
  meals as (select * from r where collection='opsMealLogs' and data->>'date' between date_from::text and date_to::text and data->>'status'='v.servido'),
  maintenance as (select * from r where collection='opsMaintenanceTickets' and data->>'date' between date_from::text and date_to::text)
  select jsonb_build_object('module','TCMS3','from',date_from,'to',date_to,'generatedAt',now(),'source','Farm verified records',
   'production',jsonb_build_object('approvedHarvestKg',(select sum((data->'data'->>'qtyKg')::numeric) from pr where jsonb_typeof(data->'data'->'qtyKg')='number'),'approvedHarvestReports',(select count(*) from pr)),
   'finance',jsonb_build_object('plannedMzn',(select sum((data->>'plannedMzn')::numeric) from b where jsonb_typeof(data->'plannedMzn')='number'),'recordedActualMzn',(select sum((data->>'actualMzn')::numeric) from b where jsonb_typeof(data->'actualMzn')='number'),'paidMzn',(select sum((data->>'amountMzn')::numeric) from pay where jsonb_typeof(data->'amountMzn')='number'),'paidCount',(select count(*) from pay),'pendingProcurement',(select count(*) from req where data->>'status'='v.pendente')),
   'operations',jsonb_build_object('inventoryItems',(select count(*) from inventory),'belowThreshold',(select count(*) from inventory where jsonb_typeof(data->'quantity')='number' and jsonb_typeof(data->'threshold')='number' and (data->>'quantity')::numeric<(data->>'threshold')::numeric)),
   'services',jsonb_build_object('mealsServed',(select sum((data->>'servings')::numeric) from meals where jsonb_typeof(data->'servings')='number'),'maintenanceOpen',(select count(*) from maintenance where data->>'status'<>'v.concluido')),
   'tasks',jsonb_build_object('scheduled',(select count(*) from work where state='scheduled'),'inProgress',(select count(*) from work where state='in_progress'),'submitted',(select count(*) from work where state='submitted'),'completed',(select count(*) from work where state='completed'),'overdue',(select count(*) from work where due_on<(now() at time zone 'Africa/Maputo')::date and state in ('scheduled','in_progress','submitted')))) into result;
  return result;
 elsif p_operation='environment.authorize' then
  if effective_role not in ('top_management','farm_coordinator','production_manager','production_point_supervisor','farm_technician') or exists(select 1 from jsonb_object_keys(p) k where k<>'role') or (not is_owner and not exists(select 1 from farm_private.production_points pp where pp.active and farm_private.has_capability(p_issuer,p_actor,'farm.points.read',pp.id))) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  return jsonb_build_object('allowed',true);
 end if;
 return jsonb_build_object('error','VALIDATION_ERROR');
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');when unique_violation then return jsonb_build_object('error','CONFLICT');
end $$;
revoke all on function public.tcms3_workspaces(text,uuid,boolean,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.tcms3_workspaces(text,uuid,boolean,text,jsonb,uuid) to service_role;
