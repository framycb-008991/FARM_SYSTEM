create or replace function public.tcms3_owner_session_check(p_actor uuid, p_session uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    join auth.sessions s on s.user_id=u.id and s.id=p_session
    join farm_private.protected_owner_bindings b on b.portal_user_id=u.id
      and b.identity_issuer='https://vjzpljgenxmurntkymho.supabase.co/auth/v1'
      and b.binding_kind='module_owner'
    join farm_private.memberships m on m.identity_issuer=b.identity_issuer and m.portal_user_id=b.portal_user_id
    where u.id=p_actor and u.email_confirmed_at is not null
      and u.deleted_at is null and coalesce(u.is_anonymous,false)=false
      and (u.banned_until is null or u.banned_until < now())
      and (s.not_after is null or s.not_after > now())
      and m.state='approved'
  );
$$;
revoke all on function public.tcms3_owner_session_check(uuid,uuid) from public,anon,authenticated;
grant execute on function public.tcms3_owner_session_check(uuid,uuid) to service_role;