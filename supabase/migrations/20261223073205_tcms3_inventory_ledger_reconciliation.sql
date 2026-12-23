-- Atomic inventory postings; catalog references, separate reviewer, and server-calculated reconciliation.
-- No inventory or movement data are seeded. Existing private dispatcher remains the only API entry.
create function farm_private.dashboard_inventory_write(p_issuer text,p_actor uuid,p_operation text,p_payload jsonb,p_correlation uuid)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 col text:=p_payload->>'collection'; rid text:=p_payload->>'id'; actor_role text; owner_kind text; required_unit text;
 body jsonb; req jsonb; inventory_id text; movement text; decision text; event_date text;
 qty numeric; physical numeric; valuation numeric; balance numeric; next_balance numeric; expected bigint;
 stock farm_private.dashboard_records%rowtype; prior farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype;
 inventory_result jsonb:='{}'::jsonb;
begin
 if col is null or col not in ('opsWarehouseLedger','opsStockReconciliations') or rid is null or rid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 if not exists(select 1 from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=p_actor and state='approved') then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select role_name into actor_role from farm_private.dashboard_role_assignments where identity_issuer=p_issuer and portal_user_id=p_actor;
 select binding_kind into owner_kind from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=p_actor;
 required_unit:=case col when 'opsWarehouseLedger' then 'operations' else 'finance' end;
 if owner_kind is null and not coalesce(actor_role='admin_manager' or actor_role=case required_unit when 'operations' then 'operations_support_lead' else 'finance_compliance_lead' end,false) then return jsonb_build_object('error','ACCESS_DENIED');end if;
 if p_operation='dashboard.record.submit' then
   req:=p_payload->'data';
   if jsonb_typeof(req) is distinct from 'object' or (select count(*) from jsonb_object_keys(req))<>4 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   inventory_id:=req->>'inventoryId';event_date:=req->>'date';
   if jsonb_typeof(req->'inventoryId') is distinct from 'string' or inventory_id !~ '^[A-Za-z0-9_-]{1,128}$' or jsonb_typeof(req->'date') is distinct from 'string' or event_date !~ '^\d{4}-\d{2}-\d{2}$' or to_char(event_date::date,'YYYY-MM-DD')<>event_date then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   if col='opsWarehouseLedger' then
     movement:=req->>'type';
     if movement is null or movement not in ('v.entrada','v.saida') or jsonb_typeof(req->'quantity') is distinct from 'number' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     qty:=(req->>'quantity')::numeric;if qty<=0 or qty>1000000000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   else
     if jsonb_typeof(req->'physicalQty') is distinct from 'number' or jsonb_typeof(req->'valueMzn') is distinct from 'number' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     physical:=(req->>'physicalQty')::numeric;valuation:=(req->>'valueMzn')::numeric;
     if physical<0 or physical>1000000000 or valuation<0 or valuation>1000000000 or valuation<>round(valuation,2) then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   end if;
   -- Serialize stock snapshots and approvals on the underlying inventory row.
   select * into stock from farm_private.dashboard_records where collection='opsInventory' and record_id=inventory_id and import_state='verified' and unit_code='operations' for update;
   if stock.record_id is null or (stock.production_point_id is not null and owner_kind is null and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',stock.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if jsonb_typeof(stock.data->'quantity') is distinct from 'number' or jsonb_typeof(stock.data->'threshold') is distinct from 'number' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   balance:=(stock.data->>'quantity')::numeric;
   if balance<0 or balance>1000000000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select * into prior from farm_private.dashboard_records where collection=col and record_id=rid;
   if prior.record_id is not null then
     if prior.subject_issuer is distinct from p_issuer or prior.subject_id is distinct from p_actor or prior.import_state<>'verified' or prior.unit_code is distinct from required_unit or prior.data->'request' is distinct from req then return jsonb_build_object('error','CONFLICT');end if;
     return jsonb_build_object('record',prior.data||jsonb_build_object('id',rid,'version',prior.version),'deduplicated',true);
   end if;
   body:=req||jsonb_build_object('item',stock.data->>'item','unit',stock.data->>'unit','request',req,'createdBy',p_actor::text,'updatedAt',statement_timestamp(),'syncStatus','synced');
   if col='opsWarehouseLedger' then
     body:=body||jsonb_build_object('status','v.pendente','balance',null);
   else
     body:=body||jsonb_build_object('systemQty',balance,'variance',physical-balance,'inventoryVersion',stock.version,'stockSnapshotAt',statement_timestamp(),'status',case when physical=balance then 'v.conforme' else 'v.divergencia' end);
   end if;
   insert into farm_private.dashboard_records(collection,record_id,production_point_id,unit_code,subject_issuer,subject_id,data,source_ref,import_state)
   values(col,rid,stock.production_point_id,required_unit,p_issuer,p_actor,body,'tcms3-online','verified') on conflict(collection,record_id) do nothing returning * into saved;
   if saved.record_id is null then
     select * into prior from farm_private.dashboard_records where collection=col and record_id=rid;
     if prior.subject_issuer is distinct from p_issuer or prior.subject_id is distinct from p_actor or prior.import_state<>'verified' or prior.unit_code is distinct from required_unit or prior.data->'request' is distinct from req then return jsonb_build_object('error','CONFLICT');end if;
     return jsonb_build_object('record',prior.data||jsonb_build_object('id',rid,'version',prior.version),'deduplicated',true);
   end if;
 elsif p_operation='dashboard.record.review' and col='opsWarehouseLedger' then
   decision:=p_payload->>'decision';expected:=(p_payload->>'expectedVersion')::bigint;
   if decision is null or decision not in ('v.aprovado','v.rejeitado') or expected is null then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select * into prior from farm_private.dashboard_records where collection=col and record_id=rid and import_state='verified' and unit_code='operations' for update;
   if prior.record_id is null or (prior.subject_issuer=p_issuer and prior.subject_id=p_actor) or (prior.production_point_id is not null and owner_kind is null and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',prior.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if prior.version<>expected or prior.data->>'status' is distinct from 'v.pendente' then return jsonb_build_object('error','CONFLICT');end if;
   body:=prior.data||jsonb_build_object('status',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp(),'updatedAt',statement_timestamp(),'syncStatus','synced');
   if decision='v.aprovado' then
     inventory_id:=prior.data->>'inventoryId';
     select * into stock from farm_private.dashboard_records where collection='opsInventory' and record_id=inventory_id and import_state='verified' and unit_code='operations' for update;
     if stock.record_id is null or stock.production_point_id is distinct from prior.production_point_id or (stock.production_point_id is not null and owner_kind is null and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',stock.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
     if jsonb_typeof(stock.data->'quantity') is distinct from 'number' or jsonb_typeof(stock.data->'threshold') is distinct from 'number' or jsonb_typeof(prior.data->'quantity') is distinct from 'number' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     balance:=(stock.data->>'quantity')::numeric;qty:=(prior.data->>'quantity')::numeric;movement:=prior.data->>'type';
     if movement is null or movement not in ('v.entrada','v.saida') or qty<=0 or qty>1000000000 or balance<0 or balance>1000000000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     next_balance:=balance+case when movement='v.entrada' then qty else -qty end;
     if next_balance<0 or next_balance>1000000000 then return jsonb_build_object('error','CONFLICT');end if;
     update farm_private.dashboard_records set data=data||jsonb_build_object('quantity',next_balance,'status',case when next_balance<=(stock.data->>'threshold')::numeric then 'v.stock_baixo' else 'v.ok' end,'updatedAt',statement_timestamp(),'lastMovementId',rid), version=version+1,updated_at=statement_timestamp() where collection='opsInventory' and record_id=inventory_id returning * into stock;
     body:=body||jsonb_build_object('previousBalance',balance,'balance',next_balance,'inventoryVersion',stock.version,'postedAt',statement_timestamp());
     inventory_result:=jsonb_build_object('inventoryRecord',stock.data||jsonb_build_object('id',stock.record_id,'version',stock.version));
   end if;
   update farm_private.dashboard_records set data=body,version=version+1,updated_at=statement_timestamp() where collection=col and record_id=rid returning * into saved;
 else return jsonb_build_object('error','VALIDATION_ERROR');
 end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',rid,'version',saved.version))||inventory_result;
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $fn$;
revoke all on function farm_private.dashboard_inventory_write(text,uuid,text,jsonb,uuid) from public,anon,authenticated,service_role;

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
 if owner_kind is null and not coalesce(role_name='admin_manager' or role_name=case unit_name when 'finance' then 'finance_compliance_lead' when 'operations' then 'operations_support_lead' else 'hr_facility_lead' end,false) then return jsonb_build_object('error','ACCESS_DENIED');end if;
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
when 'hr_facility_lead' then array['opsMealLogs','opsKitchenStock','opsWellbeingNotes','opsHygieneChecklists','opsFirstAidLogs','opsMaintenanceTickets','opsEntries'] else array['opsEntries'] end;
 with source as (
 select r.collection,r.record_id,r.data,r.version,r.production_point_id,r.subject_id,r.subject_issuer,r.unit_code,r.updated_at,r.import_state from farm_private.dashboard_records r
 union all
 select 'inventoryStockOptions',r.record_id,jsonb_build_object('item',r.data->>'item','unit',r.data->>'unit','category',r.data->>'category'),r.version,r.production_point_id,r.subject_id,r.subject_issuer,r.unit_code,r.updated_at,r.import_state from farm_private.dashboard_records r where r.collection='opsInventory' and r.unit_code='operations' and r.import_state='verified'
 union all
 select 'fields',p.id,jsonb_build_object('name',p.name,'nameKey',p.name,'areaHa',p.area_hectares,'status',p.status),p.version,p.production_point_id,p_actor,p_issuer,null,p.updated_at,'verified'
 from farm_private.plots p join farm_private.production_points pt on pt.id=p.production_point_id
 where protected_kind='module_owner' and p_issuer='https://vjzpljgenxmurntkymho.supabase.co/auth/v1'
 and public.tcms3_owner_independent_enabled() and pt.active
 and not exists(select 1 from farm_private.dashboard_records x where x.collection='fields' and x.record_id=p.id and x.import_state='verified')
 ), scoped as (
 select r.collection,r.record_id,r.data || jsonb_build_object('id',r.record_id,'version',r.version,'productionPointId',r.production_point_id)
 || case when r.collection='fieldReports' then jsonb_build_object('technicianId',r.subject_id::text) when r.collection='opsEntries' then jsonb_build_object('submittedBy',r.subject_id::text,'unit',r.unit_code) else '{}'::jsonb end item,
 row_number() over(partition by r.collection order by r.updated_at desc,r.record_id) rownum
 from source r
 where r.collection=any(collections) and r.import_state='verified'
 and (r.production_point_id is null or is_owner or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',r.production_point_id))
 and (effective_role not in ('driver','warehouse_assistant','cook','cleaning_assistant') or (r.subject_issuer=p_issuer and r.subject_id=p_actor))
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
