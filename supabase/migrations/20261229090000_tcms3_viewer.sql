-- Service-only viewer. Reads current data without creating any membership.
create function public.tcms3_viewer(p_issuer text,p_actor uuid,p_operation text,p_payload jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 effective_role constant text:='top_management';
 collections constant text[]:=array['fields','harvestSummary','cropCycles','climateSummary'];
 rows jsonb; total_rows bigint;
begin
 if p_issuer is distinct from 'https://yvrrfedbaugqfgrvnmar.supabase.co/auth/v1' or p_actor is null then return jsonb_build_object('error','ACCESS_DENIED');end if;
 if exists(select 1 from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=p_actor and state in ('suspended','revoked','rejected')) then return jsonb_build_object('error','ACCESS_DENIED');end if;
 if p_operation='access.status' then
 return jsonb_build_object('module','TCMS3','state','approved','allowed',true,'permissions',jsonb_build_array('farm.points.read'),'dashboardRole',effective_role,'ownerKind',null);
 elsif p_operation='points.read' then
 return coalesce((select jsonb_agg(jsonb_build_object('id',pt.id,'code',pt.code,'name',pt.name,'farmId',pt.farm_id) order by pt.code) from farm_private.production_points pt join farm_private.farms a on a.id=pt.farm_id where pt.active and a.active),'[]'::jsonb);
 elsif p_operation is distinct from 'dashboard.snapshot' or coalesce(p_payload->>'role',effective_role)<>effective_role then return jsonb_build_object('error','ACCESS_DENIED');end if;
 with source as (
 select case when r.collection='cropCycles' and r.source_ref='tcms3-cycle-change' then 'cropCycleChanges' else r.collection end as collection,r.record_id,r.data,r.version,r.production_point_id,r.subject_id,r.subject_issuer,r.unit_code,r.updated_at,r.import_state from farm_private.dashboard_records r
 union all
 -- Aggregate approved reports only, within point scope, BEFORE dashboard pagination.
 select 'harvestSummary','HS-'||md5(jsonb_build_array(q.production_point_id,q.field_id,q.crop,q.cycle_id,q.period)::text),
 jsonb_build_object('period',q.period,'fieldId',q.field_id,'fieldNameKey',max(q.field_label),'cropKey',q.crop,'cycleId',q.cycle_id,'quantityKg',sum(q.quantity),'reportCount',count(*)),1::bigint,q.production_point_id,null::uuid,null::text,null::text,max(q.updated_at),'verified'
 from (select r.production_point_id,r.data->>'fieldId' field_id,r.data->>'fieldNameKey' field_label,r.data->>'cropKey' crop,r.data->>'cycleId' cycle_id,case when r.data->>'harvestDate' ~ '^\d{4}-\d{2}-\d{2}$' then left(r.data->>'harvestDate',7) else 'undated' end period,case when jsonb_typeof(r.data->'data'->'qtyKg')='number' then (r.data->'data'->>'qtyKg')::numeric end quantity,r.updated_at
 from farm_private.dashboard_records r where r.collection='fieldReports' and r.import_state='verified' and r.data->>'reportType'='harvest' and r.data->>'reviewStatus'='approved' and (case when jsonb_typeof(r.data->'data'->'qtyKg')='number' then (r.data->'data'->>'qtyKg')::numeric end)>0) q
 group by q.production_point_id,q.field_id,q.crop,q.cycle_id,q.period
 union all
 select 'fields',p.id,jsonb_build_object('name',p.name,'nameKey',p.name,'locationKey',pt.name,'locationName',pt.name,'areaHa',p.area_hectares,'status',p.status,'cropKey',c.crop_type,'cropType',c.crop_type,'cropVariety',c.variety,'cropStage',c.stage,'plantingDate',c.planting_date,'sourceKind','mapped_plot'),p.version,p.production_point_id,p_actor,p_issuer,null,greatest(p.updated_at,coalesce(c.updated_at,p.updated_at)),'verified'
 from farm_private.plots p join farm_private.production_points pt on pt.id=p.production_point_id join farm_private.farms farm on farm.id=pt.farm_id left join farm_private.crop_records c on c.plot_id=p.id
 where pt.active and farm.active
 and not exists(select 1 from farm_private.dashboard_records x where x.collection='fields' and x.record_id=p.id and x.import_state='verified')
 ), scoped as (
 select r.collection,r.record_id,r.data || jsonb_build_object('id',r.record_id,'version',r.version,'productionPointId',r.production_point_id)
 || case when r.collection='fieldReports' then jsonb_build_object('technicianId',r.subject_id::text) when r.collection='opsEntries' then jsonb_build_object('submittedBy',r.subject_id::text,'unit',r.unit_code) else '{}'::jsonb end item,
 row_number() over(partition by r.collection order by r.updated_at desc,r.record_id) rownum
 from source r
 where r.collection=any(collections) and r.import_state='verified'
 and (r.collection<>'cropCycles' or r.data->>'reviewStatus'='approved')
 ), per_collection as (
 select collection,jsonb_agg(item order by rownum) filter(where rownum<=250) items,max(rownum) count_rows from scoped group by collection
 )
 select coalesce(jsonb_object_agg(collection,items),'{}'::jsonb),coalesce(max(count_rows),0) into rows,total_rows from per_collection;
 return jsonb_build_object('module','TCMS3','role',effective_role,'roles',jsonb_build_array(effective_role),'userId',p_actor,'ownerKind',null,'ownerOperationalWrites',false,'records',rows,'authorizedCollections',to_jsonb(collections),'truncated',total_rows>250);
end $$;
revoke all on function public.tcms3_viewer(text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.tcms3_viewer(text,uuid,text,jsonb) to service_role;
