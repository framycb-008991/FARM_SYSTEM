-- Ticket lifecycle; no new account or production record is seeded.
CREATE OR REPLACE FUNCTION farm_private.dashboard_maintenance_action(p_issuer text,p_actor uuid,p_payload jsonb,p_correlation uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO '' AS $function$
declare ticket farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype;
 target record; role_name text; owner_kind text; decision text:=p_payload->>'decision'; rid text:=p_payload->>'id';
 key text:=p_payload->>'assigneeKey'; expected bigint; log_id text;
begin
 if not exists(select 1 from farm_private.memberships m where m.identity_issuer=p_issuer and m.portal_user_id=p_actor and m.state='approved') then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 select d.role_name into role_name from farm_private.dashboard_role_assignments d where d.identity_issuer=p_issuer and d.portal_user_id=p_actor;
 select b.binding_kind into owner_kind from farm_private.protected_owner_bindings b where b.identity_issuer=p_issuer and b.portal_user_id=p_actor;
 if owner_kind is null and role_name is distinct from 'facilities_supervisor' then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 if rid is null or rid !~ '^[A-Za-z0-9_-]{1,128}$' or decision is null or decision not in ('assign','close') or jsonb_typeof(p_payload->'expectedVersion') is distinct from 'number' then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 if (decision='assign' and ((select count(*) from jsonb_object_keys(p_payload))<>5 or key is null or key !~ '^MT-[0-9a-f]{32}$')) or (decision='close' and ((select count(*) from jsonb_object_keys(p_payload))<>4 or p_payload ? 'assigneeKey')) then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 expected:=(p_payload->>'expectedVersion')::bigint;
 select * into ticket from farm_private.dashboard_records r where r.collection='opsMaintenanceTickets' and r.record_id=rid and r.unit_code='hr_services' and r.import_state='verified' for update;
 if ticket.record_id is null then return jsonb_build_object('error','NOT_FOUND'); end if;
 if ticket.production_point_id is not null and owner_kind is null and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',ticket.production_point_id) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 if ticket.version<>expected or ticket.data->>'status'='v.concluido' then return jsonb_build_object('error','CONFLICT'); end if;
 if decision='assign' then
  select d.identity_issuer,d.portal_user_id into target from farm_private.dashboard_role_assignments d join farm_private.memberships m using(identity_issuer,portal_user_id)
  where d.role_name='maintenance_technician' and m.state='approved' and (owner_kind is not null or d.identity_issuer=p_issuer) and 'MT-'||md5(jsonb_build_array(d.identity_issuer,d.portal_user_id)::text)=key
  and (ticket.production_point_id is null or farm_private.has_capability(d.identity_issuer,d.portal_user_id,'farm.points.read',ticket.production_point_id));
  if not found or (target.identity_issuer=p_issuer and target.portal_user_id=p_actor) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  if ticket.data->>'assigneeKey'=key then return jsonb_build_object('error','CONFLICT'); end if;
  ticket.data:=ticket.data||jsonb_build_object('assigneeKey',key,'assigneeRef',right(target.portal_user_id::text,12),'assignedAt',statement_timestamp(),'assignedBy',p_actor,'status','v.em_curso');
 else
  if ticket.data->>'assigneeKey' is null or ticket.data->>'assignedAt' is null then return jsonb_build_object('error','CONFLICT');end if;
  select r.record_id into log_id from farm_private.dashboard_records r where r.collection='opsEntries' and r.unit_code='hr_services' and r.import_state='verified'
   and r.data->>'formId'='maintenance_work_log' and r.data->'data'->>'ticketRef'=rid and r.data->'data'->>'status'='v.concluido' and r.data->>'reviewStatus'='approved'
   and r.data->>'reviewedBy' is distinct from r.subject_id::text and r.data->>'reviewedBy' is not null
   and 'MT-'||md5(jsonb_build_array(r.subject_issuer,r.subject_id)::text)=ticket.data->>'assigneeKey'
   and (r.data->>'submittedAt')::timestamptz>=(ticket.data->>'assignedAt')::timestamptz
   order by r.updated_at desc limit 1;
  if log_id is null then return jsonb_build_object('error','CONFLICT'); end if;
  ticket.data:=ticket.data||jsonb_build_object('status','v.concluido','completionLogId',log_id,'closedAt',statement_timestamp(),'closedBy',p_actor);
 end if;
 update farm_private.dashboard_records r set data=ticket.data||jsonb_build_object('updatedAt',statement_timestamp(),'syncStatus','synced'),version=ticket.version+1,updated_at=statement_timestamp() where r.collection='opsMaintenanceTickets' and r.record_id=rid returning * into saved;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,'maintenance.ticket.'||decision,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',rid,'version',saved.version));
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $function$;
revoke all on function farm_private.dashboard_maintenance_action(text,uuid,jsonb,uuid) from public,anon,authenticated;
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
when 'administrator' then array['employees','fields','climateAlertThresholds','climateSummary']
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

CREATE OR REPLACE FUNCTION farm_private.dashboard_record_write(p_issuer text, p_actor uuid, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare role_name text; owner_kind text; collection_name text; rid text; point_id uuid; field_id text; unit_name text; form_id text; report_type text; notes text; qty numeric; data_body jsonb; form_definition jsonb; schema_fields jsonb; k text; spec jsonb; val jsonb; stored farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype; decision text; expected bigint; f farm_private.dashboard_records%rowtype; independent_owner boolean; field_label text; harvest_date text; cycle_id text; report_crop text; report_variety text; crop_source text; cycle farm_private.dashboard_records%rowtype; current_crop farm_private.crop_records%rowtype;
begin
 if not exists(select 1 from farm_private.memberships m where m.identity_issuer=p_issuer and m.portal_user_id=p_actor and m.state='approved') then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select d.role_name into role_name from farm_private.dashboard_role_assignments d where d.identity_issuer=p_issuer and d.portal_user_id=p_actor;
 select b.binding_kind into owner_kind from farm_private.protected_owner_bindings b where b.identity_issuer=p_issuer and b.portal_user_id=p_actor;
 independent_owner:=coalesce(owner_kind='module_owner' and p_issuer='https://vjzpljgenxmurntkymho.supabase.co/auth/v1' and public.tcms3_owner_independent_enabled(),false);
 collection_name:=p_payload->>'collection';rid:=p_payload->>'id';
 if collection_name='cropCycleChanges' then return farm_private.dashboard_cycle_change(p_issuer,p_actor,p_operation,p_payload,p_correlation);end if;
 if collection_name in ('weatherReadings','climateAlertThresholds') then return farm_private.dashboard_climate_write(p_issuer,p_actor,p_operation,p_payload,p_correlation);end if;
 if collection_name='fileAttachments' and p_operation='dashboard.record.submit' then return farm_private.dashboard_attachment(p_issuer,p_actor,p_payload,p_correlation);end if;
 if collection_name='cropCycles' then return farm_private.dashboard_crop_cycle_write(p_issuer,p_actor,p_operation,p_payload,p_correlation);end if;
 if collection_name='opsEntries' and p_operation='dashboard.record.submit' and p_payload->>'formId' in ('stock_movement','daily_count') then return farm_private.dashboard_warehouse_entry_write(p_issuer,p_actor,p_operation,p_payload,p_correlation);end if;
 if collection_name='opsMaintenanceTickets' and p_operation='dashboard.record.review' then return farm_private.dashboard_maintenance_action(p_issuer,p_actor,p_payload,p_correlation);end if;
 if collection_name like 'ops%' and collection_name<>'opsEntries' then return farm_private.dashboard_unit_write(p_issuer,p_actor,p_operation,p_payload,p_correlation);end if;
 if collection_name is null or collection_name not in ('fieldReports','opsEntries') or rid is null or rid !~ '^[A-Za-z0-9_-]{1,128}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
 if p_operation='dashboard.record.submit' then
  if rid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  if collection_name='fieldReports' then
   if not independent_owner and role_name is distinct from 'farm_technician' then return jsonb_build_object('error','ACCESS_DENIED');end if;
   field_id:=p_payload->>'fieldId';report_type:=p_payload->>'reportType';notes:=coalesce(p_payload->>'notes','');
   if field_id is null or report_type is null or report_type not in ('harvest','inspection','planting','issue') or jsonb_typeof(p_payload->'qtyKg') is distinct from 'number' or length(notes)>2000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   qty:=(p_payload->>'qtyKg')::numeric;
   if qty<0 or qty>1000000000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select * into f from farm_private.dashboard_records x where x.collection='fields' and x.record_id=field_id and x.import_state='verified' and (independent_owner or (x.subject_issuer=p_issuer and x.subject_id=p_actor));
   if f.record_id is not null then
     if not independent_owner and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',f.production_point_id) then return jsonb_build_object('error','ACCESS_DENIED');end if;
     point_id:=f.production_point_id;field_label:=coalesce(f.data->>'nameKey',field_id);
   elsif independent_owner then
     select p.production_point_id,p.name into point_id,field_label from farm_private.plots p join farm_private.production_points pt on pt.id=p.production_point_id where p.id=field_id and pt.active;
     if point_id is null then return jsonb_build_object('error','ACCESS_DENIED');end if;
   else return jsonb_build_object('error','ACCESS_DENIED');end if;
   -- Capture the selected crop and event date at submission, not from the mutable map at reporting time.
   if report_type='harvest' then
     harvest_date:=nullif(p_payload->>'harvestDate','');cycle_id:=nullif(p_payload->>'cycleId','');
     if harvest_date is not null and (harvest_date !~ '^\d{4}-\d{2}-\d{2}$' or to_char(harvest_date::date,'YYYY-MM-DD')<>harvest_date or harvest_date::date>(statement_timestamp() at time zone 'Africa/Maputo')::date or qty<=0) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     -- Verify retries against the original immutable request even after the map crop is edited.
     select * into stored from farm_private.dashboard_records where collection='fieldReports' and record_id=rid;
     if stored.record_id is not null then
       if stored.subject_issuer is distinct from p_issuer or stored.subject_id is distinct from p_actor or stored.production_point_id is distinct from point_id or stored.data->>'fieldId' is distinct from field_id or stored.data->>'reportType' is distinct from report_type or stored.data->'data'->>'notes' is distinct from notes or (stored.data->'data'->>'qtyKg')::numeric is distinct from qty or stored.data->>'harvestDate' is distinct from harvest_date or stored.data->>'cycleId' is distinct from cycle_id then return jsonb_build_object('error','CONFLICT');end if;
       return jsonb_build_object('record',stored.data||jsonb_build_object('id',rid,'version',stored.version),'deduplicated',true);
     end if;
     if cycle_id is not null then
       select * into cycle from farm_private.dashboard_records where collection='cropCycles' and record_id=cycle_id and source_ref='tcms3-crop-cycle' and import_state='verified' and data->>'reviewStatus'='approved' and data->>'fieldId'=field_id and production_point_id=point_id for share;
       if cycle.record_id is null or harvest_date is null or ((cycle.data->>'kind'='history' or cycle.data->>'cycleState'='closed') and (harvest_date<coalesce(cycle.data->>'actualPlantingDate',cycle.data->>'plantingDate') or harvest_date>cycle.data->>'completedDate')) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
       report_crop:=cycle.data->>'cropKey';report_variety:=cycle.data->>'variety';crop_source:='approved_cycle';
     elsif harvest_date is not null then
       select * into current_crop from farm_private.crop_records where plot_id=field_id;
       if current_crop.id is not null and (current_crop.planting_date is null or harvest_date::date>=current_crop.planting_date) then report_crop:=current_crop.crop_type;report_variety:=current_crop.variety;crop_source:='mapped_current_crop';end if;
     end if;
   elsif p_payload ? 'harvestDate' or p_payload ? 'cycleId' then return jsonb_build_object('error','VALIDATION_ERROR');
   end if;
   data_body:=jsonb_build_object('fieldId',field_id,'fieldNameKey',field_label,'technicianId',p_actor::text,'technicianName',p_actor::text,'reportType',report_type,'data',jsonb_build_object('qtyKg',qty,'notes',notes,'notesKey',''),'photoUrl',null);
   if report_type='harvest' then data_body:=data_body||jsonb_build_object('harvestDate',harvest_date,'cycleId',cycle_id,'cropKey',report_crop,'variety',report_variety,'cropSource',crop_source);end if;
  else
   form_id:=p_payload->>'formId';data_body:=p_payload->'data';
   form_definition:='{"trip_log":{"role":"driver","unit":"operations","fields":{"destination":"text","purpose":"text","km":"number","fuelL":"number"}},"breakdown_report":{"role":"driver","unit":"operations","fields":{"vehicle":"text","description":"text","severity":["v.baixa","v.media","v.alta"]}},"stock_movement":{"role":"warehouse_assistant","unit":"operations","fields":{"item":"text","type":["v.entrada","v.saida"],"quantity":"number"}},"daily_count":{"role":"warehouse_assistant","unit":"operations","fields":{"item":"text","countedQty":"number","expectedQty":"number"}},"damage_report":{"role":"warehouse_assistant","unit":"operations","fields":{"item":"text","description":"text"}},"meal_served":{"role":"cook","unit":"hr_services","fields":{"meal":["v.pequeno_almoco","v.almoco","v.jantar"],"servings":"number"}},"food_stock":{"role":"cook","unit":"hr_services","fields":{"item":"text","quantity":"number","expiry":"text"}},"restock_request":{"role":"cook","unit":"hr_services","fields":{"item":"text","quantity":"number","urgency":["v.baixa","v.media","v.alta"]}},"cleaning_checklist":{"role":"cleaning_assistant","unit":"hr_services","fields":{"area":"text","completedPct":"number"}},"facility_anomaly":{"role":"cleaning_assistant","unit":"hr_services","fields":{"location":"text","description":"text","severity":["v.baixa","v.media","v.alta"]}},"basic_maintenance":{"role":"cleaning_assistant","unit":"hr_services","fields":{"location":"text","task":"text","status":["v.em_curso","v.concluido"]}},"maintenance_work_log":{"role":"maintenance_technician","unit":"hr_services","fields":{"location":"text","task":"text","ticketRef":"text","minutes":"number","materials":"text","status":["v.em_curso","v.concluido"]}},"maintenance_inspection":{"role":"maintenance_technician","unit":"hr_services","fields":{"location":"text","task":"text","condition":["v.normal","v.encaminhado"],"description":"text"}},"maintenance_fault":{"role":"maintenance_technician","unit":"hr_services","fields":{"location":"text","description":"text","severity":["v.baixa","v.media","v.alta"]}}}'::jsonb->form_id;
   if form_definition is null or (not independent_owner and role_name is distinct from form_definition->>'role') then return jsonb_build_object('error','ACCESS_DENIED');end if;
   schema_fields:=form_definition->'fields';unit_name:=form_definition->>'unit';
   if jsonb_typeof(data_body) is distinct from 'object' or (select count(*) from jsonb_object_keys(data_body))<>(select count(*) from jsonb_object_keys(schema_fields)) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   for k,spec in select key,value from jsonb_each(schema_fields) loop
    val:=data_body->k;
    if jsonb_typeof(spec)='array' then
     if val is null or not(spec @> jsonb_build_array(val)) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
    elsif spec='"number"'::jsonb then
     if jsonb_typeof(val) is distinct from 'number' or (val#>>'{}')::numeric<0 or (val#>>'{}')::numeric>1000000000 or (k='completedPct' and (val#>>'{}')::numeric>100) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
    elsif jsonb_typeof(val) is distinct from 'string' or length(btrim(val#>>'{}')) not between 1 and 500 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   end loop;
   if form_id='maintenance_work_log' then
    if (data_body->>'minutes')::numeric>1440 then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
    if data_body->>'ticketRef'<>'Unlinked' and not exists(select 1 from farm_private.dashboard_records ticket where ticket.collection='opsMaintenanceTickets' and ticket.record_id=data_body->>'ticketRef' and ticket.import_state='verified' and ticket.data->>'status' is distinct from 'v.concluido' and (ticket.data->>'assigneeKey' is null or ticket.data->>'assigneeKey'='MT-'||md5(jsonb_build_array(p_issuer,p_actor)::text)) and (ticket.production_point_id is null or independent_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',ticket.production_point_id))) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
   end if;
   data_body:=jsonb_build_object('formId',form_id,'unit',unit_name,'submittedBy',p_actor::text,'submittedByName',p_actor::text,'data',data_body);
  end if;
  -- Generated timestamps, ownership, review state and scope never come from browser.
  data_body:=data_body||jsonb_build_object('submittedAt',statement_timestamp(),'syncStatus','synced','reviewStatus','pending_review');
  insert into farm_private.dashboard_records(collection,record_id,production_point_id,unit_code,subject_issuer,subject_id,data,source_ref,import_state) values(collection_name,rid,point_id,unit_name,p_issuer,p_actor,data_body,'tcms3-online','verified') on conflict(collection,record_id) do nothing returning * into saved;
  if saved.record_id is null then
   select * into stored from farm_private.dashboard_records r where r.collection=collection_name and r.record_id=rid;
   if stored.subject_issuer is distinct from p_issuer or stored.subject_id is distinct from p_actor then return jsonb_build_object('error','CONFLICT');end if;
   if stored.production_point_id is distinct from point_id or stored.unit_code is distinct from unit_name or (stored.data-'submittedAt'-'reviewStatus'-'reviewedBy'-'reviewedAt'-'attachment') is distinct from (data_body-'submittedAt'-'reviewStatus') then return jsonb_build_object('error','CONFLICT');end if;
   return jsonb_build_object('record',stored.data||jsonb_build_object('id',stored.record_id,'version',stored.version),'deduplicated',true);
  end if;
 else
  decision:=p_payload->>'decision';expected:=(p_payload->>'expectedVersion')::bigint;
  if decision is null or decision not in ('approved','flagged') or expected is null then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  select * into stored from farm_private.dashboard_records r where r.collection=collection_name and r.record_id=rid and r.import_state='verified' for update;
  if stored.record_id is null then return jsonb_build_object('error','NOT_FOUND');end if;
  if collection_name='opsEntries' and stored.data->>'formId' in ('stock_movement','daily_count') then return farm_private.dashboard_warehouse_entry_write(p_issuer,p_actor,p_operation,p_payload,p_correlation);end if;
  if stored.subject_issuer=p_issuer and stored.subject_id=p_actor then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if collection_name='fieldReports' and owner_kind is null and (role_name is distinct from 'production_manager' or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',stored.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if collection_name='opsEntries' and owner_kind is null and not coalesce(role_name='admin_manager' or (role_name='operations_support_lead' and stored.unit_code='operations') or (role_name='facilities_supervisor' and stored.unit_code='hr_services' and (stored.production_point_id is null or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',stored.production_point_id)) and stored.data->>'formId' in ('cleaning_checklist','facility_anomaly','basic_maintenance','maintenance_work_log','maintenance_inspection','maintenance_fault')),false) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if stored.version<>expected or stored.data->>'reviewStatus' is distinct from 'pending_review' then return jsonb_build_object('error','CONFLICT');end if;
  update farm_private.dashboard_records r set data=stored.data||jsonb_build_object('reviewStatus',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp()),version=stored.version+1,updated_at=statement_timestamp() where r.collection=collection_name and r.record_id=rid returning * into saved;
 end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',saved.record_id,'version',saved.version));
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $function$;

CREATE OR REPLACE FUNCTION farm_private.dashboard_unit_write(p_issuer text, p_actor uuid, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare role_name text; owner_kind text; col text; rid text; unit_name text; definition jsonb; fields jsonb; body jsonb; k text; typ text; val jsonb; n numeric; d text; decision text; expected bigint; prior farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype;
begin
 if not exists(select 1 from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=p_actor and state='approved') then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select d.role_name into role_name from farm_private.dashboard_role_assignments d where identity_issuer=p_issuer and portal_user_id=p_actor;
 select binding_kind into owner_kind from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=p_actor;
 col:=p_payload->>'collection';rid:=p_payload->>'id';
 if col in ('opsWarehouseLedger','opsStockReconciliations') then return farm_private.dashboard_inventory_write(p_issuer,p_actor,p_operation,p_payload,p_correlation);end if;
 definition:='{"opsBudgetLines":{"unit":"finance","fields":{"crop":"text","activity":"text","plannedMzn":"money","actualMzn":"money","period":"month","status":"status"},"review":false},"opsPayments":{"unit":"finance","fields":{"date":"date","beneficiary":"text","category":"text","amountMzn":"money","status":"status"},"review":false},"opsCostEntries":{"unit":"finance","fields":{"period":"month","crop":"text","activity":"text","totalMzn":"money"},"review":false},"opsProcurementRequests":{"unit":"finance","fields":{"date":"date","item":"text","quantity":"number","supplier":"text","amountMzn":"money"},"review":true},"opsStockReconciliations":{"unit":"finance","fields":{"date":"date","item":"text","systemQty":"number","physicalQty":"number","valueMzn":"money"},"review":false},"opsCashReconciliations":{"unit":"finance","fields":{"date":"date","expectedMzn":"money","countedMzn":"money"},"review":false},"opsFinancialReports":{"unit":"finance","fields":{"period":"month","type":"text","generatedAt":"date","status":"status"},"review":false},"opsDocuments":{"unit":"finance","fields":{"title":"text","tag":"text","status":"status"},"review":false},"opsInventory":{"unit":"operations","fields":{"item":"text","category":"text","quantity":"number","unit":"text","threshold":"number"},"review":false},"opsFieldRequisitions":{"unit":"operations","fields":{"date":"date","technician":"text","item":"text","quantity":"number","field":"text"},"review":true},"opsPostharvestBatches":{"unit":"operations","fields":{"batch":"text","date":"date","crop":"text","quantityKg":"number","stage":"text","status":"status"},"review":false},"opsTransportLogs":{"unit":"operations","fields":{"date":"date","vehicle":"text","driver":"text","destination":"text","km":"number","fuelL":"number"},"review":false},"opsWarehouseLedger":{"unit":"operations","fields":{"date":"date","item":"text","type":"movement","quantity":"number","balance":"number"},"review":false},"opsBoreholeReadings":{"unit":"operations","fields":{"date":"date","borehole":"text","readingM3":"number","avgM3":"number"},"review":false},"opsWasteLogs":{"unit":"operations","fields":{"date":"date","category":"text","quantityKg":"number","destination":"text","status":"status"},"review":false},"opsHarvestTasks":{"unit":"operations","fields":{"date":"date","field":"text","task":"text","responsible":"text","status":"status"},"review":false},"opsMealLogs":{"unit":"hr_services","fields":{"date":"date","meal":"text","servings":"integer","compliance":"text","status":"status"},"review":false},"opsKitchenStock":{"unit":"hr_services","fields":{"item":"text","quantity":"number","unit":"text","expiry":"date","status":"status"},"review":false},"opsHygieneChecklists":{"unit":"hr_services","fields":{"date":"date","area":"text","completedPct":"percent","status":"status"},"review":false},"opsFirstAidLogs":{"unit":"hr_services","fields":{"date":"date","item":"text","usedQty":"number","remainingQty":"number","reportedTo":"text"},"review":false},"opsMaintenanceTickets":{"unit":"hr_services","fields":{"date":"date","location":"text","task":"text","priority":"priority","status":"status"},"review":false}}'::jsonb->col;
 if definition is null or rid is null or rid !~ '^[A-Za-z0-9_-]{1,128}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
 unit_name:=definition->>'unit';fields:=definition->'fields';
 if owner_kind is null and not coalesce(role_name='admin_manager' or (unit_name='finance' and role_name='finance_compliance_lead') or (unit_name='operations' and role_name='operations_support_lead') or (role_name='hr_facility_lead' and col='opsFirstAidLogs') or (role_name='facilities_supervisor' and col in ('opsHygieneChecklists','opsMaintenanceTickets')),false) then return jsonb_build_object('error','ACCESS_DENIED');end if;
 if p_operation='dashboard.record.submit' then
   if rid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   body:=p_payload->'data';
   if jsonb_typeof(body) is distinct from 'object' or (select count(*) from jsonb_object_keys(body))<>(select count(*) from jsonb_object_keys(fields)) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   for k,typ in select key,value from jsonb_each_text(fields) loop
     val:=body->k;
     if typ in ('money','number','integer','percent') then
       if jsonb_typeof(val) is distinct from 'number' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
       n:=(val#>>'{}')::numeric;
       if n<0 or n>1000000000 or (typ='money' and n<>round(n,2)) or (typ='integer' and n<>trunc(n)) or (typ='percent' and n>100) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     else
       if jsonb_typeof(val) is distinct from 'string' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
       d:=btrim(val#>>'{}');
       if length(d) not between 1 and 500 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
       if typ='date' and (d !~ '^\d{4}-\d{2}-\d{2}$' or to_char(d::date,'YYYY-MM-DD')<>d) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
       if typ='month' and d !~ '^\d{4}-(0[1-9]|1[0-2])$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
       if typ='status' and d not in ('v.em_curso','v.excedido','v.desvio_15','v.pago','v.pendente','v.conforme','v.divergencia','v.submetido','v.pronto','v.rascunho','v.ok','v.stock_baixo','v.distribuido','v.concluido','v.secagem','v.rececao_triagem','v.armazenado','v.normal','v.anomalia_120','v.encaminhado','v.envio_mensal','v.agendado','v.servido','v.repor_breve','v.parcial') then return jsonb_build_object('error','VALIDATION_ERROR');end if;
       if typ='movement' and d not in ('v.entrada','v.saida') then return jsonb_build_object('error','VALIDATION_ERROR');end if;
       if typ='priority' and d not in ('v.baixa','v.media','v.alta') then return jsonb_build_object('error','VALIDATION_ERROR');end if;
       body:=jsonb_set(body,array[k],to_jsonb(d));
     end if;
   end loop;
   if col='opsMaintenanceTickets' then body:=body||jsonb_build_object('status','v.agendado');end if;
   if (definition->>'review')::boolean then body:=body||jsonb_build_object('status','v.pendente');end if;
   if col='opsStockReconciliations' then body:=body||jsonb_build_object('variance',(body->>'physicalQty')::numeric-(body->>'systemQty')::numeric);end if;
   if col='opsCashReconciliations' then n:=(body->>'countedMzn')::numeric-(body->>'expectedMzn')::numeric;body:=body||jsonb_build_object('variance',n,'status',case when n=0 then 'v.conforme' else 'v.divergencia' end);end if;
   if col='opsInventory' then body:=body||jsonb_build_object('openingQuantity',(body->>'quantity')::numeric,'status',case when (body->>'quantity')::numeric<=(body->>'threshold')::numeric then 'v.stock_baixo' else 'v.ok' end);end if;
   if col='opsBoreholeReadings' then body:=body||jsonb_build_object('status',case when (body->>'avgM3')::numeric>0 and (body->>'readingM3')::numeric>(body->>'avgM3')::numeric*1.2 then 'v.anomalia_120' else 'v.normal' end);end if;
   body:=body||jsonb_build_object('createdBy',p_actor::text,'updatedAt',statement_timestamp(),'syncStatus','synced');
   insert into farm_private.dashboard_records(collection,record_id,unit_code,subject_issuer,subject_id,data,source_ref,import_state) values(col,rid,unit_name,p_issuer,p_actor,body,'tcms3-online','verified') on conflict(collection,record_id) do nothing returning * into saved;
   if saved.record_id is null then
     select * into prior from farm_private.dashboard_records where collection=col and record_id=rid;
     if prior.subject_issuer is distinct from p_issuer or prior.subject_id is distinct from p_actor or prior.unit_code is distinct from unit_name or prior.import_state<>'verified' or (case when (definition->>'review')::boolean then prior.data-'updatedAt'-'status'-'reviewedBy'-'reviewedAt' else prior.data-'updatedAt' end) is distinct from (case when (definition->>'review')::boolean then body-'updatedAt'-'status' else body-'updatedAt' end) then return jsonb_build_object('error','CONFLICT');end if;
     return jsonb_build_object('record',prior.data||jsonb_build_object('id',rid,'version',prior.version),'deduplicated',true);
   end if;
 elsif p_operation='dashboard.record.review' then
   if not (definition->>'review')::boolean then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   decision:=p_payload->>'decision';expected:=(p_payload->>'expectedVersion')::bigint;
   if decision is null or decision not in ('v.aprovado','v.rejeitado') or expected is null then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select * into prior from farm_private.dashboard_records where collection=col and record_id=rid and import_state='verified' and unit_code=unit_name for update;
   if prior.record_id is null or (prior.subject_issuer=p_issuer and prior.subject_id=p_actor) or (prior.production_point_id is not null and owner_kind is null and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',prior.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if prior.version<>expected or prior.data->>'status' is distinct from 'v.pendente' then return jsonb_build_object('error','CONFLICT');end if;
   update farm_private.dashboard_records set data=prior.data||jsonb_build_object('status',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp(),'syncStatus','synced'),version=prior.version+1,updated_at=statement_timestamp() where collection=col and record_id=rid returning * into saved;
 else return jsonb_build_object('error','VALIDATION_ERROR');
 end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',rid,'version',saved.version));
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $function$;

CREATE OR REPLACE FUNCTION public.tcms3_dispatch(p_issuer text, p_actor uuid, p_global_locked boolean, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare member farm_private.memberships%rowtype; owner_kind text; permissions jsonb; payload jsonb := coalesce(p_payload,'{}'::jsonb); result jsonb;
 point_id uuid; existing farm_private.plots%rowtype; saved farm_private.plots%rowtype; plot_id text; plot_name text; plot_status text; g jsonb; area numeric; crop jsonb; actor_label text; target_id uuid; target farm_private.memberships%rowtype; next_state text; requested_role text; reason_text text; scoped_points uuid[]; new_version bigint; is_owner boolean; dashboard_role text;
begin
 if p_actor is null or p_issuer is null or length(p_issuer) not between 1 and 512 or p_global_locked is null or p_correlation is null or jsonb_typeof(payload) <> 'object' then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 select * into member from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=p_actor;
 select binding_kind into owner_kind from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=p_actor;
 is_owner := owner_kind is not null and member.state='approved';
 -- The independent local issuer is never allowed to dispatch after cutover.
 if p_issuer='https://vjzpljgenxmurntkymho.supabase.co/auth/v1' and not public.tcms3_owner_independent_enabled() then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 if p_global_locked and not coalesce(is_owner and owner_kind='system_owner',false) then return jsonb_build_object('error','GLOBAL_LOCKED'); end if;
 if p_operation='access.request' and member.state is null then
   insert into farm_private.memberships(identity_issuer,portal_user_id) values(p_issuer,p_actor) on conflict do nothing;
   select * into member from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=p_actor;
 end if;
 if p_operation in ('access.status','access.request') then
  if coalesce(is_owner,false) then permissions:='["farm.points.read","farm.plots.read","farm.plots.create","farm.plots.update","farm.access.review","farm.access.decide"]'::jsonb;
  elsif member.state='approved' then select coalesce(jsonb_agg(distinct capability),'[]'::jsonb) into permissions from farm_private.membership_grants where identity_issuer=p_issuer and portal_user_id=p_actor;
  else permissions:='[]'::jsonb; end if;
  return jsonb_build_object('module','TCMS3','state',coalesce(member.state,'none'),'allowed',coalesce(member.state='approved',false),'version',coalesce(member.version,0),'checkedAt',statement_timestamp(),'permissions',permissions,'ownerKind',case when coalesce(is_owner,false) then owner_kind else null end);
 end if;
 if member.state is distinct from 'approved' then return jsonb_build_object('error',case when member.state='pending' then 'ACCESS_PENDING' else 'ACCESS_DENIED' end); end if;
 if not coalesce(is_owner,false) then
  select role_name into dashboard_role from farm_private.dashboard_role_assignments where identity_issuer=p_issuer and portal_user_id=p_actor;
  if dashboard_role in ('farm_coordinator','production_point_supervisor') and p_operation not in ('dashboard.snapshot','points.read','plots.read') then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  if dashboard_role='system_auditor' and p_operation<>'dashboard.snapshot' then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  if dashboard_role in ('facilities_supervisor','maintenance_technician','hr_facility_lead') and p_operation not in ('dashboard.snapshot','dashboard.record.submit','dashboard.record.review') then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  if dashboard_role='maintenance_technician' and p_operation in ('dashboard.record.submit','dashboard.record.review') and (p_operation<>'dashboard.record.submit' or payload->>'collection' is distinct from 'opsEntries') then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  if dashboard_role='facilities_supervisor' and p_operation in ('dashboard.record.submit','dashboard.record.review') and not coalesce((payload->>'collection' in ('opsHygieneChecklists','opsMaintenanceTickets') and p_operation='dashboard.record.submit') or (payload->>'collection' in ('opsEntries','opsMaintenanceTickets') and p_operation='dashboard.record.review'),false) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  if dashboard_role='hr_facility_lead' and p_operation in ('dashboard.record.submit','dashboard.record.review') and not coalesce(payload->>'collection'='opsFirstAidLogs' and p_operation='dashboard.record.submit',false) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 end if;
 if p_operation in ('dashboard.record.submit','dashboard.record.review') then
  return farm_private.dashboard_record_write(p_issuer,p_actor,p_operation,payload,p_correlation);
 elsif p_operation='dashboard.snapshot' then
  return farm_private.dashboard_snapshot(p_issuer,p_actor,payload->>'role');
 elsif p_operation='points.read' then
  if not coalesce(is_owner,false) and not exists(select 1 from farm_private.membership_grants gr where gr.identity_issuer=p_issuer and gr.portal_user_id=p_actor and gr.capability='farm.points.read') then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',pp.id,'code',pp.code,'name',pp.name,'farmId',pp.farm_id) order by pp.code) from farm_private.production_points pp join farm_private.farms f on f.id=pp.farm_id where pp.active and f.active and farm_private.has_capability(p_issuer,p_actor,'farm.points.read',pp.id)),'[]'::jsonb);
 elsif p_operation='plots.read' then
  if not coalesce(is_owner,false) and not exists(select 1 from farm_private.membership_grants gr where gr.identity_issuer=p_issuer and gr.portal_user_id=p_actor and gr.capability='farm.plots.read') then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  return jsonb_build_object('plots',coalesce((select jsonb_agg(q.item order by q.created_at,q.id) from (select farm_private.plot_json(p) item,p.created_at,p.id from farm_private.plots p join farm_private.production_points pp on pp.id=p.production_point_id join farm_private.farms f on f.id=pp.farm_id where pp.active and f.active and farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',p.production_point_id) order by p.created_at,p.id limit 1000) q),'[]'::jsonb));
 elsif p_operation in ('plots.create','plots.update') then
  plot_id:=btrim(payload->>'id');
  if plot_id is null or length(plot_id) not between 1 and 128 then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  actor_label:=p_issuer || ':' || p_actor::text;
  select * into existing from farm_private.plots where id=plot_id for update;
  if p_operation='plots.create' then
   point_id:=(payload->>'productionPointId')::uuid;
   if point_id is null then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
   if not farm_private.has_capability(p_issuer,p_actor,'farm.plots.create',point_id) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
   if not exists(select 1 from farm_private.production_points pp join farm_private.farms f on f.id=pp.farm_id where pp.id=point_id and pp.active and f.active) then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
   if existing.id is not null then
    if existing.production_point_id<>point_id or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',point_id) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
    return jsonb_build_object('plot',farm_private.plot_json(existing),'deduplicated',true);
   end if;
   plot_name:=btrim(payload->>'name'); plot_status:=coalesce(payload->>'status','on-track'); g:=farm_private.normalize_polygon(payload->'geometry');
  else
   if existing.id is null then return jsonb_build_object('error','NOT_FOUND'); end if;
   point_id:=existing.production_point_id;
   if not farm_private.has_capability(p_issuer,p_actor,'farm.plots.update',point_id) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
   if not exists(select 1 from farm_private.production_points pp join farm_private.farms f on f.id=pp.farm_id where pp.id=point_id and pp.active and f.active) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
   if payload ? 'productionPointId' and (payload->>'productionPointId')::uuid is distinct from point_id then return jsonb_build_object('error','ACCESS_DENIED'); end if;
   if payload->>'expectedVersion' is null or (payload->>'expectedVersion')::bigint<>existing.version then return jsonb_build_object('error','CONFLICT'); end if;
   plot_name:=case when payload ? 'name' then btrim(payload->>'name') else existing.name end;
   plot_status:=case when payload ? 'status' then payload->>'status' else existing.status end;
   g:=case when payload ? 'geometry' then farm_private.normalize_polygon(payload->'geometry') else existing.geometry end;
  end if;
  if plot_name is null or length(plot_name) not between 1 and 200 or plot_status is null or plot_status not in ('on-track','attention-needed','fallow','harvest','active') then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  area:=farm_private.plot_area_ha(g);
  if area is null or area<=0 then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  if payload ? 'crop' and jsonb_typeof(payload->'crop') is distinct from 'null' then
   crop:=payload->'crop';
   if jsonb_typeof(crop) <> 'object' or length(btrim(coalesce(crop->>'cropType',''))) not between 1 and 150 or length(coalesce(crop->>'variety',''))>200 or length(coalesce(crop->>'stage',''))>100 then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  end if;
  if p_operation='plots.create' then
   insert into farm_private.plots(id,production_point_id,name,geometry,area_hectares,status,created_by,updated_by) values(plot_id,point_id,plot_name,g,area,plot_status,actor_label,actor_label) returning * into saved;
  else
   update farm_private.plots set name=plot_name,geometry=g,area_hectares=area,status=plot_status,updated_by=actor_label,updated_at=now(),version=version+1 where id=plot_id returning * into saved;
  end if;
  if crop is not null then
   insert into farm_private.crop_records(id,plot_id,crop_type,variety,planting_date,stage,updated_by) values('CR-'||plot_id,plot_id,btrim(crop->>'cropType'),nullif(btrim(crop->>'variety'),''),nullif(crop->>'plantingDate','')::date,nullif(btrim(crop->>'stage'),''),actor_label)
   on conflict on constraint crop_records_plot_id_key do update set crop_type=excluded.crop_type,variety=excluded.variety,planting_date=excluded.planting_date,stage=excluded.stage,updated_by=excluded.updated_by,updated_at=now();
  end if;
  insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,plot_id,'success',p_correlation);
  return jsonb_build_object('plot',farm_private.plot_json(saved));
 elsif p_operation='access.review' then
  if not farm_private.has_capability(p_issuer,p_actor,'farm.access.review',null) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  return coalesce((select jsonb_agg(row_data) from (select portal_user_id user_id,state,version from farm_private.memberships where identity_issuer=p_issuer and state='pending' order by updated_at limit 100) row_data),'[]'::jsonb);
 elsif p_operation='access.decide' then
  if not farm_private.has_capability(p_issuer,p_actor,'farm.access.decide',null) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  target_id:=(payload->>'userId')::uuid; next_state:=payload->>'state'; requested_role:=payload->>'role'; reason_text:=btrim(payload->>'reason');
  if target_id is null or target_id=p_actor or next_state is null or next_state not in ('approved','rejected','suspended','revoked') or reason_text is null or length(reason_text) not between 1 and 500 or payload->>'version' is null then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  select * into target from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=target_id for update;
  if target.portal_user_id is null or exists(select 1 from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=target_id) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  if not coalesce(is_owner,false) and exists(select 1 from farm_private.membership_grants where identity_issuer=p_issuer and portal_user_id=target_id and capability in ('farm.access.review','farm.access.decide')) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  -- A scoped administrator cannot revoke or replace grants outside their own scope.
  if not coalesce(is_owner,false) and exists(
    select 1 from farm_private.membership_grants gr where gr.identity_issuer=p_issuer and gr.portal_user_id=target_id
    and not farm_private.has_capability(p_issuer,p_actor,gr.capability,gr.production_point_id)
  ) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  if target.version<>(payload->>'version')::bigint then return jsonb_build_object('error','CONFLICT'); end if;
  if next_state='approved' then
   if requested_role not in ('reader','farm_technician','production_manager','administrator') or requested_role is null then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
   if requested_role='administrator' and not coalesce(is_owner,false) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
   if jsonb_typeof(payload->'productionPointIds') is distinct from 'array' or jsonb_array_length(payload->'productionPointIds') not between 1 and 100 then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
   select array_agg(distinct value::uuid) into scoped_points from jsonb_array_elements_text(payload->'productionPointIds');
   if exists(select 1 from unnest(scoped_points) t(id) where not exists(select 1 from farm_private.production_points pp join farm_private.farms f on f.id=pp.farm_id where pp.id=t.id and pp.active and f.active) or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',t.id) or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',t.id) or (requested_role in ('farm_technician','production_manager','administrator') and (not farm_private.has_capability(p_issuer,p_actor,'farm.plots.create',t.id) or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.update',t.id)))) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  end if;
  delete from farm_private.membership_grants where identity_issuer=p_issuer and portal_user_id=target_id;
  if next_state='approved' then
   insert into farm_private.membership_grants(identity_issuer,portal_user_id,capability,production_point_id) select p_issuer,target_id,cap,pt from unnest(scoped_points) pt cross join unnest(case when requested_role='reader' then array['farm.points.read','farm.plots.read'] else array['farm.points.read','farm.plots.read','farm.plots.create','farm.plots.update'] end) cap;
   if requested_role='administrator' then insert into farm_private.membership_grants(identity_issuer,portal_user_id,capability) values(p_issuer,target_id,'farm.access.review'),(p_issuer,target_id,'farm.access.decide'); end if;
  end if;
  update farm_private.memberships set state=next_state,version=version+1,updated_at=now() where identity_issuer=p_issuer and portal_user_id=target_id returning version into new_version;
  insert into farm_private.access_audit(actor_issuer,actor_portal_user_id,action,target_portal_user_id,result,reason,correlation_id) values(p_issuer,p_actor,p_operation,target_id,next_state,reason_text,p_correlation);
  return jsonb_build_object('state',next_state,'version',new_version);
 end if;
 return jsonb_build_object('error','VALIDATION_ERROR');
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
when unique_violation then return jsonb_build_object('error','CONFLICT');
end $function$;
revoke all on function public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid) to service_role;
