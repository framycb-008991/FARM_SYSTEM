-- Rollback-only verification. No real users, messages or profiles are created.
begin;
do $$
declare issuer text:='https://directory-test.invalid/auth/v1'; admin uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); request_id uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid(); p jsonb; r jsonb; first_number text; second_number text;
begin
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) values(issuer,admin,'approved'),(issuer,other,'approved');
 insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values(issuer,admin,'administrator'),(issuer,other,'maintenance_technician');
 p:=jsonb_build_object('id',request_id,'fullName','Fictional Employee','email','directory-test@example.invalid','phone',null,'requestedRole','maintenance_technician');
 r:=public.tcms3_staff_registry(issuer,admin,false,'staff.directory.create',p,gen_random_uuid());
 first_number:=r->'employee'->>'employeeNumber';
 if first_number is null or first_number !~ '^TZ-FARM-[0-9]{6,}$' or r->'employee'->>'status' is distinct from 'pending_portal' then raise exception 'Automatic number failed: %',r->>'error';end if;
 r:=public.tcms3_staff_registry(issuer,admin,false,'staff.directory.create',p,gen_random_uuid());
 if r->'employee'->>'employeeNumber' is distinct from first_number then raise exception 'Registration idempotency failed';end if;
 r:=public.tcms3_staff_registry(issuer,admin,false,'staff.directory.create',p||jsonb_build_object('id',second_id),gen_random_uuid());
 if r->>'error' is distinct from 'CONFLICT' then raise exception 'Duplicate contact accepted';end if;
 r:=public.tcms3_staff_registry(issuer,admin,false,'staff.directory.create',p||jsonb_build_object('id',second_id,'email','directory-test2@example.invalid'),gen_random_uuid());second_number:=r->'employee'->>'employeeNumber';
 if second_number is null or second_number=first_number then raise exception 'Second unique number failed';end if;
 if public.tcms3_staff_registry(issuer,other,false,'staff.directory.read','{}',gen_random_uuid())->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Nonadmin can see private contacts';end if;
 if public.tcms3_staff_registry(issuer,other,false,'staff.directory.create',p,gen_random_uuid())->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Nonadmin can register';end if;
 if public.tcms3_staff_registry(issuer,admin,false,'staff.directory.create',p||jsonb_build_object('requestedRole','administrator'),gen_random_uuid())->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Admin can initiate protected registration';end if;
 if public.tcms3_staff_registry(issuer,admin,true,'staff.directory.read','{}',gen_random_uuid())->>'error' is distinct from 'GLOBAL_LOCKED' then raise exception 'Global lock bypassed';end if;
 r:=public.tcms3_dispatch(issuer,admin,false,'dashboard.snapshot','{}',gen_random_uuid());
 if not coalesce(r->'records'->'employeeDirectory' @> jsonb_build_array(jsonb_build_object('id',request_id,'employeeNumber',first_number)),false) then raise exception 'Directory missing from administrator snapshot';end if;
 r:=public.tcms3_dispatch(issuer,other,false,'dashboard.snapshot','{}',gen_random_uuid());
 if r->'authorizedCollections' ? 'employeeDirectory' or r->'records' ? 'employeeDirectory' then raise exception 'Employee contacts leaked in ordinary snapshot';end if;
 if exists(select 1 from farm_private.memberships where portal_user_id in(request_id,second_id)) then raise exception 'Registration unexpectedly grants membership';end if;
end $$;
rollback;
