-- Portal identity aliases: preserve the independent module owner and scope protected bindings by issuer.
alter table farm_private.protected_owner_bindings drop constraint protected_owner_bindings_pkey;
alter table farm_private.protected_owner_bindings add constraint protected_owner_bindings_pkey primary key (binding_kind,identity_issuer);
-- A protected module owner is one person across the two trusted issuers. Every review must preserve separation of duties.
create or replace function farm_private.same_actor(a_issuer text,a_id uuid,b_issuer text,b_id uuid)
returns boolean language sql stable set search_path to '' as $$
 select coalesce((a_issuer=b_issuer and a_id=b_id) or (exists(select 1 from farm_private.protected_owner_bindings a where a.identity_issuer=a_issuer and a.portal_user_id=a_id and a.binding_kind='module_owner') and exists(select 1 from farm_private.protected_owner_bindings b where b.identity_issuer=b_issuer and b.portal_user_id=b_id and b.binding_kind='module_owner')),false)
$$;
revoke all on function farm_private.same_actor(text,uuid,text,uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION farm_private.dashboard_climate_write(p_issuer text, p_actor uuid, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rid text:=p_payload->>'id'; col text:=p_payload->>'collection'; role_name text; owner_kind text; req jsonb; body jsonb; field_id text; field_label text; point_id uuid; observed text; station text; rain numeric; temp numeric; humidity numeric; key text; v jsonb; prior farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype; threshold farm_private.dashboard_records%rowtype; decision text; ver bigint; breaches jsonb:='[]'; alerts jsonb:='{}';
begin
 if rid is null or rid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or col not in ('weatherReadings','climateAlertThresholds') then return jsonb_build_object('error','VALIDATION_ERROR');end if;
 select d.role_name into role_name from farm_private.dashboard_role_assignments d where identity_issuer=p_issuer and portal_user_id=p_actor;
 select binding_kind into owner_kind from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=p_actor;
 if p_operation='dashboard.record.submit' then
   if owner_kind is null and not coalesce(role_name='production_manager' or (col='weatherReadings' and role_name='farm_technician'),false) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   req:=p_payload->'data';field_id:=req->>'fieldId';
   if jsonb_typeof(req) is distinct from 'object' or field_id is null or field_id !~ '^[A-Za-z0-9_-]{1,128}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select p.production_point_id,p.name into point_id,field_label from farm_private.plots p join farm_private.production_points pt on pt.id=p.production_point_id join farm_private.farms f on f.id=pt.farm_id where p.id=field_id and pt.active and f.active;
   if point_id is null or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',point_id) or (owner_kind is null and role_name='farm_technician' and not exists(select 1 from farm_private.dashboard_records f where f.collection='fields' and f.record_id=field_id and f.production_point_id=point_id and f.import_state='verified' and f.subject_issuer=p_issuer and f.subject_id=p_actor)) or (owner_kind is null and role_name='production_manager' and not farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if col='weatherReadings' then
     if not(req ?& array['fieldId','observedDate','station','rainMm','temperatureC','humidityPct']) or (select count(*) from jsonb_object_keys(req))<>6 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     observed:=req->>'observedDate';station:=btrim(req->>'station');
     if observed is null or observed !~ '^\d{4}-\d{2}-\d{2}$' or to_char(observed::date,'YYYY-MM-DD')<>observed or observed::date>(statement_timestamp() at time zone 'Africa/Maputo')::date or jsonb_typeof(req->'station') is distinct from 'string' or length(station) not between 1 and 200 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     for key in select unnest(array['rainMm','temperatureC','humidityPct']) loop v:=req->key;if jsonb_typeof(v) not in ('number','null') then return jsonb_build_object('error','VALIDATION_ERROR');end if;end loop;
     rain:=(req->>'rainMm')::numeric;temp:=(req->>'temperatureC')::numeric;humidity:=(req->>'humidityPct')::numeric;
     if (rain is null and temp is null and humidity is null) or rain<0 or rain>2000 or temp< -80 or temp>65 or humidity<0 or humidity>100 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     body:=req||jsonb_build_object('source','manual_observation');
   else
     if not(req ?& array['fieldId','rainMaxMm','temperatureMaxC','humidityMinPct']) or (select count(*) from jsonb_object_keys(req))<>4 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     for key in select unnest(array['rainMaxMm','temperatureMaxC','humidityMinPct']) loop v:=req->key;if jsonb_typeof(v) not in ('number','null') then return jsonb_build_object('error','VALIDATION_ERROR');end if;end loop;
     rain:=(req->>'rainMaxMm')::numeric;temp:=(req->>'temperatureMaxC')::numeric;humidity:=(req->>'humidityMinPct')::numeric;
     if (rain is null and temp is null and humidity is null) or rain<=0 or rain>2000 or temp< -80 or temp>65 or humidity<0 or humidity>100 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     body:=req||jsonb_build_object('source','local_threshold');
   end if;
   select * into prior from farm_private.dashboard_records where collection=col and record_id=rid;
   if prior.record_id is not null then
     if prior.source_ref<>'tcms3-climate' or prior.subject_issuer is distinct from p_issuer or prior.subject_id is distinct from p_actor or prior.data->'request' is distinct from req then return jsonb_build_object('error','CONFLICT');end if;
     return jsonb_build_object('record',prior.data||jsonb_build_object('id',rid,'version',prior.version),'deduplicated',true);
   end if;
   body:=body||jsonb_build_object('fieldNameKey',field_label,'request',req,'submittedBy',p_actor::text,'submittedAt',statement_timestamp(),'syncStatus','synced','reviewStatus','pending_review');
   insert into farm_private.dashboard_records(collection,record_id,production_point_id,subject_issuer,subject_id,data,source_ref,import_state) values(col,rid,point_id,p_issuer,p_actor,body,'tcms3-climate','verified') returning * into saved;
 elsif p_operation='dashboard.record.review' then
   if owner_kind is null and role_name is distinct from 'production_manager' then return jsonb_build_object('error','ACCESS_DENIED');end if;
   decision:=p_payload->>'decision';ver:=(p_payload->>'expectedVersion')::bigint;
   if decision is null or decision not in ('approved','flagged') or ver is null then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select * into prior from farm_private.dashboard_records where collection=col and record_id=rid and source_ref='tcms3-climate' and import_state='verified' for update;
   if prior.record_id is null or (farm_private.same_actor(prior.subject_issuer,prior.subject_id,p_issuer,p_actor)) or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',prior.production_point_id) or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',prior.production_point_id) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if prior.version<>ver or prior.data->>'reviewStatus' is distinct from 'pending_review' then return jsonb_build_object('error','CONFLICT');end if;
   body:=prior.data||jsonb_build_object('reviewStatus',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp());
   if decision='approved' and col='weatherReadings' then
     select * into threshold from farm_private.dashboard_records where collection='climateAlertThresholds' and source_ref='tcms3-climate' and import_state='verified' and production_point_id=prior.production_point_id and data->>'fieldId'=prior.data->>'fieldId' and data->>'reviewStatus'='approved' order by updated_at desc,record_id limit 1;
     if threshold.record_id is not null then
       if (prior.data->>'rainMm')::numeric>(threshold.data->>'rainMaxMm')::numeric then breaches:=breaches||jsonb_build_array(jsonb_build_object('metric','rainMm','value',prior.data->'rainMm','limit',threshold.data->'rainMaxMm','direction','above'));end if;
       if (prior.data->>'temperatureC')::numeric>(threshold.data->>'temperatureMaxC')::numeric then breaches:=breaches||jsonb_build_array(jsonb_build_object('metric','temperatureC','value',prior.data->'temperatureC','limit',threshold.data->'temperatureMaxC','direction','above'));end if;
       if (prior.data->>'humidityPct')::numeric<(threshold.data->>'humidityMinPct')::numeric then breaches:=breaches||jsonb_build_array(jsonb_build_object('metric','humidityPct','value',prior.data->'humidityPct','limit',threshold.data->'humidityMinPct','direction','below'));end if;
       body:=body||jsonb_build_object('thresholdId',threshold.record_id,'thresholdEvaluated',true);
       if jsonb_array_length(breaches)>0 then
         insert into farm_private.dashboard_records(collection,record_id,production_point_id,data,source_ref,import_state) values('climateAlerts','AL-'||rid,prior.production_point_id,jsonb_build_object('source','approved_local_observation','fieldId',prior.data->>'fieldId','fieldNameKey',prior.data->>'fieldNameKey','observedDate',prior.data->>'observedDate','readingId',rid,'thresholdId',threshold.record_id,'severity','warning','breaches',breaches,'raisedAt',statement_timestamp()),'tcms3-climate-alert','verified');
         body:=body||jsonb_build_object('alertId','AL-'||rid);
       end if;
     else body:=body||jsonb_build_object('thresholdEvaluated',false);end if;
   end if;
   update farm_private.dashboard_records set data=body,version=version+1,updated_at=statement_timestamp() where collection=col and record_id=rid returning * into saved;
 else return jsonb_build_object('error','VALIDATION_ERROR');end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',rid,'version',saved.version));
exception when data_exception or check_violation or foreign_key_violation or not_null_violation then return jsonb_build_object('error','VALIDATION_ERROR');when unique_violation then return jsonb_build_object('error','CONFLICT');
end $function$
;

CREATE OR REPLACE FUNCTION farm_private.dashboard_crop_cycle_write(p_issuer text, p_actor uuid, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
   if prior.record_id is null or (farm_private.same_actor(prior.subject_issuer,prior.subject_id,p_issuer,p_actor)) or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',prior.production_point_id) or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',prior.production_point_id) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if prior.version<>expected_version or prior.data->>'reviewStatus' is distinct from 'pending_review' then return jsonb_build_object('error','CONFLICT');end if;
   update farm_private.dashboard_records set data=prior.data||jsonb_build_object('reviewStatus',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp()),version=version+1,updated_at=statement_timestamp() where collection='cropCycles' and record_id=rid returning * into saved;
 else return jsonb_build_object('error','VALIDATION_ERROR');end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',rid,'version',saved.version));
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $function$
;

CREATE OR REPLACE FUNCTION farm_private.dashboard_cycle_change(p_issuer text, p_actor uuid, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare rid text:=p_payload->>'id'; cid text; req jsonb; body jsonb; kind text; role_name text; owner_kind text; prior farm_private.dashboard_records%rowtype; plan farm_private.dashboard_records%rowtype; saved farm_private.dashboard_records%rowtype; changed farm_private.dashboard_records%rowtype; decision text; ver bigint; basever bigint; plant text; expected text; actual text; completed text; target numeric; reason text; extra jsonb:='{}';
begin
 if rid is null or rid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
 select d.role_name into role_name from farm_private.dashboard_role_assignments d where identity_issuer=p_issuer and portal_user_id=p_actor;
 select binding_kind into owner_kind from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=p_actor;
 if owner_kind is null and role_name is distinct from 'production_manager' then return jsonb_build_object('error','ACCESS_DENIED');end if;
 if p_operation='dashboard.record.submit' then
   req:=p_payload->'data';cid:=req->>'cycleId';kind:=req->>'changeType';reason:=btrim(req->>'reason');
   if jsonb_typeof(req) is distinct from 'object' or jsonb_typeof(req->'cycleVersion') is distinct from 'number' or cid is null or cid !~ '^[0-9a-f-]{36}$' or kind is null or kind not in ('amend','close') or jsonb_typeof(req->'reason') is distinct from 'string' or length(reason) not between 1 and 500 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   basever:=(req->>'cycleVersion')::bigint;
   select * into plan from farm_private.dashboard_records where collection='cropCycles' and record_id=cid and source_ref='tcms3-crop-cycle' and import_state='verified' for update;
   if plan.record_id is null or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',plan.production_point_id) or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',plan.production_point_id) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   select * into prior from farm_private.dashboard_records where collection='cropCycles' and record_id=rid;
   if prior.record_id is not null then
     if prior.source_ref<>'tcms3-cycle-change' or prior.subject_issuer is distinct from p_issuer or prior.subject_id is distinct from p_actor or prior.data->'request' is distinct from req then return jsonb_build_object('error','CONFLICT');end if;
     return jsonb_build_object('record',prior.data||jsonb_build_object('id',rid,'version',prior.version),'deduplicated',true);
   end if;
   if plan.version<>basever or plan.data->>'reviewStatus' is distinct from 'approved' or plan.data->>'kind' is distinct from 'plan' or plan.data->>'cycleState'='closed' then return jsonb_build_object('error','CONFLICT');end if;
   if kind='amend' then
     if not(req ?& array['cycleId','cycleVersion','changeType','reason','plantingDate','expectedHarvestDate','targetKg']) or (select count(*) from jsonb_object_keys(req))<>7 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     plant:=req->>'plantingDate';expected:=req->>'expectedHarvestDate';
     if plant is null or expected is null or plant !~ '^\d{4}-\d{2}-\d{2}$' or expected !~ '^\d{4}-\d{2}-\d{2}$' or to_char(plant::date,'YYYY-MM-DD')<>plant or to_char(expected::date,'YYYY-MM-DD')<>expected or expected<plant then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     if jsonb_typeof(req->'targetKg')='number' then target:=(req->>'targetKg')::numeric;if target<=0 or target>1000000000 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     elsif jsonb_typeof(req->'targetKg') is distinct from 'null' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   else
     if not(req ?& array['cycleId','cycleVersion','changeType','reason','actualPlantingDate','completedDate']) or (select count(*) from jsonb_object_keys(req))<>6 then return jsonb_build_object('error','VALIDATION_ERROR');end if;
     actual:=req->>'actualPlantingDate';completed:=req->>'completedDate';
     if actual is null or completed is null or actual !~ '^\d{4}-\d{2}-\d{2}$' or completed !~ '^\d{4}-\d{2}-\d{2}$' or to_char(actual::date,'YYYY-MM-DD')<>actual or to_char(completed::date,'YYYY-MM-DD')<>completed or completed<actual or completed::date>(statement_timestamp() at time zone 'Africa/Maputo')::date then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   end if;
   body:=req||jsonb_build_object('sourceKind','cycle_change','fieldId',plan.data->>'fieldId','fieldNameKey',plan.data->>'fieldNameKey','cropKey',plan.data->>'cropKey','request',req,'priorPlan',jsonb_build_object('plantingDate',plan.data->'plantingDate','expectedHarvestDate',plan.data->'expectedHarvestDate','targetKg',plan.data->'targetKg','completedDate',plan.data->'completedDate'),'submittedBy',p_actor::text,'submittedAt',statement_timestamp(),'syncStatus','synced','reviewStatus','pending_review');
   insert into farm_private.dashboard_records(collection,record_id,production_point_id,subject_issuer,subject_id,data,source_ref,import_state) values('cropCycles',rid,plan.production_point_id,p_issuer,p_actor,body,'tcms3-cycle-change','verified') returning * into saved;
 elsif p_operation='dashboard.record.review' then
   decision:=p_payload->>'decision';ver:=(p_payload->>'expectedVersion')::bigint;
   if decision is null or decision not in ('approved','flagged') or ver is null then return jsonb_build_object('error','VALIDATION_ERROR');end if;
   select * into prior from farm_private.dashboard_records where collection='cropCycles' and record_id=rid and source_ref='tcms3-cycle-change' and import_state='verified' for update;
   if prior.record_id is null or (farm_private.same_actor(prior.subject_issuer,prior.subject_id,p_issuer,p_actor)) or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',prior.production_point_id) or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',prior.production_point_id) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if prior.version<>ver or prior.data->>'reviewStatus' is distinct from 'pending_review' then return jsonb_build_object('error','CONFLICT');end if;
   req:=prior.data->'request';cid:=req->>'cycleId';kind:=req->>'changeType';
   if decision='approved' then
     select * into plan from farm_private.dashboard_records where collection='cropCycles' and record_id=cid and source_ref='tcms3-crop-cycle' and import_state='verified' for update;
     if plan.record_id is null or plan.production_point_id is distinct from prior.production_point_id or plan.version<>(req->>'cycleVersion')::bigint or plan.data->>'reviewStatus' is distinct from 'approved' or plan.data->>'kind' is distinct from 'plan' or plan.data->>'cycleState'='closed' then return jsonb_build_object('error','CONFLICT');end if;
     if kind='close' then
       actual:=req->>'actualPlantingDate';completed:=req->>'completedDate';
       if exists(select 1 from farm_private.dashboard_records r where r.collection='fieldReports' and r.import_state='verified' and r.data->>'cycleId'=cid and r.data->>'reviewStatus'<>'flagged' and (r.data->>'harvestDate' is null or r.data->>'harvestDate'<actual or r.data->>'harvestDate'>completed)) then return jsonb_build_object('error','CONFLICT');end if;
       body:=plan.data||jsonb_build_object('actualPlantingDate',actual,'completedDate',completed,'cycleState','closed');
     else
       body:=plan.data||jsonb_build_object('plantingDate',req->'plantingDate','expectedHarvestDate',req->'expectedHarvestDate','targetKg',req->'targetKg');
     end if;
     update farm_private.dashboard_records set data=body||jsonb_build_object('lastChangeId',rid,'lastChangedAt',statement_timestamp()),version=version+1,updated_at=statement_timestamp() where collection='cropCycles' and record_id=cid returning * into changed;
     extra:=jsonb_build_object('cycleRecord',changed.data||jsonb_build_object('id',cid,'version',changed.version));
   end if;
   update farm_private.dashboard_records set data=prior.data||jsonb_build_object('reviewStatus',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp()),version=version+1,updated_at=statement_timestamp() where collection='cropCycles' and record_id=rid returning * into saved;
 else return jsonb_build_object('error','VALIDATION_ERROR');end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',rid,'version',saved.version))||extra;
exception when data_exception or check_violation or foreign_key_violation or not_null_violation then return jsonb_build_object('error','VALIDATION_ERROR');when unique_violation then return jsonb_build_object('error','CONFLICT');
end $function$
;

CREATE OR REPLACE FUNCTION farm_private.dashboard_inventory_write(p_issuer text, p_actor uuid, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
   if prior.record_id is null or (farm_private.same_actor(prior.subject_issuer,prior.subject_id,p_issuer,p_actor)) or (prior.production_point_id is not null and owner_kind is null and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',prior.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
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
end $function$
;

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
 independent_owner:=coalesce(owner_kind='module_owner' and (p_issuer<>'https://vjzpljgenxmurntkymho.supabase.co/auth/v1' or public.tcms3_owner_independent_enabled()),false);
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
  if farm_private.same_actor(stored.subject_issuer,stored.subject_id,p_issuer,p_actor) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if collection_name='fieldReports' and owner_kind is null and (role_name is distinct from 'production_manager' or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',stored.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if collection_name='opsEntries' and owner_kind is null and not coalesce(role_name='admin_manager' or (role_name='operations_support_lead' and stored.unit_code='operations') or (role_name='facilities_supervisor' and stored.unit_code='hr_services' and (stored.production_point_id is null or farm_private.has_capability(p_issuer,p_actor,'farm.points.read',stored.production_point_id)) and stored.data->>'formId' in ('cleaning_checklist','facility_anomaly','basic_maintenance','maintenance_work_log','maintenance_inspection','maintenance_fault')),false) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  if stored.version<>expected or stored.data->>'reviewStatus' is distinct from 'pending_review' then return jsonb_build_object('error','CONFLICT');end if;
  update farm_private.dashboard_records r set data=stored.data||jsonb_build_object('reviewStatus',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp()),version=stored.version+1,updated_at=statement_timestamp() where r.collection=collection_name and r.record_id=rid returning * into saved;
 end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',saved.record_id,'version',saved.version));
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $function$
;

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
   if prior.record_id is null or (farm_private.same_actor(prior.subject_issuer,prior.subject_id,p_issuer,p_actor)) or (prior.production_point_id is not null and owner_kind is null and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',prior.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
   if prior.version<>expected or prior.data->>'status' is distinct from 'v.pendente' then return jsonb_build_object('error','CONFLICT');end if;
   update farm_private.dashboard_records set data=prior.data||jsonb_build_object('status',decision,'reviewedBy',p_actor::text,'reviewedAt',statement_timestamp(),'syncStatus','synced'),version=prior.version+1,updated_at=statement_timestamp() where collection=col and record_id=rid returning * into saved;
 else return jsonb_build_object('error','VALIDATION_ERROR');
 end if;
 insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,rid,'success',p_correlation);
 return jsonb_build_object('record',saved.data||jsonb_build_object('id',rid,'version',saved.version));
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
end $function$
;

CREATE OR REPLACE FUNCTION farm_private.dashboard_warehouse_entry_write(p_issuer text, p_actor uuid, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
 independent_owner:=coalesce(owner_kind='module_owner' and (p_issuer<>'https://vjzpljgenxmurntkymho.supabase.co/auth/v1' or public.tcms3_owner_independent_enabled()),false);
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
   if prior.record_id is null or (farm_private.same_actor(prior.subject_issuer,prior.subject_id,p_issuer,p_actor)) or (prior.production_point_id is not null and owner_kind is null and not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',prior.production_point_id)) then return jsonb_build_object('error','ACCESS_DENIED');end if;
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
end $function$
;

CREATE OR REPLACE FUNCTION public.tcms3_workspaces(p_issuer text, p_actor uuid, p_global_locked boolean, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  elsif task_action in ('complete','return') and can_manage and t.state='submitted' and t.assignee_actor is not null and not farm_private.same_actor(t.assignee_issuer,t.assignee_actor,p_issuer,p_actor) then
   update farm_private.work_tasks set state=case when task_action='complete' then 'completed' else 'in_progress' end,version=version+1,updated_at=now() where id=rid returning * into t;
  elsif task_action='cancel' and can_manage and t.state in ('scheduled','in_progress') and not farm_private.same_actor(t.assignee_issuer,t.assignee_actor,p_issuer,p_actor) then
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
end $function$
;

CREATE OR REPLACE FUNCTION public.tcms3_dispatch(p_issuer text, p_actor uuid, p_global_locked boolean, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare member farm_private.memberships%rowtype; owner_kind text; permissions jsonb; payload jsonb := coalesce(p_payload,'{}'::jsonb); result jsonb;
 point_id uuid; existing farm_private.plots%rowtype; saved farm_private.plots%rowtype; plot_id text; plot_name text; plot_status text; g jsonb; area numeric; crop jsonb; normalized_style jsonb; actor_label text; target_id uuid; target farm_private.memberships%rowtype; next_state text; requested_role text; reason_text text; scoped_points uuid[]; new_version bigint; is_owner boolean; dashboard_role text;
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
  return jsonb_build_object('module','TCMS3','state',coalesce(member.state,'none'),'allowed',coalesce(member.state='approved',false),'version',coalesce(member.version,0),'checkedAt',statement_timestamp(),'permissions',permissions,'ownerKind',case when coalesce(is_owner,false) then owner_kind else null end,'dashboardRole',case when coalesce(is_owner,false) then 'administrator' when member.state='approved' then (select d.role_name from farm_private.dashboard_role_assignments d where d.identity_issuer=p_issuer and d.portal_user_id=p_actor) else null end);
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
  return jsonb_build_object('plots',coalesce((select jsonb_agg(q.item order by q.created_at,q.id) from (select farm_private.plot_json(p) item,p.created_at,p.id from farm_private.plots p join farm_private.production_points pp on pp.id=p.production_point_id join farm_private.farms f on f.id=pp.farm_id where pp.active and f.active and farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',p.production_point_id) order by p.created_at,p.id limit 1000) q),'[]'::jsonb), 'farmBoundaries', coalesce((select jsonb_agg(jsonb_build_object('farmId',f.id,'name',f.name,'geometry',f.boundary_geometry,'declaredAreaHectares',f.boundary_declared_ha,'source',f.boundary_source) order by f.code) from farm_private.farms f where f.active and f.boundary_geometry is not null and (coalesce(is_owner,false) or farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',null::uuid))),'[]'::jsonb));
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
  normalized_style:=case when payload ? 'mapStyle' then farm_private.normalize_plot_style(payload->'mapStyle') else existing.map_style end;
  area:=farm_private.plot_area_ha(g);
  if area is null or area<=0 then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  if payload ? 'crop' and jsonb_typeof(payload->'crop') is distinct from 'null' then
   crop:=payload->'crop';
   if jsonb_typeof(crop) <> 'object' or length(btrim(coalesce(crop->>'cropType',''))) not between 1 and 150 or length(coalesce(crop->>'variety',''))>200 or length(coalesce(crop->>'stage',''))>100 then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  end if;
  if p_operation='plots.create' then
   insert into farm_private.plots(id,production_point_id,name,geometry,area_hectares,status,map_style,created_by,updated_by) values(plot_id,point_id,plot_name,g,area,plot_status,normalized_style,actor_label,actor_label) returning * into saved;
  else
   update farm_private.plots set name=plot_name,geometry=g,area_hectares=area,status=plot_status,map_style=normalized_style,updated_by=actor_label,updated_at=now(),version=version+1 where id=plot_id returning * into saved;
  end if;
  if crop is not null then
   insert into farm_private.crop_records(id,plot_id,crop_type,variety,planting_date,stage,updated_by) values('CR-'||plot_id,plot_id,btrim(crop->>'cropType'),nullif(btrim(crop->>'variety'),''),nullif(crop->>'plantingDate','')::date,nullif(btrim(crop->>'stage'),''),actor_label)
   on conflict on constraint crop_records_plot_id_key do update set crop_type=excluded.crop_type,variety=excluded.variety,planting_date=excluded.planting_date,stage=excluded.stage,updated_by=excluded.updated_by,updated_at=now();
  end if;
  insert into farm_private.operation_audit(actor_issuer,actor_portal_user_id,action,target_id,result,correlation_id) values(p_issuer,p_actor,p_operation,plot_id,'success',p_correlation);
  return jsonb_build_object('plot',farm_private.plot_json(saved));
 elsif p_operation='access.review' then
  if not farm_private.has_capability(p_issuer,p_actor,'farm.access.review',null) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  if payload ? 'includeExisting' and jsonb_typeof(payload->'includeExisting') is distinct from 'boolean' then return jsonb_build_object('error','VALIDATION_ERROR');end if;
  if coalesce((payload->>'includeExisting')::boolean,false) and not coalesce(is_owner,false) then return jsonb_build_object('error','ACCESS_DENIED');end if;
  return coalesce((select jsonb_agg(row_data) from (select m.portal_user_id user_id,m.state,m.version,d.role_name role,
    coalesce((select jsonb_agg(distinct g.production_point_id) from farm_private.membership_grants g where g.identity_issuer=m.identity_issuer and g.portal_user_id=m.portal_user_id and g.capability='farm.points.read' and g.production_point_id is not null),'[]'::jsonb) "productionPointIds"
    from farm_private.memberships m left join farm_private.dashboard_role_assignments d using(identity_issuer,portal_user_id)
    where m.identity_issuer=p_issuer and (m.state='pending' or coalesce((payload->>'includeExisting')::boolean,false))
    and not exists(select 1 from farm_private.protected_owner_bindings b where b.identity_issuer=m.identity_issuer and b.portal_user_id=m.portal_user_id)
    order by m.updated_at limit 100) row_data),'[]'::jsonb);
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
   if requested_role not in ('reader','top_management','farm_coordinator','production_manager','production_point_supervisor','farm_technician','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant','maintenance_technician','administrator','system_auditor') or requested_role is null then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
   if requested_role not in ('reader','farm_technician','production_manager') and not coalesce(is_owner,false) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
   if jsonb_typeof(payload->'productionPointIds') is distinct from 'array' or jsonb_array_length(payload->'productionPointIds') not between 1 and 100 then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
   select array_agg(distinct value::uuid) into scoped_points from jsonb_array_elements_text(payload->'productionPointIds');
   if exists(select 1 from unnest(scoped_points) t(id) where not exists(select 1 from farm_private.production_points pp join farm_private.farms f on f.id=pp.farm_id where pp.id=t.id and pp.active and f.active) or not farm_private.has_capability(p_issuer,p_actor,'farm.points.read',t.id) or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.read',t.id) or (requested_role in ('farm_technician','production_manager','administrator') and (not farm_private.has_capability(p_issuer,p_actor,'farm.plots.create',t.id) or not farm_private.has_capability(p_issuer,p_actor,'farm.plots.update',t.id)))) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
  end if;
  delete from farm_private.membership_grants where identity_issuer=p_issuer and portal_user_id=target_id;
  if next_state='approved' then
   insert into farm_private.membership_grants(identity_issuer,portal_user_id,capability,production_point_id) select p_issuer,target_id,cap,pt from unnest(scoped_points) pt cross join unnest(case when requested_role in ('farm_technician','production_manager','administrator') then array['farm.points.read','farm.plots.read','farm.plots.create','farm.plots.update'] when requested_role in ('reader','top_management','farm_coordinator','production_point_supervisor') then array['farm.points.read','farm.plots.read'] else array['farm.points.read'] end) cap;
   if requested_role='administrator' then insert into farm_private.membership_grants(identity_issuer,portal_user_id,capability) values(p_issuer,target_id,'farm.access.review'),(p_issuer,target_id,'farm.access.decide'); end if;
  end if;
  -- Apply the requested dashboard role in the same transaction as scoped grants.
  if next_state='approved' and requested_role<>'reader' then
   insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values(p_issuer,target_id,requested_role)
    on conflict(identity_issuer,portal_user_id) do update set role_name=excluded.role_name,assigned_at=now();
  elsif next_state='approved' or next_state in ('rejected','revoked') then
   delete from farm_private.dashboard_role_assignments where identity_issuer=p_issuer and portal_user_id=target_id;
  end if;
  update farm_private.memberships set state=next_state,version=version+1,updated_at=now() where identity_issuer=p_issuer and portal_user_id=target_id returning version into new_version;
  insert into farm_private.access_audit(actor_issuer,actor_portal_user_id,action,target_portal_user_id,result,reason,correlation_id) values(p_issuer,p_actor,p_operation,target_id,next_state,reason_text,p_correlation);
  return jsonb_build_object('state',next_state,'version',new_version);
 end if;
 return jsonb_build_object('error','VALIDATION_ERROR');
exception when data_exception or check_violation or not_null_violation or foreign_key_violation then return jsonb_build_object('error','VALIDATION_ERROR');
when unique_violation then return jsonb_build_object('error','CONFLICT');
end $function$
;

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
 return jsonb_build_object('module','TCMS3','role',effective_role,'roles',to_jsonb(available_roles),'userId',p_actor,'ownerKind',protected_kind,'ownerOperationalWrites',coalesce(protected_kind='module_owner' and (p_issuer<>'https://vjzpljgenxmurntkymho.supabase.co/auth/v1' or public.tcms3_owner_independent_enabled()),false),'records',rows,'authorizedCollections',to_jsonb(collections),'truncated',total_rows>250);
end $function$
;

-- Existing public authorities remain callable only by the trusted server.
revoke execute on function public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid),public.tcms3_workspaces(text,uuid,boolean,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid),public.tcms3_workspaces(text,uuid,boolean,text,jsonb,uuid) to service_role;
