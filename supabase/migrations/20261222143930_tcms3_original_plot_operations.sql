
-- Original FARM_SYSTEM GIS storage plus TCMS3 scoped operational access.
-- Legacy plot/crop IDs remain text; new records are bound to a production point.
create table farm_private.plots (
 id text primary key check (length(id) between 1 and 128),
 production_point_id uuid not null references farm_private.production_points(id),
 name text not null check (length(name) between 1 and 200),
 geometry jsonb not null check (jsonb_typeof(geometry) = 'object' and geometry->>'type' = 'Polygon'),
 area_hectares numeric not null check (area_hectares > 0),
 status text not null default 'on-track' check (status in ('active','on-track','attention-needed','fallow','harvest')),
 created_by text not null, updated_by text not null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 version bigint not null default 1 check (version > 0)
);
create index plots_point_idx on farm_private.plots(production_point_id);
create table farm_private.crop_records (
 id text primary key check (length(id) between 1 and 150),
 plot_id text not null unique references farm_private.plots(id),
 crop_type text not null check (length(crop_type) between 1 and 150),
 variety text, planting_date date, stage text,
 updated_by text not null, updated_at timestamptz not null default now()
);
create table farm_private.operation_audit (
 id uuid primary key default gen_random_uuid(),
 actor_issuer text not null, actor_portal_user_id uuid not null,
 action text not null, target_id text not null, result text not null,
 correlation_id uuid not null, created_at timestamptz not null default now()
);
alter table farm_private.plots enable row level security;
alter table farm_private.crop_records enable row level security;
alter table farm_private.operation_audit enable row level security;
revoke all on farm_private.plots,farm_private.crop_records,farm_private.operation_audit from public,anon,authenticated,service_role;

-- Normalize the original application's single-ring EPSG:4326 polygon.
-- Return a clean closed ring; cap payload size to bound validation cost.
create function farm_private.normalize_polygon(g jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $fn$
declare ring jsonb; p jsonb; normalized jsonb := '[]'::jsonb; x double precision; y double precision; distinct_count integer;
begin
 if jsonb_typeof(g) is distinct from 'object' or g->>'type' is distinct from 'Polygon' then raise exception 'invalid geometry' using errcode='22023'; end if;
 if jsonb_typeof(g->'coordinates') is distinct from 'array' or jsonb_array_length(g->'coordinates') <> 1 then raise exception 'invalid ring' using errcode='22023'; end if;
 ring := g->'coordinates'->0;
 if jsonb_typeof(ring) is distinct from 'array' or jsonb_array_length(ring) not between 3 and 2000 then raise exception 'invalid ring length' using errcode='22023'; end if;
 for p in select value from jsonb_array_elements(ring) loop
   if jsonb_typeof(p) is distinct from 'array' or jsonb_array_length(p) <> 2 or jsonb_typeof(p->0) is distinct from 'number' or jsonb_typeof(p->1) is distinct from 'number' then raise exception 'invalid coordinates' using errcode='22023'; end if;
   x := (p->>0)::double precision; y := (p->>1)::double precision;
   if x not between -180 and 180 or y not between -90 and 90 then raise exception 'invalid coordinate bounds' using errcode='22023'; end if;
   normalized := normalized || jsonb_build_array(jsonb_build_array(x,y));
 end loop;
 select count(distinct value) into distinct_count from jsonb_array_elements(normalized);
 if distinct_count < 3 then raise exception 'too few vertices' using errcode='22023'; end if;
 if normalized->0 <> normalized->(jsonb_array_length(normalized)-1) then normalized := normalized || jsonb_build_array(normalized->0); end if;
 return jsonb_build_object('type','Polygon','coordinates',jsonb_build_array(normalized));
end $fn$;

-- The same spherical formula and WGS84 equatorial radius as original js/geo.js.
-- Do not accept a client-supplied area.
create function farm_private.plot_area_ha(g jsonb) returns numeric
language sql immutable set search_path = '' as $fn$
 with pts as (
  select ord, radians((value->>0)::double precision) lng, radians((value->>1)::double precision) lat
  from jsonb_array_elements(g->'coordinates'->0) with ordinality t(value,ord)
 ), edges as (
  select lng,lat,lead(lng) over(order by ord) next_lng,lead(lat) over(order by ord) next_lat from pts
 )
 select round((abs(sum((next_lng-lng)*(2+sin(lat)+sin(next_lat))))*6378137.0*6378137.0/2/10000)::numeric,2) from edges
$fn$;

create function farm_private.has_capability(p_issuer text,p_actor uuid,p_capability text,p_point uuid) returns boolean
language sql stable set search_path = '' as $fn$
 select exists(select 1 from farm_private.memberships m
 where m.identity_issuer=p_issuer and m.portal_user_id=p_actor and m.state='approved'
 and (
  exists(select 1 from farm_private.protected_owner_bindings o where o.identity_issuer=p_issuer and o.portal_user_id=p_actor)
  or exists(select 1 from farm_private.membership_grants g where g.identity_issuer=p_issuer and g.portal_user_id=p_actor and g.capability=p_capability and (g.production_point_id is null or g.production_point_id=p_point))
 ))
$fn$;

create function farm_private.plot_json(p farm_private.plots) returns jsonb
language sql stable set search_path = '' as $fn$
 select jsonb_build_object('id',p.id,'productionPointId',p.production_point_id,'name',p.name,'geometry',p.geometry,
 'areaHectares',p.area_hectares,'status',p.status,'createdBy',p.created_by,'updatedBy',p.updated_by,
 'createdAt',p.created_at,'updatedAt',p.updated_at,'version',p.version,
 'crop',(select jsonb_build_object('id',c.id,'plotId',c.plot_id,'cropType',c.crop_type,'variety',c.variety,
 'plantingDate',c.planting_date,'stage',c.stage,'updatedBy',c.updated_by,'updatedAt',c.updated_at)
 from farm_private.crop_records c where c.plot_id=p.id))
$fn$;

-- Service-role-only, reviewed dispatch. The Edge Function validates the central
-- identity and account state on every call. Never expose this RPC to a browser.
create function public.tcms3_dispatch(
 p_issuer text,p_actor uuid,p_global_locked boolean,p_operation text,p_payload jsonb,p_correlation uuid
) returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare member farm_private.memberships%rowtype; owner_kind text; permissions jsonb; payload jsonb := coalesce(p_payload,'{}'::jsonb); result jsonb;
 point_id uuid; existing farm_private.plots%rowtype; saved farm_private.plots%rowtype; plot_id text; plot_name text; plot_status text; g jsonb; area numeric; crop jsonb; actor_label text; target_id uuid; target farm_private.memberships%rowtype; next_state text; requested_role text; reason_text text; scoped_points uuid[]; new_version bigint; is_owner boolean;
begin
 if p_actor is null or p_issuer is null or length(p_issuer) not between 1 and 512 or p_global_locked is null or p_correlation is null or jsonb_typeof(payload) <> 'object' then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 select * into member from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=p_actor;
 select binding_kind into owner_kind from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=p_actor;
 is_owner := owner_kind is not null and member.state='approved';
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
 if p_operation='points.read' then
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
   on conflict(plot_id) do update set crop_type=excluded.crop_type,variety=excluded.variety,planting_date=excluded.planting_date,stage=excluded.stage,updated_by=excluded.updated_by,updated_at=now();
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
end $fn$;
revoke all on function farm_private.normalize_polygon(jsonb),farm_private.plot_area_ha(jsonb),farm_private.has_capability(text,uuid,text,uuid),farm_private.plot_json(farm_private.plots) from public,anon,authenticated,service_role;
revoke all on function public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid) to service_role;
