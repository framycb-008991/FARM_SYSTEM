-- PROPOSED CENTRAL PORTAL MIGRATION. Do not apply to the Farm project.
-- Requires review and staging tests by the TCMS Portal owner.
alter table public.hr_employees add column employee_serial bigint generated always as identity unique;
alter table public.hr_employees add column employee_number text generated always as
 ('TZ-'||lpad(employee_serial::text,greatest(6,length(employee_serial::text)),'0')) stored unique;
-- Do not expose employee-to-phone mappings to unauthenticated clients.
create table tcms_private.employee_sms_attempts(
 bucket text not null,
 window_start timestamptz not null,
 attempts integer not null default 1 check(attempts>0),
 primary key(bucket,window_start)
);
alter table tcms_private.employee_sms_attempts enable row level security;
revoke all on tcms_private.employee_sms_attempts from public,anon,authenticated;
create function public.core_employee_sms_eligible(p_employee_number text,p_phone text)
returns boolean language plpgsql security definer set search_path='' as $$
declare global_window timestamptz:=date_trunc('minute',now());
 employee_window timestamptz:=date_bin(interval '15 minutes',now(),'2000-01-01 UTC'::timestamptz);
 bumped int;
begin
 if p_employee_number is null or p_employee_number !~ '^TZ-[0-9]{6,18}$' or p_phone is null or p_phone !~ '^\+[1-9][0-9]{7,14}$' then return false;end if;
 -- Global cap limits cost from distributed enumeration. Per-number cap limits repeated messages.
 insert into tcms_private.employee_sms_attempts(bucket,window_start) values('global',global_window)
 on conflict(bucket,window_start) do update set attempts=tcms_private.employee_sms_attempts.attempts+1
 where tcms_private.employee_sms_attempts.attempts<60 returning attempts into bumped;
 if bumped is null then return false;end if;
 bumped:=null;
 insert into tcms_private.employee_sms_attempts(bucket,window_start) values('employee:'||p_employee_number,employee_window)
 on conflict(bucket,window_start) do update set attempts=tcms_private.employee_sms_attempts.attempts+1
 where tcms_private.employee_sms_attempts.attempts<3 returning attempts into bumped;
 if bumped is null then return false;end if;
 delete from tcms_private.employee_sms_attempts where window_start<now()-interval '1 day';
 return exists(select 1 from public.hr_employees e join public.core_profiles p using(user_id) join auth.users u on u.id=p.user_id cross join public.core_system_settings settings
  where e.employee_number=p_employee_number and p.account_status='active' and not p.must_change_password and u.phone_confirmed_at is not null and u.email_confirmed_at is not null
   and regexp_replace(u.phone,'[^0-9]','','g')=substring(p_phone from 2) and settings.id=1
   and (settings.access_enabled or exists(select 1 from public.core_platform_roles r where r.user_id=p.user_id and r.role_code='system_owner')));
end $$;
revoke all on function public.core_employee_sms_eligible(text,text) from public,anon,authenticated;
grant execute on function public.core_employee_sms_eligible(text,text) to service_role;
-- Extend the existing HR-only directory, not the public sign-in path.
do $$ declare d text; begin
 d:=pg_get_functiondef('tcms_private.core_hr_directory(integer)'::regprocedure);
 if position('e.phone,e.work_location,e.employment_status' in d)=0 then raise exception 'Central directory definition changed: review before applying';end if;
 d:=replace(d,'e.phone,e.work_location,e.employment_status','e.employee_number,e.phone,e.work_location,e.employment_status');
 execute d;
end $$;
