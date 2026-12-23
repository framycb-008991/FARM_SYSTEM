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
   if report_type='harvest' then data_body:=data_body||jsonb_build_object('harvestDate',harvest_date,'cycleId',cycle_id,'cropKey',report_crop,'variety',report_variety,'cropSource',crop_source);end if;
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

