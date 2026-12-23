-- Independent access only for the existing verified owner; disable at Portal cutover.
create table farm_private.owner_independent_control (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
);
alter table farm_private.owner_independent_control enable row level security;
revoke all on farm_private.owner_independent_control from public,anon,authenticated,service_role;
insert into farm_private.owner_independent_control(singleton,enabled) values(true,true);
create function public.tcms3_owner_independent_enabled()
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select enabled from farm_private.owner_independent_control where singleton),false);
$$;
revoke all on function public.tcms3_owner_independent_enabled() from public,anon,authenticated;
grant execute on function public.tcms3_owner_independent_enabled() to service_role;
-- Cutover: update farm_private.owner_independent_control set enabled=false where singleton;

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
when 'finance_compliance_lead' then array['opsBudgetLines','opsPayments','opsCostEntries','opsProcurementRequests','opsStockReconciliations','opsCashReconciliations','opsFinancialReports','opsDocuments']
when 'operations_support_lead' then array['opsInventory','opsFieldRequisitions','opsPostharvestBatches','opsTransportLogs','opsWarehouseLedger','opsBoreholeReadings','opsWasteLogs','opsHarvestTasks','opsEntries','climateAlerts']
when 'hr_facility_lead' then array['opsMealLogs','opsKitchenStock','opsWellbeingNotes','opsHygieneChecklists','opsFirstAidLogs','opsMaintenanceTickets','opsEntries'] else array['opsEntries'] end;
 with source as (
 select r.collection,r.record_id,r.data,r.version,r.production_point_id,r.subject_id,r.subject_issuer,r.unit_code,r.updated_at,r.import_state from farm_private.dashboard_records r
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

CREATE OR REPLACE FUNCTION public.tcms3_dispatch(p_issuer text, p_actor uuid, p_global_locked boolean, p_operation text, p_payload jsonb, p_correlation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare member farm_private.memberships%rowtype; owner_kind text; permissions jsonb; payload jsonb := coalesce(p_payload,'{}'::jsonb); result jsonb;
 point_id uuid; existing farm_private.plots%rowtype; saved farm_private.plots%rowtype; plot_id text; plot_name text; plot_status text; g jsonb; area numeric; crop jsonb; actor_label text; target_id uuid; target farm_private.memberships%rowtype; next_state text; requested_role text; reason_text text; scoped_points uuid[]; new_version bigint; is_owner boolean;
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
