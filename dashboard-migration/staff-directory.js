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
