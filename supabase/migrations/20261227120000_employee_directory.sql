-- Farm registration references are not central Portal identities or module grants.
create table farm_private.employee_directory (
 id uuid primary key,
 employee_serial bigint generated always as identity unique,
 employee_number text generated always as ('TZ-FARM-'||lpad(employee_serial::text,greatest(6,length(employee_serial::text)),'0')) stored unique,
 full_name text not null check(length(full_name) between 2 and 120),
 email text check(email is null or (length(email)<=254 and email=lower(btrim(email)) and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
 phone text check(phone is null or phone ~ '^\+[1-9][0-9]{7,14}$'),
 requested_role text not null check(requested_role in ('top_management','farm_coordinator','production_manager','production_point_supervisor','farm_technician','administrator','system_auditor','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant','maintenance_technician')),
 created_issuer text not null,
 created_actor uuid not null,
 created_at timestamptz not null default now(),
 check(email is not null or phone is not null),
 unique(email),unique(phone)
);
alter table farm_private.employee_directory enable row level security;
revoke all on farm_private.employee_directory from public,anon,authenticated;
revoke all on sequence farm_private.employee_directory_employee_serial_seq from public,anon,authenticated;

create function public.tcms3_staff_registry(p_issuer text,p_actor uuid,p_global_locked boolean,p_operation text,p_payload jsonb,p_correlation uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_kind text; actor_role text; p jsonb:=coalesce(p_payload,'{}'::jsonb); entry farm_private.employee_directory%rowtype;
 rid uuid; nm text; addr text; mobile text; role_name text; page_offset int; result jsonb;
begin
 if p_issuer is null or p_actor is null or p_global_locked is null or p_correlation is null or jsonb_typeof(p) is distinct from 'object' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
 if not exists(select 1 from farm_private.memberships m where m.identity_issuer=p_issuer and m.portal_user_id=p_actor and m.state='approved') then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select b.binding_kind into owner_kind from farm_private.protected_owner_bindings b where b.identity_issuer=p_issuer and b.portal_user_id=p_actor;
 select d.role_name into actor_role from farm_private.dashboard_role_assignments d where d.identity_issuer=p_issuer and d.portal_user_id=p_actor;
 if p_issuer='https://vjzpljgenxmurntkymho.supabase.co/auth/v1' and (owner_kind is distinct from 'module_owner' or not public.tcms3_owner_independent_enabled()) then return jsonb_build_object('error','ACCESS_DENIED');end if;
 if p_global_locked then return jsonb_build_object('error','GLOBAL_LOCKED');end if;
 if owner_kind is null and actor_role is distinct from 'administrator' then return jsonb_build_object('error','ACCESS_DENIED');end if;
 if p_operation='staff.directory.read' then
  if exists(select 1 from jsonb_object_keys(p) k where k<>'offset') then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  page_offset:=coalesce((p->>'offset')::int,0);
  if page_offset<0 or page_offset>100000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',q.id,'employeeNumber',q.employee_number,'fullName',q.full_name,'email',q.email,'phone',q.phone,'requestedRole',q.requested_role,'status','pending_portal','createdAt',q.created_at) order by q.employee_serial desc),'[]'::jsonb) into result
  from (select * from farm_private.employee_directory order by employee_serial desc limit 101 offset page_offset) q;
  return jsonb_build_object('employees',result,'offset',page_offset);
 elsif p_operation='staff.directory.create' then
  if (select count(*) from jsonb_object_keys(p))<>5 or exists(select 1 from jsonb_object_keys(p) k where k not in ('id','fullName','email','phone','requestedRole')) or jsonb_typeof(p->'id') is distinct from 'string' or jsonb_typeof(p->'fullName') is distinct from 'string' or jsonb_typeof(p->'requestedRole') is distinct from 'string' or jsonb_typeof(p->'email') not in ('null','string') or jsonb_typeof(p->'phone') not in ('null','string') then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  rid:=(p->>'id')::uuid; nm:=btrim(p->>'fullName'); addr:=nullif(lower(btrim(p->>'email')),''); mobile:=nullif(btrim(p->>'phone'),''); role_name:=p->>'requestedRole';
  if rid is null or length(nm) not between 2 and 120 or (addr is null and mobile is null) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  -- Registrations, not access privileges. IDs are immutable and contacts are not verified by registration.
  if owner_kind is null and role_name in ('administrator','system_auditor','top_management') then return jsonb_build_object('error','ACCESS_DENIED');end if;
  insert into farm_private.employee_directory(id,full_name,email,phone,requested_role,created_issuer,created_actor) values(rid,nm,addr,mobile,role_name,p_issuer,p_actor)
  on conflict(id) do nothing returning * into entry;
  if entry.id is null then
   select * into entry from farm_private.employee_directory where id=rid;
   if entry.created_issuer is distinct from p_issuer or entry.created_actor is distinct from p_actor or entry.full_name is distinct from nm or entry.email is distinct from addr or entry.phone is distinct from mobile or entry.requested_role is distinct from role_name then return jsonb_build_object('error','CONFLICT');end if;
  else
   insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,'staff.directory.create',entry.id::text,'success',p_correlation);
  end if;
  return jsonb_build_object('employee',jsonb_build_object('id',entry.id,'employeeNumber',entry.employee_number,'fullName',entry.full_name,'email',entry.email,'phone',entry.phone,'requestedRole',entry.requested_role,'status','pending_portal','createdAt',entry.created_at));
 end if;
 return jsonb_build_object('error','VALIDATION_ERROR');
exception when unique_violation then return jsonb_build_object('error','CONFLICT');
when data_exception or check_violation or not_null_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $$;
revoke all on function public.tcms3_staff_registry(text,uuid,boolean,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.tcms3_staff_registry(text,uuid,boolean,text,jsonb,uuid) to service_role;

CREATE OR REPLACE FUNCTION farm_private.dashboard_snapshot(p_issuer text, p_actor uuid, p_requested_role text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare assigned_role text; effective_role text; protected_kind text; is_owner boolean; collections text[]; rows jsonb; available_roles text[]; total_rows bigint;
begin
 if not exists(select 1 from farm_private.memberships m where m.identity_issuer=p_issuer and m.portal_user_id=p_actor and m.state='approved') then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 select binding_kind into protected_kind from farm_private.protected_owner_bindings b where b.identity_issuer=p_issuer and b.portal_user_id=p_actor;
 is_owner:=protected_kind is not null;
 select role_name into assigned_role from farm_private.dashboard_role_assignments d where d.identity_issuer=p_issuer and d.portal_user_id=p_actor;
 available_roles:=case when is_owner then array['top_management','farm_technician','production_manager','administrator','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','driver','warehouse_assistant','cook','cleaning_assistant','farm_coordinator','production_point_supervisor','facilities_supervisor','maintenance_technician','system_auditor'] when assigned_role is not null then array[assigned_role] else array[]::text[] end;
 effective_role:=coalesce(nullif(p_requested_role,''),case when is_owner then 'administrator' else assigned_role end);
 if effective_role is null or not(effective_role=any(available_roles)) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 collections:=case effective_role when 'top_management' then array['fields','harvestSummary','cropCycles','climateSummary']
when 'farm_technician' then array['fields','fieldReports','cropCycleOptions','weatherReadings','fireHotspots','climateAlerts']
when 'production_manager' then array['fields','cropCycles','cropCycleChanges','fieldReports','harvestSummary','scorecards','weatherReadings','climateAlertThresholds','climateAlerts','fireHotspots']
when 'administrator' then array['employees','fields','climateAlertThresholds','climateSummary','employeeDirectory']
when 'admin_manager' then array['opsBudgetLines','opsPayments','opsCostEntries','opsProcurementRequests','opsStockReconciliations','opsCashReconciliations','opsFinancialReports','opsDocuments','opsInventory','opsFieldRequisitions','opsPostharvestBatches','opsTransportLogs','opsWarehouseLedger','opsBoreholeReadings','opsWasteLogs','opsHarvestTasks','opsMealLogs','opsKitchenStock','opsWellbeingNotes','opsHygieneChecklists','opsFirstAidLogs','opsMaintenanceTickets','opsEntries','climateAlertThresholds','climateAlerts']
when 'finance_compliance_lead' then array['opsBudgetLines','opsPayments','opsCostEntries','opsProcurementRequests','opsStockReconciliations','opsCashReconciliations','opsFinancialReports','opsDocuments','inventoryStockOptions']
when 'operations_support_lead' then array['opsInventory','opsFieldRequisitions','opsPostharvestBatches','opsTransportLogs','opsWarehouseLedger','opsBoreholeReadings','opsWasteLogs','opsHarvestTasks','opsEntries','climateAlerts']
when 'warehouse_assistant' then array['opsEntries','inventoryStockOptions']
when 'hr_facility_lead' then array['opsWellbeingNotes','opsFirstAidLogs']
when 'farm_coordinator' then array['fields','harvestSummary','climateSummary','cropCycles','coordinationSummary']
when 'production_point_supervisor' then array['fields','cropCycles','fieldReports','harvestSummary','climateSummary']
when 'facilities_supervisor' then array['opsHygieneChecklists','opsMaintenanceTickets','opsEntries','maintenanceAssignees']
when 'maintenance_technician' then array['opsEntries','opsMaintenanceTickets']
when 'system_auditor' then array['systemAuditEvents'] else array['opsEntries'] end;
 with source as (
 select case when r.collection='cropCycles' and r.source_ref='tcms3-cycle-change' then 'cropCycleChanges' else r.collection end as collection,r.record_id,r.data,r.version,r.production_point_id,r.subject_id,r.subject_issuer,r.unit_code,r.updated_at,r.import_state from farm_private.dashboard_records r
 union all
 select 'climateSummary','CS-'||md5(jsonb_build_array(q.point_id,q.observed)::text),jsonb_build_object('observedDate',q.observed,'pointName',max(pt.name),'readingCount',count(*) filter(where q.kind='reading'),'alertCount',count(*) filter(where q.kind='alert'),'maxRainMm',max(q.rain),'maxTemperatureC',max(q.temp),'minHumidityPct',min(q.humidity)),1::bigint,q.point_id,null::uuid,null::text,null::text,max(q.changed),'verified'
 from (select r.production_point_id point_id,r.data->>'observedDate' observed,'reading' kind,case when jsonb_typeof(r.data->'rainMm')='number' then (r.data->>'rainMm')::numeric end rain,case when jsonb_typeof(r.data->'temperatureC')='number' then (r.data->>'temperatureC')::numeric end temp,case when jsonb_typeof(r.data->'humidityPct')='number' then (r.data->>'humidityPct')::numeric end humidity,r.updated_at changed from farm_private.dashboard_records r where r.collection='weatherReadings' and r.source_ref='tcms3-climate' and r.import_state='verified' and r.data->>'reviewStatus'='approved'
 union all select r.production_point_id,r.data->>'observedDate','alert',null::numeric,null::numeric,null::numeric,r.updated_at from farm_private.dashboard_records r where r.collection='climateAlerts' and r.source_ref='tcms3-climate-alert' and r.import_state='verified') q
 join farm_private.production_points pt on pt.id=q.point_id
 where effective_role in ('top_management','administrator','farm_coordinator','production_point_supervisor') and (is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',q.point_id))
 group by q.point_id,q.observed
 union all
 select 'cropCycleOptions',r.record_id,jsonb_build_object('fieldId',r.data->>'fieldId','cropKey',r.data->>'cropKey','kind',r.data->>'kind','plantingDate',r.data->>'plantingDate','completedDate',r.data->>'completedDate','actualPlantingDate',r.data->>'actualPlantingDate','cycleState',r.data->>'cycleState'),r.version,r.production_point_id,p_actor,p_issuer,null,r.updated_at,r.import_state
 from farm_private.dashboard_records r where r.collection='cropCycles' and r.source_ref='tcms3-crop-cycle' and r.import_state='verified' and r.data->>'reviewStatus'='approved' and effective_role='farm_technician' and
 (is_owner or exists(select 1 from farm_private.dashboard_records a where a.collection='fields' and a.record_id=r.data->>'fieldId' and a.import_state='verified' and a.production_point_id=r.production_point_id and a.subject_issuer=p_issuer and a.subject_id=p_actor))
 union all
 -- Aggregate approved reports only, within point scope, BEFORE dashboard pagination.
 select 'harvestSummary','HS-'||md5(jsonb_build_array(q.production_point_id,q.field_id,q.crop,q.cycle_id,q.period)::text),
 jsonb_build_object('period',q.period,'fieldId',q.field_id,'fieldNameKey',max(q.field_label),'cropKey',q.crop,'cycleId',q.cycle_id,'quantityKg',sum(q.quantity),'reportCount',count(*)),1::bigint,q.production_point_id,null::uuid,null::text,null::text,max(q.updated_at),'verified'
 from (select r.production_point_id,r.data->>'fieldId' field_id,r.data->>'fieldNameKey' field_label,r.data->>'cropKey' crop,r.data->>'cycleId' cycle_id,case when r.data->>'harvestDate' ~ '^\d{4}-\d{2}-\d{2}$' then left(r.data->>'harvestDate',7) else 'undated' end period,case when jsonb_typeof(r.data->'data'->'qtyKg')='number' then (r.data->'data'->>'qtyKg')::numeric end quantity,r.updated_at
 from farm_private.dashboard_records r where r.collection='fieldReports' and r.import_state='verified' and r.data->>'reportType'='harvest' and r.data->>'reviewStatus'='approved' and (case when jsonb_typeof(r.data->'data'->'qtyKg')='number' then (r.data->'data'->>'qtyKg')::numeric end)>0 and effective_role in ('top_management','production_manager','farm_coordinator','production_point_supervisor') and (is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',r.production_point_id))) q
 group by q.production_point_id,q.field_id,q.crop,q.cycle_id,q.period
 union all
 select 'inventoryStockOptions',r.record_id,jsonb_build_object('item',r.data->>'item','unit',r.data->>'unit','category',r.data->>'category'),r.version,r.production_point_id,r.subject_id,r.subject_issuer,r.unit_code,r.updated_at,r.import_state from farm_private.dashboard_records r where r.collection='opsInventory' and r.unit_code='operations' and r.import_state='verified'
 union all
 select 'fields',p.id,jsonb_build_object('name',p.name,'nameKey',p.name,'locationKey',pt.name,'locationName',pt.name,'areaHa',p.area_hectares,'status',p.status,'cropKey',c.crop_type,'cropType',c.crop_type,'cropVariety',c.variety,'cropStage',c.stage,'plantingDate',c.planting_date,'sourceKind','mapped_plot'),p.version,p.production_point_id,p_actor,p_issuer,null,greatest(p.updated_at,coalesce(c.updated_at,p.updated_at)),'verified'
 from farm_private.plots p join farm_private.production_points pt on pt.id=p.production_point_id join farm_private.farms farm on farm.id=pt.farm_id left join farm_private.crop_records c on c.plot_id=p.id
 where pt.active and farm.active and (
   (is_owner and (p_issuer<>'https://vjzpljgenxmurntkymho.supabase.co/auth/v1' or public.tcms3_owner_independent_enabled()))
   or (effective_role in ('top_management','production_manager','administrator','farm_coordinator','production_point_supervisor') and farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',p.production_point_id))
 )
 and not exists(select 1 from farm_private.dashboard_records x where x.collection='fields' and x.record_id=p.id and x.import_state='verified')
 union all
 select 'cropCycles',c.id,jsonb_build_object('fieldId',p.id,'fieldNameKey',p.name,'cropKey',c.crop_type,'variety',c.variety,'plantingDate',c.planting_date,'stageKey',c.stage,'statusKey',p.status,'sourceKind','mapped_current_crop'),p.version,p.production_point_id,p_actor,p_issuer,null,c.updated_at,'verified'
 from farm_private.crop_records c join farm_private.plots p on p.id=c.plot_id join farm_private.production_points pt on pt.id=p.production_point_id join farm_private.farms farm on farm.id=pt.farm_id
 where effective_role='production_manager' and pt.active and farm.active and (
   (is_owner and (p_issuer<>'https://vjzpljgenxmurntkymho.supabase.co/auth/v1' or public.tcms3_owner_independent_enabled()))
   or farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',p.production_point_id)
 )
 and not exists(select 1 from farm_private.dashboard_records x where x.collection='cropCycles' and x.record_id=c.id and x.import_state='verified')

 union all
 select 'coordinationSummary','CO-'||md5(q.unit_code),jsonb_build_object('department',q.unit_code,'recordCount',count(*),'pendingCount',count(*) filter(where q.pending)),1::bigint,null::uuid,null::uuid,null::text,null::text,max(q.updated_at),'verified'
 from (select r.unit_code,r.updated_at,(r.data->>'reviewStatus'='pending_review' or r.data->>'status'='v.pendente') as pending from farm_private.dashboard_records r
 where effective_role='farm_coordinator' and r.import_state='verified' and r.collection in ('opsBudgetLines','opsPayments','opsCostEntries','opsProcurementRequests','opsStockReconciliations','opsCashReconciliations','opsFinancialReports','opsDocuments','opsInventory','opsFieldRequisitions','opsPostharvestBatches','opsTransportLogs','opsWarehouseLedger','opsBoreholeReadings','opsWasteLogs','opsHarvestTasks','opsMealLogs','opsKitchenStock','opsHygieneChecklists','opsMaintenanceTickets','opsEntries')
 and r.unit_code in ('finance','operations','hr_services') and (r.production_point_id is null or is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',r.production_point_id))) q group by q.unit_code
 union all
 select 'employeeDirectory',e.id::text,jsonb_build_object('employeeNumber',e.employee_number,'fullName',e.full_name,'email',e.email,'phone',e.phone,'requestedRole',e.requested_role,'status','pending_portal','createdAt',e.created_at),1::bigint,null::uuid,null::uuid,null::text,null::text,e.created_at,'verified'
 from farm_private.employee_directory e where effective_role='administrator'
 union all
 select 'maintenanceAssignees','MT-'||md5(jsonb_build_array(d.identity_issuer,d.portal_user_id)::text),jsonb_build_object('accountRef',right(d.portal_user_id::text,12)),1::bigint,null::uuid,null::uuid,null::text,null::text,m.updated_at,'verified'
 from farm_private.dashboard_role_assignments d join farm_private.memberships m using(identity_issuer,portal_user_id)
 where effective_role='facilities_supervisor' and d.role_name='maintenance_technician' and m.state='approved' and (is_owner or d.identity_issuer=p_issuer)
 union all
 select 'systemAuditEvents','OP-'||a.id::text,jsonb_build_object('eventType','operation','action',a.action,'actorId',a.actor_portal_user_id,'targetId',a.target_id,'result',a.result,'eventAt',a.created_at,'correlationId',a.correlation_id),1::bigint,null::uuid,null::uuid,null::text,null::text,a.created_at,'verified'
 from farm_private.operation_audit a where effective_role='system_auditor'
 union all
 select 'systemAuditEvents','AC-'||a.id::text,jsonb_build_object('eventType','access','action',a.action,'actorId',a.actor_portal_user_id,'targetId',a.target_portal_user_id,'result',a.result,'eventAt',a.created_at,'correlationId',a.correlation_id),1::bigint,null::uuid,null::uuid,null::text,null::text,a.created_at,'verified'
 from farm_private.access_audit a where effective_role='system_auditor'
 union all
 select 'systemAuditEvents','KP-'||md5(jsonb_build_array(a.role_name,a.version)::text),jsonb_build_object('eventType','kpi','action','role.profile.save','actorId',a.actor_id,'targetId',a.role_name,'result','success','eventAt',a.changed_at,'correlationId',a.correlation_id,'revision',a.version),1::bigint,null::uuid,null::uuid,null::text,null::text,a.changed_at,'verified'
 from farm_private.role_kpi_revisions a where effective_role='system_auditor'
 ), scoped as (
 select r.collection,r.record_id,r.data || jsonb_build_object('id',r.record_id,'version',r.version,'productionPointId',r.production_point_id)
 || case when r.collection='fieldReports' then jsonb_build_object('technicianId',r.subject_id::text) when r.collection='opsEntries' then jsonb_build_object('submittedBy',r.subject_id::text,'unit',r.unit_code) else '{}'::jsonb end item,
 row_number() over(partition by r.collection order by r.updated_at desc,r.record_id) rownum
 from source r
 where r.collection=any(collections) and r.import_state='verified'
 and (r.production_point_id is null or is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',r.production_point_id))
 and (r.collection not in ('cropCycles','weatherReadings') or effective_role not in ('top_management','farm_coordinator','production_point_supervisor') or r.data->>'reviewStatus'='approved')
 and (effective_role not in ('farm_coordinator','production_point_supervisor') or r.collection='coordinationSummary' or r.production_point_id is not null)
 and (effective_role<>'facilities_supervisor' or r.collection<>'opsEntries' or r.data->>'formId' in ('cleaning_checklist','facility_anomaly','basic_maintenance','maintenance_work_log','maintenance_inspection','maintenance_fault'))
 and (effective_role<>'maintenance_technician' or r.collection<>'opsMaintenanceTickets' or is_owner or r.data->>'assigneeKey' is null or r.data->>'assigneeKey'='MT-'||md5(jsonb_build_array(p_issuer,p_actor)::text))
 and (effective_role<>'maintenance_technician' or r.collection='opsMaintenanceTickets' or (r.subject_issuer=p_issuer and r.subject_id=p_actor and r.data->>'formId' in ('maintenance_work_log','maintenance_inspection','maintenance_fault')))
 and (r.collection<>'weatherReadings' or effective_role<>'farm_technician' or is_owner or r.data->>'reviewStatus'='approved' or (r.subject_issuer=p_issuer and r.subject_id=p_actor))
 and (r.collection='inventoryStockOptions' or effective_role not in ('driver','warehouse_assistant','cook','cleaning_assistant') or (r.subject_issuer=p_issuer and r.subject_id=p_actor))
 and (effective_role<>'farm_technician' or is_owner or (
 (r.collection in ('fieldReports','fields','cropCycleOptions') and r.subject_issuer=p_issuer and r.subject_id=p_actor)
 or (r.collection in ('weatherReadings','fireHotspots','climateAlerts') and exists(
 select 1 from farm_private.dashboard_records f where f.collection='fields' and f.record_id=r.data->>'fieldId' and f.import_state='verified' and f.production_point_id=r.production_point_id and f.subject_issuer=p_issuer and f.subject_id=p_actor))))
 and (r.collection<>'opsEntries' or effective_role<>'operations_support_lead' or r.unit_code='operations')
 ), per_collection as (
 select collection,jsonb_agg(item order by rownum) filter(where rownum<=250) items,max(rownum) count_rows from scoped group by collection
 )
 select coalesce(jsonb_object_agg(collection,items),'{}'::jsonb),coalesce(max(count_rows),0) into rows,total_rows from per_collection;
 return jsonb_build_object('module','TCMS3','role',effective_role,'roles',to_jsonb(available_roles),'userId',p_actor,'ownerKind',protected_kind,'records',rows,'authorizedCollections',to_jsonb(collections),'truncated',total_rows>250);
end $function$;

