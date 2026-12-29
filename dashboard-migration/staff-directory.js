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

/* Single authoritative Portal request inbox. Decisions require a centrally authenticated Portal session. */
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
let session=null,serial=0,result=null,loading=false,failed=false;
function eligible(s){return s?.role==='administrator'&&!s.training&&!s.previewOnly&&(!TCMSDashboard.ownerMode||s.ownerKind==='module_owner'&&s.ownerOperationalWrites)}
function reset(){serial++;session=null;result=null;loading=false;failed=false;pane.replaceChildren()}
function here(s){return TCMSDashboard.session===s&&s===session&&AppState.currentTab===tab}
function render(){
 pane.replaceChildren();const s=TCMSDashboard.session;if(s?.role!=='administrator')return;
 const card=node('article',undefined,'card ws-card');
 card.append(node('h2',tr('Pending access requests','Pedidos de acesso pendentes','待審核存取申請'),'card-title'));
 if(!eligible(s)){card.append(node('p',tr('The live request queue is unavailable in training or preview mode.','A fila real não está disponível em modo de treino ou pré-visualização.','訓練或預覽模式無法讀取真實申請。'),'migration-note'));pane.append(card);return}
 const actions=node('div',undefined,'staff-actions');
 const refresh=node('button',tr('Refresh requests','Actualizar pedidos','重新整理申請'),'btn btn-secondary btn-sm');refresh.type='button';refresh.disabled=loading;refresh.onclick=()=>load();
 const portal=node('a',tr('Review & assign in Portal','Rever e atribuir no Portal','前往入口審核及分配'),'btn btn-primary btn-sm');portal.href='https://fernandocossa-bot.github.io/tcms-portal/permissions.html';portal.target='_blank';portal.rel='noopener noreferrer';
 actions.append(refresh,portal);
 const status=node('p',loading?tr('Loading verified requests…','A carregar pedidos verificados…','載入已驗證申請中…'):failed?tr('Queue unavailable. Refresh to retry; no request has been changed.','Fila indisponível. Actualize; nenhum pedido foi alterado.','佇列無法載入，請重試；未變更任何申請。'):result?tr('Pending: ','Pendentes: ','待審核：')+result.pendingCount+(result.hasMore?tr(' (first 100 shown)',' (primeiros 100)','（顯示前 100 筆）'):''):tr('Refresh to load the verified requests.','Actualize para carregar os pedidos.','請重新整理以載入申請。'),'migration-note');status.setAttribute('role','status');
 card.append(status,actions);
 if(result&&!failed&&!loading&&result.rows.length){
  const wrap=node('div',undefined,'ws-table-wrap'),table=node('table',undefined,'data-table'),head=node('thead'),hr=node('tr'),body=node('tbody');
  for(const h of [tr('Portal user UUID','UUID do utilizador','入口使用者 UUID'),tr('Status','Estado','狀態'),tr('Requested','Pedido','申請日期'),tr('Version','Versão','版本')])hr.append(node('th',h));
  head.append(hr);table.append(head);
  for(const r of result.rows){const row=node('tr');for(const v of [r.userId,tr('Pending','Pendente','待審核'),r.requestedAt?new Date(r.requestedAt).toLocaleString(currentLocale):'—',String(r.version)])row.append(node('td',v));body.append(row)}
  table.append(body);wrap.append(table);card.append(wrap);
 }else if(result&&!failed&&!loading&&!result.rows.length)card.append(node('p',tr('No pending requests.','Sem pedidos pendentes.','沒有待審核申請。'),'text-muted'));
 if(TCMSDashboard.ownerMode)card.append(node('p',tr('New Portal assignments are synchronized when the protected owner reviews the central Portal queue. Open Review & assign in Portal, then refresh here. Employees do not need to sign in.','As novas atribuições são sincronizadas quando o titular revê a fila central do Portal. Abra Rever e atribuir no Portal e actualize aqui. Os colaboradores não precisam de iniciar sessão.','受保護的管理員查看中央入口佇列時會同步新指派。請開啟入口審核，再重新整理此處；員工不需登入。'),'text-muted'));
 card.append(node('p',tr('Names, approval, rejection, roles and production points are managed in the secure Portal permissions panel. The Farm inbox reflects those same requests.','Nomes, aprovação, rejeição, funções e pontos são geridos no painel seguro do Portal. Esta fila reflecte os mesmos pedidos.','姓名、核准、拒絕、角色及生產據點均在安全入口權限頁面管理；此農場佇列顯示相同申請。'),'text-muted'));
 pane.append(card);
}
async function load(){
 const s=TCMSDashboard.session;if(!eligible(s)||AppState.currentTab!==tab||loading)return;
 session=s;result=null;failed=false;loading=true;const stamp=++serial;render();
 try{const value=await TCMSDashboard.accessInbox();if(!here(s)||stamp!==serial)return;result=value}
 catch{if(here(s)&&stamp===serial)failed=true}
 finally{if(here(s)&&stamp===serial){loading=false;render()}}
}
const previousTab=switchTab;switchTab=id=>{if(id!==tab){if(session)reset()}previousTab(id);if(id===tab&&AppState.currentTab===tab){reset();render();if(eligible(TCMSDashboard.session))void load()}};
const previousRender=renderDataForRole;renderDataForRole=role=>{previousRender(role);if(role!=='administrator'){if(session)reset();return}if(AppState.currentTab===tab){if(session!==TCMSDashboard.session){reset();render();if(eligible(TCMSDashboard.session))void load()}else render()}};
window.addEventListener('tcms-dashboard-cleared',reset);
})();
