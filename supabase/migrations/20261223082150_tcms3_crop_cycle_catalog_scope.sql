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
 available_roles:=case when is_owner then array['top_management','farm_technician','production_manager','administrator','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','driver','warehouse_assistant','cook','cleaning_assistant'] when assigned_role is not null then array[assigned_role] else array[]::text[] end;
 effective_role:=coalesce(nullif(p_requested_role,''),case when is_owner then 'administrator' else assigned_role end);
 if effective_role is null or not(effective_role=any(available_roles)) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 collections:=case effective_role when 'top_management' then array['fields','harvestSummary','cropCycles']
when 'farm_technician' then array['fields','fieldReports','cropCycleOptions','weatherReadings','fireHotspots','climateAlerts']
when 'production_manager' then array['fields','cropCycles','fieldReports','harvestSummary','scorecards','climateAlerts','fireHotspots']
when 'administrator' then array['employees','fields','auditLogs','climateAlertThresholds','aiAuditLogs']
when 'admin_manager' then array['opsBudgetLines','opsPayments','opsCostEntries','opsProcurementRequests','opsStockReconciliations','opsCashReconciliations','opsFinancialReports','opsDocuments','opsInventory','opsFieldRequisitions','opsPostharvestBatches','opsTransportLogs','opsWarehouseLedger','opsBoreholeReadings','opsWasteLogs','opsHarvestTasks','opsMealLogs','opsKitchenStock','opsWellbeingNotes','opsHygieneChecklists','opsFirstAidLogs','opsMaintenanceTickets','opsEntries','climateAlertThresholds','climateAlerts']
when 'finance_compliance_lead' then array['opsBudgetLines','opsPayments','opsCostEntries','opsProcurementRequests','opsStockReconciliations','opsCashReconciliations','opsFinancialReports','opsDocuments','inventoryStockOptions']
when 'operations_support_lead' then array['opsInventory','opsFieldRequisitions','opsPostharvestBatches','opsTransportLogs','opsWarehouseLedger','opsBoreholeReadings','opsWasteLogs','opsHarvestTasks','opsEntries','climateAlerts']
when 'warehouse_assistant' then array['opsEntries','inventoryStockOptions']
when 'hr_facility_lead' then array['opsMealLogs','opsKitchenStock','opsWellbeingNotes','opsHygieneChecklists','opsFirstAidLogs','opsMaintenanceTickets','opsEntries'] else array['opsEntries'] end;
 with source as (
 select r.collection,r.record_id,r.data,r.version,r.production_point_id,r.subject_id,r.subject_issuer,r.unit_code,r.updated_at,r.import_state from farm_private.dashboard_records r
 union all
 select 'cropCycleOptions',r.record_id,jsonb_build_object('fieldId',r.data->>'fieldId','cropKey',r.data->>'cropKey','kind',r.data->>'kind','plantingDate',r.data->>'plantingDate','completedDate',r.data->>'completedDate'),r.version,r.production_point_id,p_actor,p_issuer,null,r.updated_at,r.import_state
 from farm_private.dashboard_records r where r.collection='cropCycles' and r.source_ref='tcms3-crop-cycle' and r.import_state='verified' and r.data->>'reviewStatus'='approved' and effective_role='farm_technician' and
 (is_owner or exists(select 1 from farm_private.dashboard_records a where a.collection='fields' and a.record_id=r.data->>'fieldId' and a.import_state='verified' and a.production_point_id=r.production_point_id and a.subject_issuer=p_issuer and a.subject_id=p_actor))
 union all
 -- Aggregate approved reports only, within point scope, BEFORE dashboard pagination.
 select 'harvestSummary','HS-'||md5(jsonb_build_array(q.production_point_id,q.field_id,q.crop,q.cycle_id,q.period)::text),
 jsonb_build_object('period',q.period,'fieldId',q.field_id,'fieldNameKey',max(q.field_label),'cropKey',q.crop,'cycleId',q.cycle_id,'quantityKg',sum(q.quantity),'reportCount',count(*)),1::bigint,q.production_point_id,null::uuid,null::text,null::text,max(q.updated_at),'verified'
 from (select r.production_point_id,r.data->>'fieldId' field_id,r.data->>'fieldNameKey' field_label,r.data->>'cropKey' crop,r.data->>'cycleId' cycle_id,case when r.data->>'harvestDate' ~ '^\d{4}-\d{2}-\d{2}$' then left(r.data->>'harvestDate',7) else 'undated' end period,case when jsonb_typeof(r.data->'data'->'qtyKg')='number' then (r.data->'data'->>'qtyKg')::numeric end quantity,r.updated_at
 from farm_private.dashboard_records r where r.collection='fieldReports' and r.import_state='verified' and r.data->>'reportType'='harvest' and r.data->>'reviewStatus'='approved' and (case when jsonb_typeof(r.data->'data'->'qtyKg')='number' then (r.data->'data'->>'qtyKg')::numeric end)>0 and effective_role in ('top_management','production_manager') and (is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',r.production_point_id))) q
 group by q.production_point_id,q.field_id,q.crop,q.cycle_id,q.period
 union all
 select 'inventoryStockOptions',r.record_id,jsonb_build_object('item',r.data->>'item','unit',r.data->>'unit','category',r.data->>'category'),r.version,r.production_point_id,r.subject_id,r.subject_issuer,r.unit_code,r.updated_at,r.import_state from farm_private.dashboard_records r where r.collection='opsInventory' and r.unit_code='operations' and r.import_state='verified'
 union all
 select 'fields',p.id,jsonb_build_object('name',p.name,'nameKey',p.name,'locationKey',pt.name,'locationName',pt.name,'areaHa',p.area_hectares,'status',p.status,'cropKey',c.crop_type,'cropType',c.crop_type,'cropVariety',c.variety,'cropStage',c.stage,'plantingDate',c.planting_date,'sourceKind','mapped_plot'),p.version,p.production_point_id,p_actor,p_issuer,null,greatest(p.updated_at,coalesce(c.updated_at,p.updated_at)),'verified'
 from farm_private.plots p join farm_private.production_points pt on pt.id=p.production_point_id join farm_private.farms farm on farm.id=pt.farm_id left join farm_private.crop_records c on c.plot_id=p.id
 where pt.active and farm.active and (
   (is_owner and (p_issuer<>'https://vjzpljgenxmurntkymho.supabase.co/auth/v1' or public.tcms3_owner_independent_enabled()))
   or (effective_role in ('top_management','production_manager','administrator') and farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',p.production_point_id))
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
 ), scoped as (
 select r.collection,r.record_id,r.data || jsonb_build_object('id',r.record_id,'version',r.version,'productionPointId',r.production_point_id)
 || case when r.collection='fieldReports' then jsonb_build_object('technicianId',r.subject_id::text) when r.collection='opsEntries' then jsonb_build_object('submittedBy',r.subject_id::text,'unit',r.unit_code) else '{}'::jsonb end item,
 row_number() over(partition by r.collection order by r.updated_at desc,r.record_id) rownum
 from source r
 where r.collection=any(collections) and r.import_state='verified'
 and (r.production_point_id is null or is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',r.production_point_id))
 and (r.collection<>'cropCycles' or effective_role<>'top_management' or r.data->>'reviewStatus'='approved')
 and (r.collection='inventoryStockOptions' or effective_role not in ('driver','warehouse_assistant','cook','cleaning_assistant') or (r.subject_issuer=p_issuer and r.subject_id=p_actor))
 and (effective_role<>'farm_technician' or is_owner or (
 (r.collection in ('fieldReports','fields','cropCycleOptions') and r.subject_issuer=p_issuer and r.subject_id=p_actor)
 or (r.collection in ('weatherReadings','fireHotspots','climateAlerts') and exists(
 select 1 from farm_private.dashboard_records f where f.collection='fields' and f.record_id=r.data->>'fieldId' and f.import_state='verified' and f.production_point_id=r.production_point_id and f.subject_issuer=p_issuer and f.subject_id=p_actor))))
 and (r.collection<>'opsEntries' or effective_role not in ('operations_support_lead','hr_facility_lead') or r.unit_code=case when effective_role='operations_support_lead' then 'operations' else 'hr_services' end)
 ), per_collection as (
 select collection,jsonb_agg(item order by rownum) filter(where rownum<=250) items,max(rownum) count_rows from scoped group by collection
 )
 select coalesce(jsonb_object_agg(collection,items),'{}'::jsonb),coalesce(max(count_rows),0) into rows,total_rows from per_collection;
 return jsonb_build_object('module','TCMS3','role',effective_role,'roles',to_jsonb(available_roles),'userId',p_actor,'ownerKind',protected_kind,'records',rows,'authorizedCollections',to_jsonb(collections),'truncated',total_rows>250);
end $function$;
