do $test$
declare i text:='urn:tcms3:production-test:'||gen_random_uuid(); suite text:=left(gen_random_uuid()::text,8); manager uuid:=gen_random_uuid(); tech uuid:=gen_random_uuid(); read_only uuid:=gen_random_uuid(); farm uuid; p uuid; q uuid; fid text:='synthetic-'||gen_random_uuid()::text; other text:='synthetic-'||gen_random_uuid()::text; r jsonb; row jsonb;
begin
 begin
 insert into farm_private.farms(code,name) values(suite,'ROLLBACK TEST') returning id into farm;
 insert into farm_private.production_points(farm_id,code,name) values(farm,'P','ROLLBACK P') returning id into p;
 insert into farm_private.production_points(farm_id,code,name) values(farm,'Q','ROLLBACK Q') returning id into q;
 insert into farm_private.plots(id,production_point_id,name,geometry,area_hectares,status,created_by,updated_by) values
 (fid,p,'ROLLBACK TEST','{"type":"Polygon","coordinates":[[[0,0],[0.001,0],[0.001,0.001],[0,0]]]}'::jsonb,1,'active','ROLLBACK TEST','ROLLBACK TEST'),
 (other,q,'ROLLBACK TEST','{"type":"Polygon","coordinates":[[[0,0],[0.001,0],[0.001,0.001],[0,0]]]}'::jsonb,2,'active','ROLLBACK TEST','ROLLBACK TEST');
 insert into farm_private.crop_records(id,plot_id,crop_type,variety,planting_date,stage,updated_by) values('CR-'||fid,fid,'Synthetic Moringa','Synthetic','2026-12-01','stages.vegetative','ROLLBACK TEST'),('CR-'||other,other,'Synthetic other',null,null,null,'ROLLBACK TEST');
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) select i,u,'approved' from unnest(array[manager,tech,read_only]) u;
 insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values(i,manager,'production_manager'),(i,tech,'farm_technician'),(i,read_only,'top_management');
 insert into farm_private.membership_grants(identity_issuer,portal_user_id,capability,production_point_id) values(i,manager,'farm.points.read',p),(i,manager,'farm.plots.read',p),(i,tech,'farm.points.read',p),(i,tech,'farm.plots.read',p),(i,read_only,'farm.points.read',p);
 r:=public.tcms3_dispatch(i,manager,false,'dashboard.snapshot','{}',gen_random_uuid());
 select x into row from jsonb_array_elements(r->'records'->'fields') x where x->>'id'=fid;
 if row->>'cropType' is distinct from 'Synthetic Moringa' or row->>'locationName' is distinct from 'ROLLBACK P' or row?'yieldForecastKg' or row?'assignedTechId' then raise exception 'mapped field projection failed';end if;
 select x into row from jsonb_array_elements(r->'records'->'cropCycles') x where x->>'id'='CR-'||fid;
 if row->>'plantingDate' is distinct from '2026-12-01' or row->>'stageKey' is distinct from 'stages.vegetative' or row?'progressPercent' or row?'expectedHarvestDate' then raise exception 'current crop projection failed';end if;
 if exists(select 1 from jsonb_array_elements(r->'records'->'fields') x where x->>'id'=other) or exists(select 1 from jsonb_array_elements(r->'records'->'cropCycles') x where x->>'id'='CR-'||other) then raise exception 'cross-point read';end if;
 r:=public.tcms3_dispatch(i,tech,false,'dashboard.snapshot','{}',gen_random_uuid());if r->'records'?'fields' or r->'records'?'cropCycles' then raise exception 'unassigned technician read';end if;
 r:=public.tcms3_dispatch(i,read_only,false,'dashboard.snapshot','{}',gen_random_uuid());if r->'records'?'fields' then raise exception 'missing plot read grant';end if;
 raise sqlstate 'P0099' using message='rollback synthetic projection tests';
 exception when sqlstate 'P0099' then null;
 end;
 if exists(select 1 from farm_private.plots where id in(fid,other)) or exists(select 1 from farm_private.memberships where identity_issuer=i) then raise exception 'rollback failed';end if;
end $test$;
