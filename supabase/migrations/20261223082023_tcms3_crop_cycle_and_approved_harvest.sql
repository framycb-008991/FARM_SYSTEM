-- Production planning and dated crop history: immutable requests and independent review.
create function farm_private.dashboard_crop_cycle_write(p_issuer text,p_actor uuid,p_operation text,p_payload jsonb,p_correlation uuid)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare rid text:=p_payload->>'id'; actor_role text; owner_kind text; req jsonb; field_id text; crop text; variety text; kind text; planted text; expected_harvest text; completed text; target numeric; expected_version bigint; decision text;
 point_id uuid; field_label text; prior farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype; body jsonb;
begin
 if rid is null or rid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
 if not exists(select 1 from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=p_actor and state='approved') then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select role_name into actor_role from farm_private.dashboard_role_assignments where identity_issuer=p_issuer and portal_user_id=p_actor;
 select binding_kind into owner_kind from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=p_actor;
 if owner_kind is null and actor_role is distinct from 'production_manager' then return jsonb_build_object('error','ACCESS_DENIED');end if;
 if p_operation='dashboard.record.submit' then
   req:=p_payload->'data';
   if jsonb_typeof(req) is distinct from 'object' or not(req ?& array['fieldId','cropType','variety','kind','plantingDate','expectedHarvestDate','completedDate','targetKg']) or (select count(*) from jsonb_object_keys(req))<>8 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   field_id:=req->>'fieldId';crop:=btrim(req->>'cropType');variety:=btrim(req->>'variety');kind:=req->>'kind';planted:=req->>'plantingDate';expected_harvest:=nullif(req->>'expectedHarvestDate','');completed:=nullif(req->>'completedDate','');
   if jsonb_typeof(req->'fieldId') is distinct from 'string' or field_id !~ '^[A-Za-z0-9_-]{1,128}$' or jsonb_typeof(req->'cropType') is distinct from 'string' or length(crop) not between 1 and 150 or jsonb_typeof(req->'variety') is distinct from 'string' or length(variety)>200 or kind is null or kind not in ('plan','history') or planted is null or planted !~ '^\d{4}-\d{2}-\d{2}$' or to_char(planted::date,'YYYY-MM-DD')<>planted then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   if expected_harvest is not null and (expected_harvest !~ '^\d{4}-\d{2}-\d{2}$' or to_char(expected_harvest::date,'YYYY-MM-DD')<>expected_harvest or expected_harvest<planted) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   if kind='plan' and (expected_harvest is null or completed is not null) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   if kind='history' and (completed is null or completed !~ '^\d{4}-\d{2}-\d{2}$' or to_char(completed::date,'YYYY-MM-DD')<>completed or completed<planted or completed::date>(statement_timestamp() at time zone 'Africa/Maputo')::date) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   if jsonb_typeof(req->'targetKg')='number' then target:=(req->>'targetKg')::numeric;if target<=0 or target>1000000000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   elsif jsonb_typeof(req->'targetKg') is distinct from 'null' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select p.production_point_id,p.name into point_id,field_label from farm_private.plots p join farm_private.production_points pt on pt.id=p.production_point_id join farm_private.farms f on f.id=pt.farm_id where p.id=field_id and pt.active and f.active;
   if point_id is null or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',point_id) or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',point_id) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   select * into prior from farm_private.dashboard_records where collection='cropCycles' and record_id=rid;
   if prior.record_id is not null then
     if prior.source_ref<>'tcms3-crop-cycle' or prior.subject_issuer is distinct from p_issuer or prior.subject_id is distinct from p_actor or prior.data->'request' is distinct from req then return jsonb_build_object('error','CONFLICT');end if;
     return jsonb_build_object('record',prior.data||jsonb_build_object('id',rid,'version',prior.version),'deduplicated',true);
   end if;
   body:=jsonb_build_object('sourceKind','recorded_cycle','kind',kind,'fieldId',field_id,'fieldNameKey',field_label,'cropKey',crop,'variety',variety,'plantingDate',planted,'expectedHarvestDate',expected_harvest,'completedDate',completed,'targetKg',target,'request',req,'submittedBy',p_actor::text,'submittedAt',statement_timestamp(),'syncStatus','synced','reviewStatus','pending_review');
   insert into farm_private.dashboard_records(collection,record_id,production_point_id,subject_issuer,subject_id,data,source_ref,import_state)
   values('cropCycles',rid,point_id,p_issuer,p_actor,body,'tcms3-crop-cycle','verified') on conflict(collection,record_id) do nothing returning * into saved;
   if saved.record_id is null then
     select * into prior from farm_private.dashboard_records where collection='cropCycles' and record_id=rid;
     if prior.source_ref<>'tcms3-crop-cycle' or prior.subject_issuer is distinct from p_issuer or prior.subject_id is distinct from p_actor or prior.data->'request' is distinct from req then return jsonb_build_object('error','CONFLICT');end if;
     return jsonb_build_object('record',prior.data||jsonb_build_object('id',rid,'version',prior.version),'deduplicated',true);
   end if;
 elsif p_operation='dashboard.record.review' then
   decision:=p_payload->>'decision';expected_version:=(p_payload->>'expectedVersion')::bigint;
   if decision is null or decision not in ('approved','flagged') or expected_version is null then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select * into prior from farm_private.dashboard_records where collection='cropCycles' and record_id=rid and source_ref='tcms3-crop-cycle' and import_state='verified' for update;
   if prior.record_id is null or (prior.subject_issuer=p_issuer and prior.subject_id=p_actor) or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',prior.production_point_id) or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',prior.production_point_id) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if prior.version<>expected_version or prior.data->>'reviewStatus' is distinct from 'pending_review' then return jsonb_build_object('error','CONFLICT');end if;
   update farm_private.dashboard_records set data=prior.data||jsonb_build_object('reviewStatus',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp()),version=version+1,updated_at=statement_timestamp() where collection='cropCycles' and record_id=rid returning * into saved;
 else return jsonb_build_object('error','VALIDATION_ERROR');end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',rid,'version',saved.version));
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $fn$;
revoke all on function farm_private.dashboard_crop_cycle_write(text,uuid,text,jsonb,uuid) from public,anon,authenticated,service_role;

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
 if collection_name='cropCycles' then return farm_private.dashboard_crop_cycle_write(p_issuer,p_actor,p_operation,p_payload,p_correlation);end if;
 if collection_name='opsEntries' and p_operation='dashboard.record.submit' and p_payload->>'formId' in ('stock_movement','daily_count') then return farm_private.dashboard_warehouse_entry_write(p_issuer,p_actor,p_operation,p_payload,p_correlation);end if;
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
       select * into cycle from farm_private.dashboard_records where collection='cropCycles' and record_id=cycle_id and source_ref='tcms3-crop-cycle' and import_state='verified' and data->>'reviewStatus'='approved' and data->>'fieldId'=field_id and production_point_id=point_id;
       if cycle.record_id is null or harvest_date is null or (cycle.data->>'kind'='history' and (harvest_date<cycle.data->>'plantingDate' or harvest_date>cycle.data->>'completedDate')) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
       report_crop:=cycle.data->>'cropKey';report_variety:=cycle.data->>'variety';crop_source:='approved_cycle';
     elsif harvest_date is not null then
       select * into current_crop from farm_private.crop_records where plot_id=field_id;
       if current_crop.id is not null and (current_crop.planting_date is null or harvest_date::date>=current_crop.planting_date) then report_crop:=current_crop.crop_type;report_variety:=current_crop.variety;crop_source:='mapped_current_crop';end if;
     end if;
   elsif p_payload ? 'harvestDate' or p_payload ? 'cycleId' then return jsonb_build_object('error','VALIDATION_ERROR');
   end if;
   data_body:=jsonb_build_object('fieldId',field_id,'fieldNameKey',field_label,'technicianId',p_actor::text,'technicianName',p_actor::text,'reportType',report_type,'data',jsonb_build_object('qtyKg',qty,'notes',notes,'notesKey',''),'photoUrl',null);
  else
   form_id:=p_payload->>'formId';data_body:=p_payload->'data';
   form_definition:='{"trip_log":{"role":"driver","unit":"operations","fields":{"destination":"text","purpose":"text","km":"number","fuelL":"number"}},"breakdown_report":{"role":"driver","unit":"operations","fields":{"vehicle":"text","description":"text","severity":["v.baixa","v.media","v.alta"]}},"stock_movement":{"role":"warehouse_assistant","unit":"operations","fields":{"item":"text","type":["v.entrada","v.saida"],"quantity":"number"}},"daily_count":{"role":"warehouse_assistant","unit":"operations","fields":{"item":"text","countedQty":"number","expectedQty":"number"}},"damage_report":{"role":"warehouse_assistant","unit":"operations","fields":{"item":"text","description":"text"}},"meal_served":{"role":"cook","unit":"hr_services","fields":{"meal":["v.pequeno_almoco","v.almoco","v.jantar"],"servings":"number"}},"food_stock":{"role":"cook","unit":"hr_services","fields":{"item":"text","quantity":"number","expiry":"text"}},"restock_request":{"role":"cook","unit":"hr_services","fields":{"item":"text","quantity":"number","urgency":["v.baixa","v.media","v.alta"]}},"cleaning_checklist":{"role":"cleaning_assistant","unit":"hr_services","fields":{"area":"text","completedPct":"number"}},"facility_anomaly":{"role":"cleaning_assistant","unit":"hr_services","fields":{"location":"text","description":"text","severity":["v.baixa","v.media","v.alta"]}},"basic_maintenance":{"role":"cleaning_assistant","unit":"hr_services","fields":{"location":"text","task":"text","status":["v.em_curso","v.concluido"]}}}'::jsonb->form_id;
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
   data_body:=jsonb_build_object('formId',form_id,'unit',unit_name,'submittedBy',p_actor::text,'submittedByName',p_actor::text,'data',data_body);
  end if;
  -- Generated timestamps, ownership, review state and scope never come from browser.
  data_body:=data_body||jsonb_build_object('submittedAt',statement_timestamp(),'syncStatus','synced','reviewStatus','pending_review');
  insert into farm_private.dashboard_records(collection,record_id,production_point_id,unit_code,subject_issuer,subject_id,data,source_ref,import_state) values(collection_name,rid,point_id,unit_name,p_issuer,p_actor,data_body,'tcms3-online','verified') on conflict(collection,record_id) do nothing returning * into saved;
  if saved.record_id is null then
   select * into stored from farm_private.dashboard_records r where r.collection=collection_name and r.record_id=rid;
   if stored.subject_issuer is distinct from p_issuer or stored.subject_id is distinct from p_actor then return jsonb_build_object('error','CONFLICT');end if;
   if stored.production_point_id is distinct from point_id or stored.unit_code is distinct from unit_name or (stored.data-'submittedAt'-'reviewStatus'-'reviewedBy'-'reviewedAt') is distinct from (data_body-'submittedAt'-'reviewStatus') then return jsonb_build_object('error','CONFLICT');end if;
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
  if collection_name='opsEntries' and owner_kind is null and not coalesce(role_name='admin_manager' or (role_name='operations_support_lead' and stored.unit_code='operations') or (role_name='hr_facility_lead' and stored.unit_code='hr_services'),false) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if stored.version<>expected or stored.data->>'reviewStatus' is distinct from 'pending_review' then return jsonb_build_object('error','CONFLICT');end if;
  update farm_private.dashboard_records r set data=stored.data||jsonb_build_object('reviewStatus',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp()),version=stored.version+1,updated_at=statement_timestamp() where r.collection=collection_name and r.record_id=rid returning * into saved;
 end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',saved.record_id,'version',saved.version));
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $function$;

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
 from (select r.production_point_id,r.data->>'fieldId' field_id,r.data->>'fieldNameKey' field_label,r.data->>'cropKey' crop,r.data->>'cycleId' cycle_id,case when r.data->>'harvestDate' ~ '^\d{4}-\d{2}-\d{2}$' then left(r.data->>'harvestDate',7) else 'undated' end period,(r.data->'data'->>'qtyKg')::numeric quantity,r.updated_at
 from farm_private.dashboard_records r where r.collection='fieldReports' and r.import_state='verified' and r.data->>'reportType'='harvest' and r.data->>'reviewStatus'='approved' and jsonb_typeof(r.data->'data'->'qtyKg')='number' and (r.data->'data'->>'qtyKg')::numeric>0 and effective_role in ('top_management','production_manager') and (is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',r.production_point_id))) q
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
 and (r.collection='inventoryStockOptions' or effective_role not in ('driver','warehouse_assistant','cook','cleaning_assistant') or (r.subject_issuer=p_issuer and r.subject_id=p_actor))
 and (effective_role<>'farm_technician' or is_owner or (
 (r.collection in ('fieldReports','fields') and r.subject_issuer=p_issuer and r.subject_id=p_actor)
 or (r.collection in ('weatherReadings','fireHotspots','climateAlerts') and exists(
 select 1 from farm_private.dashboard_records f where f.collection='fields' and f.record_id=r.data->>'fieldId' and f.import_state='verified' and f.production_point_id=r.production_point_id and f.subject_issuer=p_issuer and f.subject_id=p_actor))))
 and (r.collection<>'opsEntries' or effective_role not in ('operations_support_lead','hr_facility_lead') or r.unit_code=case when effective_role='operations_support_lead' then 'operations' else 'hr_services' end)
 ), per_collection as (
 select collection,jsonb_agg(item order by rownum) filter(where rownum<=250) items,max(rownum) count_rows from scoped group by collection
 )
 select coalesce(jsonb_object_agg(collection,items),'{}'::jsonb),coalesce(max(count_rows),0) into rows,total_rows from per_collection;
 return jsonb_build_object('module','TCMS3','role',effective_role,'roles',to_jsonb(available_roles),'userId',p_actor,'ownerKind',protected_kind,'records',rows,'authorizedCollections',to_jsonb(collections),'truncated',total_rows>250);
end $function$;
