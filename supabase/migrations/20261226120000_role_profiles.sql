-- Role KPI definitions are not employee scores or operational access grants.
-- Existing role IDs remain stable until separate workspace migrations are tested.
create table farm_private.role_kpi_profiles (
 role_name text primary key,
 indicators jsonb not null check (jsonb_typeof(indicators) = 'array' and jsonb_array_length(indicators) between 1 and 12),
 version bigint not null check (version > 0),
 updated_at timestamptz not null default now()
);
create table farm_private.role_kpi_revisions (
 role_name text not null references farm_private.role_kpi_profiles(role_name),
 version bigint not null,
 indicators jsonb not null,
 actor_issuer text not null,
 actor_id uuid not null,
 changed_at timestamptz not null default now(),
 correlation_id uuid not null,
 primary key (role_name, version)
);
alter table farm_private.role_kpi_profiles enable row level security;
alter table farm_private.role_kpi_revisions enable row level security;
revoke all on farm_private.role_kpi_profiles, farm_private.role_kpi_revisions from public, anon, authenticated;
grant select, insert, update on farm_private.role_kpi_profiles to service_role;
grant select, insert on farm_private.role_kpi_revisions to service_role;

create function public.tcms3_role_profiles(p_issuer text, p_actor uuid, p_global_locked boolean, p_operation text, p_payload jsonb, p_correlation uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
 catalog constant text[] := array['top_management','farm_coordinator','production_manager','production_point_supervisor','farm_technician','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant','module_owner','administrator','system_auditor'];
 actor_role text; owner_kind text; editable text[] := array[]::text[]; readable text[]; role_id text; items jsonb; item jsonb; v bigint; saved bigint;
begin
 if p_actor is null or p_issuer is null or p_global_locked is null or not exists (select 1 from farm_private.memberships where identity_issuer=p_issuer and portal_user_id=p_actor and state='approved') then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 select binding_kind into owner_kind from farm_private.protected_owner_bindings where identity_issuer=p_issuer and portal_user_id=p_actor;
 if p_issuer='https://vjzpljgenxmurntkymho.supabase.co/auth/v1' and not public.tcms3_owner_independent_enabled() then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 if p_global_locked and owner_kind is distinct from 'system_owner' then return jsonb_build_object('error','GLOBAL_LOCKED'); end if;
 select role_name into actor_role from farm_private.dashboard_role_assignments where identity_issuer=p_issuer and portal_user_id=p_actor;
 if owner_kind is not null then editable:=catalog; readable:=catalog;
 elsif actor_role is null or not (actor_role=any(catalog)) then return jsonb_build_object('error','ACCESS_DENIED');
 else
  editable:=case actor_role
   when 'farm_coordinator' then array['production_manager','admin_manager']
   when 'production_manager' then array['production_point_supervisor','farm_technician']
   when 'admin_manager' then array['finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant']
   when 'operations_support_lead' then array['driver','warehouse_assistant']
   when 'facilities_supervisor' then array['cleaning_assistant']
   else array[]::text[] end;
  readable:=array[actor_role] || editable;
  -- Top Management sees all non-sensitive job definitions, not personnel scores.
  if actor_role='top_management' then readable:=catalog; end if;
 end if;
 if p_operation='role.profile.read' then
  if p_payload is distinct from '{}'::jsonb then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  return jsonb_build_object('readableRoles',to_jsonb(readable),'editableRoles',to_jsonb(editable),
    'profiles',coalesce((select jsonb_object_agg(role_name,jsonb_build_object('version',version,'indicators',indicators,'updatedAt',updated_at)) from farm_private.role_kpi_profiles where role_name=any(readable)),'{}'::jsonb));
 end if;
 if p_operation is distinct from 'role.profile.save' then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 if (select count(*) from jsonb_object_keys(p_payload))<>3 or not (p_payload ?& array['role','expectedVersion','indicators']) then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 role_id:=p_payload->>'role';
 if role_id is null or not (role_id=any(editable)) then return jsonb_build_object('error','ACCESS_DENIED'); end if;
 if jsonb_typeof(p_payload->'expectedVersion') is distinct from 'number' or coalesce(p_payload->>'expectedVersion','') !~ '^[0-9]{1,12}$' then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 v:=(p_payload->>'expectedVersion')::bigint;
 items:=p_payload->'indicators';
 if jsonb_typeof(items) is distinct from 'array' then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 if jsonb_array_length(items) not between 1 and 12 then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 for item in select value from jsonb_array_elements(items) loop
  if jsonb_typeof(item) is distinct from 'object' then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  if (select count(*) from jsonb_object_keys(item))<>5 or not (item ?& array['id','title','measure','target','frequency']) then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  if jsonb_typeof(item->'id') is distinct from 'string' or coalesce(item->>'id','') !~ '^[a-zA-Z0-9_-]{1,64}$' or jsonb_typeof(item->'title') is distinct from 'array' or jsonb_typeof(item->'measure') is distinct from 'array' or jsonb_typeof(item->'target') is distinct from 'string' or length(item->>'target')>80 or jsonb_typeof(item->'frequency') is distinct from 'string' or coalesce(item->>'frequency','') not in ('daily','weekly','monthly','quarterly','annual','per_event') then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  if jsonb_array_length(item->'title')<>3 or jsonb_array_length(item->'measure')<>3 then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  if exists(select 1 from jsonb_array_elements(item->'title') x where jsonb_typeof(x) is distinct from 'string' or length(x#>>'{}')>100) or exists(select 1 from jsonb_array_elements(item->'measure') x where jsonb_typeof(x) is distinct from 'string' or length(x#>>'{}')>250) then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
  if not exists(select 1 from jsonb_array_elements_text(item->'title') x where btrim(x)<>'') or not exists(select 1 from jsonb_array_elements_text(item->'measure') x where btrim(x)<>'') then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 end loop;
 if (select count(distinct x->>'id') from jsonb_array_elements(items) x)<>jsonb_array_length(items) then return jsonb_build_object('error','VALIDATION_ERROR'); end if;
 if v=0 then
  insert into farm_private.role_kpi_profiles(role_name,indicators,version) values(role_id,items,1) on conflict do nothing returning version into saved;
 else
  update farm_private.role_kpi_profiles set indicators=items,version=version+1,updated_at=now() where role_name=role_id and version=v returning version into saved;
 end if;
 if saved is null then return jsonb_build_object('error','CONFLICT'); end if;
 insert into farm_private.role_kpi_revisions(role_name,version,indicators,actor_issuer,actor_id,correlation_id) values(role_id,saved,items,p_issuer,p_actor,p_correlation);
 return jsonb_build_object('role',role_id,'version',saved,'indicators',items);
end;
$$;
revoke all on function public.tcms3_role_profiles(text,uuid,boolean,text,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.tcms3_role_profiles(text,uuid,boolean,text,jsonb,uuid) to service_role;
