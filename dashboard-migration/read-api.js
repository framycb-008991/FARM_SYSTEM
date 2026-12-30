/* Production-only dashboard adapter for the preserved dashboard. No local login, token or demo records. */
(function(global){
'use strict';
const OWNER_MODE=/^\/FARM_SYSTEM\/owner-dashboard\/(?:index\.html)?$/.test(global.location?.pathname||'');
const ORIGIN=OWNER_MODE?'https://framycb-008991.github.io':'https://fernandocossa-bot.github.io',ROLES=["top_management","farm_technician","production_manager","administrator","admin_manager","finance_compliance_lead","operations_support_lead","hr_facility_lead","driver","warehouse_assistant","cook","cleaning_assistant","farm_coordinator","production_point_supervisor","facilities_supervisor","maintenance_technician","system_auditor"],COLLECTIONS=["employees","auditLogs","fields","cropCycles","cropCycleChanges","cropCycleOptions","fieldReports","yieldData","harvestSummary","weatherReadings","climateSummary","fireHotspots","fireDangerReadings","climateAlerts","scorecards","opsBudgetLines","opsPayments","opsCostEntries","opsProcurementRequests","opsStockReconciliations","opsCashReconciliations","opsFinancialReports","opsDocuments","opsInventory","opsFieldRequisitions","opsPostharvestBatches","opsTransportLogs","opsWarehouseLedger","inventoryStockOptions","opsBoreholeReadings","opsWasteLogs","opsHarvestTasks","opsMealLogs","opsKitchenStock","opsWellbeingNotes","opsHygieneChecklists","opsFirstAidLogs","opsMaintenanceTickets","opsEntries","climateAlertThresholds","smsOutbox","sopChunks","aiAuditLogs","coordinationSummary","systemAuditEvents","maintenanceAssignees","employeeDirectory"];
const ROUTES={top_management:'management',farm_technician:'technician',production_manager:'production',administrator:'admin',admin_manager:'ops',finance_compliance_lead:'ops',operations_support_lead:'ops',hr_facility_lead:'ops',driver:'entry',warehouse_assistant:'entry',cook:'entry',cleaning_assistant:'entry',farm_coordinator:'coordination',production_point_supervisor:'point',facilities_supervisor:'facilities',maintenance_technician:'maintenance',system_auditor:'audit'};
const entityMap={budget_line:'opsBudgetLines',payment:'opsPayments',cost_entry:'opsCostEntries',procurement_request:'opsProcurementRequests',stock_reconciliation:'opsStockReconciliations',cash_reconciliation:'opsCashReconciliations',financial_report:'opsFinancialReports',document_record:'opsDocuments',inventory_item:'opsInventory',field_requisition:'opsFieldRequisitions',postharvest_batch:'opsPostharvestBatches',transport_log:'opsTransportLogs',warehouse_ledger_entry:'opsWarehouseLedger',borehole_reading:'opsBoreholeReadings',waste_log:'opsWasteLogs',harvest_task:'opsHarvestTasks',meal_log:'opsMealLogs',kitchen_stock:'opsKitchenStock',wellbeing_note:'opsWellbeingNotes',hygiene_checklist:'opsHygieneChecklists',first_aid_log:'opsFirstAidLogs',maintenance_ticket:'opsMaintenanceTickets'};
const entities=Object.keys(entityMap);
global.ADMIN_OPS_ENTITY_REGISTRY=Object.fromEntries(entities.map((name,i)=>[name,{unit:i<8?'finance':i<16?'operations':'hr_services',sensitive:name==='wellbeing_note',reviewable:['procurement_request','field_requisition','warehouse_ledger_entry'].includes(name)}]));
global.ADMIN_OPS_ENTRY_ROLE_UNIT={driver:'operations',warehouse_assistant:'operations',cook:'hr_services',cleaning_assistant:'hr_services',maintenance_technician:'hr_services'};
global.ADMIN_OPS_UNIT_LEAD_ROLE={finance:'finance_compliance_lead',operations:'operations_support_lead',hr_services:'hr_facility_lead'};
global.ROLE_TO_ROUTE=ROUTES;
const store=global.MECUZI_DATA=Object.assign(Object.fromEntries(COLLECTIONS.map(c=>[c,[]])),{climateConfig:{firmsMapKey:null}});
const opener=global.opener;let current=null,pending=null,closed=false,epoch=0;
const safeId=/^[A-Za-z0-9_-]{1,128}$/;
const escapeHtml=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function clean(v,key='',depth=0){if(depth>8)return null;if(v===null||typeof v==='boolean')return v;if(typeof v==='number')return Number.isFinite(v)?v:null;if(typeof v==='string'){
 if(['id','employeeNumber','fieldId','technicianId','assignedTechId','submittedBy','productionPointId','inventoryId','cycleId','relatedHotspotId'].includes(key))return safeId.test(v)?v:'';
 if(/url|href|src/i.test(key))return ''; // attachments and external URLs are not part of this read migration
 if(key==='progressPercent')return Math.max(0,Math.min(100,Number(v)||0));
 return escapeHtml(v.slice(0,4000));
}if(Array.isArray(v))return v.slice(0,250).map(x=>clean(x,key,depth+1));if(v&&typeof v==='object'){const out=Object.create(null);for(const [k,x] of Object.entries(v)){if(!/^[A-Za-z][A-Za-z0-9_]{0,80}$/.test(k)||['constructor','prototype'].includes(k))continue;out[k]=clean(x,k,depth+1)}return out}return null}
function clear(){epoch++;current=null;for(const c of COLLECTIONS)store[c]=[];if(pending){clearTimeout(pending.timer);pending.reject(Error('session closed'));pending=null}global.dispatchEvent(new Event('tcms-dashboard-cleared'))}
function lock(){closed=true;clear()}
function call(operation,payload={}){if(closed||!opener||opener.closed||pending)return Promise.reject(Error('portal unavailable'));return new Promise((resolve,reject)=>{const id=crypto.randomUUID(),timer=setTimeout(()=>{pending=null;reject(Error('timeout'))},OWNER_MODE?22000:operation==='access.review'?20000:10000);pending={id,timer,resolve,reject};try{opener.postMessage({module:'TCMS3',version:1,type:'tcms.module.request',operation,payload,id},ORIGIN)}catch(e){clearTimeout(timer);pending=null;reject(e)}})}
global.addEventListener('message',event=>{const d=event.data;if(event.origin!==ORIGIN||event.source!==opener||d?.module!=='TCMS3'||d.version!==1)return;if(d.type==='tcms.module.closed'){lock();return}if(d.type!=='tcms.module.response'||!pending||d.id!==pending.id)return;let p=pending;pending=null;clearTimeout(p.timer);d.ok===true?p.resolve(d.result):p.reject(Error('access denied'))});
global.addEventListener('pagehide',clear);global.setInterval(()=>{if(!closed&&(opener?.closed||(current?.standaloneExpiresAt&&Date.now()>=Date.parse(current.standaloneExpiresAt))))lock()},1000);
async function snapshot(role){if(role!==undefined&&!ROLES.includes(role))throw Error('unknown role');const generation=epoch;const s=await call('dashboard.snapshot',role?{role}:{});if(OWNER_MODE&&s?.previewOnly===true){
 if(generation!==epoch||closed||s?.module!=='TCMS3'||s.ownerKind!=='module_owner'||s.previewOnly!==true||!ROLES.includes(s.role)||!Array.isArray(s.roles)||![12,ROLES.length].includes(s.roles.length)||new Set(s.roles).size!==s.roles.length||!ROLES.slice(0,s.roles.length).every(r=>s.roles.includes(r))||(role&&role!==s.role))throw Error('invalid owner preview');
 for(const c of COLLECTIONS)store[c]=[];
 current={role:s.role,roles:s.roles.slice(),sub:null,name:'TCMS',roleKey:'roles.'+s.role,status:'active',ownerKind:'module_owner',collections:[],truncated:false,previewOnly:true};
 return current;
 }if(generation!==epoch||closed||!s||s.module!=='TCMS3'||(OWNER_MODE&&(s.previewOnly!==false||!Number.isFinite(Date.parse(s.standaloneExpiresAt))||Date.now()>=Date.parse(s.standaloneExpiresAt)))||!ROLES.includes(s.role)||(OWNER_MODE&&s.ownerKind!=='module_owner')||typeof s.userId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.userId)||!Array.isArray(s.roles)||!Array.isArray(s.authorizedCollections)||!s.roles.includes(s.role)||s.roles.some(r=>!ROLES.includes(r))||(!s.ownerKind&&s.roles.length!==1)||(!['module_owner','system_owner',null,undefined].includes(s.ownerKind))||(role&&role!==s.role))throw Error('invalid dashboard response');
 for(const c of COLLECTIONS){const rows=Array.isArray(s.records?.[c])&&s.authorizedCollections.includes(c)?s.records[c]:[];store[c]=rows.slice(0,250).map(x=>clean(x)).filter(x=>x&&typeof x.id==='string'&&safeId.test(x.id))}
 current={role:s.role,roles:s.roles.slice(),sub:s.userId,name:'TCMS',accountProfile:OWNER_MODE&&s.training!==true&&typeof s.accountProfile?.displayName==='string'&&s.accountProfile.displayName.length<=254?{displayName:s.accountProfile.displayName}:null,roleKey:'roles.'+s.role,status:'active',ownerKind:s.ownerKind??null,collections:s.authorizedCollections.filter(c=>COLLECTIONS.includes(c)),truncated:s.truncated===true,previewOnly:false,training:OWNER_MODE&&s.training===true,standaloneExpiresAt:OWNER_MODE?s.standaloneExpiresAt:null,standaloneMode:OWNER_MODE?s.standaloneMode:null,ownerOperationalWrites:s.ownerKind==='module_owner'&&s.ownerOperationalWrites===true&&(!OWNER_MODE||s.standaloneMode==='until_portal_integration')};return current}
const deny=()=>({ok:false,status:403,error:'migration.unavailable'});
const read=c=>current&&current.collections.includes(c)?{ok:true,status:200,data:store[c]}:deny();
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const formRoles={trip_log:'driver',breakdown_report:'driver',stock_movement:'warehouse_assistant',daily_count:'warehouse_assistant',damage_report:'warehouse_assistant',meal_served:'cook',food_stock:'cook',restock_request:'cook',cleaning_checklist:'cleaning_assistant',facility_anomaly:'cleaning_assistant',basic_maintenance:'cleaning_assistant',maintenance_work_log:'maintenance_technician',maintenance_inspection:'maintenance_technician',maintenance_fault:'maintenance_technician'};
const failure=(error='UNCONFIRMED')=>({ok:false,status:409,error});
async function write(operation,payload){
 const session=current,generation=epoch;
 if(!session?.collections.includes(payload.collection)||session.training)return deny();
 try{
  const result=await call(operation,payload);
  if(current!==session||epoch!==generation||closed)return deny();
  const r=result?.record;
  if(!r||r.id!==payload.id||!Number.isSafeInteger(r.version)||r.version<1||r.syncStatus!=='synced')return failure();
  const isUnit=!!global.TCMSUnitSchema?.[payload.collection];
  if(!isUnit&&!['pending_review','approved','flagged'].includes(r.reviewStatus))return failure();
  if(operation==='dashboard.record.review'){
  if(r.version!==payload.expectedVersion+1)return failure();
  if(payload.collection==='opsMaintenanceTickets'){
   if(payload.decision==='assign'?(r.status!=='v.em_curso'||r.assigneeKey!==payload.assigneeKey):payload.decision!=='close'||r.status!=='v.concluido'||!safeId.test(r.completionLogId||''))return failure();
  }else if((isUnit?r.status:r.reviewStatus)!==payload.decision)return failure();
 }
  if(operation==='dashboard.record.submit'&&(isUnit?r.createdBy!==session.sub:payload.collection==='fieldReports'?r.technicianId!==session.sub||r.fieldId!==payload.fieldId||(payload.harvestDate!==undefined&&r.harvestDate!==payload.harvestDate)||(payload.cycleId!==undefined&&r.cycleId!==(payload.cycleId||null)):payload.collection==='cropCycles'?r.submittedBy!==session.sub||r.fieldId!==payload.data.fieldId||r.sourceKind!=='recorded_cycle':payload.collection==='cropCycleChanges'?r.submittedBy!==session.sub||r.cycleId!==payload.data.cycleId||r.sourceKind!=='cycle_change': ['weatherReadings','climateAlertThresholds'].includes(payload.collection)?r.submittedBy!==session.sub||r.fieldId!==payload.data.fieldId:r.submittedBy!==session.sub||r.formId!==payload.formId))return failure();
  let updatedStock=null,updatedLedger=null,updatedCycle=null;
  if(payload.collection==='cropCycleChanges'&&operation==='dashboard.record.review'&&payload.decision==='approved'){const cycle=result.cycleRecord;if(!cycle||cycle.id!==r.cycleId||cycle.sourceKind!=='recorded_cycle'||cycle.version!==r.cycleVersion+1||cycle.lastChangeId!==r.id)return failure();updatedCycle=clean(cycle)}
  const directPosting=operation==='dashboard.record.review'&&payload.collection==='opsWarehouseLedger'&&payload.decision==='v.aprovado';
  const warehousePosting=operation==='dashboard.record.review'&&payload.collection==='opsEntries'&&r.formId==='stock_movement'&&payload.decision==='approved';
  if(directPosting||warehousePosting){
   const stock=result.inventoryRecord,ledger=directPosting?r:result.ledgerRecord;
   if(!ledger||!stock||!safeId.test(stock.id)||stock.id!==ledger.inventoryId||!Number.isSafeInteger(stock.version)||stock.version<2||!Number.isFinite(stock.quantity)||stock.quantity<0||stock.quantity!==ledger.balance||!['v.stock_baixo','v.ok'].includes(stock.status))return failure();
   if(warehousePosting&&(ledger.id!==r.id||ledger.sourceEntryId!==r.id||r.postedLedgerId!==r.id||ledger.inventoryId!==r.data?.inventoryId||ledger.status!=='v.aprovado'||ledger.balance!==r.balance||!Number.isSafeInteger(ledger.version)||ledger.version<2))return failure();
   if(session.collections.includes('opsInventory'))updatedStock=clean(stock);
   if(warehousePosting&&session.collections.includes('opsWarehouseLedger'))updatedLedger=clean(ledger);
  }
  const row=clean(r),rows=store[payload.collection],index=rows.findIndex(x=>x.id===row.id);
  if(updatedCycle){const i=store.cropCycles.findIndex(x=>x.id===updatedCycle.id);if(i>=0)store.cropCycles[i]=updatedCycle;else if(store.cropCycles.length<250)store.cropCycles.unshift(updatedCycle)}
  if(updatedStock){const i=store.opsInventory.findIndex(x=>x.id===updatedStock.id);if(i>=0)store.opsInventory[i]=updatedStock;else if(store.opsInventory.length<250)store.opsInventory.unshift(updatedStock);}
  if(updatedLedger){const i=store.opsWarehouseLedger.findIndex(x=>x.id===updatedLedger.id);if(i>=0)store.opsWarehouseLedger[i]=updatedLedger;else if(store.opsWarehouseLedger.length<250)store.opsWarehouseLedger.unshift(updatedLedger);}
  if(index<0)rows.unshift(row);else rows[index]=row;
  return {ok:true,status:200,data:row};
 }catch{return failure()}
}
function createFieldReport(_,r){
 if((current?.ownerKind&&!current?.ownerOperationalWrites)||current?.role!=='farm_technician'||!r||!UUID.test(r.id)||!store.fields.some(f=>f.id===r.fieldId)||!['harvest','inspection','planting','issue'].includes(r.reportType)||!Number.isFinite(r.data?.qtyKg)||r.data.qtyKg<0||r.data.qtyKg>1e9||typeof r.data.notes!=='string'||r.data.notes.length>2000)return deny();
 const extra={};if(r.reportType==='harvest'&&r.harvestDate!==undefined){if(typeof r.harvestDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.harvestDate)||r.data.qtyKg<=0)return deny();extra.harvestDate=r.harvestDate;if(r.cycleId){if(!store.cropCycleOptions.some(c=>c.id===r.cycleId&&c.fieldId===r.fieldId))return deny();extra.cycleId=r.cycleId;}}
 return write('dashboard.record.submit',{collection:'fieldReports',id:r.id,fieldId:r.fieldId,reportType:r.reportType,qtyKg:r.data.qtyKg,notes:r.data.notes,...extra});
}
function createCropCycle(_,r){
 const d=r?.data;if(!current||current.role!=='production_manager'||(current.ownerKind&&!current.ownerOperationalWrites)||!r||!UUID.test(r.id)||!d||!store.fields.some(f=>f.id===d.fieldId)||!['plan','history'].includes(d.kind)||typeof d.cropType!=='string'||!d.cropType.trim()||d.cropType.length>150||typeof d.variety!=='string'||d.variety.length>200||typeof d.plantingDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d.plantingDate)||d.targetKg!==null&&(!Number.isFinite(d.targetKg)||d.targetKg<=0||d.targetKg>1e9))return deny();
 const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v);
 if(d.expectedHarvestDate!==null&&(!validDate(d.expectedHarvestDate)||d.expectedHarvestDate<d.plantingDate)||d.kind==='plan'&&(!validDate(d.expectedHarvestDate)||d.completedDate!==null)||d.kind==='history'&&(!validDate(d.completedDate)||d.completedDate<d.plantingDate))return deny();
 return write('dashboard.record.submit',{collection:'cropCycles',id:r.id,data:{fieldId:d.fieldId,cropType:d.cropType,variety:d.variety,kind:d.kind,plantingDate:d.plantingDate,expectedHarvestDate:d.expectedHarvestDate,completedDate:d.completedDate,targetKg:d.targetKg}});
}
function reviewCropCycle(_,id,decision){
 const row=store.cropCycles.find(x=>x.id===id);
 if(!current||current.role!=='production_manager'||!row||row.sourceKind!=='recorded_cycle'||row.submittedBy===current.sub||row.reviewStatus!=='pending_review'||!Number.isSafeInteger(row.version)||!['approved','flagged'].includes(decision))return deny();
 return write('dashboard.record.review',{collection:'cropCycles',id,decision,expectedVersion:row.version});
}

function createCycleChange(_,r){
 const d=r?.data,cycle=store.cropCycles.find(c=>c.id===d?.cycleId);
 if(!current||current.role!=='production_manager'||(current.ownerKind&&!current.ownerOperationalWrites)||!UUID.test(r?.id||'')||!cycle||cycle.sourceKind!=='recorded_cycle'||cycle.kind!=='plan'||cycle.reviewStatus!=='approved'||cycle.cycleState==='closed'||d.cycleVersion!==cycle.version||!['amend','close'].includes(d.changeType)||typeof d.reason!=='string'||!d.reason.trim()||d.reason.length>500)return deny();
 return write('dashboard.record.submit',{collection:'cropCycleChanges',id:r.id,data:d});
}
function reviewCycleChange(_,id,decision){
 const row=store.cropCycleChanges.find(c=>c.id===id);
 if(!current||current.role!=='production_manager'||!row||row.submittedBy===current.sub||row.reviewStatus!=='pending_review'||!['approved','flagged'].includes(decision))return deny();
 return write('dashboard.record.review',{collection:'cropCycleChanges',id,decision,expectedVersion:row.version});
}
function createClimateRecord(_,r){
 const col=r?.collection,d=r?.data;
 if(!current||!UUID.test(r?.id||'')||!d||!store.fields.some(f=>f.id===d.fieldId)||!['weatherReadings','climateAlertThresholds'].includes(col)||!(current.role==='production_manager'||current.role==='farm_technician'&&col==='weatherReadings')||current.ownerKind&&!current.ownerOperationalWrites)return deny();
 return write('dashboard.record.submit',{collection:col,id:r.id,data:d});
}
function reviewClimateRecord(_,col,id,decision){
 const row=store[col]?.find(r=>r.id===id);
 if(!current||current.role!=='production_manager'||!['weatherReadings','climateAlertThresholds'].includes(col)||!row||row.submittedBy===current.sub||row.reviewStatus!=='pending_review'||!['approved','flagged'].includes(decision))return deny();
 return write('dashboard.record.review',{collection:col,id,decision,expectedVersion:row.version});
}
// File data never enter the snapshot/cache; requests are authorized server-side for every chunk.
async function attachmentRequest(parentCollection,parentId,id,data){
 const session=current,generation=epoch,row=store[parentCollection]?.find(r=>r.id===parentId);
 if(!session||session.previewOnly||!['fieldReports','opsDocuments'].includes(parentCollection)||!session.collections.includes(parentCollection)||!row||!UUID.test(id)||!data||!['begin','append','finish','cancel','read'].includes(data.action))throw Error('attachment denied');
 if(data.action==='read'){if(row.attachment?.id!==id)throw Error('attachment denied')}
 else if(session.ownerKind&&!session.ownerOperationalWrites||parentCollection==='fieldReports'&&(session.role!=='farm_technician'||row.technicianId!==session.sub||row.reviewStatus!=='pending_review')||parentCollection==='opsDocuments'&&(!['admin_manager','finance_compliance_lead'].includes(session.role)||row.createdBy!==session.sub))throw Error('attachment denied');
 const result=await call('dashboard.record.submit',{collection:'fileAttachments',id,data});
 if(current!==session||epoch!==generation||closed||!result||result.error)throw Error('attachment unconfirmed');
 if(data.action==='finish'){const r=result.record;if(!r||r.id!==parentId||r.attachment?.id!==id||!Number.isSafeInteger(r.version)||r.version<row.version)throw Error('attachment unconfirmed');const i=store[parentCollection].findIndex(a=>a.id===parentId);if(i>=0)store[parentCollection][i]=clean(r)}
 return result;
}
function submitOpsEntry(_,r){
 if(!r||!current||(current.ownerKind&&!current.ownerOperationalWrites)||current.role!==formRoles[r.formId]||!UUID.test(r.id)||!r.data||typeof r.data!=='object'||Array.isArray(r.data))return deny();
 return write('dashboard.record.submit',{collection:'opsEntries',id:r.id,formId:r.formId,data:r.data});
}
function review(collection,id,decision){
 const row=store[collection].find(x=>x.id===id);
 if(!current||!row||row.reviewStatus!=='pending_review'||!Number.isSafeInteger(row.version)||row.version<1||!['approved','flagged'].includes(decision)||row.technicianId===current.sub||row.submittedBy===current.sub)return deny();
 const role=current.role,allowed=current.ownerKind||(collection==='fieldReports'?role==='production_manager':role==='admin_manager'||(role==='operations_support_lead'&&row.unit==='operations')||(role==='facilities_supervisor'&&row.unit==='hr_services'&&['cleaning_checklist','facility_anomaly','basic_maintenance','maintenance_work_log','maintenance_inspection','maintenance_fault'].includes(row.formId)));
 if(!allowed)return deny();
 return write('dashboard.record.review',{collection,id,decision,expectedVersion:row.version});
}
// GIS transport uses the same exact-origin, session-bound broker.
async function gis(operation,payload={}){
 const session=current,generation=epoch;
 const editable=['farm_technician','production_manager'].includes(session?.role);
 if(!session||session.previewOnly||!['top_management','farm_technician','production_manager'].includes(session.role)||(!['points.read','plots.read'].includes(operation)&&(!editable||!['plots.create','plots.update'].includes(operation))))throw Error('access denied');
 const result=await call(operation,payload);
 if(current!==session||epoch!==generation||closed||!result||result.error)throw Error('access denied');
 return result;
}
function unitAllowed(collection){const def=global.TCMSUnitSchema?.[collection],role=current?.role;return !!def&&current.collections.includes(collection)&&(role==='admin_manager'||(def.unit!=='hr_services'&&global.ADMIN_OPS_UNIT_LEAD_ROLE[def.unit]===role)||(role==='hr_facility_lead'&&collection==='opsFirstAidLogs')||(role==='facilities_supervisor'&&['opsHygieneChecklists','opsMaintenanceTickets'].includes(collection)))}
function createUnitRecord(_,entity,record){const collection=entityMap[entity];if(!current||!unitAllowed(collection)||!record||!UUID.test(record.id)||!record.data||typeof record.data!=='object')return deny();return write('dashboard.record.submit',{collection,id:record.id,data:record.data})}
function reviewUnitRecord(_,entity,id,decision){const collection=entityMap[entity],row=store[collection]?.find(r=>r.id===id);if(!current||!unitAllowed(collection)||!global.TCMSUnitSchema[collection]?.review||!row||row.createdBy===current.sub||row.status!=='v.pendente'||!Number.isSafeInteger(row.version)||!['v.aprovado','v.rejeitado'].includes(decision))return deny();return write('dashboard.record.review',{collection,id,decision,expectedVersion:row.version})}
function maintenanceAction(id,decision,assigneeKey){
 const row=store.opsMaintenanceTickets.find(r=>r.id===id);
 if(current?.role!=='facilities_supervisor'||current.previewOnly||current.ownerKind&&!current.ownerOperationalWrites||!row||!Number.isSafeInteger(row.version)||row.status==='v.concluido'||!['assign','close'].includes(decision))return deny();
 if(decision==='assign'&&(!current.collections.includes('maintenanceAssignees')||!store.maintenanceAssignees.some(r=>r.id===assigneeKey)||row.assigneeKey===assigneeKey))return deny();
 if(decision==='close'&&!row.assigneeKey)return deny();
 return write('dashboard.record.review',{collection:'opsMaintenanceTickets',id,decision,expectedVersion:row.version,...(decision==='assign'?{assigneeKey}:{})});
}
const api={ROLES,maintenanceAction,createUnitRecord,reviewUnitRecord,createFieldReport,createCropCycle,reviewCropCycle,createCycleChange,reviewCycleChange,createClimateRecord,reviewClimateRecord,submitOpsEntry,reviewFieldReport:(_,id,d)=>review("fieldReports",id,d),reviewOpsSubmission:(_,id,d)=>review("opsEntries",id,d),async verifyAccessToken(){try{const claims=await snapshot(current?.role);return {ok:true,status:200,claims}}catch{clear();return deny()}},async logout(){lock();return {ok:true}},async listUnitRecords(_,entity){return read(entityMap[entity])},async listOpsSubmissions(){return read('opsEntries')},async listFields(){return read('fields')},async listEmployees(){return read('employees')},async listAuditLogs(){return read('auditLogs')},async getReportsSummary(){return read('harvestSummary')},async getReportsTrends(){return read('harvestSummary')},async listClimateAlerts(){return read('climateAlerts')},async listClimateThresholds(){return read('climateAlertThresholds')},async getReviewQueue(){return read('fieldReports')}};
global.MockAPI=new Proxy(api,{get(t,k){if(Object.hasOwn(t,k))return t[k];return async()=>deny()}});
function exit(){if(OWNER_MODE&&opener&&!opener.closed){try{opener.postMessage({module:'TCMS3',version:1,type:'tcms.module.logout'},ORIGIN)}catch{}}lock()}
async function profileRequest(operation,payload={}){const session=current,generation=epoch;if(!session||session.previewOnly||session.training&&operation!=='role.profile.read'||!['role.profile.read','role.profile.save'].includes(operation))throw Error('access denied');const result=await call(operation,payload);if(current!==session||generation!==epoch||closed)throw Error('session changed');return result}
async function staffRequest(operation,payload={}){
 const session=current,generation=epoch;
 if(!session||session.role!=='administrator'||session.previewOnly||session.training||session.ownerKind&&!session.ownerOperationalWrites||!['staff.directory.read','staff.directory.create'].includes(operation))throw Error('access denied');
 const result=await call(operation,payload);
 if(current!==session||generation!==epoch||closed||!result||result.error)throw Error('request not confirmed');
 return result;
}
async function workspaceRequest(operation,payload={}){
 const session=current,generation=epoch,reads=['tasks.read','executive.summary'],env=['environment.forecast','environment.imagery'],writes=['tasks.create','tasks.transition'];
 if(!session||session.previewOnly||!reads.concat(env,writes).includes(operation)||session.training&&!reads.includes(operation)||session.ownerKind&&!session.ownerOperationalWrites&&writes.includes(operation))throw Error('access denied');
 const result=await call(operation,{...payload,role:session.role});if(current!==session||generation!==epoch||closed||!result||result.error)throw Error('request not confirmed');return result
}
async function accessRead(operation,payload={}){
 const session=current,generation=epoch;
 if(!session||session.role!=='administrator'||session.training||session.previewOnly||OWNER_MODE&&(!session.ownerKind||!session.ownerOperationalWrites))throw Error('access denied');
 const until=Date.now()+22000;
 while(pending&&Date.now()<until){await new Promise(resolve=>setTimeout(resolve,50));if(current!==session||generation!==epoch||closed)throw Error('session changed')}
 if(current!==session||generation!==epoch||closed)throw Error('session changed');
 const result=await call(operation,payload);
 if(current!==session||generation!==epoch||closed)throw Error('session changed');
 return result;
}
const profileText=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max?v.trim():null;
async function accessInbox(){
 const result=await accessRead(OWNER_MODE?'access.inbox':'access.review',{});
 const rows=OWNER_MODE?result?.rows:result;
 const count=OWNER_MODE?result?.pendingCount:rows?.length;
 if(!Array.isArray(rows)||rows.length>100||!Number.isSafeInteger(count)||count<rows.length||OWNER_MODE&&typeof result.hasMore!=='boolean')throw Error('request not confirmed');
 const seen=new Set();
 const verified=rows.map(row=>{
  if(!row||!UUID.test(row.user_id)||row.state!=='pending'||!Number.isSafeInteger(row.version)||row.version<1||seen.has(row.user_id))throw Error('invalid request');
  seen.add(row.user_id);
  return {userId:row.user_id,state:'pending',version:row.version,requestedAt:typeof row.requestedAt==='string'&&Number.isFinite(Date.parse(row.requestedAt))?row.requestedAt:null,displayName:OWNER_MODE?null:profileText(row.portalDisplayName,120),email:OWNER_MODE?null:profileText(row.portalEmail,254),portalIdentityVerified:!OWNER_MODE&&row.portalIdentityVerified===true};
 });
 return {rows:verified,pendingCount:count,hasMore:OWNER_MODE?result.hasMore:rows.length===100};
}
// Only a versioned, explicitly enabled central opener can relay decisions. The independent inbox is read-only.
async function accessReviewCapability(){
 const s=current;if(OWNER_MODE||!s||!['module_owner','system_owner'].includes(s.ownerKind))return false;
 const status=await accessRead('access.status');
 return status?.module==='TCMS3'&&status.state==='approved'&&['module_owner','system_owner'].includes(status.ownerKind)&&status.dashboardDecisionBridge===1&&Array.isArray(status.permissions)&&status.permissions.includes('farm.access.decide');
}
async function accessReviewPoints(){
 if(!await accessReviewCapability())throw Error('Portal review required');
 const points=await accessRead('points.read');
 if(!Array.isArray(points)||points.length>100||points.some(p=>!p||!UUID.test(p.id)||typeof p.name!=='string'||p.name.length>200)||new Set(points.map(p=>p.id)).size!==points.length)throw Error('invalid points');
 return points.map(p=>({id:p.id,name:p.name}));
}
async function accessDecision(row,state,reason,role,productionPointIds=[]){
 const s=current;
 if(OWNER_MODE||!s||!row||row.portalIdentityVerified!==true||!UUID.test(row.userId)||row.userId===s.sub||!Number.isSafeInteger(row.version)||row.version<1||!['approved','rejected'].includes(state)||typeof reason!=='string'||!reason.trim()||reason.trim().length>500)throw Error('invalid decision');
 const payload={userId:row.userId,version:row.version,state,reason:reason.trim()};
 if(state==='approved'){
  if(!['reader',...ROLES].includes(role)||!Array.isArray(productionPointIds)||!productionPointIds.length||productionPointIds.length>100||productionPointIds.some(id=>!UUID.test(id))||new Set(productionPointIds).size!==productionPointIds.length)throw Error('invalid role or scope');
  Object.assign(payload,{role,productionPointIds});
 }
 if(!await accessReviewCapability()||current!==s)throw Error('Portal review required');
 const result=await accessRead('access.decide',payload);
 if(result?.state!==state||result.version!==row.version+1)throw Error('decision not confirmed');
 return result;
}
global.TCMSDashboard=Object.freeze({accessInbox,accessReviewCapability,accessReviewPoints,accessDecision,workspaceRequest,staffRequest,profileRequest,snapshot,clear,lock,exit,gis,attachmentRequest,ownerMode:OWNER_MODE,get session(){return current},get hasPortal(){return !!opener&&!opener.closed&&!closed},read});
})(window);




