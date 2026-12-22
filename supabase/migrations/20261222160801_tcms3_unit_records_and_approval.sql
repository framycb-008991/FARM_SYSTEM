-- Unit-scoped record intake and approval. No transfer of funds or automatic ledger posting.
create function farm_private.dashboard_unit_write(p_issuer text,p_actor uuid,p_operation text,p_payload jsonb,p_correlation uuid)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare role_name text; owner_kind text; col text; rid text; unit_name text; definition jsonb; fields jsonb; body jsonb; k text; typ text; val jsonb; n numeric; d text; decision text; expected bigint; prior farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype;
begin
 if not exists(select 1 from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=p_actor and state='approved') then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select d.role_name into role_name from farm_private.dashboard_role_assignments d where identity_issuer=p_issuer and portal_user_id=p_actor;
 select binding_kind into owner_kind from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=p_actor;
 col:=p_payload->>'collection';rid:=p_payload->>'id';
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
   if col='opsInventory' then body:=body||jsonb_build_object('status',case when (body->>'quantity')::numeric<=(body->>'threshold')::numeric then 'v.stock_baixo' else 'v.ok' end);end if;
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
end $fn$;
revoke all on function farm_private.dashboard_unit_write(text,uuid,text,jsonb,uuid) from public,anon,authenticated,service_role;


-- Real authenticated submission/review for original field and operational workflows.
create or replace function farm_private.dashboard_record_write(p_issuer text,p_actor uuid,p_operation text,p_payload jsonb,p_correlation uuid)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare role_name text; owner_kind text; collection_name text; rid text; point_id uuid; field_id text; unit_name text; form_id text; report_type text; notes text; qty numeric; data_body jsonb; form_definition jsonb; schema_fields jsonb; k text; spec jsonb; val jsonb; stored farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype; decision text; expected bigint; f farm_private.dashboard_records%rowtype;
begin
 if not exists(select 1 from farm_private.memberships m where m.identity_issuer=p_issuer and m.portal_user_id=p_actor and m.state='approved') then return jsonb_build_object('error','ACCESS_DENIED');end if;
 select d.role_name into role_name from farm_private.dashboard_role_assignments d where d.identity_issuer=p_issuer and d.portal_user_id=p_actor;
 select b.binding_kind into owner_kind from farm_private.protected_owner_bindings b where b.identity_issuer=p_issuer and b.portal_user_id=p_actor;
 collection_name:=p_payload->>'collection';rid:=p_payload->>'id';
 if collection_name like 'ops%' and collection_name<>'opsEntries' then return farm_private.dashboard_unit_write(p_issuer,p_actor,p_operation,p_payload,p_correlation);end if;
 if collection_name is null or collection_name not in ('fieldReports','opsEntries') or rid is null or rid !~ '^[A-Za-z0-9_-]{1,128}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
 if p_operation='dashboard.record.submit' then
  if rid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  if collection_name='fieldReports' then
   if role_name is distinct from 'farm_technician' then return jsonb_build_object('error','ACCESS_DENIED');end if;
   field_id:=p_payload->>'fieldId';report_type:=p_payload->>'reportType';notes:=coalesce(p_payload->>'notes','');
   if field_id is null or report_type is null or report_type not in ('harvest','inspection','planting','issue') or jsonb_typeof(p_payload->'qtyKg') is distinct from 'number' or length(notes)>2000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   qty:=(p_payload->>'qtyKg')::numeric;
   if qty<0 or qty>1000000000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select * into f from farm_private.dashboard_records x where x.collection='fields' and x.record_id=field_id and x.import_state='verified' and x.subject_issuer=p_issuer and x.subject_id=p_actor;
   if f.record_id is null or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',f.production_point_id) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   point_id:=f.production_point_id;
   data_body:=jsonb_build_object('fieldId',field_id,'fieldNameKey',coalesce(f.data->>'nameKey',field_id),'technicianId',p_actor::text,'technicianName',p_actor::text,'reportType',report_type,'data',jsonb_build_object('qtyKg',qty,'notes',notes,'notesKey',''),'photoUrl',null);
  else
   form_id:=p_payload->>'formId';data_body:=p_payload->'data';
   form_definition:='{"trip_log":{"role":"driver","unit":"operations","fields":{"destination":"text","purpose":"text","km":"number","fuelL":"number"}},"breakdown_report":{"role":"driver","unit":"operations","fields":{"vehicle":"text","description":"text","severity":["v.baixa","v.media","v.alta"]}},"stock_movement":{"role":"warehouse_assistant","unit":"operations","fields":{"item":"text","type":["v.entrada","v.saida"],"quantity":"number"}},"daily_count":{"role":"warehouse_assistant","unit":"operations","fields":{"item":"text","countedQty":"number","expectedQty":"number"}},"damage_report":{"role":"warehouse_assistant","unit":"operations","fields":{"item":"text","description":"text"}},"meal_served":{"role":"cook","unit":"hr_services","fields":{"meal":["v.pequeno_almoco","v.almoco","v.jantar"],"servings":"number"}},"food_stock":{"role":"cook","unit":"hr_services","fields":{"item":"text","quantity":"number","expiry":"text"}},"restock_request":{"role":"cook","unit":"hr_services","fields":{"item":"text","quantity":"number","urgency":["v.baixa","v.media","v.alta"]}},"cleaning_checklist":{"role":"cleaning_assistant","unit":"hr_services","fields":{"area":"text","completedPct":"number"}},"facility_anomaly":{"role":"cleaning_assistant","unit":"hr_services","fields":{"location":"text","description":"text","severity":["v.baixa","v.media","v.alta"]}},"basic_maintenance":{"role":"cleaning_assistant","unit":"hr_services","fields":{"location":"text","task":"text","status":["v.em_curso","v.concluido"]}}}'::jsonb->form_id;
   if form_definition is null or role_name is distinct from form_definition->>'role' then return jsonb_build_object('error','ACCESS_DENIED');end if;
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
  if stored.subject_issuer=p_issuer and stored.subject_id=p_actor then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if collection_name='fieldReports' and owner_kind is null and (role_name is distinct from 'production_manager' or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',stored.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if collection_name='opsEntries' and owner_kind is null and not coalesce(role_name='admin_manager' or (role_name='operations_support_lead' and stored.unit_code='operations') or (role_name='hr_facility_lead' and stored.unit_code='hr_services'),false) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if stored.version<>expected or stored.data->>'reviewStatus' is distinct from 'pending_review' then return jsonb_build_object('error','CONFLICT');end if;
  update farm_private.dashboard_records r set data=stored.data||jsonb_build_object('reviewStatus',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp()),version=stored.version+1,updated_at=statement_timestamp() where r.collection=collection_name and r.record_id=rid returning * into saved;
 end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',saved.record_id,'version',saved.version));
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $fn$;
revoke all on function farm_private.dashboard_record_write(text,uuid,text,jsonb,uuid) from public,anon,authenticated,service_role;

