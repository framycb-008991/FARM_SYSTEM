/* Fictional training fixtures. No real identities, contacts, access credentials or production records.
   Loaded only by the verified owner page; the owner broker never forwards training writes. */
(function(global){
'use strict';
const roles=['top_management','farm_technician','production_manager','administrator','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','driver','warehouse_assistant','cook','cleaning_assistant','farm_coordinator','production_point_supervisor','facilities_supervisor','maintenance_technician','system_auditor'];
const counts={top_management:2,farm_technician:3,production_manager:2,administrator:2,driver:2,warehouse_assistant:2,cleaning_assistant:2,production_point_supervisor:3,maintenance_technician:2};
const names=['Ana','Mateus','Lídia','Samuel','Rosa','Paulo','Celina','João','Teresa','Daniel','Irene','Miguel','Sofia','David','Marta','Lucas','Elsa','António','Salomé','Pedro','Rita','Jorge','Sara','José','Eva','Manuel','Clara','Tomás','Amélia','Carlos'];
const last=['Test A','Test B','Test C'];
const staff=[];let n=0;
for(const role of roles)for(let i=0;i<(counts[role]||1);i++){n++;staff.push({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),employeeNumber:'TZ-TEST-'+String(n).padStart(3,'0'),fullName:names[(n-1)%names.length]+' '+last[Math.floor((n-1)/names.length)%last.length],role,requestedRole:role,email:'employee-'+String(n).padStart(3,'0')+'@example.invalid',phone:null,status:'training_only',version:1})}
const person=(role,i=0)=>staff.filter(s=>s.role===role)[i]||staff.find(s=>s.role===role);
const date='2026-12-26',ts=date+'T08:30:00Z';
const pids=['00000000-0000-4000-9000-000000000001','00000000-0000-4000-9000-000000000002','00000000-0000-4000-9000-000000000003'];
const fields=[
 {id:'TEST-F-A1',name:'Test · A1 Maize',locationName:'Point A',areaHa:6,cropType:'Maize',status:'on-track',yieldForecastKg:11200,productionPointId:pids[0]},
 {id:'TEST-F-A2',name:'Test · A2 Vegetables',locationName:'Point A',areaHa:4,cropType:'Vegetables',status:'on-track',yieldForecastKg:4200,productionPointId:pids[0]},
 {id:'TEST-F-B1',name:'Test · B1 Cashew',locationName:'Point B',areaHa:31.5,cropType:'Cashew',status:'attention-needed',yieldForecastKg:7800,productionPointId:pids[1]},
 {id:'TEST-F-C1',name:'Test · C1 Cashew',locationName:'Point C',areaHa:8,cropType:'Cashew',status:'active',yieldForecastKg:1600,productionPointId:pids[2]},
 {id:'TEST-F-C2',name:'Test · C2 Moringa',locationName:'Point C',areaHa:.8,cropType:'Moringa',status:'on-track',yieldForecastKg:350,productionPointId:pids[2]}
].map(f=>({...f,version:1,assignedTechName:person('farm_technician',pids.indexOf(f.productionPointId)).fullName,assignedTechId:person('farm_technician',pids.indexOf(f.productionPointId)).id,nameKey:f.name,locationKey:f.locationName,cropKey:f.cropType}));
const cropCycles=fields.map((f,i)=>({id:'TEST-C-'+(i+1),fieldId:f.id,fieldNameKey:f.name,cropKey:f.cropType,kind:'plan',sourceKind:'recorded_cycle',plantingDate:'2026-09-15',expectedHarvestDate:'2027-02-15',targetKg:f.yieldForecastKg,progressPercent:[70,90,80,75,68][i],cycleState:'open',reviewStatus:'approved',version:1,productionPointId:f.productionPointId}));
const reports=fields.flatMap((f,i)=>[0,1,2].map((j)=>({id:'TEST-R-'+i+'-'+j,fieldId:f.id,fieldNameKey:f.name,cropKey:f.cropType,cycleId:cropCycles[i].id,reportType:'harvest',harvestDate:'2026-'+String(10+j).padStart(2,'0')+'-18',submittedAt:'2026-'+String(10+j).padStart(2,'0')+'-18T07:45:00Z',technicianId:f.assignedTechId,technicianName:f.assignedTechName,version:2,data:{qtyKg:[[520,880,1150],[120,360,540],[540,980,1500],[130,260,340],[30,45,65]][i][j],notes:'Fictional weighed harvest'},reviewStatus:'approved',syncStatus:'synced',productionPointId:f.productionPointId})));
const pending={id:'TEST-R-PENDING',fieldId:fields[0].id,fieldNameKey:fields[0].name,cropKey:'Maize',cycleId:cropCycles[0].id,reportType:'harvest',harvestDate:date,submittedAt:ts,technicianId:person('farm_technician').id,technicianName:person('farm_technician').fullName,version:1,data:{qtyKg:230,notes:'Fictional harvest awaiting review'},reviewStatus:'pending_review',syncStatus:'synced',productionPointId:pids[0]};
const harvestSummary=reports.map(r=>({id:'HS-'+r.id,period:r.harvestDate.slice(0,7),fieldId:r.fieldId,fieldNameKey:r.fieldNameKey,cropKey:r.cropKey,cycleId:r.cycleId,quantityKg:r.data.qtyKg,reportCount:1,productionPointId:r.productionPointId,version:1}));
const weatherReadings=fields.flatMap((f,i)=>[0,1,2,3,4].map(day=>({id:'TEST-W-'+i+'-'+day,fieldId:f.id,fieldNameKey:f.name,productionPointId:f.productionPointId,observedDate:'2026-12-'+(22+day),rainMm:[11,11,8,14,14][i]+[0,3,-2,1,0][day],temperatureC:[29,29,31,30,30][i]+[-2,1,2,-1,0][day],humidityPct:[68,68,60,71,71][i]+[0,2,-4,1,0][day],reviewStatus:'approved',submittedBy:f.assignedTechId,version:2,syncStatus:'synced'})));
const climateSummary=pids.flatMap((p,i)=>[0,1,2,3,4].map(day=>{const observed='2026-12-'+(22+day),data=weatherReadings.filter(w=>w.productionPointId===p&&w.observedDate===observed);return {id:'CS-TEST-'+i+'-'+day,pointName:'Point '+['A','B','C'][i],observedDate:observed,readingCount:data.length,alertCount:0,maxRainMm:Math.max(...data.map(x=>x.rainMm)),maxTemperatureC:Math.max(...data.map(x=>x.temperatureC)),minHumidityPct:Math.min(...data.map(x=>x.humidityPct)),productionPointId:p,version:1}}));
const row=(id,data)=>({id:'TEST-'+id,version:1,updatedAt:ts,syncStatus:'synced',...data});
const inventory=[row('INV-1',{item:'Maize seed',category:'Seeds',quantity:180,unit:'kg',threshold:40,status:'v.ok'}),row('INV-2',{item:'Irrigation fittings',category:'Maintenance',quantity:12,unit:'pcs',threshold:15,status:'v.stock_baixo'}),row('INV-3',{item:'Organic fertiliser',category:'Inputs',quantity:320,unit:'kg',threshold:80,status:'v.ok'})];
const tickets=[row('MNT-1',{date,location:'Point A · Pump house',task:'Inspect water pump',priority:'v.alta',status:'v.em_curso',assigneeKey:'MT-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',assigneeRef:'TZ-TEST-MAINT-1'}),row('MNT-2',{date,location:'Staff kitchen',task:'Replace damaged door latch',priority:'v.media',status:'v.agendado'})];
const entry=(id,role,formId,unit,data,status='pending_review')=>row(id,{formId,unit,submittedBy:person(role).id,submittedByName:person(role).fullName,submittedAt:ts,data,reviewStatus:status});
const opsEntries=[
 entry('E-DRIVER','driver','trip_log','operations',{vehicle:'TRAINING-01',destination:'Demo warehouse',km:42,fuelL:6.2,purpose:'Supplies'},'approved'),
 entry('E-WH','warehouse_assistant','daily_count','operations',{date,inventoryId:inventory[0].id,item:'Maize seed',countedQty:180,expectedQty:180,unit:'kg'}),
 entry('E-COOK','cook','meal_served','hr_services',{meal:'v.almoco',servings:38},'approved'),
 entry('E-CLEAN','cleaning_assistant','cleaning_checklist','hr_services',{area:'Staff accommodation',completedPct:100,status:'v.concluido'}),
 entry('E-TECH','maintenance_technician','maintenance_work_log','hr_services',{location:'Point A · Pump house',task:'Inspect water pump',ticketRef:tickets[0].id,minutes:65,materials:'Training spares',status:'v.concluido'}),
 entry('E-FAULT','maintenance_technician','maintenance_fault','hr_services',{location:'Workshop',description:'Fictional blocked drain',severity:'v.media'},'approved')
];
const available={
 employees:staff,fields,cropCycles,fieldReports:[pending,...reports],cropCycleOptions:cropCycles,harvestSummary,weatherReadings,climateSummary,
 cropCycleChanges:[row('CCHANGE',{cycleId:cropCycles[0].id,cycleVersion:1,changeType:'amend',reason:'Training · rain delay',reviewStatus:'pending_review',targetKg:11500,sourceKind:'cycle_change',fieldId:fields[0].id})],
 scorecards:[row('SCORE1',{name:person('farm_technician').fullName,empNo:person('farm_technician').employeeNumber,pointKey:'Point A',punctuality:'95%',grade:'A',score:92})],
 opsBudgetLines:[row('BUDGET',{crop:'Maize',activity:'Seed and preparation',plannedMzn:85000,actualMzn:72400,period:'2026-12',status:'v.em_curso'})],
 opsPayments:[row('PAY',{date,beneficiary:'Training supplier',category:'Agricultural inputs',amountMzn:24500,status:'v.pago'})],
 opsCostEntries:[row('COST',{period:'2026-12',crop:'Cashew',activity:'Pruning',totalMzn:18000})],
 opsProcurementRequests:[row('REQ',{date,item:'Irrigation fittings',quantity:25,supplier:'Training supplier',amountMzn:3750,status:'v.pendente'})],
 opsStockReconciliations:[row('STOCK',{date,inventoryId:inventory[0].id,item:'Maize seed',systemQty:182,physicalQty:180,valueMzn:5400,variance:-2})],
 opsCashReconciliations:[row('CASH',{date,expectedMzn:12000,countedMzn:12000,variance:0,status:'v.conforme'})],
 opsFinancialReports:[row('FIN',{period:'2026-12',type:'Training monthly report',generatedAt:date,status:'v.pronto'})],
 opsDocuments:[row('DOC',{title:'Fictional training requisition',tag:'Procurement',status:'v.submetido'})],
 opsInventory:inventory,inventoryStockOptions:inventory.map(({id,item,unit,category,version})=>({id,item,unit,category,version})),
 opsFieldRequisitions:[row('FIELDREQ',{date,technician:person('farm_technician').fullName,item:'Maize seed',quantity:25,field:'Test · A1',status:'v.pendente'})],
 opsPostharvestBatches:[row('BATCH',{batch:'TEST-CASHEW-01',date,crop:'Cashew',quantityKg:340,stage:'v.secagem',status:'v.em_curso'})],
 opsTransportLogs:[row('TRIP',{date,vehicle:'TRAINING-01',driver:person('driver').fullName,destination:'Demo warehouse',km:42,fuelL:6.2})],
 opsWarehouseLedger:[row('LEDGER',{date,inventoryId:inventory[0].id,item:'Maize seed',type:'v.entrada',quantity:50,balance:180,status:'v.aprovado'})],
 opsBoreholeReadings:[row('BORE',{date,borehole:'Training borehole 1',readingM3:32,avgM3:30,status:'v.normal'})],
 opsWasteLogs:[row('WASTE',{date,category:'Organic',quantityKg:48,destination:'Training compost',status:'v.concluido'})],
 opsHarvestTasks:[row('TASK',{date,field:'Test · A2',task:'Harvest vegetables',responsible:person('farm_technician').fullName,status:'v.agendado'})],
 opsMealLogs:[row('MEAL',{date,meal:'v.almoco',servings:38,compliance:'Training checklist complete',status:'v.servido'})],
 opsKitchenStock:[row('FOOD',{item:'Rice',quantity:24,unit:'kg',expiry:'2027-03-01',status:'v.ok'})],
 opsWellbeingNotes:[row('WELFARE',{date,category:'Training welfare check',notes:'Fictional record — no personal medical information',status:'v.concluido'})],
 opsHygieneChecklists:[row('HYGIENE',{date,area:'Staff accommodation',completedPct:95,status:'v.parcial'})],
 opsFirstAidLogs:[row('AID',{date,item:'Bandages',usedQty:2,remainingQty:18,reportedTo:'Training HR Officer'})],
 opsMaintenanceTickets:tickets,opsEntries,
 maintenanceAssignees:[{id:'MT-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',accountRef:person('maintenance_technician').employeeNumber,version:1},{id:'MT-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',accountRef:person('maintenance_technician',1).employeeNumber,version:1}],
 coordinationSummary:['finance','operations','hr_services'].map((department,i)=>({id:'CO-TEST-'+i,department,recordCount:[8,10,12][i],pendingCount:[1,2,3][i],version:1})),
 systemAuditEvents:[row('AUDIT-1',{eventType:'operation',action:'maintenance.ticket.assign',actorId:person('facilities_supervisor').id,targetId:tickets[0].id,result:'success',eventAt:ts,correlationId:'TEST-CORRELATION-1'}),row('AUDIT-2',{eventType:'access',action:'training.permission.check',actorId:person('administrator').id,targetId:'TEST-ROLE',result:'success',eventAt:ts,correlationId:'TEST-CORRELATION-2'})]
};
const auth={
 top_management:['fields','harvestSummary','cropCycles','climateSummary'],farm_technician:['fields','fieldReports','cropCycleOptions','weatherReadings','fireHotspots','climateAlerts'],production_manager:['fields','cropCycles','cropCycleChanges','fieldReports','harvestSummary','scorecards','weatherReadings','climateAlertThresholds','climateAlerts','fireHotspots'],administrator:['employees','fields','climateAlertThresholds','climateSummary'],
 admin_manager:Object.keys(available).filter(k=>k.startsWith('ops')).concat(['climateAlertThresholds','climateAlerts']),
 finance_compliance_lead:['opsBudgetLines','opsPayments','opsCostEntries','opsProcurementRequests','opsStockReconciliations','opsCashReconciliations','opsFinancialReports','opsDocuments','inventoryStockOptions'],operations_support_lead:['opsInventory','opsFieldRequisitions','opsPostharvestBatches','opsTransportLogs','opsWarehouseLedger','opsBoreholeReadings','opsWasteLogs','opsHarvestTasks','opsEntries','climateAlerts'],hr_facility_lead:['opsWellbeingNotes','opsFirstAidLogs'],
 driver:['opsEntries'],warehouse_assistant:['opsEntries','inventoryStockOptions'],cook:['opsEntries'],cleaning_assistant:['opsEntries'],farm_coordinator:['fields','harvestSummary','climateSummary','cropCycles','coordinationSummary'],production_point_supervisor:['fields','cropCycles','fieldReports','harvestSummary','climateSummary'],facilities_supervisor:['opsHygieneChecklists','opsMaintenanceTickets','opsEntries','maintenanceAssignees'],maintenance_technician:['opsEntries','opsMaintenanceTickets'],system_auditor:['systemAuditEvents']
};
function snapshot(role,expires){
 if(!roles.includes(role))throw Error('unknown training role');const actor=person(role),records={};
 for(const collection of auth[role]){
  let data=available[collection]||[];
  if(['farm_technician','production_point_supervisor'].includes(role))data=data.filter(r=>!r.productionPointId||r.productionPointId===pids[0]);
  if(collection==='opsEntries'){
   if(role==='operations_support_lead')data=data.filter(r=>r.unit==='operations');
   else if(role==='facilities_supervisor')data=data.filter(r=>['maintenance_work_log','maintenance_inspection','maintenance_fault','cleaning_checklist','facility_anomaly','basic_maintenance'].includes(r.formId));
   else if(role!=='admin_manager')data=data.filter(r=>r.submittedBy===actor.id);
  }
  records[collection]=data;
 }
 return {module:'TCMS3',role,roles:roles.slice(),userId:actor.id,ownerKind:'module_owner',records:JSON.parse(JSON.stringify(records)),authorizedCollections:auth[role].slice(),truncated:false,training:true,previewOnly:false,ownerOperationalWrites:false,standaloneExpiresAt:expires,standaloneMode:'until_portal_integration'};
}
const taskNames={top_management:'Review farm strategy',farm_coordinator:'Consolidate departmental plans',production_manager:'Review crop cycle plan',production_point_supervisor:'Inspect point work programme',farm_technician:'Inspect crop rows',administrator:'Review account registrations',system_auditor:'Review access audit',admin_manager:'Review resource plan',finance_compliance_lead:'Check December payment records',operations_support_lead:'Review inventory shortages',hr_facility_lead:'Review workforce schedule',facilities_supervisor:'Schedule pump maintenance',driver:'Deliver supplies to Point A',warehouse_assistant:'Count seed inventory',cook:'Prepare meal service',cleaning_assistant:'Complete sanitation checklist',maintenance_technician:'Inspect irrigation pump'};
const taskRows=roles.flatMap((role,i)=>[0,1,2].map((j)=>({id:'TRAIN-T-'+i+'-'+j,title:taskNames[role]+(j?' · '+(j===1?'follow-up':'review'):''),detail:'Fictional training task',targetRole:role,pointId:['production_manager','production_point_supervisor','farm_technician'].includes(role)?pids[0]:null,pointName:['production_manager','production_point_supervisor','farm_technician'].includes(role)?'Training Point A':null,startDate:'2026-12-'+String(22+j).padStart(2,'0'),dueDate:'2026-12-'+String(26+j).padStart(2,'0'),priority:j===0?'high':'normal',status:['completed','in_progress','scheduled'][j],version:1,assigned:j!==2,resultNote:j===0?'Fictional completed activity':'',mine:false,canManage:false,canWork:false,canReview:false})));
const team={top_management:roles,farm_coordinator:roles.filter(r=>!['top_management','administrator','system_auditor','farm_coordinator'].includes(r)),production_manager:['production_manager','production_point_supervisor','farm_technician'],production_point_supervisor:['production_point_supervisor','farm_technician'],admin_manager:['admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant','maintenance_technician'],operations_support_lead:['operations_support_lead','driver','warehouse_assistant'],facilities_supervisor:['facilities_supervisor','cleaning_assistant','maintenance_technician'],administrator:roles};
function tasks(role){return {tasks:taskRows.filter(x=>(team[role]||[role]).includes(x.targetRole)),targetRoles:[],points:[],assignees:[],offset:0}}
function executive(role,p){
 if(!['top_management','farm_coordinator'].includes(role))throw Error('not authorized');
 const from=p.from,to=p.to,within=d=>typeof d==='string'&&d>=from&&d<=to,month=d=>d>=from.slice(0,7)&&d<=to.slice(0,7),sum=(r,k)=>r.length?r.reduce((a,b)=>a+(Number(b[k])||0),0):null;
 const h=reports.filter(r=>r.reviewStatus==='approved'&&within(r.harvestDate)),b=available.opsBudgetLines.filter(r=>month(r.period)),payments=available.opsPayments.filter(r=>within(r.date)&&r.status==='v.pago'),m=available.opsMealLogs.filter(r=>within(r.date)&&r.status==='v.servido'),work=taskRows.filter(r=>within(r.dueDate));
 return {module:'TCMS3',from,to,generatedAt:new Date().toISOString(),source:'Fictional training records',production:{approvedHarvestKg:sum(h.map(r=>r.data),'qtyKg'),approvedHarvestReports:h.length},finance:{plannedMzn:sum(b,'plannedMzn'),recordedActualMzn:sum(b,'actualMzn'),paidMzn:sum(payments,'amountMzn'),paidCount:payments.length,pendingProcurement:available.opsProcurementRequests.filter(r=>within(r.date)&&r.status==='v.pendente').length},operations:{inventoryItems:inventory.length,belowThreshold:inventory.filter(r=>r.quantity<r.threshold).length},services:{mealsServed:sum(m,'servings'),maintenanceOpen:available.opsMaintenanceTickets.filter(r=>within(r.date)&&r.status!=='v.concluido').length},tasks:{scheduled:work.filter(r=>r.status==='scheduled').length,inProgress:work.filter(r=>r.status==='in_progress').length,submitted:0,completed:work.filter(r=>r.status==='completed').length,overdue:work.filter(r=>r.status!=='completed'&&r.dueDate<'2026-12-27').length}}
}
global.TCMSOwnerTraining=Object.freeze({tasks,executive,snapshot,roles:roles.slice(),count:staff.length,points:()=>pids.map((id,i)=>({id,code:['A','B','C'][i],name:'Training point '+['A','B','C'][i]})),plots:(role)=>({plots:fields.filter(f=>role!=='farm_technician'||f.productionPointId===pids[0]).map((f,i)=>{const j=fields.indexOf(f),x=(j%3)*.005,y=Math.floor(j/3)*.004;return {id:f.id,name:f.name,productionPointId:f.productionPointId,areaHectares:f.areaHa,status:f.status,version:1,crop:{cropType:f.cropType},geometry:{type:'Polygon',coordinates:[[[x,y],[x+.003,y],[x+.003,y+.002],[x,y+.002],[x,y]]]}}})})});
})(window);
