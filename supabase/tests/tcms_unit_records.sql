begin;
do $test$
declare i text:='urn:tcms3:unit-test:'||gen_random_uuid(); fin uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid(); ops uuid:=gen_random_uuid(); hr uuid:=gen_random_uuid(); facilities uuid:=gen_random_uuid(); rid text:=gen_random_uuid()::text; other text:=gen_random_uuid()::text; cid uuid:=gen_random_uuid(); r jsonb; p jsonb;
begin
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) select i,u,'approved' from unnest(array[fin,admin,ops,hr,facilities]) u;
 insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values(i,fin,'finance_compliance_lead'),(i,admin,'admin_manager'),(i,ops,'operations_support_lead'),(i,hr,'hr_facility_lead'),(i,facilities,'facilities_supervisor');
 p:=jsonb_build_object('collection','opsProcurementRequests','id',rid,'data','{"date":"2026-12-22","item":"test","quantity":2,"supplier":"test","amountMzn":112.50}'::jsonb);
 r:=public.tcms3_dispatch(i,ops,false,'dashboard.record.submit',p,cid);if r->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'cross unit %',r;end if;
 r:=public.tcms3_dispatch(i,fin,false,'dashboard.record.submit',jsonb_set(p,'{data,amountMzn}','-1'),cid);if r->>'error' is distinct from 'VALIDATION_ERROR' then raise exception 'negative %',r;end if;
 r:=public.tcms3_dispatch(i,fin,false,'dashboard.record.submit',p,cid);if r->'record'->>'status' is distinct from 'v.pendente' or r->'record'->>'createdBy' is distinct from fin::text then raise exception 'create %',r;end if;
 r:=public.tcms3_dispatch(i,fin,false,'dashboard.record.submit',p,cid);if r->>'deduplicated' is distinct from 'true' then raise exception 'retry %',r;end if;
 p:=jsonb_build_object('collection','opsProcurementRequests','id',rid,'decision','v.aprovado','expectedVersion',1);
 r:=public.tcms3_dispatch(i,fin,false,'dashboard.record.review',p,cid);if r->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'self review %',r;end if;
 r:=public.tcms3_dispatch(i,hr,false,'dashboard.record.review',p,cid);if r->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'cross review %',r;end if;
 r:=public.tcms3_dispatch(i,admin,false,'dashboard.record.review',p,cid);if r->'record'->>'status' is distinct from 'v.aprovado' or r->'record'->>'version' is distinct from '2' then raise exception 'approval %',r;end if;
 r:=public.tcms3_dispatch(i,admin,false,'dashboard.record.review',p,cid);if r->>'error' is distinct from 'CONFLICT' then raise exception 'stale review %',r;end if;
 p:=jsonb_build_object('collection','opsInventory','id',other,'data','{"item":"test","category":"test","quantity":1,"unit":"kg","threshold":2}'::jsonb);
 r:=public.tcms3_dispatch(i,ops,false,'dashboard.record.submit',p,cid);if r->'record'->>'status' is distinct from 'v.stock_baixo' then raise exception 'inventory %',r;end if;
 p:=jsonb_build_object('collection','opsHygieneChecklists','id',gen_random_uuid()::text,'data','{"date":"2026-12-22","area":"test","completedPct":101,"status":"v.parcial"}'::jsonb);
 r:=public.tcms3_dispatch(i,hr,false,'dashboard.record.submit',p,cid);if r->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'HR must not have facilities permissions %',r;end if;
 r:=public.tcms3_dispatch(i,facilities,false,'dashboard.record.submit',p,cid);if r->>'error' is distinct from 'VALIDATION_ERROR' then raise exception 'percentage %',r;end if;
 r:=public.tcms3_dispatch(i,facilities,false,'dashboard.record.submit',jsonb_set(p,'{data,completedPct}','98'),cid);if r->'record'->>'version' is distinct from '1' then raise exception 'Facilities create %',r;end if;
 r:=public.tcms3_dispatch(i,fin,false,'dashboard.snapshot','{}',cid);if (r->'records') ? 'opsInventory' then raise exception 'read scope';end if;
 if (select count(*) from farm_private.operation_audit where actor_issuer=i)<>4 then raise exception 'audit count';end if;
end $test$;
rollback;
