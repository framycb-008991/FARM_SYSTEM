begin;
do $test$
declare i text:='urn:tcms3:test:'||gen_random_uuid()::text; a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); f uuid; p uuid; q uuid; cid uuid:=gen_random_uuid(); pid text:=gen_random_uuid()::text; r jsonb; payload jsonb;
begin
 if has_function_privilege('anon','public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid)','EXECUTE') or has_function_privilege('authenticated','public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid)','EXECUTE') or not has_function_privilege('service_role','public.tcms3_dispatch(text,uuid,boolean,text,jsonb,uuid)','EXECUTE') then raise exception 'RPC privilege test failed'; end if;
 insert into farm_private.farms(code,name) values('test-'||left(gen_random_uuid()::text,8),'Synthetic test farm') returning id into f;
 insert into farm_private.production_points(farm_id,code,name) values(f,'A','Synthetic A') returning id into p;
 insert into farm_private.production_points(farm_id,code,name) values(f,'B','Synthetic B') returning id into q;
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) values(i,a,'approved'),(i,b,'approved');
 insert into farm_private.membership_grants(identity_issuer,portal_user_id,capability,production_point_id) select i,a,cap,p from unnest(array['farm.points.read','farm.plots.read','farm.plots.create','farm.plots.update']) cap;
 insert into farm_private.membership_grants(identity_issuer,portal_user_id,capability,production_point_id) values(i,b,'farm.points.read',q),(i,b,'farm.plots.read',q);
 r:=public.tcms3_dispatch(i,outsider,false,'access.request','{}',cid); if r->>'state' is distinct from 'pending' then raise exception 'pending request test failed: %',r; end if;
 r:=public.tcms3_dispatch(i,outsider,false,'plots.read','{}',cid); if r->>'error' is distinct from 'ACCESS_PENDING' then raise exception 'pending read denial failed: %',r; end if;
 r:=public.tcms3_dispatch(i,a,true,'plots.read','{}',cid); if r->>'error' is distinct from 'GLOBAL_LOCKED' then raise exception 'global lock test failed: %',r; end if;
 r:=public.tcms3_dispatch(i,a,false,'points.read','{}',cid); if jsonb_array_length(r)<>1 or r->0->>'id' is distinct from p::text then raise exception 'point scope test failed: %',r; end if;
 payload:=jsonb_build_object('id',pid,'productionPointId',q,'name','Synthetic plot','geometry','{"type":"Polygon","coordinates":[[[34,-19],[34.001,-19],[34.001,-19.001],[34,-19.001]]]}'::jsonb,'status','on-track','areaHectares',999999,'crop',jsonb_build_object('cropType','test'));
 r:=public.tcms3_dispatch(i,a,false,'plots.create',payload,cid); if r->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'cross-point write test failed: %',r; end if;
 payload:=jsonb_set(payload,'{productionPointId}',to_jsonb(p));
 r:=public.tcms3_dispatch(i,a,false,'plots.create',payload,cid); if r->'plot'->>'id' is distinct from pid or (r->'plot'->>'areaHectares')::numeric not between 1 and 2 or r->'plot'->'crop'->>'cropType' is distinct from 'test' then raise exception 'create and calculated area test failed: %',r; end if;
 r:=public.tcms3_dispatch(i,a,false,'plots.create',payload,cid); if r->>'deduplicated' is distinct from 'true' then raise exception 'idempotency failed: %',r; end if;
 r:=public.tcms3_dispatch(i,b,false,'plots.read','{}',cid); if jsonb_array_length(r->'plots')<>0 then raise exception 'cross-point read failed: %',r; end if;
 r:=public.tcms3_dispatch(i,a,false,'plots.update',jsonb_build_object('id',pid,'expectedVersion',99,'name','changed'),cid); if r->>'error' is distinct from 'CONFLICT' then raise exception 'version conflict failed: %',r; end if;
 r:=public.tcms3_dispatch(i,a,false,'plots.update',jsonb_build_object('id',pid,'expectedVersion',1,'name','changed'),cid); if r->'plot'->>'name' is distinct from 'changed' or r->'plot'->>'version' is distinct from '2' then raise exception 'update failed: %',r; end if;
 if (select count(*) from farm_private.operation_audit where actor_issuer=i and target_id=pid)<>2 then raise exception 'audit test failed'; end if;
 update farm_private.memberships set state='revoked' where identity_issuer=i and portal_user_id=a;
 r:=public.tcms3_dispatch(i,a,false,'plots.read','{}',cid); if r->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'revocation test failed: %',r; end if;
end $test$;
rollback;