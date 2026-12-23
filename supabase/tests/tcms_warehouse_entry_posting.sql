do $test$
declare
 i text:='https://warehouse-test.invalid'; lead uuid:=gen_random_uuid(); worker uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid(); hr uuid:=gen_random_uuid();
 sid text:=gen_random_uuid()::text; mid text:=gen_random_uuid()::text; bad text:=gen_random_uuid()::text; cid text:=gen_random_uuid()::text; r jsonb; p jsonb;
begin
 begin
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) values(i,lead,'approved'),(i,worker,'approved'),(i,admin,'approved'),(i,hr,'approved');
 insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values(i,lead,'operations_support_lead'),(i,worker,'warehouse_assistant'),(i,admin,'admin_manager'),(i,hr,'hr_facility_lead');
 r:=public.tcms3_dispatch(i,lead,false,'dashboard.record.submit',jsonb_build_object('collection','opsInventory','id',sid,'data',jsonb_build_object('item','ROLLBACK TEST','category','test','quantity',10,'threshold',3,'unit','kg')),gen_random_uuid());
 if r ? 'error' or r->'record'->>'quantity' is distinct from '10' then raise exception 'inventory setup %',r; end if;
 r:=public.tcms3_dispatch(i,worker,false,'dashboard.snapshot', '{}'::jsonb,gen_random_uuid());
 if not (r->'authorizedCollections' ? 'inventoryStockOptions') or r->'authorizedCollections' ? 'opsInventory' or not exists(select 1 from jsonb_array_elements(r->'records'->'inventoryStockOptions') a where a->>'id'=sid and not (a ? 'quantity')) then raise exception 'catalog scope %',r;end if;
 p:=jsonb_build_object('collection','opsEntries','id',mid,'formId','stock_movement','data',jsonb_build_object('inventoryId',sid,'date','2026-12-23','type','v.saida','quantity',3));
 r:=public.tcms3_dispatch(i,worker,false,'dashboard.record.submit',p,gen_random_uuid());
 if r->'record'->>'reviewStatus' is distinct from 'pending_review' then raise exception 'entry submit %',r;end if;
 r:=public.tcms3_dispatch(i,worker,false,'dashboard.record.submit',p,gen_random_uuid());
 if r->>'deduplicated' is distinct from 'true' then raise exception 'dedup %',r;end if;
 if (select data->>'quantity' from farm_private.dashboard_records where record_id=sid) is distinct from '10' then raise exception 'premature posting';end if;
 p:=jsonb_build_object('collection','opsEntries','id',mid,'decision','approved','expectedVersion',1);
 r:=public.tcms3_dispatch(i,worker,false,'dashboard.record.review',p,gen_random_uuid());
 if r->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'self review %',r;end if;
 r:=public.tcms3_dispatch(i,hr,false,'dashboard.record.review',p,gen_random_uuid());
 if r->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'wrong role %',r;end if;
 r:=public.tcms3_dispatch(i,lead,false,'dashboard.record.review',p,gen_random_uuid());
 if r->'record'->>'reviewStatus' is distinct from 'approved' or (r->'record'->>'balance')::numeric is distinct from 7 or r->'ledgerRecord'->>'sourceEntryId' is distinct from mid or r->'ledgerRecord'->>'createdBy' is distinct from worker::text or (r->'inventoryRecord'->>'quantity')::numeric is distinct from 7 then raise exception 'posting %',r;end if;
 r:=public.tcms3_dispatch(i,lead,false,'dashboard.record.review',p,gen_random_uuid());
 if r->>'error' is distinct from 'CONFLICT' then raise exception 'repeat review %',r;end if;
 p:=jsonb_build_object('collection','opsEntries','id',bad,'formId','stock_movement','data',jsonb_build_object('inventoryId',sid,'date','2026-12-23','type','v.saida','quantity',8));
 r:=public.tcms3_dispatch(i,worker,false,'dashboard.record.submit',p,gen_random_uuid());
 if r->'record'->>'reviewStatus' is distinct from 'pending_review' then raise exception 'excess withdrawal submit %',r;end if;
 p:=jsonb_build_object('collection','opsEntries','id',bad,'decision','approved','expectedVersion',1);
 r:=public.tcms3_dispatch(i,admin,false,'dashboard.record.review',p,gen_random_uuid());
 if r->>'error' is distinct from 'CONFLICT' or exists(select 1 from farm_private.dashboard_records where collection='opsWarehouseLedger' and record_id=bad) or (select data->>'reviewStatus' from farm_private.dashboard_records where collection='opsEntries' and record_id=bad) is distinct from 'pending_review' then raise exception 'failed posting not atomic %',r;end if;
 r:=public.tcms3_dispatch(i,admin,false,'dashboard.record.review',p||'{"decision":"flagged"}'::jsonb,gen_random_uuid());
 if r->'record'->>'reviewStatus' is distinct from 'flagged' or r ? 'ledgerRecord' then raise exception 'flag posting %',r;end if;
 p:=jsonb_build_object('collection','opsEntries','id',cid,'formId','daily_count','data',jsonb_build_object('inventoryId',sid,'date','2026-12-23','countedQty',6));
 r:=public.tcms3_dispatch(i,worker,false,'dashboard.record.submit',p,gen_random_uuid());
 if (r->'record'->'data'->>'expectedQty')::numeric is distinct from 7 or (r->'record'->'data'->>'variance')::numeric is distinct from -1 then raise exception 'physical count %',r;end if;
 r:=public.tcms3_dispatch(i,admin,false,'dashboard.record.review',jsonb_build_object('collection','opsEntries','id',cid,'decision','approved','expectedVersion',1),gen_random_uuid());
 if r->'record'->>'reviewStatus' is distinct from 'approved' or r ? 'ledgerRecord' or (select (data->>'quantity')::numeric from farm_private.dashboard_records where record_id=sid) is distinct from 7 then raise exception 'count changed stock %',r;end if;
 if has_function_privilege('authenticated','farm_private.dashboard_warehouse_entry_write(text,uuid,text,jsonb,uuid)','execute') or has_function_privilege('anon','farm_private.dashboard_warehouse_entry_write(text,uuid,text,jsonb,uuid)','execute') then raise exception 'private function exposed';end if;
 raise sqlstate 'P0099';
 exception when sqlstate 'P0099' then null;
 end;
 if exists(select 1 from farm_private.dashboard_records where record_id in(sid,mid,bad,cid)) or exists(select 1 from farm_private.memberships where identity_issuer=i) then raise exception 'rollback failed';end if;
end $test$;