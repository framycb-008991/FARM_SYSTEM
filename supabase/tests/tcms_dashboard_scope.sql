begin;
do $test$
declare i text:='urn:tcms3:synthetic:'||gen_random_uuid(); f uuid; p uuid; q uuid; tech uuid:=gen_random_uuid(); lead uuid:=gen_random_uuid(); finance uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); corr uuid:=gen_random_uuid(); r jsonb; prefix text:=left(gen_random_uuid()::text,8); 
begin
 if has_table_privilege('anon','farm_private.dashboard_records','SELECT') or has_table_privilege('authenticated','farm_private.dashboard_records','SELECT') or has_function_privilege('authenticated','farm_private.dashboard_snapshot(text,uuid,text)','EXECUTE') then raise exception 'direct privilege'; end if;
 insert into farm_private.farms(code,name) values(prefix,'Synthetic only') returning id into f;
 insert into farm_private.production_points(farm_id,code,name) values(f,'P','Synthetic P') returning id into p;
 insert into farm_private.production_points(farm_id,code,name) values(f,'Q','Synthetic Q') returning id into q;
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) select i,u,'approved' from unnest(array[tech,lead,finance,manager,driver,other]) u;
 insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values(i,tech,'farm_technician'),(i,lead,'hr_facility_lead'),(i,finance,'finance_compliance_lead'),(i,manager,'top_management'),(i,driver,'driver');
 insert into farm_private.membership_grants(identity_issuer,portal_user_id,capability,production_point_id) values(i,tech,'farm.points.read',p),(i,manager,'farm.points.read',p);
 insert into farm_private.dashboard_records(collection,record_id,production_point_id,unit_code,subject_issuer,subject_id,data,source_ref,import_state) values
 ('fields',prefix||'-own',p,null,i,tech,'{"name":"synthetic own"}','test','verified'),
 ('fields',prefix||'-other',p,null,i,other,'{"name":"synthetic other"}','test','verified'),
 ('fields',prefix||'-pointq',q,null,i,tech,'{"name":"synthetic other point"}','test','verified'),
 ('fields',prefix||'-quarantine',p,null,i,tech,'{"name":"synthetic quarantined"}','test','quarantined'),
 ('fieldReports',prefix||'-rep',p,null,i,tech,'{"technicianId":"forged"}','test','verified'),
 ('fieldReports',prefix||'-rep-other',p,null,i,other,'{}','test','verified'),
 ('climateAlerts',prefix||'-climate',p,null,null,null,'{"severity":"critical","fieldId":"unassigned"}','test','verified'),
 ('opsPayments',prefix||'-payment',null,'finance',null,null,'{"amount":1}','test','verified'),
 ('opsWellbeingNotes',prefix||'-wellness',null,'hr_services',null,null,'{"note":"synthetic private"}','test','verified'),
 ('opsEntries',prefix||'-driver',null,'operations',i,driver,'{"submittedBy":"forged","unit":"hr_services"}','test','verified'),
 ('opsEntries',prefix||'-other-entry',null,'operations',i,other,'{}','test','verified'),
 ('opsEntries',prefix||'-hr-entry',null,'hr_services',i,other,'{}','test','verified');
 r:=public.tcms3_dispatch(i,tech,false,'dashboard.snapshot','{}',corr);
 if r->>'role'<>'farm_technician' or jsonb_array_length(r->'records'->'fields')<>1 or r->'records'->'fields'->0->>'id'<>prefix||'-own' or jsonb_array_length(r->'records'->'fieldReports')<>1 or r->'records'->'fieldReports'->0->>'technicianId'<>tech::text or (r->'records')?'climateAlerts' then raise exception 'technician isolation failed: %',r;end if;
 r:=public.tcms3_dispatch(i,tech,false,'dashboard.snapshot','{"role":"administrator"}',corr);if r->>'error'<>'ACCESS_DENIED' then raise exception 'role forgery';end if;
 r:=public.tcms3_dispatch(i,manager,false,'dashboard.snapshot','{}',corr);if jsonb_array_length(r->'records'->'fields')<>2 or (r->'records')?'climateAlerts' or (r->'records')?'fieldReports' then raise exception 'top management scope: %',r;end if;
 r:=public.tcms3_dispatch(i,finance,false,'dashboard.snapshot','{}',corr);if not ((r->'records')?'opsPayments') or (r->'records')?'opsWellbeingNotes' then raise exception 'finance scope';end if;
 r:=public.tcms3_dispatch(i,lead,false,'dashboard.snapshot','{}',corr);if not ((r->'records')?'opsWellbeingNotes') or (r->'records')?'opsPayments' or jsonb_array_length(r->'records'->'opsEntries')<>1 then raise exception 'HR scope: %',r;end if;
 r:=public.tcms3_dispatch(i,driver,false,'dashboard.snapshot','{}',corr);if jsonb_array_length(r->'records'->'opsEntries')<>1 or r->'records'->'opsEntries'->0->>'submittedBy'<>driver::text or r->'records'->'opsEntries'->0->>'unit'<>'operations' then raise exception 'driver scope: %',r;end if;
 r:=public.tcms3_dispatch(i,other,false,'dashboard.snapshot','{}',corr);if r->>'error'<>'ACCESS_DENIED' then raise exception 'unassigned role';end if;
 r:=public.tcms3_dispatch(i,tech,true,'dashboard.snapshot','{}',corr);if r->>'error'<>'GLOBAL_LOCKED' then raise exception 'global lock';end if;
 update farm_private.memberships set state='revoked' where identity_issuer=i and portal_user_id=tech;
 r:=public.tcms3_dispatch(i,tech,false,'dashboard.snapshot','{}',corr);if r->>'error'<>'ACCESS_DENIED' then raise exception 'revocation';end if;
end $test$;
rollback;