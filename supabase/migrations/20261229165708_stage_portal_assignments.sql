-- Only the Farm service may stage verified Portal assignments for review.
create function public.tcms3_stage_assignments(p_issuer text,p_actor uuid,p_targets uuid[])
returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if p_issuer is distinct from 'https://yvrrfedbaugqfgrvnmar.supabase.co/auth/v1'
 or not exists(select 1 from farm_private.protected_owner_bindings b join farm_private.memberships m using(identity_issuer,portal_user_id)
   where b.identity_issuer=p_issuer and b.portal_user_id=p_actor and m.state='approved' and b.binding_kind in ('module_owner','system_owner'))
 or farm_private.has_capability(p_issuer,p_actor,'farm.access.review',null) is not true
 then raise exception 'Farm owner required' using errcode='42501';end if;
 insert into farm_private.memberships(identity_issuer,portal_user_id,state)
 select distinct p_issuer,t,'pending' from unnest(p_targets) t where t<>p_actor
 and not exists(select 1 from farm_private.protected_owner_bindings b where b.identity_issuer=p_issuer and b.portal_user_id=t)
 on conflict do nothing;
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.tcms3_stage_assignments(text,uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.tcms3_stage_assignments(text,uuid,uuid[]) to service_role;
