-- Live verification: synthetic memberships, grants and records are rolled back.
begin;
do $$
declare
 issuer text:='https://workspace-test.invalid/auth/v1';
 coord uuid:=gen_random_uuid(); supervisor uuid:=gen_random_uuid(); facility uuid:=gen_random_uuid();
 tech uuid:=gen_random_uuid(); tech2 uuid:=gen_random_uuid(); auditor uuid:=gen_random_uuid(); hr uuid:=gen_random_uuid();
 cleaner uuid:=gen_random_uuid(); cook uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid();
 a uuid; b uuid; ticket text:=gen_random_uuid()::text; task text:=gen_random_uuid()::text; meal text:=gen_random_uuid()::text;
 report_a text:='test-'||gen_random_uuid()::text; report_b text:='test-'||gen_random_uuid()::text;
 field_a text:='test-'||gen_random_uuid()::text; field_b text:='test-'||gen_random_uuid()::text;
 resp jsonb; other_key text; tech_key text; o record; v bigint; item jsonb:='[{"id":"test","title":["Synthetic","",""],"measure":["Test only","",""],"target":"","frequency":"monthly"}]';
begin
 select id into a from farm_private.production_points where active order by code limit 1;
 select id into b from farm_private.production_points where active and id<>a order by code limit 1;
 if a is null or b is null then raise exception 'Two test production points required'; end if;
 insert into farm_private.memberships(identity_issuer,portal_user_id,state) select issuer,x,'approved' from unnest(array[coord,supervisor,facility,tech,tech2,auditor,hr,cleaner,cook,admin]) x;
 insert into farm_private.dashboard_role_assignments(identity_issuer,portal_user_id,role_name) values
 (issuer,coord,'farm_coordinator'),(issuer,supervisor,'production_point_supervisor'),(issuer,facility,'facilities_supervisor'),(issuer,tech,'maintenance_technician'),(issuer,tech2,'maintenance_technician'),(issuer,auditor,'system_auditor'),(issuer,hr,'hr_facility_lead'),(issuer,cleaner,'cleaning_assistant'),(issuer,cook,'cook'),(issuer,admin,'administrator');
 insert into farm_private.membership_grants(identity_issuer,portal_user_id,capability,production_point_id) values
 (issuer,supervisor,'farm.points.read',a),(issuer,supervisor,'farm.plots.read',a),(issuer,supervisor,'farm.plots.create',a),(issuer,coord,'farm.points.read',a),(issuer,auditor,'farm.points.read',a);
 insert into farm_private.dashboard_records(collection,record_id,production_point_id,data,source_ref,import_state) values
 ('fields',field_a,a,jsonb_build_object('name','Synthetic A'),'test-only','verified'),
 ('fields',field_b,b,jsonb_build_object('name','Synthetic B'),'test-only','verified');
 insert into farm_private.dashboard_records(collection,record_id,production_point_id,subject_issuer,subject_id,data,source_ref,import_state) values
 ('fieldReports',report_a,a,issuer,tech,jsonb_build_object('fieldId',field_a,'reportType','inspection','reviewStatus','pending_review','data',jsonb_build_object('notes','Synthetic')),'test-only','verified'),
 ('fieldReports',report_b,b,issuer,tech,jsonb_build_object('fieldId',field_b,'reportType','inspection','reviewStatus','approved','data',jsonb_build_object('notes','Synthetic')),'test-only','verified');
 resp:=public.tcms3_dispatch(issuer,supervisor,false,'dashboard.snapshot','{}',gen_random_uuid());
 if resp->>'role' is distinct from 'production_point_supervisor' or not coalesce(resp->'records'->'fieldReports' @> jsonb_build_array(jsonb_build_object('id',report_a)),false) or coalesce(resp->'records'->'fieldReports' @> jsonb_build_array(jsonb_build_object('id',report_b)),false) then raise exception 'Production point scoping failed: %',resp->>'error'; end if;
 if public.tcms3_dispatch(issuer,supervisor,false,'plots.create','{}',gen_random_uuid())->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Supervisor write grant not denied'; end if;
 resp:=public.tcms3_dispatch(issuer,coord,false,'dashboard.snapshot','{}',gen_random_uuid());
 if not (resp->'authorizedCollections' ? 'coordinationSummary') or (resp->'authorizedCollections' ? 'fieldReports') or (resp->'authorizedCollections' ? 'opsWellbeingNotes') then raise exception 'Coordinator sensitive records exposed'; end if;
 resp:=public.tcms3_dispatch(issuer,facility,false,'dashboard.record.submit',jsonb_build_object('collection','opsMaintenanceTickets','id',ticket,'data',jsonb_build_object('date','2026-12-26','location','Synthetic','task','Test','priority','v.baixa','status','v.agendado')),gen_random_uuid());
 if resp->'record'->>'id' is distinct from ticket then raise exception 'Facility ticket create failed: %',resp->>'error'; end if;
 tech_key:='MT-'||md5(jsonb_build_array(issuer,tech)::text);
 other_key:='MT-'||md5(jsonb_build_array(issuer,tech2)::text);
 resp:=public.tcms3_dispatch(issuer,facility,false,'dashboard.snapshot','{}',gen_random_uuid());
 if not coalesce(resp->'records'->'maintenanceAssignees' @> jsonb_build_array(jsonb_build_object('id',tech_key)),false) then raise exception 'Roster missing technician'; end if;
 resp:=public.tcms3_dispatch(issuer,facility,false,'dashboard.record.review',jsonb_build_object('collection','opsMaintenanceTickets','id',ticket,'decision','assign','assigneeKey',tech_key,'expectedVersion',1),gen_random_uuid());
 if resp->'record'->>'assigneeKey' is distinct from tech_key or resp->'record'->>'status' is distinct from 'v.em_curso' then raise exception 'Assign failed: %',resp->>'error';end if;
 resp:=public.tcms3_dispatch(issuer,facility,false,'dashboard.record.review',jsonb_build_object('collection','opsMaintenanceTickets','id',ticket,'decision','close','expectedVersion',2),gen_random_uuid());
 if resp->>'error' is distinct from 'CONFLICT' then raise exception 'Close without evidence permitted'; end if;
 resp:=public.tcms3_dispatch(issuer,tech2,false,'dashboard.snapshot','{}',gen_random_uuid());
 if coalesce(resp->'records'->'opsMaintenanceTickets' @> jsonb_build_array(jsonb_build_object('id',ticket)),false) then raise exception 'Other technician sees assigned ticket'; end if;
 resp:=public.tcms3_dispatch(issuer,tech2,false,'dashboard.record.submit',jsonb_build_object('collection','opsEntries','id',gen_random_uuid(),'formId','maintenance_work_log','data',jsonb_build_object('location','Synthetic','task','Test','ticketRef',ticket,'minutes',20,'materials','None','status','v.concluido')),gen_random_uuid());
 if resp->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Other technician can claim assignment'; end if;
 
 resp:=public.tcms3_dispatch(issuer,tech,false,'dashboard.record.submit',jsonb_build_object('collection','opsEntries','id',task,'formId','maintenance_work_log','data',jsonb_build_object('location','Synthetic','task','Test','ticketRef',ticket,'minutes',20,'materials','None','status','v.concluido')),gen_random_uuid());
 if resp->'record'->>'id' is distinct from task then raise exception 'Technician work log failed: %',resp->>'error'; end if;
 resp:=public.tcms3_dispatch(issuer,tech2,false,'dashboard.snapshot','{}',gen_random_uuid());
 if coalesce(resp->'records'->'opsEntries' @> jsonb_build_array(jsonb_build_object('id',task)),false) then raise exception 'Technician sees another employee work log'; end if;
 resp:=public.tcms3_dispatch(issuer,tech,false,'dashboard.record.review',jsonb_build_object('collection','opsEntries','id',task,'decision','approved','expectedVersion',1),gen_random_uuid());
 if resp->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Self approval allowed'; end if;
 resp:=public.tcms3_dispatch(issuer,cook,false,'dashboard.record.submit',jsonb_build_object('collection','opsEntries','id',meal,'formId','meal_served','data',jsonb_build_object('meal','v.almoco','servings',1)),gen_random_uuid());
 if resp->'record'->>'id' is distinct from meal then raise exception 'Existing cook workflow regressed: %',resp->>'error'; end if;
 resp:=public.tcms3_dispatch(issuer,facility,false,'dashboard.snapshot','{}',gen_random_uuid());
 if not coalesce(resp->'records'->'opsEntries' @> jsonb_build_array(jsonb_build_object('id',task)),false) or coalesce(resp->'records'->'opsEntries' @> jsonb_build_array(jsonb_build_object('id',meal)),false) or (resp->'authorizedCollections' ? 'opsWellbeingNotes') then raise exception 'Facilities access scope failed'; end if;
 resp:=public.tcms3_dispatch(issuer,facility,false,'dashboard.record.review',jsonb_build_object('collection','opsEntries','id',meal,'decision','approved','expectedVersion',1),gen_random_uuid());
 if resp->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Facilities approved kitchen entry'; end if;
 resp:=public.tcms3_dispatch(issuer,facility,false,'dashboard.record.review',jsonb_build_object('collection','opsEntries','id',task,'decision','approved','expectedVersion',1),gen_random_uuid());
 if resp->'record'->>'reviewStatus' is distinct from 'approved' then raise exception 'Facilities review failed: %',resp->>'error'; end if;
 resp:=public.tcms3_dispatch(issuer,facility,false,'dashboard.record.review',jsonb_build_object('collection','opsMaintenanceTickets','id',ticket,'decision','close','expectedVersion',2),gen_random_uuid());
 if resp->'record'->>'status' is distinct from 'v.concluido' or resp->'record'->>'completionLogId' is distinct from task then raise exception 'Close with approved work failed: %',resp->>'error'; end if;
 resp:=public.tcms3_dispatch(issuer,facility,false,'dashboard.record.review',jsonb_build_object('collection','opsMaintenanceTickets','id',ticket,'decision','assign','assigneeKey',other_key,'expectedVersion',3),gen_random_uuid());
 if resp->>'error' is distinct from 'CONFLICT' then raise exception 'Closed ticket can be reassigned'; end if;
 
 resp:=public.tcms3_dispatch(issuer,hr,false,'dashboard.snapshot','{}',gen_random_uuid());
 if (resp->'authorizedCollections' ? 'opsMaintenanceTickets') or (resp->'authorizedCollections' ? 'opsEntries') or not (resp->'authorizedCollections' ? 'opsFirstAidLogs') then raise exception 'HR facilities split failed'; end if;
 if public.tcms3_dispatch(issuer,hr,false,'dashboard.record.submit',jsonb_build_object('collection','opsMaintenanceTickets','id',gen_random_uuid()),gen_random_uuid())->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'HR can write facilities records'; end if;
 resp:=public.tcms3_dispatch(issuer,auditor,false,'dashboard.snapshot','{}',gen_random_uuid());
 if resp->'authorizedCollections' is distinct from '["systemAuditEvents"]'::jsonb or not coalesce(resp->'records'->'systemAuditEvents' @> jsonb_build_array(jsonb_build_object('targetId',task,'action','dashboard.record.review')),false) then raise exception 'Independent auditor actual audit not available'; end if;
 if public.tcms3_dispatch(issuer,auditor,false,'points.read','{}',gen_random_uuid())->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Auditor read other data'; end if;
 if public.tcms3_dispatch(issuer,auditor,false,'dashboard.record.submit','{}',gen_random_uuid())->>'error' is distinct from 'ACCESS_DENIED' then raise exception 'Auditor write allowed'; end if;
 resp:=public.tcms3_dispatch(issuer,admin,false,'dashboard.snapshot','{}',gen_random_uuid());
 if (resp->'authorizedCollections' ? 'systemAuditEvents') or (resp->'authorizedCollections' ? 'auditLogs') then raise exception 'Administrator retained independent audit access'; end if;
 resp:=public.tcms3_role_profiles(issuer,facility,false,'role.profile.read','{}',gen_random_uuid());
 if not coalesce(resp->'editableRoles' ? 'maintenance_technician',false) or not coalesce(resp->'editableRoles' ? 'cleaning_assistant',false) or coalesce(resp->'editableRoles' ? 'finance_compliance_lead',false) then raise exception 'Facilities KPI scope failed'; end if;
 v:=coalesce((resp->'profiles'->'maintenance_technician'->>'version')::bigint,0);
 resp:=public.tcms3_role_profiles(issuer,facility,false,'role.profile.save',jsonb_build_object('role','maintenance_technician','expectedVersion',v,'indicators',item),gen_random_uuid());
 if (resp->>'version')::bigint is distinct from v+1 then raise exception 'Facilities KPI writer failed'; end if;
 if public.tcms3_dispatch(issuer,facility,true,'dashboard.snapshot','{}',gen_random_uuid())->>'error' is distinct from 'GLOBAL_LOCKED' then raise exception 'Global lock bypassed'; end if;
 select identity_issuer,portal_user_id into o from farm_private.protected_owner_bindings where binding_kind='module_owner' limit 1;
 if not found then raise exception 'Protected owner not found'; end if;
 resp:=public.tcms3_dispatch(o.identity_issuer,o.portal_user_id,false,'dashboard.snapshot','{"role":"administrator"}',gen_random_uuid());
 if resp->>'ownerKind' is distinct from 'module_owner' or jsonb_array_length(resp->'roles') is distinct from 17 then raise exception 'Owner cannot reach all roles'; end if;
end $$;
rollback;
