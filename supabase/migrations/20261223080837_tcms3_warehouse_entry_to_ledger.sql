-- Warehouse reports select a real inventory record; only independent review posts movement.
create function farm_private.dashboard_warehouse_entry_write(p_issuer text,p_actor uuid,p_operation text,p_payload jsonb,p_correlation uuid)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 rid text:=p_payload->>'id'; form_name text; actor_role text; owner_kind text; independent_owner boolean;
 req jsonb; body jsonb; detail jsonb; inventory_id text; event_date text; movement text; qty numeric; current_qty numeric;
 stock farm_private.dashboard_records%rowtype; prior farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype;
 review_decision text; expected bigint; posting jsonb; extras jsonb:='{}'::jsonb;
begin
 if rid is null or rid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
 if not exists(select 1 from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=p_actor and state='approved') then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select role_name into actor_role from farm_private.dashboard_role_assignments where identity_issuer=p_issuer and portal_user_id=p_actor;
 select binding_kind into owner_kind from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=p_actor;
 independent_owner:=coalesce(owner_kind='module_owner' and p_issuer='https://vjzpljgenxmurntkymho.supabase.co/auth/v1' and public.tcms3_owner_independent_enabled(),false);
 if p_operation='dashboard.record.submit' then
   if not independent_owner and actor_role is distinct from 'warehouse_assistant' then return jsonb_build_object('error','ACCESS_DENIED');end if;
   form_name:=p_payload->>'formId';req:=p_payload->'data';
   if form_name is null or form_name not in ('stock_movement','daily_count') or jsonb_typeof(req) is distinct from 'object' or (select count(*) from jsonb_object_keys(req))<>(case when form_name='stock_movement' then 4 else 3 end) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   inventory_id:=req->>'inventoryId';event_date:=req->>'date';
   if jsonb_typeof(req->'inventoryId') is distinct from 'string' or inventory_id !~ '^[A-Za-z0-9_-]{1,128}$' or jsonb_typeof(req->'date') is distinct from 'string' or event_date !~ '^\d{4}-\d{2}-\d{2}$' or to_char(event_date::date,'YYYY-MM-DD')<>event_date then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   if form_name='stock_movement' then
     movement:=req->>'type';
     if movement is null or movement not in ('v.entrada','v.saida') or jsonb_typeof(req->'quantity') is distinct from 'number' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     qty:=(req->>'quantity')::numeric;
     if qty<=0 or qty>1000000000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   else
     if jsonb_typeof(req->'countedQty') is distinct from 'number' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     qty:=(req->>'countedQty')::numeric;if qty<0 or qty>1000000000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   end if;
   select * into stock from farm_private.dashboard_records where collection='opsInventory' and record_id=inventory_id and unit_code='operations' and import_state='verified' for update;
   if stock.record_id is null or (stock.production_point_id is not null and owner_kind is null and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',stock.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if jsonb_typeof(stock.data->'quantity') is distinct from 'number' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   current_qty:=(stock.data->>'quantity')::numeric;if current_qty<0 or current_qty>1000000000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select * into prior from farm_private.dashboard_records where collection='opsEntries' and record_id=rid;
   if prior.record_id is not null then
     if prior.subject_issuer is distinct from p_issuer or prior.subject_id is distinct from p_actor or prior.unit_code is distinct from 'operations' or prior.import_state<>'verified' or prior.data->>'formId' is distinct from form_name or prior.data->'request' is distinct from req then return jsonb_build_object('error','CONFLICT');end if;
     return jsonb_build_object('record',prior.data||jsonb_build_object('id',rid,'version',prior.version),'deduplicated',true);
   end if;
   detail:=req||jsonb_build_object('item',stock.data->>'item','unit',stock.data->>'unit');
   if form_name='daily_count' then detail:=detail||jsonb_build_object('expectedQty',current_qty,'variance',qty-current_qty,'stockSnapshotAt',statement_timestamp(),'inventoryVersion',stock.version);end if;
   body:=jsonb_build_object('formId',form_name,'unit','operations','submittedBy',p_actor::text,'submittedByName',p_actor::text,'data',detail,'request',req,'submittedAt',statement_timestamp(),'syncStatus','synced','reviewStatus','pending_review');
   insert into farm_private.dashboard_records(collection,record_id,production_point_id,unit_code,subject_issuer,subject_id,data,source_ref,import_state)
   values('opsEntries',rid,stock.production_point_id,'operations',p_issuer,p_actor,body,'tcms3-warehouse-entry','verified') on conflict(collection,record_id) do nothing returning * into saved;
   if saved.record_id is null then
     select * into prior from farm_private.dashboard_records where collection='opsEntries' and record_id=rid;
     if prior.subject_issuer is distinct from p_issuer or prior.subject_id is distinct from p_actor or prior.unit_code is distinct from 'operations' or prior.import_state<>'verified' or prior.data->>'formId' is distinct from form_name or prior.data->'request' is distinct from req then return jsonb_build_object('error','CONFLICT');end if;
     return jsonb_build_object('record',prior.data||jsonb_build_object('id',rid,'version',prior.version),'deduplicated',true);
   end if;
 elsif p_operation='dashboard.record.review' then
   if owner_kind is null and not coalesce(actor_role in ('admin_manager','operations_support_lead'),false) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   review_decision:=p_payload->>'decision';expected:=(p_payload->>'expectedVersion')::bigint;
   if review_decision is null or review_decision not in ('approved','flagged') or expected is null then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select * into prior from farm_private.dashboard_records where collection='opsEntries' and record_id=rid and import_state='verified' and unit_code='operations' for update;
   if prior.record_id is null or (prior.subject_issuer=p_issuer and prior.subject_id=p_actor) or (prior.production_point_id is not null and owner_kind is null and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',prior.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if prior.version<>expected or prior.data->>'reviewStatus' is distinct from 'pending_review' then return jsonb_build_object('error','CONFLICT');end if;
   form_name:=prior.data->>'formId';req:=prior.data->'request';detail:=prior.data->'data';
   if form_name is null or form_name not in ('stock_movement','daily_count') or jsonb_typeof(req) is distinct from 'object' or req->>'inventoryId' is null then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   body:=prior.data||jsonb_build_object('reviewStatus',review_decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp(),'syncStatus','synced');
   if form_name='stock_movement' and review_decision='approved' then
     -- Copy one pending ledger request from its actual author, then invoke the existing independent ledger approval.
     -- The mirror and posting are one transaction. A conflict rolls back the mirror and leaves the worker report pending.
     begin
       insert into farm_private.dashboard_records(collection,record_id,production_point_id,unit_code,subject_issuer,subject_id,data,source_ref,import_state)
       values('opsWarehouseLedger',rid,prior.production_point_id,'operations',prior.subject_issuer,prior.subject_id,
         req||jsonb_build_object('item',detail->>'item','unit',detail->>'unit','request',req,'sourceEntryId',rid,'createdBy',prior.subject_id::text,'updatedAt',statement_timestamp(),'syncStatus','synced','status','v.pendente','balance',null),
         'tcms3-warehouse-entry','verified');
       posting:=farm_private.dashboard_inventory_write(p_issuer,p_actor,'dashboard.record.review',jsonb_build_object('collection','opsWarehouseLedger','id',rid,'decision','v.aprovado','expectedVersion',1),p_correlation);
       if posting ? 'error' then raise sqlstate 'P0098' using message='rollback unposted mirror';end if;
       if posting->'record'->>'status' is distinct from 'v.aprovado' or posting->'inventoryRecord'->>'id' is distinct from req->>'inventoryId' then raise exception 'invalid inventory posting response';end if;
     exception when sqlstate 'P0098' then return posting;when unique_violation then return jsonb_build_object('error','CONFLICT');
     end;
     body:=body||jsonb_build_object('postedLedgerId',rid,'postedAt',posting->'record'->'postedAt','balance',posting->'record'->'balance','inventoryVersion',posting->'record'->'inventoryVersion');
     extras:=jsonb_build_object('ledgerRecord',posting->'record','inventoryRecord',posting->'inventoryRecord');
   end if;
   update farm_private.dashboard_records set data=body,version=version+1,updated_at=statement_timestamp() where collection='opsEntries' and record_id=rid returning * into saved;
 else return jsonb_build_object('error','VALIDATION_ERROR');
 end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',rid,'version',saved.version))||extras;
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $fn$;
revoke all on function farm_private.dashboard_warehouse_entry_write(text,uuid,text,jsonb,uuid) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION farm_private.dashboard_record_write(p_issuer text, p_actor uuid, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare role_name text; owner_kind text; collection_name text; rid text; point_id uuid; field_id text; unit_name text; form_id text; report_type text; notes text; qty numeric; data_body jsonb; form_definition jsonb; schema_fields jsonb; k text; spec jsonb; val jsonb; stored farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype; decision text; expected bigint; f farm_private.dashboard_records%rowtype; independent_owner boolean; field_label text;
begin
 if not exists(select 1 from farm_private.memberships m where m.identity_issuer=p_issuer and m.portal_user_id=p_actor and m.state='approved') then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select d.role_name into role_name from farm_private.dashboard_role_assignments d where d.identity_issuer=p_issuer and d.portal_user_id=p_actor;
 select b.binding_kind into owner_kind from farm_private.protected_owner_bindings b where b.identity_issuer=p_issuer and b.portal_user_id=p_actor;
 independent_owner:=coalesce(owner_kind='module_owner' and p_issuer='https://vjzpljgenxmurntkymho.supabase.co/auth/v1' and public.tcms3_owner_independent_enabled(),false);
 collection_name:=p_payload->>'collection';rid:=p_payload->>'id';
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
 collections:=case effective_role when 'top_management' then array['fields','yieldData']
when 'farm_technician' then array['fields','fieldReports','weatherReadings','fireHotspots','climateAlerts']
when 'production_manager' then array['fields','cropCycles','fieldReports','yieldData','scorecards','climateAlerts','fireHotspots']
when 'administrator' then array['employees','fields','auditLogs','climateAlertThresholds','aiAuditLogs']
when 'admin_manager' then array['opsBudgetLines','opsPayments','opsCostEntries','opsProcurementRequests','opsStockReconciliations','opsCashReconciliations','opsFinancialReports','opsDocuments','opsInventory','opsFieldRequisitions','opsPostharvestBatches','opsTransportLogs','opsWarehouseLedger','opsBoreholeReadings','opsWasteLogs','opsHarvestTasks','opsMealLogs','opsKitchenStock','opsWellbeingNotes','opsHygieneChecklists','opsFirstAidLogs','opsMaintenanceTickets','opsEntries','climateAlertThresholds','climateAlerts']
when 'finance_compliance_lead' then array['opsBudgetLines','opsPayments','opsCostEntries','opsProcurementRequests','opsStockReconciliations','opsCashReconciliations','opsFinancialReports','opsDocuments','inventoryStockOptions']
when 'operations_support_lead' then array['opsInventory','opsFieldRequisitions','opsPostharvestBatches','opsTransportLogs','opsWarehouseLedger','opsBoreholeReadings','opsWasteLogs','opsHarvestTasks','opsEntries','climateAlerts']
when 'warehouse_assistant' then array['opsEntries','inventoryStockOptions']
when 'hr_facility_lead' then array['opsMealLogs','opsKitchenStock','opsWellbeingNotes','opsHygieneChecklists','opsFirstAidLogs','opsMaintenanceTickets','opsEntries'] else array['opsEntries'] end;
 with source as (
 select r.collection,r.record_id,r.data,r.version,r.production_point_id,r.subject_id,r.subject_issuer,r.unit_code,r.updated_at,r.import_state from farm_private.dashboard_records r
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
