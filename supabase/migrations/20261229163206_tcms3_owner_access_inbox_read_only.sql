-- Read-only mirror of the authoritative Portal request inbox for the independently verified module owner.
-- No role or membership mutation; approvals remain on the central authenticated Portal.
create function public.tcms3_owner_access_inbox(p_actor uuid,p_session uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
 local_i constant text:='https://vjzpljgenxmurntkymho.supabase.co/auth/v1';
 portal_i constant text:='https://yvrrfedbaugqfgrvnmar.supabase.co/auth/v1';
 portal_owner uuid;
 total bigint;
 rows jsonb;
begin
 if not public.tcms3_owner_session_check(p_actor,p_session) or not public.tcms3_owner_independent_enabled() then
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 select b.portal_user_id into portal_owner from farm_private.protected_owner_bindings b
 where b.binding_kind='module_owner' and b.identity_issuer=portal_i;
 if portal_owner is null or not farm_private.same_actor(local_i,p_actor,portal_i,portal_owner)
 or not farm_private.has_capability(portal_i,portal_owner,'farm.access.review',null) then
  return jsonb_build_object('error','ACCESS_DENIED');
 end if;
 select count(*) into total from farm_private.memberships m
 where m.identity_issuer=portal_i and m.state='pending'
 and not exists(select 1 from farm_private.protected_owner_bindings b where b.identity_issuer=m.identity_issuer and b.portal_user_id=m.portal_user_id);
 select coalesce(jsonb_agg(to_jsonb(q) order by q."requestedAt",q.user_id),'[]'::jsonb) into rows from (
  select m.portal_user_id user_id,m.state,m.version,m.updated_at "requestedAt"
  from farm_private.memberships m where m.identity_issuer=portal_i and m.state='pending'
  and not exists(select 1 from farm_private.protected_owner_bindings b where b.identity_issuer=m.identity_issuer and b.portal_user_id=m.portal_user_id)
  order by m.updated_at,m.portal_user_id limit 100
 ) q;
 return jsonb_build_object('pendingCount',total,'rows',rows,'hasMore',total>100);
end $$;
revoke all on function public.tcms3_owner_access_inbox(uuid,uuid) from public,anon,authenticated;
grant execute on function public.tcms3_owner_access_inbox(uuid,uuid) to service_role;
