/* Employee registration references. Portal identity, OTP and module approval stay separate. */
(function(){
'use strict';
const langs=['en-GB','pt-MZ','zh-TW'], tr=(a,b,c)=>[a,b,c][Math.max(0,langs.indexOf(currentLocale))];
const title=()=>tr('Employee directory','Directório de colaboradores','員工名冊');
for(let i=0;i<langs.length;i++)I18N_DICTIONARY[langs[i]]['nav.adm_employees']=['Employees','Colaboradores','員工'][i];
const host=document.getElementById('pane_adm_employees');if(!host)return;
const legacy=host.querySelector('.card');if(legacy)legacy.classList.add('staff-legacy');
const section=document.createElement('section');section.className='card ws-card staff-directory';host.prepend(section);
const node=(tag,value,cls)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=value;if(cls)n.className=cls;return n};
let session=null,rows=[],offset=0,serial=0,loading=false,requestId=null,requestSignature=null,message='';
const action=(label,fn)=>{const b=node('button',label,'btn btn-secondary btn-sm');b.type='button';b.onclick=fn;return b};
function active(s){return s&&TCMSDashboard.session===s&&s.role==='administrator'}
function roleLabel(role){const a=TCMSRoleCatalog[role]?.name;return a?a[Math.max(0,langs.indexOf(currentLocale))]:role}
async function load(next=offset){
 const s=session;if(!active(s)||s.training||s.previewOnly||loading)return;
 loading=true;const stamp=++serial;message=tr('Loading registrations…','A carregar registos…','載入登記中…');render();
 try{const result=await TCMSDashboard.staffRequest('staff.directory.read',{offset:next});if(!active(s)||stamp!==serial)return;
  if(!Array.isArray(result.employees)||result.offset!==next)throw Error();
  rows=result.employees;offset=next;message='';
 }catch{if(active(s)&&stamp===serial)message=tr('Directory not available. Refresh and try again.','Directório indisponível. Actualize e tente novamente.','目前無法讀取名冊。請重新整理再試。')}
 finally{if(active(s)&&stamp===serial){loading=false;render()}}
}
function render(){
 section.replaceChildren();const s=session;if(!active(s))return;
 section.append(node('h2',title(),'card-title'));
 const info=node('p',s.training?tr('Fictional employees for training only. No real accounts, messages or access grants.','Colaboradores fictícios para treino. Sem contas, mensagens ou permissões reais.','僅供訓練的模擬員工。沒有真實帳戶、訊息或權限。'):tr('Register staff and generate a Farm employee number automatically. Central Portal HR creates the identity, verifies contacts and authorises access separately.','Registe colaboradores e gere automaticamente o número da machamba. RH do Portal cria a identidade, verifica contactos e autoriza acesso separadamente.','登記員工並自動產生農場員工編號。入口人資另行建立身分、驗證聯絡資料並授權。'),'text-muted');section.append(info);
 if(!s.training&&!s.previewOnly&&(!s.ownerKind||s.ownerOperationalWrites)){
  const form=node('form',undefined,'ws-form');form.dataset.unitForm='1';
  const fields={fullName:[tr('Full name','Nome completo','姓名'),'text'],email:[tr('Email','Email','電子郵件'),'email'],phone:[tr('Phone (international format)','Telefone (formato internacional)','電話（國際格式）'),'tel']},inputs={};
  for(const [key,[label,type]] of Object.entries(fields)){const l=node('label',label,'role-field'),input=node('input',undefined,'form-control');input.type=type;input.name=key;input.maxLength=key==='fullName'?120:key==='email'?254:16;input.required=key==='fullName';if(key==='phone')input.placeholder='+258…';inputs[key]=input;l.append(input);form.append(l)}
  const label=node('label',tr('Requested position','Função solicitada','申請職位'),'role-field'),select=node('select',undefined,'form-control');select.required=true;select.name='requestedRole';
  const empty=node('option',tr('Select position','Seleccione a função','選擇職位'));empty.value='';select.append(empty);
  for(const role of Object.keys(TCMSRoleCatalog).filter(r=>r!=='module_owner'&&(s.ownerKind||!['administrator','system_auditor','top_management'].includes(r)))){
   const opt=node('option',roleLabel(role));opt.value=role;select.append(opt)
  }
  label.append(select);form.append(label);
  const submit=node('button',tr('Register employee','Registar colaborador','登記員工'),'btn btn-primary');submit.type='submit';submit.disabled=loading;form.append(submit);section.append(form);
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(!active(s)||loading||!form.reportValidity())return;
   const fullName=inputs.fullName.value.trim(),email=inputs.email.value.trim().toLowerCase()||null,phone=inputs.phone.value.trim()||null,requestedRole=select.value;
   if(fullName.length<2||!email&&!phone||phone&&!/^\+[1-9][0-9]{7,14}$/.test(phone)){showToast(tr('Enter a name and email or international phone.','Introduza nome e email ou telefone internacional.','請輸入姓名及電子郵件或國際電話。'),'warning');return}
   const signature=JSON.stringify([fullName,email,phone,requestedRole]);if(signature!==requestSignature){requestSignature=signature;requestId=crypto.randomUUID()}
   submit.disabled=true;loading=true;const stamp=++serial;
   try{const result=await TCMSDashboard.staffRequest('staff.directory.create',{id:requestId,fullName,email,phone,requestedRole});
    if(!active(s)||stamp!==serial)return;
    const r=result?.employee;if(r?.id!==requestId||!/^TZ-FARM-[0-9]{6,}$/.test(r.employeeNumber)||r.status!=='pending_portal')throw Error();
    requestId=null;requestSignature=null;message=tr('Registered: ','Registado: ','已登記：')+r.employeeNumber;rows=offset===0?[r,...rows.filter(x=>x.id!==r.id)]:[r];offset=0;form.reset();
   }catch{if(active(s)&&stamp===serial){message=tr('Registration not confirmed. Check duplicate contacts or retry.','Registo não confirmado. Verifique contactos duplicados ou tente novamente.','尚未確認登記。請檢查重複聯絡資料或重試。');showToast(message,'warning')}}
   finally{if(active(s)&&stamp===serial){loading=false;if(requestId===null)render();else submit.disabled=false}}
  });
 }
 if(message)section.append(node('p',message,'migration-note'));
 const data=s.training?MECUZI_DATA.employees:rows;
 const wrap=node('div',undefined,'ws-table-wrap'),table=node('table',undefined,'data-table'),head=node('thead'),hr=node('tr');
 for(const h of [tr('Employee no.','Nº colaborador','員工編號'),tr('Full name','Nome completo','姓名'),tr('Position','Função','職位'),tr('Email','Email','電子郵件'),tr('Phone','Telefone','電話'),tr('Account status','Estado da conta','帳戶狀態')])hr.append(node('th',h));
 head.append(hr);table.append(head);const body=node('tbody');
 for(const row of data.slice(0,100)){const trr=node('tr');for(const v of [row.employeeNumber,row.fullName,roleLabel(row.requestedRole||row.role),row.email||'—',row.phone||'—',s.training?tr('Training only','Apenas treino','僅供訓練'):tr('Pending Portal verification','Aguarda verificação do Portal','待入口驗證')])trr.append(node('td',String(v??'—')));body.append(trr)}
 table.append(body);wrap.append(table);section.append(wrap);
 if(!data.length)section.append(node('p',tr('No employee registrations yet.','Ainda sem registos de colaboradores.','尚未登記員工。'),'text-muted'));
 if(!s.training&&!s.previewOnly){const a=node('div',undefined,'staff-actions');a.append(action(tr('Refresh','Actualizar','重新整理'),()=>load(offset)));if(offset>0)a.append(action(tr('Previous','Anterior','上一頁'),()=>load(Math.max(0,offset-100))));if(rows.length>100)a.append(action(tr('Next','Seguinte','下一頁'),()=>load(offset+100)));section.append(a)}
}
function reset(){++serial;session=null;rows=[];offset=0;loading=false;requestId=null;requestSignature=null;message='';section.replaceChildren()}
const previous=renderDataForRole;
renderDataForRole=role=>{previous(role);const s=TCMSDashboard.session;if(role!=='administrator'||!s){reset();return}if(session!==s){reset();session=s;rows=(MECUZI_DATA.employeeDirectory||[]).slice(0,101);render()}else render()};
window.addEventListener('tcms-dashboard-cleared',reset);
})();

/* Verified Portal request queue, shared by overview and access workspace. */
(function(){
'use strict';
const locales=['en-GB','pt-MZ','zh-TW'],tr=(a,b,c)=>[a,b,c][Math.max(0,locales.indexOf(currentLocale))];
const tab='adm_access_requests',host=document.getElementById('pane_adm_employees')?.parentElement;
if(!host)return;
const pane=document.createElement('section');pane.className='tab-pane';pane.id='pane_'+tab;host.append(pane);
const nav=ROLE_NAV_CONFIG.administrator,index=nav.findIndex(x=>x.id==='adm_employees');
nav.splice(Math.max(0,index),0,{id:tab,i18n:'nav.adm_access_requests',icon:nav[index]?.icon||nav[0].icon});
locales.forEach((l,i)=>I18N_DICTIONARY[l]['nav.adm_access_requests']=['Access Requests','Pedidos de acesso','存取申請'][i]);
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const button=(label,fn,primary=false)=>{const b=node('button',label,'btn '+(primary?'btn-primary':'btn-secondary')+' btn-sm');b.type='button';b.onclick=fn;return b};
const portalLink=label=>{const a=node('a',label,'btn btn-primary btn-sm');a.href='https://fernandocossa-bot.github.io/tcms-portal/permissions.html#farm';a.target='_blank';a.rel='noopener noreferrer';return a};
let session=null,serial=0,result=null,loading=false,failed=false,selected=null,revising=false,points=null,reviewError='',deciding=false,notice='';
function eligible(s){return s?.role==='administrator'&&!s.training&&!s.previewOnly&&(!TCMSDashboard.ownerMode||s.ownerKind==='module_owner'&&s.ownerOperationalWrites)}
function reset(){serial++;session=null;result=null;loading=false;failed=false;selected=null;revising=false;points=null;reviewError='';deciding=false;notice='';pane.replaceChildren()}
function valid(s){return TCMSDashboard.session===s&&session===s}
function peek(){return valid(TCMSDashboard.session)&&eligible(session)?{result,loading,failed}:null}
function notify(){if(AppState.currentTab===tab)render();window.dispatchEvent(new Event('tcms-access-queue-changed'))}
async function load(force=false){
 const s=TCMSDashboard.session;if(!eligible(s))return;
 if(session!==s){reset();session=s}
 if(loading||deciding||(!force&&(result||failed)))return;
 result=null;failed=false;loading=true;selected=null;points=null;reviewError='';const stamp=++serial;notify();
 try{const value=await TCMSDashboard.accessInbox();if(valid(s)&&stamp===serial)result=value}
 catch{if(valid(s)&&stamp===serial)failed=true}
 finally{if(valid(s)&&stamp===serial){loading=false;notify()}}
}
window.TCMSAccessQueue=Object.freeze({peek,load});
const applicant=r=>r.displayName||r.email||tr('Unmatched Portal identity','Identidade do Portal não identificada','未識別的入口身分');
const date=r=>r.requestedAt?new Date(r.requestedAt).toLocaleString(currentLocale):'—';
async function review(r){
 const s=session;if(!valid(s)||!result?.rows.some(x=>x.userId===r.userId&&x.version===r.version)||deciding)return;
 selected=r;points=null;reviewError='';revising=true;render();
 try{if(r.portalIdentityVerified&&await TCMSDashboard.accessReviewCapability()){const p=await TCMSDashboard.accessReviewPoints();if(valid(s)&&selected===r)points=p}}
 catch{if(valid(s)&&selected===r)reviewError=tr('Direct review unavailable. Continue in the Portal.','Revisão directa indisponível. Continue no Portal.','目前無法直接審核，請前往入口。')}
 finally{if(valid(s)&&selected===r){revising=false;render()}}
}
function renderReview(card,r){
 const box=node('section',undefined,'ws-card access-review-detail');box.setAttribute('aria-label',tr('Review request','Rever pedido','審核申請'));
 box.append(node('h3',applicant(r),'card-title'));
 if(r.email&&r.email!==applicant(r))box.append(node('p',r.email,'text-muted'));
 box.append(node('p',r.userId,'text-muted'),node('p',tr('Pending — no operational access','Pendente — sem acesso operacional','待審核 — 尚無操作權限'),'migration-note'));
 if(revising){box.append(node('p',tr('Checking review authorisation…','A verificar autorização…','檢查審核權限中…'),'text-muted'))}
 else if(!points){
  box.append(node('p',r.portalIdentityVerified?tr('The current Portal bridge requires final decisions in its permissions panel.','O Portal exige decisões finais no seu painel de permissões.','目前須在入口權限頁完成最終決定。'):tr('Verify the applicant identity in the Portal before making a decision.','Confirme a identidade no Portal antes de decidir.','請先在入口確認申請人身分。'),'text-muted'));
  if(reviewError)box.append(node('p',reviewError,'migration-note'));
  box.append(portalLink(tr('Approve / Reject in Portal','Aprovar / Rejeitar no Portal','前往入口核准／拒絕')));
 }else{
  const form=node('form',undefined,'ws-form access-review-form');const roleLabel=node('label',tr('Assigned role','Função atribuída','分配角色'),'role-field'),role=node('select',undefined,'form-control');
  for(const code of ['reader',...Object.keys(TCMSRoleCatalog).filter(x=>x!=='module_owner')]){const opt=node('option',code==='reader'?tr('Reader','Leitor','唯讀'):TCMSRoleCatalog[code].name[Math.max(0,locales.indexOf(currentLocale))]);opt.value=code;role.append(opt)}
  roleLabel.append(role);form.append(roleLabel);
  const scope=node('fieldset');scope.append(node('legend',tr('Production points','Pontos de produção','生產據點')));const checks=points.map(p=>{const l=node('label',undefined,'role-field'),input=node('input');input.type='checkbox';input.value=p.id;input.disabled=deciding;l.append(input,node('span',p.name));scope.append(l);return input});form.append(scope);
  const reasonLabel=node('label',tr('Decision reason','Motivo da decisão','決定原因'),'role-field'),reason=node('textarea',undefined,'form-control');reason.required=true;reason.maxLength=500;reasonLabel.append(reason);form.append(reasonLabel);
  const row=node('div',undefined,'staff-actions'),approve=button(tr('Approve','Aprovar','核准'),()=>decide('approved'),true),reject=button(tr('Reject','Rejeitar','拒絕'),()=>decide('rejected'));
  function enable(){approve.disabled=deciding||!checks.some(x=>x.checked)||!reason.value.trim();reject.disabled=deciding||!reason.value.trim()}
  scope.onchange=enable;reason.oninput=enable;enable();row.append(approve,reject);form.append(row);form.onsubmit=e=>e.preventDefault();box.append(form);
  async function decide(state){
   if(deciding||!valid(session)||selected!==r)return;
   const ids=checks.filter(x=>x.checked).map(x=>x.value),note=reason.value.trim(),chosen=role.value;
   if(!note||(state==='approved'&&!ids.length))return;
   if(!window.confirm((state==='approved'?tr('Approve access for ','Aprovar acesso de ','核准存取：'):tr('Reject access for ','Rejeitar acesso de ','拒絕存取：'))+applicant(r)+'?'))return;
   const s=session;deciding=true;enable();role.disabled=reason.disabled=true;checks.forEach(x=>x.disabled=true);
   try{await TCMSDashboard.accessDecision(r,state,note,chosen,ids);if(!valid(s))return;notice=tr('Decision saved.','Decisão guardada.','已儲存決定。');selected=null}
   catch{if(valid(s)){notice=tr('Decision not confirmed. Refresh the queue before retrying.','Decisão não confirmada. Actualize antes de tentar novamente.','未確認決定。請重新整理後再試。');selected=null}}
   finally{if(valid(s)){deciding=false;void load(true)}}
  }
 }
 box.append(button(tr('Close review','Fechar revisão','關閉審核'),()=>{if(!deciding){selected=null;points=null;render()}}));card.append(box);
}
function render(){
 pane.replaceChildren();const s=TCMSDashboard.session;if(s?.role!=='administrator')return;
 const card=node('article',undefined,'card ws-card access-queue');
 card.append(node('h2',tr('Pending access requests','Pedidos de acesso pendentes','待審核存取申請'),'card-title'));
 if(!eligible(s)){card.append(node('p',tr('The live request queue is unavailable in training or preview mode.','A fila real não está disponível em modo de treino ou pré-visualização.','訓練或預覽模式無法讀取真實申請。'),'migration-note'));pane.append(card);return}
 const actions=node('div',undefined,'staff-actions'),refresh=button(tr('Refresh requests','Actualizar pedidos','重新整理申請'),()=>load(true));refresh.disabled=loading||deciding;
 actions.append(refresh,portalLink(tr('Review & assign in Portal','Rever e atribuir no Portal','前往入口審核及分配')));
 const status=node('p',loading?tr('Loading verified requests…','A carregar pedidos verificados…','載入已驗證申請中…'):failed?tr('Queue unavailable. Refresh to retry.','Fila indisponível. Actualize para tentar novamente.','佇列無法載入，請重新整理。'):result?tr('Pending: ','Pendentes: ','待審核：')+(result.hasMore&&!TCMSDashboard.ownerMode?result.pendingCount+'+':result.pendingCount)+(result.hasMore?tr(' (first 100 shown)',' (primeiros 100)','（顯示前 100 筆）'):''):tr('Loading verified requests…','A carregar pedidos verificados…','載入已驗證申請中…'),'migration-note');status.setAttribute('role','status');card.append(status,actions);
 if(notice)card.append(node('p',notice,'migration-note'));
 if(result&&!failed&&!loading&&result.rows.length){
  const wrap=node('div',undefined,'ws-table-wrap'),table=node('table',undefined,'data-table'),head=node('thead'),hr=node('tr'),body=node('tbody');
  for(const h of [tr('Applicant','Requerente','申請人'),tr('Status','Estado','狀態'),tr('Requested','Pedido','申請日期'),tr('Action','Acção','操作')])hr.append(node('th',h));head.append(hr);table.append(head);
  for(const r of result.rows){const row=node('tr'),who=node('td');who.append(node('strong',applicant(r)));if(r.email&&r.email!==applicant(r))who.append(node('div',r.email,'text-muted'));who.append(node('div',r.userId,'text-muted access-uuid'));row.append(who,node('td',tr('Pending','Pendente','待審核')),node('td',date(r)));const act=node('td'),b=button(tr('Review','Rever','審核'),()=>review(r),true);b.disabled=deciding;act.append(b);row.append(act);body.append(row)}
  table.append(body);wrap.append(table);card.append(wrap);
 }else if(result&&!failed&&!loading&&!result.rows.length)card.append(node('p',tr('No pending requests.','Sem pedidos pendentes.','沒有待審核申請。'),'text-muted'));
 if(selected)renderReview(card,selected);
 if(TCMSDashboard.ownerMode)card.append(node('p',tr('Independent access shows the same pending requests. Open the Portal to synchronise new assignments and make decisions.','Acesso independente mostra os mesmos pedidos. Abra o Portal para sincronizar novas atribuições e decidir.','獨立登入顯示相同待審申請；請前往入口同步及決定。'),'text-muted'));
 pane.append(card);
}
const previousTab=switchTab;switchTab=id=>{previousTab(id);if(id===tab&&AppState.currentTab===tab){render();void load()}};
const previousRender=renderDataForRole;renderDataForRole=role=>{previousRender(role);if(session&&session!==TCMSDashboard.session)reset();if(role==='administrator'&&AppState.currentTab===tab){render();void load()}};
window.addEventListener('tcms-dashboard-cleared',reset);
})();
