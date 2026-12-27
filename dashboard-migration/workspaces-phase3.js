/* TCMS3 calendar, aggregate reporting and optional coarse-region environmental feeds.
 * Uses verified parent bridge; no tokens, direct map requests, or client-supplied locations. */
(function(){
'use strict';
const by=id=>document.getElementById(id),S=()=>TCMSDashboard.session,loc=()=>currentLocale;
const tr=(a,b,c)=>loc()==='pt-MZ'?b:loc()==='zh-TW'?c:a;
const lang={
 tasks:['Task planner','Plano de trabalho','工作排程'],executive:['Executive reports','Relatórios de direcção','管理報告'],environment:['Weather & imagery','Clima e imagem','天氣與衛星'],
 scheduled:['Scheduled','Agendado','已排程'],in_progress:['In progress','Em curso','進行中'],submitted:['Awaiting review','Em revisão','待審核'],completed:['Completed','Concluído','已完成'],cancelled:['Cancelled','Cancelado','已取消'],
 normal:['Normal','Normal','一般'],high:['High','Alta','高'],urgent:['Urgent','Urgente','緊急'],
 start:['Start work','Iniciar','開始工作'],submit:['Submit result','Enviar resultado','提交結果'],complete:['Approve & close','Aprovar e fechar','核准結案'],return:['Return','Devolver','退回'],cancel:['Cancel task','Cancelar tarefa','取消工作'],reschedule:['Reschedule','Reagendar','重新排程'],
 all:['All statuses','Todos os estados','所有狀態'],unassigned:['Role queue','Fila da função','職務待領取'],assigned:['Assigned account','Conta atribuída','已指派帳戶'],mine:['Assigned to me','Atribuído a mim','指派給我'],
 failed:['Unable to confirm this request. Refresh before retrying.','Não foi possível confirmar. Actualize antes de tentar novamente.','無法確認請求，請重新整理後再試。'],loading:['Loading verified records…','A carregar registos verificados…','載入驗證紀錄…'],
 noData:['No records in this scope','Sem registos neste âmbito','此範圍無紀錄'],overdue:['Overdue','Em atraso','逾期'],refresh:['Refresh','Actualizar','刷新'],
 training:['Fictional training data · read-only','Dados fictícios de treino · leitura','模擬訓練資料・唯讀'],
 close:['Close','Fechar','關閉']
};
const T=k=>lang[k]?tr(...lang[k]):k;
const E=(tag,value,cls)=>{const n=document.createElement(tag);if(value!==undefined&&value!==null)n.textContent=String(value);if(cls)n.className=cls;return n};
const B=(label,cb,primary=false)=>{const n=E('button',label,'btn btn-sm '+(primary?'btn-primary':'btn-secondary'));n.type='button';n.addEventListener('click',cb);return n};
const card=(label)=>{const n=E('article',null,'card v2-card p3-card');n.append(E('h2',label,'v2-card-title'));return n};
const msg=(parent,label=T('noData'))=>parent.append(E('p',label,'v2-muted p3-message'));
const format=(n,u='')=>typeof n==='number'&&Number.isFinite(n)?n.toLocaleString(loc(),{maximumFractionDigits:1})+(u?' '+u:''):'—';
const roleName=r=>{const n=TCMSRoleCatalog[r]?.name;return n?tr(...n):r};
const dateValid=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d));
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Maputo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const datePlus=(d,days)=>{const n=new Date(d+'T12:00:00Z');n.setUTCDate(n.getUTCDate()+days);return n.toISOString().slice(0,10)};
const dateRange=(d)=>[d.slice(0,7)+'-01',new Date(Date.UTC(Number(d.slice(0,4)),Number(d.slice(5,7)),0)).toISOString().slice(0,10)];
const safeText=(s,n=120)=>typeof s==='string'&&s.length<=n?s:'—';
const status=(k)=>{const n=E('span',T(k),'p3-status');n.dataset.state=k;return n};
const options=(select,arr)=>{select.replaceChildren();for(const [v,label] of arr){const o=E('option',label);o.value=v;select.append(o)}};
const input=(type,name,val='')=>{const n=E('input',null,'form-control');n.type=type;n.name=name;n.value=val;return n};
const select=(name,arr=[])=>{const n=E('select',null,'form-control');n.name=name;options(n,arr);return n};
const field=(label,control)=>{const n=E('label',label,'p3-label');n.append(control);return n};
const prodRoles=['production_manager','production_point_supervisor','farm_technician'];
const envRoles=['top_management','farm_coordinator',...prodRoles];
const execRoles=['top_management','farm_coordinator'];
const icons={tasks:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4m8-4v4M4 10h16m-12 4 2 2 4-4"/>',executive:'<path d="M4 20V4m0 16h16M8 17v-6m4 6V7m4 10v-4"/>',environment:'<path d="M3 16a5 5 0 0 1 3-9 6 6 0 0 1 11 1 4 4 0 0 1 1 8H3z"/><path d="M8 20h8"/>'};
const types=['tasks','executive','environment'],panes={};
for(const k of types){const pane=E('section',null,'tab-pane v2-pane p3-pane');pane.id='pane_p3_'+k;panes[k]=pane;['en-GB','pt-MZ','zh-TW'].forEach((l,i)=>I18N_DICTIONARY[l]['p3.'+k]=lang[k][i])}
function nav(k){return {id:'p3_'+k,i18n:'p3.'+k,icon:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+icons[k]+'</svg>'}}
for(const [role,list] of Object.entries(ROLE_NAV_CONFIG)){
 const i=list.findIndex(x=>x.id==='v2_activities');list.splice(i<0?1:i+1,0,nav('tasks'));
 if(execRoles.includes(role))list.splice(1,0,nav('executive'));
 if(envRoles.includes(role))list.splice(list.findIndex(x=>x.id==='v2_fieldwork')+1,0,nav('environment'));
}
let activeSession=null,timer=null,taskPage=0,taskResult=null,taskFilter='all',taskSearch='',week=today(),reportRange=dateRange(today()),execResult=null,forecast=null,imagery=null,loading=false,createId=null;
function reset(s){activeSession=s;clearTimeout(timer);taskPage=0;taskResult=null;taskFilter='all';taskSearch='';week=today();reportRange=dateRange(today());execResult=null;forecast=null;imagery=null;loading=false;createId=null;FarmMap.destroyReadOnly?.('p3EnvironmentMap');for(const p of Object.values(panes))p.replaceChildren()}
function current(k,s=S()){return S()===s&&AppState.currentTab==='p3_'+k}
function mount(){const host=by(ROLE_INTERFACE[S()?.role]);if(host)for(const pane of Object.values(panes))if(pane.parentElement!==host)host.append(pane)}
function later(fn,k){const s=S();clearTimeout(timer);timer=setTimeout(()=>{if(current(k,s))fn()},220)}
function toolbar(root,title,description,action){const n=E('div',null,'v2-toolbar');const copy=E('div',null,'v2-scope');copy.append(E('strong',title),E('small',S()?.training?T('training'):description));n.append(copy);if(action)n.append(B(T('refresh'),action));root.append(n)}
function errorBox(root,retry){const box=card(T('failed'));box.append(B(T('refresh'),retry));root.append(box)}
async function request(op,payload={}){if(loading)throw Error('busy');const s=S(),controls=[by('ownerRoleSelect'),by('refreshRecords')].filter(Boolean),prior=controls.map(x=>x.disabled);controls.forEach(x=>x.disabled=true);loading=true;try{const r=await TCMSDashboard.workspaceRequest(op,payload);if(S()!==s)throw Error('session changed');return r}finally{if(S()===s){loading=false;controls.forEach((x,i)=>x.disabled=prior[i])}}}
function validTask(r){return r&&typeof r.id==='string'&&r.id.length<130&&typeof r.title==='string'&&dateValid(r.startDate)&&dateValid(r.dueDate)&&Object.hasOwn(lang,r.status)&&Number.isSafeInteger(r.version)&&r.version>0&&Object.hasOwn(TCMSRoleCatalog,r.targetRole)}
async function loadTasks(){const s=S();if(!current('tasks'))return;if(loading){later(loadTasks,'tasks');return;}const root=panes.tasks;try{const data=await request('tasks.read',{offset:taskPage*100});if(!Array.isArray(data.tasks)||!data.tasks.every(validTask)||!Array.isArray(data.targetRoles)||!Array.isArray(data.points)||!Array.isArray(data.assignees))throw Error('bad task list');if(!current('tasks',s))return;taskResult=data;renderTasks()}catch{if(current('tasks',s)){root.replaceChildren();toolbar(root,T('tasks'),tr('Verified work assignments','Tarefas verificadas','已驗證任務'));errorBox(root,loadTasks)}}}
function countTile(k,n,cls=''){const tile=E('article',null,'v2-metric '+cls);tile.append(E('span',T(k),'v2-metric-label'),E('strong',format(n),'v2-metric-value'));return tile}
function dueState(r){return ['scheduled','in_progress','submitted'].includes(r.status)&&r.dueDate<today()}
function calendar(rows){const box=card(tr('7-day work schedule','Agenda de 7 dias','七天工作排程')),bar=E('div',null,'p3-week-nav');bar.append(B('‹',()=>{week=datePlus(week,-7);renderTasks()}),E('strong',week+' – '+datePlus(week,6)),B('›',()=>{week=datePlus(week,7);renderTasks()}),B(tr('Today','Hoje','今天'),()=>{week=today();renderTasks()}));box.append(bar);
 const days=E('div',null,'p3-week');for(let i=0;i<7;i++){const d=datePlus(week,i),col=E('section',null,'p3-day');if(d===today())col.classList.add('p3-today');const dd=new Date(d+'T12:00:00Z');col.append(E('strong',dd.toLocaleDateString(loc(),{weekday:'short',day:'numeric'})));const due=rows.filter(x=>x.dueDate===d);for(const r of due.slice(0,4)){const b=B(r.title,()=>{const t=document.querySelector('[data-task-id="'+CSS.escape(r.id)+'"]');t?.scrollIntoView({block:'center'});t?.focus()});b.className='p3-calendar-task';b.dataset.state=r.status;b.title=r.title;col.append(b)}if(!due.length)col.append(E('span','—','v2-muted'));if(due.length>4)col.append(E('small','+'+(due.length-4)));days.append(col)}box.append(days);return box}
function createCard(data){
 const box=card(tr('Schedule a task','Agendar tarefa','新增任務'));const details=E('details');details.append(E('summary',tr('New assignment','Nova atribuição','新指派')));
 const f=E('form',null,'p3-form');f.noValidate=false;f.dataset.taskForm='1';const title=input('text','title'),description=E('textarea',null,'form-control'),target=select('target',data.targetRoles.filter(r=>Object.hasOwn(TCMSRoleCatalog,r)).map(r=>[r,roleName(r)])),point=select('point'),assignee=select('assignee'),start=input('date','start',today()),due=input('date','due',today()),priority=select('priority',[['normal',T('normal')],['high',T('high')],['urgent',T('urgent')]]);
 title.required=true;title.minLength=2;title.maxLength=120;description.maxLength=1000;description.name='detail';description.rows=2;start.required=due.required=true;
 const pointField=field(tr('Production point','Ponto de produção','生產點'),point),assigneeField=field(tr('Assignee','Responsável','負責人'),assignee);
 function sync(){
  const prod=prodRoles.includes(target.value);pointField.hidden=!prod;point.required=prod;
  const prev=point.value;options(point,[['',tr('Select point','Seleccionar ponto','選擇生產點')],...data.points.filter(x=>typeof x.id==='string').map(x=>[x.id,safeText(x.name,200)])]);if(prod&&[...point.options].some(o=>o.value===prev))point.value=prev;
  options(assignee,[['',tr('Role queue — claim by eligible employee','Fila da função — colaborador elegível','職務待領取 — 授權員工')],...data.assignees.filter(x=>x.role===target.value&&(!prod||Array.isArray(x.pointIds)&&x.pointIds.includes(point.value))).map(x=>[x.id,safeText(x.label,120)])]);
 }
 target.onchange=sync;point.onchange=sync;sync();
 const submit=E('button',tr('Create task','Criar tarefa','建立任務'),'btn btn-primary');submit.type='submit';const notice=E('p',tr('Only verified Portal accounts are selectable. A role queue can be claimed when a qualified employee signs in.','Só contas verificadas do Portal podem ser seleccionadas. Uma fila pode ser assumida por um colaborador autorizado.','只可指派給已驗證的入口帳戶；符合職務的員工登入後可領取。'),'v2-muted');
 f.append(field(tr('Task title','Título da tarefa','工作標題'),title),field(tr('Instructions','Instruções','工作說明'),description),field(tr('Responsible role','Função responsável','負責職務'),target),pointField,assigneeField,field(tr('Start date','Data de início','開始日期'),start),field(tr('Due date','Prazo','到期日'),due),field(tr('Priority','Prioridade','優先順序'),priority),notice,submit);
 f.onsubmit=async e=>{e.preventDefault();if(loading||!f.reportValidity())return;if(due.value<start.value){due.setCustomValidity(tr('Due date must follow the start date','O prazo não pode ser anterior ao início','到期日不可早於開始日'));due.reportValidity();return}submit.disabled=true;const s=S();try{createId??=crypto.randomUUID();const r=await request('tasks.create',{id:createId,title:title.value.trim(),detail:description.value,targetRole:target.value,pointId:pointField.hidden?null:point.value||null,startDate:start.value,dueDate:due.value,priority:priority.value,assigneeId:assignee.value||null});if(!r.task||r.task.id!==createId)throw Error();createId=null;if(current('tasks',s)){showToast(tr('Task scheduled','Tarefa agendada','已排程'),'success');taskResult=null;await loadTasks()}}catch{if(current('tasks',s))showToast(T('failed'),'warning')}finally{submit.disabled=false}};
 due.onchange=()=>due.setCustomValidity('');start.onchange=()=>due.setCustomValidity('');details.append(f);box.append(details);return box
}
async function transition(r,action,extra={}){const s=S();if(loading)return;try{const j=await request('tasks.transition',{id:r.id,expectedVersion:r.version,action,...extra});if(!j.task||j.task.id!==r.id||j.task.version!==r.version+1)throw Error();if(current('tasks',s)){showToast(tr('Task updated','Tarefa actualizada','任務已更新'),'success');await loadTasks()}}catch{if(current('tasks',s))showToast(T('failed'),'warning')}}
function taskCard(r){const box=E('article',null,'p3-task');box.dataset.taskId=r.id;box.tabIndex=-1;const top=E('div',null,'p3-task-top'),info=E('div',null,'p3-task-copy');info.append(E('strong',safeText(r.title,120)),E('small',roleName(r.targetRole)+(r.pointName?' · '+safeText(r.pointName,200):'')));top.append(info,status(r.status));box.append(top);
 const meta=E('div',null,'p3-task-meta');meta.append(E('span',r.startDate+' → '+r.dueDate),E('span',T(r.priority)),E('span',r.mine?T('mine'):r.assigned?T('assigned')+(r.assigneeLabel?' · '+safeText(r.assigneeLabel,60):''):T('unassigned')));if(dueState(r))meta.append(status('overdue'));box.append(meta);
 if(r.detail)box.append(E('p',safeText(r.detail,1000),'p3-detail'));if(r.resultNote)box.append(E('p',tr('Work result: ','Resultado: ','工作成果：')+safeText(r.resultNote,1000),'p3-result'));
 if(S()?.training||S()?.previewOnly)return box;
 const controls=E('div',null,'p3-controls');
 if(r.canWork&&r.status==='scheduled')controls.append(B(T('start'),()=>transition(r,'start'),true));
 if(r.canWork&&r.mine&&r.status==='in_progress'){const note=E('textarea',null,'form-control');note.placeholder=tr('Completion notes','Notas da tarefa','完成說明');note.maxLength=1000;controls.append(note,B(T('submit'),()=>transition(r,'submit',{note:note.value}),true))}
 if(r.canReview&&r.status==='submitted')controls.append(B(T('complete'),()=>transition(r,'complete'),true),B(T('return'),()=>transition(r,'return')));
 if(r.canManage&&!r.mine&&['scheduled','in_progress'].includes(r.status))controls.append(B(T('cancel'),()=>{if(confirm(tr('Cancel this scheduled task?','Cancelar esta tarefa?','取消此任務？')))transition(r,'cancel')}));
 if(r.canManage&&r.status==='scheduled'){const details=E('details',null,'p3-reschedule');details.append(E('summary',T('reschedule')));const a=input('date','start',r.startDate),b=input('date','due',r.dueDate);details.append(field(tr('Start','Início','開始'),a),field(tr('Due','Prazo','到期'),b),B(T('reschedule'),()=>{if(dateValid(a.value)&&dateValid(b.value)&&a.value<=b.value)transition(r,'reschedule',{startDate:a.value,dueDate:b.value});else showToast(tr('Check the dates','Verifique as datas','請檢查日期'),'warning')}));controls.append(details)}
 if(controls.childElementCount)box.append(controls);return box}
function renderTasks(){const root=panes.tasks;root.replaceChildren();toolbar(root,T('tasks'),tr('Assignments · due dates · supervisor review','Atribuições · prazos · revisão','指派・期限・主管審核'),()=>{taskResult=null;loadTasks()});
 if(!taskResult){msg(root,T('loading'));later(loadTasks,'tasks');return}
 const data=taskResult,rows=data.tasks.slice(0,100),tiles=E('div',null,'v2-metrics');for(const k of ['scheduled','in_progress','submitted','completed'])tiles.append(countTile(k,rows.filter(x=>x.status===k).length));root.append(tiles);
 if(data.tasks.length>100||taskPage>0)msg(root,tr('Counts and calendar show this page of up to 100 tasks.','Contagens e calendário mostram esta página de até 100 tarefas.','統計與日曆顯示此頁最多 100 筆任務。'));
 if(data.targetRoles.length&&!S().training)root.append(createCard(data));root.append(calendar(rows));
 const list=card(tr('Work queue','Fila de trabalho','工作清單')),filter=E('div',null,'p3-filter'),search=input('search','search',taskSearch),sel=select('status',[['all',T('all')],...['scheduled','in_progress','submitted','completed','cancelled','overdue'].map(k=>[k,T(k)])]);search.placeholder=tr('Search tasks','Pesquisar tarefas','搜尋任務');sel.value=taskFilter;
 const items=E('div',null,'p3-task-list');const redraw=()=>{items.replaceChildren();const filtered=rows.filter(r=>(taskFilter==='all'||taskFilter==='overdue'&&dueState(r)||r.status===taskFilter)&&((r.title+' '+roleName(r.targetRole)+' '+(r.pointName||'')).toLowerCase().includes(taskSearch.toLowerCase())));for(const r of filtered)items.append(taskCard(r));if(!filtered.length)msg(items)};
 search.oninput=()=>{taskSearch=search.value;redraw()};sel.onchange=()=>{taskFilter=sel.value;redraw()};filter.append(search,sel);list.append(filter,items);redraw();
 const pagination=E('div',null,'p3-controls'),prev=B(tr('Previous','Anterior','上一頁'),()=>{if(taskPage>0){taskPage--;taskResult=null;loadTasks()}}),next=B(tr('Next','Seguinte','下一頁'),()=>{taskPage++;taskResult=null;loadTasks()});prev.disabled=taskPage===0;next.disabled=data.tasks.length<=100;pagination.append(prev,E('small',String(taskPage+1)),next);list.append(pagination);root.append(list)
}
function metric(label,v,unit){const n=E('div',null,'p3-summary-kpi');n.append(E('small',label),E('strong',format(v,unit)));return n}
function compare(title,items,unit=''){const box=card(title);const values=items.filter(x=>typeof x[1]==='number'&&Number.isFinite(x[1])&&x[1]>=0);if(!values.length){msg(box);return box}const max=Math.max(1,...values.map(x=>x[1]));for(const [label,n] of values){const line=E('div',null,'v2-bar-row'),h=E('div',null,'v2-bar-label'),track=E('div',null,'v2-track'),bar=E('div',null,'v2-fill');h.append(E('span',label),E('strong',format(n,unit)));bar.style.width=(n/max*100)+'%';track.append(bar);line.append(h,track);box.append(line)}return box}
async function loadExecutive(){const s=S();if(!current('executive'))return;if(loading){later(loadExecutive,'executive');return;}try{const r=await request('executive.summary',{from:reportRange[0],to:reportRange[1]});if(!r||r.module!=='TCMS3'||r.from!==reportRange[0]||r.to!==reportRange[1]||!r.production||!r.finance||!r.operations||!r.services||!r.tasks)throw Error();if(current('executive',s)){execResult=r;renderExecutive()}}catch{if(current('executive',s)){execResult=null;const old=panes.executive.querySelector('.p3-exec-results');if(old){old.replaceChildren();errorBox(old,loadExecutive)}}}}
function executiveMetrics(r){
 return [
 [tr('Production','Produção','生產'),[[tr('Approved harvest','Colheita aprovada','核准採收'),r.production.approvedHarvestKg,'kg'],[tr('Approved reports','Registos aprovados','核准報告'),r.production.approvedHarvestReports,'']]],
 [tr('Finance','Finanças','財務'),[[tr('Planned budget','Orçamento previsto','預算計畫'),r.finance.plannedMzn,'MZN'],[tr('Recorded actual','Real registado','已記錄實際'),r.finance.recordedActualMzn,'MZN'],[tr('Paid amounts','Montantes pagos','已支付金額'),r.finance.paidMzn,'MZN'],[tr('Pending procurement','Compras pendentes','待審採購'),r.finance.pendingProcurement,'']]],
 [tr('Operations','Operações','營運'),[[tr('Stock items','Artigos em stock','庫存品項'),r.operations.inventoryItems,''],[tr('Below threshold','Abaixo do mínimo','低於安全庫存'),r.operations.belowThreshold,'']]],
 [tr('Administrative services','Serviços administrativos','行政服務'),[[tr('Meals served','Refeições servidas','供餐數'),r.services.mealsServed,''],[tr('Open maintenance','Manutenção em aberto','未完成維修'),r.services.maintenanceOpen,'']]],
 [tr('Work programme','Plano de trabalho','工作計畫'),[[T('scheduled'),r.tasks.scheduled,''],[T('in_progress'),r.tasks.inProgress,''],[T('submitted'),r.tasks.submitted,''],[T('completed'),r.tasks.completed,''],[T('overdue'),r.tasks.overdue,'']]]
 ]}
function exportExec(r){const quote=s=>'"'+String(s).replaceAll('"','""')+'"';const lines=[[tr('Department','Departamento','部門'),tr('Indicator','Indicador','指標'),tr('Value','Valor','數值'),tr('Unit','Unidade','單位'),'From','To','Source']];for(const [department,rows] of executiveMetrics(r))for(const [label,n,u] of rows)lines.push([department,label,Number.isFinite(n)?n:'',u,r.from,r.to,S().training?'Fictional training data':'TCMS3 verified Farm records']);const file=new Blob(['\uFEFF'+lines.map(row=>row.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(file),a=E('a');a.href=url;a.download='TCMS3-executive-'+r.from+'-'+r.to+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function renderExecutive(){const root=panes.executive;root.replaceChildren();toolbar(root,T('executive'),tr('Farm-wide operational aggregates · no personal records','Indicadores agregados da machamba · sem dados pessoais','農場彙總・不含個資'),()=>loadExecutive());const filter=E('div',null,'p3-filter'),from=input('date','from',reportRange[0]),to=input('date','to',reportRange[1]);filter.append(field(tr('From','De','開始'),from),field(tr('To','Até','結束'),to),B(tr('Generate report','Gerar relatório','產生報告'),()=>{if(!dateValid(from.value)||!dateValid(to.value)||from.value>to.value||Date.parse(to.value)-Date.parse(from.value)>366*86400000){showToast(tr('Select a valid period of up to one year','Seleccione um período válido de até um ano','請選擇一年內的有效期間'),'warning');return}reportRange=[from.value,to.value];execResult=null;renderExecutive()},true));root.append(filter);
 const results=E('div',null,'p3-exec-results');root.append(results);
 if(!execResult){msg(results,T('loading'));later(loadExecutive,'executive')}else{const r=execResult,grid=E('div',null,'p3-exec-grid');for(const [department,rows] of executiveMetrics(r)){const b=card(department),kpis=E('div',null,'p3-summary-kpis');for(const [label,n,u] of rows)kpis.append(metric(label,n,u));b.append(kpis);grid.append(b)}results.append(grid);const charts=E('div',null,'v2-chart-grid');charts.append(compare(tr('Budget comparison','Comparação orçamental','預算比較'),[[tr('Planned','Planeado','計畫'),r.finance.plannedMzn],[tr('Recorded actual','Real registado','已記錄實際'),r.finance.recordedActualMzn]],'MZN'),compare(tr('Task progress','Progresso das tarefas','任務進度'),[[T('scheduled'),r.tasks.scheduled],[T('in_progress'),r.tasks.inProgress],[T('submitted'),r.tasks.submitted],[T('completed'),r.tasks.completed]]));results.append(charts);msg(results,tr('Budget values cover whole months overlapping the selected dates. Inventory is a current snapshot. A dash means no amount was recorded.','Orçamento inclui meses completos que coincidem com o período. Inventário é a situação actual. Traço indica valor não registado.','預算涵蓋所選期間重疊的完整月份；庫存為目前快照；破折號代表未記錄金額。'));results.append(B(tr('Export report CSV','Exportar relatório CSV','匯出 CSV 報告'),()=>exportExec(r),true))}
 const integration=card(tr('ERP module connections','Ligações dos módulos ERP','ERP 模組連線'));integration.append(E('p',tr('TCMS3 — Farm Management: verified aggregates available. Other ERP modules: not connected. No external figures are estimated or included.','TCMS3 — Gestão da Machamba: agregados verificados disponíveis. Outros módulos ERP: não ligados. Sem estimativas externas.','TCMS3 農場管理：已驗證彙總可用。其他 ERP 模組尚未連線，不包含外部估算。'),'v2-muted'));root.append(integration)
}
function weatherKind(symbol){
 const v=typeof symbol==='string'?symbol:'';
 if(v.includes('thunder'))return ['⛈️',tr('Thunderstorms','Trovoadas','雷雨'),'storm'];
 if(v.includes('snow')||v.includes('sleet'))return ['🌨️',tr('Snow / sleet','Neve / granizo','雪／雨夾雪'),'rain'];
 if(v.includes('rain'))return ['🌧️',tr('Rain','Chuva','降雨'),'rain'];
 if(v.includes('fog'))return ['🌫️',tr('Fog','Nevoeiro','霧'),'cloud'];
 if(v.includes('partlycloudy'))return ['⛅',tr('Partly cloudy','Parcialmente nublado','局部多雲'),'partly'];
 if(v.includes('cloud'))return ['☁️',tr('Cloudy','Nublado','多雲'),'cloud'];
 if(v.includes('fair'))return ['🌤️',tr('Mostly sunny','Pouco nublado','晴時多雲'),'partly'];
 if(v.includes('clear'))return ['☀️',tr('Clear','Céu limpo','晴朗'),'sun'];
 return ['—',tr('No symbol','Sem símbolo','無天氣圖示'),'cloud']
}
function forecastChart(host,days,metric,selected){
 host.replaceChildren();const canvas=E('canvas',null,'p3-weather-chart');canvas.width=660;canvas.height=250;canvas.setAttribute('role','img');canvas.setAttribute('aria-label',metric==='temp'?tr('Daily forecast temperature range','Intervalo diário de temperatura','每日預報氣溫範圍'):metric==='rain'?tr('Forecast rainfall','Precipitação prevista','預報降雨量'):tr('Maximum forecast wind','Vento máximo previsto','預報最大風速'));host.append(canvas);
 const c=canvas.getContext('2d');if(!c)return;const w=660,h=250,pad=48,top=20,bottom=205,keys=metric==='temp'?['maxC','minC']:metric==='rain'?['rainMm']:['maxWindMs'],values=days.flatMap(d=>keys.map(k=>d[k]).filter(Number.isFinite));if(!values.length){host.replaceChildren(E('p',tr('No forecast values available','Sem valores de previsão','沒有預報數值'),'v2-muted'));return}
 let lo=metric==='temp'?Math.floor((Math.min(...values)-2)/5)*5:0,hi=metric==='temp'?Math.ceil((Math.max(...values)+2)/5)*5:Math.max(1,Math.ceil(Math.max(...values)*1.15));if(hi<=lo)hi=lo+1;
 const x=i=>pad+(i+.5)*(w-pad-14)/days.length,y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);c.font='18px system-ui';c.textAlign='right';c.fillStyle='#657866';c.strokeStyle='#e4ebe1';c.lineWidth=1;
 for(let i=0;i<=4;i++){const v=lo+(hi-lo)*i/4,yy=y(v);c.beginPath();c.moveTo(pad,yy);c.lineTo(w-14,yy);c.stroke();c.fillText(String(Math.round(v*10)/10),pad-8,yy+6)}
 c.fillStyle='#f0f6e9';c.fillRect(x(selected)-(w-pad-14)/days.length*.43,top,(w-pad-14)/days.length*.86,bottom-top);
 c.textAlign='center';for(let i=0;i<days.length;i++){c.fillStyle='#657866';c.fillText(days[i].date.slice(5),x(i),h-12)}
 keys.forEach((key,index)=>{const col=metric==='rain'?'#469BD6':metric==='wind'?'#548D70':index===0?'#E88B19':'#337FB8';c.strokeStyle=col;c.fillStyle=col;c.lineWidth=3;
 if(metric==='temp'){let previous=false;c.beginPath();days.forEach((d,i)=>{if(d[key]===null){previous=false;return}if(previous)c.lineTo(x(i),y(d[key]));else c.moveTo(x(i),y(d[key]));previous=true});c.stroke();days.forEach((d,i)=>{if(d[key]===null)return;c.beginPath();c.arc(x(i),y(d[key]),5,0,Math.PI*2);c.fill();c.fillText(String(d[key])+'°',x(i),y(d[key])+(index===0?-10:22))})}
 else days.forEach((d,i)=>{if(d[key]===null)return;const bw=Math.min(38,(w-pad)/days.length*.6);c.fillRect(x(i)-bw/2,y(d[key]),bw,bottom-y(d[key]));c.fillText(String(Math.round(d[key]*10)/10),x(i),Math.max(15,y(d[key])-7))})});
}
function forecastBox(box,r){
 box.replaceChildren(E('h2',tr('Ponto C · Weather forecast','Ponto C · Previsão meteorológica','C 區・天氣預報'),'v2-card-title'));if(!r)return;
 const days=r.forecast,grid=E('div',null,'p3-forecast'),summary=E('div',null,'p3-weather-summary'),chart=E('div',null,'p3-chart-host'),tabs=E('div',null,'p3-weather-tabs');
 let selected=0,metric='temp';const dayButtons=[],tabButtons=[];
 function paint(){const d=days[selected],kind=weatherKind(d.symbol);summary.replaceChildren();const hero=E('div',null,'p3-weather-hero'),icon=E('span',kind[0],'p3-weather-icon large '+kind[2]),detail=E('div');detail.append(E('small',d.date+' · '+kind[1]),E('strong',format(d.minC,'°C')+' – '+format(d.maxC,'°C')));hero.append(icon,detail);const meta=E('div',null,'p3-weather-meta');meta.append(E('span','💧 '+format(d.rainMm,'mm')+' '+tr('rain','chuva','降雨')),E('span','➝ '+format(d.maxWindMs,'m/s')+' '+tr('max wind','vento máx.','最大風速')));summary.append(hero,meta);
 dayButtons.forEach((b,i)=>{b.classList.toggle('selected',i===selected);b.setAttribute('aria-pressed',String(i===selected))});tabButtons.forEach(([k,b])=>{b.classList.toggle('active',k===metric);b.setAttribute('aria-pressed',String(k===metric))});forecastChart(chart,days,metric,selected)}
 days.forEach((d,i)=>{const kind=weatherKind(d.symbol),b=E('button',null,'p3-weather-day');b.type='button';b.title=kind[1];const date=new Date(d.date+'T12:00:00Z'),weekday=new Intl.DateTimeFormat(loc(),{weekday:'short',timeZone:'UTC'}).format(date);b.append(E('small',weekday+' '+d.date.slice(5)),E('span',kind[0],'p3-weather-icon '+kind[2]),E('strong',format(d.minC,'°C')+' – '+format(d.maxC,'°C')),E('small',format(d.rainMm,'mm')));b.onclick=()=>{selected=i;paint()};dayButtons.push(b);grid.append(b)});
 for(const [key,label] of [['temp',tr('Temperature','Temperatura','氣溫')],['rain',tr('Rain','Chuva','降雨')],['wind',tr('Wind','Vento','風速')]]){const b=B(label,()=>{metric=key;paint()});tabs.append(b);tabButtons.push([key,b])}
 box.append(grid,summary,tabs,chart);paint();msg(box,r.source==='Open-Meteo'?tr('Model forecast · Mozambique local dates · estimated daily rainfall.','Previsão do modelo · datas locais de Moçambique · chuva diária estimada.','模式預報・莫三比克當地日期・預估每日降雨。'):tr('Model forecast, not field observations · UTC dates · rain requires a full 24-hour period.','Previsão do modelo, não observações · dias UTC · chuva exige 24 horas.','模式預報，非田間觀測・UTC 日期・降雨需完整 24 小時。'));const source=E('a',r.source||'MET Norway');source.href=r.source==='Open-Meteo'?'https://open-meteo.com/':'https://www.met.no/';source.target='_blank';source.rel='noopener noreferrer';const foot=E('p',null,'p3-message');foot.append(source,document.createTextNode(' · '+(r.issuedAt||r.fetchedAt||'')+(r.releaseCache?' · '+tr('Recently retrieved','Obtida recentemente','近期取得'):'')+' · CC BY 4.0'));box.append(foot)
}
function validForecast(r){return ['MET Norway','Open-Meteo'].includes(r?.source)&&Array.isArray(r.forecast)&&r.forecast.length>0&&r.forecast.length<=6&&r.forecast.every(d=>dateValid(d.date)&&['minC','maxC','rainMm','maxWindMs'].every(k=>d[k]===null||typeof d[k]==='number'&&Number.isFinite(d[k])))}
function environmentPane(){const root=panes.environment,s=S();FarmMap.destroyReadOnly?.('p3EnvironmentMap');root.replaceChildren();
 const grid=E('div',null,'p3-environment-grid'),mapBox=card(tr('Satellite & farm map','Satélite e mapa da machamba','衛星與農場地圖')),weather=card(tr('Ponto C · Weather forecast','Ponto C · Previsão meteorológica','C 區・天氣預報')),map=E('div',null,'v2-map p3-map');map.id='p3EnvironmentMap';mapBox.append(map);
 msg(mapBox,tr('Orange dashed outline: protected farm perimeter. Satellite imagery is historical, not real-time.','Contorno laranja tracejado: perímetro protegido. Imagem histórica, não em tempo real.','橙色虛線：受保護的農場邊界。衛星為歷史影像，非即時。'));
 grid.append(mapBox,weather);root.append(grid);
 const stillHere=()=>current('environment',s)&&by('p3EnvironmentMap')===map;
 if(s.training||s.previewOnly){msg(weather,T('training'));later(()=>FarmMap.initEnvironment?.(map.id,['top_management','production_manager','farm_technician'].includes(s.role)),'environment');return}
 const status=E('p',tr('Loading regional weather…','A carregar previsão regional…','載入區域天氣預報…'),'p3-message');status.setAttribute('role','status');
 const refresh=B(tr('Refresh forecast','Actualizar previsão','更新預報'),async()=>{if(refresh.disabled||!stillHere())return;await loadForecast()},true);refresh.disabled=true;
 function draw(){forecastBox(weather,forecast);weather.append(status,refresh)}
 if(!forecast){const cached=window.TCMSPublicEnvironment?.releaseForecast(s);if(validForecast(cached))forecast=cached;}
 const cachedLabel=()=>forecast?.releaseCache?tr('Showing recently retrieved forecast · live refresh unavailable.','Previsão obtida recentemente · actualização ao vivo indisponível.','顯示近期取得的預報・即時更新暫不可用。') : tr('Forecast unavailable · refresh to retry.','Previsão indisponível · actualize para tentar novamente.','預報無法載入・請更新重試。');
 let mapReady=Promise.resolve();
 async function loadForecast(){refresh.disabled=true;status.textContent=forecast?tr('Updating forecast…','A actualizar previsão…','正在更新預報…'):tr('Loading regional weather…','A carregar previsão regional…','載入區域天氣預報…');
  try{
   let r;
   try{r=await window.TCMSPublicEnvironment.forecast(s)}catch{
    if(!stillHere())return;status.textContent=tr('Public feed unavailable · trying MET Norway…','Fonte pública indisponível · a tentar MET Norway…','公開來源無法載入・嘗試 MET Norway…');
    await mapReady.catch(()=>{});if(!stillHere())return;r=await request('environment.forecast')
   }
   if(!validForecast(r))throw Error('invalid forecast');if(stillHere()){forecast=r;status.textContent='';draw()}
  }catch{if(stillHere())status.textContent=cachedLabel()}finally{if(stillHere())refresh.disabled=false}}
 draw();
 later(()=>{if(!stillHere())return;mapReady=(async()=>{await FarmMap.initEnvironment?.(map.id,['top_management','production_manager','farm_technician'].includes(s.role));if(stillHere())await FarmMap.loadSatellite?.(map.id)})().catch(()=>{});void loadForecast()},'environment');

}
function active(){const k=AppState.currentTab?.replace('p3_','');if(k==='tasks')renderTasks();else if(k==='executive')renderExecutive();else if(k==='environment')environmentPane()}
const oldTab=switchTab;switchTab=tab=>{const s=S();if(s!==activeSession)reset(s);if(tab!=='p3_environment')FarmMap.destroyReadOnly?.('p3EnvironmentMap');clearTimeout(timer);mount();oldTab(tab);if(tab.startsWith('p3_'))active()};
const oldRender=renderDataForRole;renderDataForRole=role=>{oldRender(role);if(S()?.role!==role)return;mount();if(AppState.currentTab?.startsWith('p3_'))active()};
window.addEventListener('tcms-dashboard-cleared',()=>reset(null));
})();
