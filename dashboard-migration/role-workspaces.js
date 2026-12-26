/* The server determines every authorised collection. New workspaces do not
   infer record access from a title, URL or client-supplied identity. */
(function(){
'use strict';
const localeList=['en-GB','pt-MZ','zh-TW'];
const tr=(en,pt,zh)=>[en,pt,zh][Math.max(0,localeList.indexOf(currentLocale))];
const L=(x)=>Array.isArray(x)?x[Math.max(0,localeList.indexOf(currentLocale))]||x[0]:x;
const labels={
 overview:['Overview','Resumo','總覽'],production:['Production','Produção','生產'],observations:['Field reports','Registos de campo','田間報告'],operations:['Department reports','Relatórios departamentais','部門報告'],facilities:['Facilities records','Registos de instalações','設施紀錄'],submit:['New submission','Novo registo','新增紀錄'],review:['Review queue','Fila de revisão','審查佇列'],audit:['Audit trail','Trilho de auditoria','稽核軌跡'],hr:['Workforce & welfare','Pessoal e bem-estar','人資與員工關懷'],
 fields:['Fields','Talhões','地塊'],cycles:['Approved crop cycles','Ciclos aprovados','核准作物週期'],harvest:['Approved harvests','Colheitas aprovadas','核准採收'],climate:['Approved climate observations','Observações climáticas aprovadas','核准氣候觀察'],tickets:['Maintenance tickets','Pedidos de manutenção','維修通報'],hygiene:['Hygiene checks','Verificações de higiene','衛生檢查'],entries:['My submissions','Meus registos','我的提交'],firstAid:['First-aid supplies','Material de primeiros socorros','急救資材'],welfare:['Confidential welfare records','Registos confidenciais de bem-estar','機密員工關懷紀錄'],
 field:['Field','Talhão','地塊'],point:['Production point','Ponto de produção','生產點'],crop:['Crop','Cultura','作物'],area:['Area','Área','區域'],areaHa:['Area (ha)','Área (ha)','面積（公頃）'],status:['Status','Estado','狀態'],date:['Date','Data','日期'],period:['Period','Período','期間'],kg:['Quantity (kg)','Quantidade (kg)','數量（公斤）'],reports:['Reports','Registos','報告'],type:['Type','Tipo','類型'],notes:['Notes','Observações','備註'],location:['Location','Local','地點'],assigneeRef:['Assigned technician','Técnico responsável','負責技術員'],task:['Task','Tarefa','任務'],priority:['Priority','Prioridade','優先順序'],reference:['Ticket reference','Referência do pedido','工單參考'],minutes:['Time spent (minutes)','Tempo (minutos)','工時（分鐘）'],materials:['Materials used','Materiais usados','使用資材'],condition:['Condition','Estado','狀況'],description:['Description','Descrição','描述'],severity:['Severity','Gravidade','嚴重程度'],completedPct:['Completed (%)','Concluído (%)','完成率（%）'],department:['Department','Departamento','部門'],count:['Verified records','Registos verificados','核實紀錄'],pending:['Pending review','Pendente de revisão','待審核'],action:['Action','Acção','操作'],actor:['Actor ID','ID do autor','操作者 ID'],target:['Target','Alvo','目標'],result:['Result','Resultado','結果'],correlation:['Correlation ID','ID de correlação','關聯 ID'],item:['Item','Artigo','品項'],usedQty:['Quantity used','Quantidade usada','使用數量'],remainingQty:['Remaining quantity','Quantidade restante','剩餘數量'],reportedTo:['Reported to','Comunicado a','通報對象'],
 finance:['Finance','Finanças','財務'],adminServices:['Administration services','Serviços administrativos','行政服務'],ops:['Operations & logistics','Operações e logística','營運與物流'],
 maintenance_work_log:['Maintenance work log','Registo de manutenção','維修工作紀錄'],maintenance_inspection:['Maintenance inspection','Inspecção de manutenção','維修檢查'],maintenance_fault:['Fault report','Comunicação de avaria','故障通報'],cleaning_checklist:['Cleaning checklist','Lista de limpeza','清潔檢查表'],facility_anomaly:['Facility anomaly','Anomalia de instalações','設施異常'],basic_maintenance:['Basic maintenance','Manutenção básica','基本維修'],approved:['Approved','Aprovado','已核准'],flagged:['Flagged','Sinalizado','待更正'],pending_review:['Pending review','Pendente de revisão','待審核'],operation:['Operation','Operação','營運操作'],access:['Access','Acesso','存取'],kpi:['KPI revision','Revisão de indicadores','指標修訂']
};
const configs={
 farm_coordinator:['overview','production','operations'],
 production_point_supervisor:['overview','production','observations'],
 facilities_supervisor:['overview','facilities','review','submit'],
 maintenance_technician:['overview','facilities','entries','submit'],
 system_auditor:['overview','audit'],
 hr_facility_lead:['overview','hr','submit']
};
const icon=ROLE_NAV_CONFIG.top_management[0].icon;
for(const [role,tabs] of Object.entries(configs)){
 ROLE_NAV_CONFIG[role]=tabs.map(id=>({id:'ws_'+id,i18n:'ws.'+id,icon}));
 ROLE_INTERFACE[role]='interface_role_workspace';
 const profile=TCMSRoleCatalog[role];
 localeList.forEach((locale,i)=>{I18N_DICTIONARY[locale]['roles.'+role]=profile.name[i]});
}
for(const [key,words] of Object.entries(labels))localeList.forEach((locale,i)=>{I18N_DICTIONARY[locale]['ws.'+key]=words[i]});
ROLE_NAV_CONFIG.administrator=ROLE_NAV_CONFIG.administrator.filter(x=>x.id!=='adm_audit');
// Protected owners can open the separate audit role once the server advertises it.
const host=document.querySelector('.app-main-content');
const workspace=document.createElement('section');workspace.id='interface_role_workspace';workspace.className='role-interface-container';workspace.style.display='none';host.append(workspace);
for(const id of new Set(Object.values(configs).flat())){const pane=document.createElement('div');pane.id='pane_ws_'+id;pane.className='tab-pane';workspace.append(pane)}
const txt=k=>labels[k]?L(labels[k]):k;
function node(tag,value,cls){const n=document.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;return n}
function display(v){
 if(v===null||v===undefined||v==='')return '—';
 if(typeof v==='number')return Number.isFinite(v)?v.toLocaleString(currentLocale):'—';
 if(typeof v==='string'){
  if(labels[v])return txt(v);
  if(v.startsWith('v.')||v.startsWith('fields.')||v.startsWith('crop.'))return t(v);
  return v.replace(/&(?:amp|lt|gt|quot|#39);/g,x=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"})[x]);
 }
 return '—';
}
function section(id){return document.getElementById('pane_ws_'+id)}
function authorized(collection){return TCMSDashboard.session?.collections.includes(collection)}
function rows(collection){return authorized(collection)?MECUZI_DATA[collection]||[]:[]}
function panel(title){const box=node('article',undefined,'card ws-card');box.append(node('h2',title,'card-title'));return box}
function note(parent,text){parent.append(node('p',text,'migration-note'))}
function table(parent,title,collection,cols,transform=r=>r,actions=null){
 if(!authorized(collection))return;
 const box=panel(title),data=rows(collection);
 if(!data.length){note(box,tr('No verified records available.','Sem registos verificados.','沒有已驗證紀錄。'));parent.append(box);return}
 const wrap=node('div',undefined,'ws-table-wrap'),tb=node('table',undefined,'data-table'),head=node('thead'),hr=node('tr');
 for(const [key] of cols)hr.append(node('th',txt(key)));
 if(actions)hr.append(node('th',txt('action')));
 head.append(hr);tb.append(head);const body=node('tbody');
 for(const record of data){const r=transform(record);const row=node('tr');for(const [,get] of cols)row.append(node('td',display(get(r))));if(actions){const td=node('td');actions(td,record);row.append(td)}body.append(row)}
 tb.append(body);wrap.append(tb);box.append(wrap);parent.append(box)
}
const cols=(...keys)=>keys.map(k=>[k,r=>r[k]]);
function cardsOverview(role){
 const root=section('overview'),p=TCMSRoleCatalog[role];const h=panel(L(p.name));
 h.append(node('p',p.reportsTo?tr('Reports to: ','Reporta a: ','直屬主管：')+L(TCMSRoleCatalog[p.reportsTo].name):L(p.department),'text-muted'));
 h.append(node('p',role==='system_auditor'?tr('Read-only audit evidence. No account administration or transaction approval.','Evidências de auditoria só para leitura. Sem gestão de contas ou aprovação.','唯讀稽核證據，不得管理帳戶或核准交易。'):role==='farm_coordinator'||role==='production_point_supervisor'?tr('Monitor authorised records and escalate issues. Transaction approvals remain with authorised managers.','Acompanhe registos autorizados e encaminhe ocorrências. Aprovações cabem aos gestores autorizados.','監督授權紀錄及提報問題；交易核准由授權主管負責。'):role==='maintenance_technician'?tr('Review the facilities work queue, submit your own work logs and report defects. Submissions require independent review.','Consulte os pedidos de instalações, submeta registos próprios e comunique avarias. Registos exigem revisão independente.','查看設施工單，提交個人維修紀錄及故障通報；提交須獨立審核。'):role==='facilities_supervisor'?tr('Manage maintenance and hygiene records; review cleaning and maintenance submissions independently.','Gerir manutenção e higiene; rever registos de limpeza e manutenção de forma independente.','管理維修及衛生紀錄，獨立審查清潔及維修提交。'):tr('Manage authorised workforce welfare and first-aid records. Employee account provisioning remains in the Portal.','Gerir bem-estar e primeiros socorros autorizados. Contas de pessoal permanecem no Portal.','管理授權員工關懷及急救紀錄；員工帳戶由入口管理。')));
 root.append(h);
 const counts={farm_coordinator:[['fields','fields'],['harvest','harvestSummary'],['climate','climateSummary'],['operations','coordinationSummary']],production_point_supervisor:[['fields','fields'],['observations','fieldReports'],['harvest','harvestSummary']],facilities_supervisor:[['tickets','opsMaintenanceTickets'],['hygiene','opsHygieneChecklists'],['review','opsEntries']],maintenance_technician:[['tickets','opsMaintenanceTickets'],['entries','opsEntries']],system_auditor:[['audit','systemAuditEvents']],hr_facility_lead:[['firstAid','opsFirstAidLogs'],['welfare','opsWellbeingNotes']]}[role];
 const grid=node('div',undefined,'ws-metrics');
 for(const [label,col] of counts){if(!authorized(col))continue;const card=node('article',undefined,'card ws-metric');card.append(node('span',txt(label),'text-muted'),node('strong',String(rows(col).length)));grid.append(card)}
 if(grid.childElementCount)root.append(grid);
 if(TCMSDashboard.session?.truncated)note(root,tr('Showing up to 250 recent records per collection. Counts above refer to loaded records only.','Até 250 registos recentes por colecção. Contagens referem-se aos registos carregados.','每類最多顯示 250 筆近期紀錄；計數僅指已載入紀錄。'));
 if(!grid.childElementCount)note(root,tr('No operational records are authorised in this preview.','Nenhum registo operacional autorizado nesta pré-visualização.','此預覽未授權任何營運紀錄。'))
}
function production(){
 const root=section('production');
 table(root,txt('fields'),'fields',[['field',r=>r.name||r.nameKey],['point',r=>r.locationName||r.locationKey],['crop',r=>r.cropType||r.cropKey],['areaHa',r=>r.areaHa],['status',r=>r.status]]);
 table(root,txt('cycles'),'cropCycles',[['field',r=>r.fieldNameKey||r.fieldId],['crop',r=>r.cropKey],['date',r=>r.plantingDate],['status',r=>r.cycleState||r.reviewStatus],['kg',r=>r.targetKg]]);
 table(root,txt('harvest'),'harvestSummary',[['period',r=>r.period],['field',r=>r.fieldNameKey||r.fieldId],['crop',r=>r.cropKey],['kg',r=>r.quantityKg],['reports',r=>r.reportCount]]);
 table(root,txt('climate'),'climateSummary',[['point',r=>r.pointName],['date',r=>r.observedDate],['reports',r=>r.readingCount],['notes',r=>r.alertCount]]);
}
function observations(){table(section('observations'),txt('observations'),'fieldReports',[['field',r=>r.fieldNameKey||r.fieldId],['type',r=>r.reportType],['date',r=>r.submittedAt],['notes',r=>r.data?.notes],['status',r=>r.reviewStatus]])}
function operations(){const root=section('operations');table(root,txt('operations'),'coordinationSummary',[['department',r=>r.department==='hr_services'?txt('adminServices'):r.department==='operations'?txt('ops'):txt('finance')],['count',r=>r.recordCount],['pending',r=>r.pendingCount]]);note(root,tr('Department record counts only; these are not expenditure totals or personal data.','Apenas contagens departamentais; não são totais de despesas nem dados pessoais.','僅部門紀錄數量，不代表支出總額或個人資料。'))}
function ticketActions(cell,r){
 if(!mutationAllowed('opsMaintenanceTickets')||r.status==='v.concluido')return;
 const session=TCMSDashboard.session;
 const eligible=rows('maintenanceAssignees').filter(x=>x.id!==r.assigneeKey);
 const run=async (decision,key)=>{
  const controls=cell.querySelectorAll('button,select');controls.forEach(x=>x.disabled=true);
  try{const res=await MockAPI.maintenanceAction(r.id,decision,key);if(TCMSDashboard.session!==session)return;
   if(res.ok){renderWorkspace(session.role);showToast(tr('Ticket updated','Pedido actualizado','工單已更新'),'success')}
   else showToast(tr('Not confirmed. Check the current ticket and approved completion log.','Não confirmado. Verifique o pedido actual e o registo de conclusão aprovado.','未確認。請檢查當前工單及核准完成紀錄。'),'warning')
  }finally{controls.forEach(x=>x.disabled=false)}
 };
 if(eligible.length){
  const select=node('select',undefined,'form-control');select.setAttribute('aria-label',tr('Select technician','Seleccionar técnico','選擇技術員'));
  for(const employee of eligible){const opt=node('option',tr('Account ','Conta ','帳戶 ')+employee.accountRef);opt.value=employee.id;select.append(opt)}
  cell.append(select,actionButton(r.assigneeKey?tr('Reassign','Reatribuir','重新指派'):tr('Assign','Atribuir','指派'),()=>run('assign',select.value),true));
 }
 if(r.assigneeKey)cell.append(actionButton(tr('Close ticket','Encerrar pedido','結案'),()=>{if(window.confirm(tr('Close only after an independently approved completion log?','Encerrar apenas após registo de conclusão aprovado independentemente?','確認已有獨立核准完成紀錄後結案？')))run('close')}));
 else if(!eligible.length)cell.append(node('span',tr('No verified technicians available','Sem técnicos verificados','沒有已驗證技術員'),'text-muted'));
}
function facilities(){const root=section('facilities'),role=TCMSDashboard.session.role;table(root,txt('tickets'),'opsMaintenanceTickets',[['reference',r=>r.id],...cols('date','location','task','priority','status','assigneeRef')],r=>r,role==='facilities_supervisor'&&authorized('maintenanceAssignees')?ticketActions:null);table(root,txt('hygiene'),'opsHygieneChecklists',cols('date','area','completedPct','status'));if(role==='facilities_supervisor'&&authorized('maintenanceAssignees'))note(root,tr('Assign to a verified technician. Closure requires a completed work log from the current assignee, independently approved. Account references are shown until the Portal directory is integrated.','Atribua a um técnico verificado. Encerramento exige registo de conclusão do técnico responsável, aprovado independentemente. Referências de conta até à integração do directório.','指派給已驗證技術員。結案須當前負責者的完成紀錄並經獨立核准。入口人員目錄整合前顯示帳戶參考碼。'))}
function mutationAllowed(col){const s=TCMSDashboard.session;return Boolean(s&&!s.previewOnly&&s.collections.includes(col)&&(!s.ownerKind||s.ownerOperationalWrites))}
function actionButton(text,click,primary=false){const b=node('button',text,'btn '+(primary?'btn-primary':'btn-secondary')+' btn-sm');b.type='button';b.onclick=click;return b}
function reviewAction(cell,r){
 const session=TCMSDashboard.session;if(!mutationAllowed('opsEntries')||r.reviewStatus!=='pending_review'){cell.textContent=display(r.reviewStatus);return}
 if(r.submittedBy===session.sub){cell.textContent=tr('Another reviewer required','Outro revisor necessário','須由另一位審核者審查');return}
 for(const decision of ['approved','flagged'])cell.append(actionButton(txt(decision),async()=>{const buttons=cell.querySelectorAll('button');buttons.forEach(b=>b.disabled=true);try{const res=await MockAPI.reviewOpsSubmission(null,r.id,decision);if(TCMSDashboard.session!==session)return;if(res.ok){renderWorkspace(session.role);showToast(tr('Review saved','Revisão guardada','審查已儲存'),'success')}else showToast(tr('Review not confirmed','Revisão não confirmada','未確認審查'),'warning')}finally{buttons.forEach(b=>b.disabled=false)}},decision==='approved'))
}
function entries(role){const root=section(role==='facilities_supervisor'?'review':'entries');
 table(root,txt(role==='facilities_supervisor'?'review':'entries'),'opsEntries',[['type',r=>txt(r.formId)],['date',r=>r.submittedAt],['location',r=>r.data?.location||r.data?.area],['notes',r=>Object.entries(r.data||{}).map(([k,v])=>txt(k)+': '+display(v)).join(' · ')],['status',r=>r.reviewStatus]],r=>r,role==='facilities_supervisor'?reviewAction:null);
}
function audit(){const root=section('audit');table(root,txt('audit'),'systemAuditEvents',[['type',r=>r.eventType],['date',r=>r.eventAt],['action',r=>r.action],['actor',r=>r.actorId],['target',r=>r.targetId],['result',r=>r.result],['correlation',r=>r.correlationId]]);note(root,tr('Latest 250 events from operation, access and KPI revision logs. No permission changes or record editing are available here.','Últimos 250 eventos de operações, acessos e revisões de indicadores. Sem alterações de permissões ou registos.','最近 250 筆營運、存取及指標修訂事件；此處不可變更權限或紀錄。'))}
function hr(){const root=section('hr');table(root,txt('firstAid'),'opsFirstAidLogs',cols('date','item','usedQty','remainingQty','reportedTo'));table(root,txt('welfare'),'opsWellbeingNotes',[['date',r=>r.date],['type',r=>r.category||r.type],['notes',r=>r.note||r.notes||r.description],['status',r=>r.status]]);note(root,tr('Confidential. Attendance, leave and employee administration require the Portal workforce integration.','Confidencial. Presenças, licenças e gestão de pessoal exigem integração com o Portal.','機密。出勤、休假及人事管理仍須入口整合。'))}
const retryKeys=new Map();
function addForm(root,title,collection,fieldDefs,request){
 if(!mutationAllowed(collection))return;
 const card=panel(title),form=node('form',undefined,'ws-form map-meta-form');form.dataset.unitForm='1';const controls={};
 for(const [key,type] of Object.entries(fieldDefs)){
  const label=node('label',txt(key),'role-field');let input;
  if(Array.isArray(type)){input=node('select',undefined,'form-control');for(const a of type){const opt=node('option',display(a));opt.value=a;input.append(opt)}}
  else if(type==='ticket'){input=node('select',undefined,'form-control');const no=node('option',tr('No linked ticket','Sem pedido associado','未連結工單'));no.value='Unlinked';input.append(no);for(const ticket of rows('opsMaintenanceTickets').filter(r=>r.status!=='v.concluido')){const opt=node('option',display(ticket.location)+' · '+display(ticket.task)+' · '+ticket.id.slice(-8));opt.value=ticket.id;input.append(opt)}}
  else{input=node('input',undefined,'form-control');input.type=['number','percent'].includes(type)?'number':type==='date'?'date':'text';input.maxLength=500;if(input.type==='number'){input.min='0';input.max=type==='percent'?'100':key==='minutes'?'1440':'1000000000';input.step='any'}}
  input.required=true;input.name=key;controls[key]=[input,type];label.append(input);form.append(label)
 }
 const submit=node('button',tr('Submit record','Submeter registo','提交紀錄'),'btn btn-primary');submit.type='submit';form.append(submit);card.append(form);root.append(card);
 form.addEventListener('submit',async e=>{e.preventDefault();const session=TCMSDashboard.session;if(submit.disabled||!mutationAllowed(collection)||!form.reportValidity())return;
  const data=Object.fromEntries(Object.entries(controls).map(([k,[v,type]])=>[k,['number','percent'].includes(type)?Number(v.value):v.value.trim()]));
  // Retry with the same UUID until the server confirms the result.
  const key=JSON.stringify([session.sub,session.role,title,data]);let id=retryKeys.get(key);if(!id){id=crypto.randomUUID();retryKeys.set(key,id)}
  submit.disabled=true;try{const res=await request({id,data});if(TCMSDashboard.session!==session)return;if(res.ok){retryKeys.delete(key);form.reset();renderWorkspace(session.role);showToast(tr('Record saved','Registo guardado','紀錄已儲存'),'success')}else showToast(tr('Record not confirmed; retry without changing the form.','Registo não confirmado; tente novamente sem alterar o formulário.','未確認紀錄；請勿修改表單並重試。'),'warning')}finally{submit.disabled=false}
 })
}
function forms(role){
 const root=section('submit'),status=['v.agendado','v.em_curso','v.concluido'],priority=['v.baixa','v.media','v.alta'];
 if(role==='maintenance_technician'){
  addForm(root,txt('maintenance_work_log'),'opsEntries',{location:'text',task:'text',ticketRef:'ticket',minutes:'number',materials:'text',status:['v.em_curso','v.concluido']},r=>MockAPI.submitOpsEntry(null,{...r,formId:'maintenance_work_log'}));
  addForm(root,txt('maintenance_inspection'),'opsEntries',{location:'text',task:'text',condition:['v.normal','v.encaminhado'],description:'text'},r=>MockAPI.submitOpsEntry(null,{...r,formId:'maintenance_inspection'}));
  addForm(root,txt('maintenance_fault'),'opsEntries',{location:'text',description:'text',severity:priority},r=>MockAPI.submitOpsEntry(null,{...r,formId:'maintenance_fault'}));
  note(root,tr('An approved work log documents performed maintenance; it does not automatically close a related ticket.','Um registo aprovado documenta manutenção realizada; não encerra automaticamente o pedido associado.','核准維修紀錄證明已執行維護，不會自動結案關聯工單。'))
 }else if(role==='facilities_supervisor'){
  addForm(root,tr('Create maintenance ticket','Criar pedido de manutenção','新增維修工單'),'opsMaintenanceTickets',{date:'date',location:'text',task:'text',priority,status:['v.agendado']},r=>MockAPI.createUnitRecord(null,'maintenance_ticket',r));
  addForm(root,tr('Record hygiene check','Registar verificação de higiene','登記衛生檢查'),'opsHygieneChecklists',{date:'date',area:'text',completedPct:'percent',status:['v.ok','v.parcial','v.concluido']},r=>MockAPI.createUnitRecord(null,'hygiene_checklist',r))
 }else if(role==='hr_facility_lead')addForm(root,tr('Record first-aid supplies','Registar primeiros socorros','登記急救資材'),'opsFirstAidLogs',{date:'date',item:'text',usedQty:'number',remainingQty:'number',reportedTo:'text'},r=>MockAPI.createUnitRecord(null,'first_aid_log',r))
}
labels.ticketRef=labels.reference;
function renderWorkspace(role){
 if(TCMSDashboard.session?.role!==role||!configs[role])return;
 for(const pane of workspace.children)pane.replaceChildren();
 cardsOverview(role);
 if(configs[role].includes('production'))production();
 if(configs[role].includes('observations'))observations();
 if(configs[role].includes('operations'))operations();
 if(configs[role].includes('facilities'))facilities();
 if(['facilities_supervisor','maintenance_technician'].includes(role))entries(role);
 if(role==='system_auditor')audit();
 if(role==='hr_facility_lead')hr();
 if(configs[role].includes('submit'))forms(role)
}
const prior=renderDataForRole;
renderDataForRole=role=>{prior(role);if(configs[role])renderWorkspace(role);else for(const pane of workspace.children)pane.replaceChildren()};
window.addEventListener('tcms-dashboard-cleared',()=>{retryKeys.clear();for(const pane of workspace.children)pane.replaceChildren()});
})();
