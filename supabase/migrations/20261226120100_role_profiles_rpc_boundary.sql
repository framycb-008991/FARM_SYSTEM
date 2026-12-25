-- Private schema is intentionally not visible to the service_role. Match the existing dispatch RPC boundary.
alter function public.tcms3_role_profiles(text,uuid,boolean,text,jsonb,uuid) security definer;
revoke all on function public.tcms3_role_profiles(text,uuid,boolean,text,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.tcms3_role_profiles(text,uuid,boolean,text,jsonb,uuid) to service_role;
-- Direct access to private KPI tables is not needed by the service role.
revoke all on farm_private.role_kpi_profiles, farm_private.role_kpi_revisions from service_role;
