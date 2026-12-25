(function(){
'use strict';
const catalog=window.TCMSRoleCatalog, locales=['en-GB','pt-MZ','zh-TW'];
const i=()=>Math.max(0,locales.indexOf(currentLocale)), tr=(en,pt,zh)=>[en,pt,zh][i()], local=a=>a?.[i()]||a?.find(Boolean)||'—';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const btn=(text,fn,primary=false)=>{const b=el('button',text,'btn '+(primary?'btn-primary':'btn-secondary')+' btn-sm');b.type='button';b.onclick=fn;return b};
const periods={daily:['Daily','Diária','每日'],weekly:['Weekly','Semanal','每週'],monthly:['Monthly','Mensal','每月'],quarterly:['Quarterly','Trimestral','每季'],annual:['Annual','Anual','每年'],per_event:['Per event','Por ocorrência','每次事件']};
let button,dialog,content,heading,closeButton,session,remote,selected,draft,editing=false,loading=false,message='',seq=0;
function reset(){seq++;session=null;remote=null;draft=null;editing=false;loading=false;message='';if(dialog?.open)dialog.close()}
function update(){if(!button)return;const s=TCMSDashboard.session;button.hidden=!s||!catalog[s.role];button.textContent=tr('Role Description','Descrição da Função','職務說明');if(dialog?.open&&session!==s)reset();}
function canEdit(){return !loading&&remote?.editableRoles.includes(selected)}
function validKpi(x){return x&&typeof x.id==='string'&&Array.isArray(x.title)&&x.title.length===3&&x.title.every(v=>typeof v==='string')&&Array.isArray(x.measure)&&x.measure.length===3&&x.measure.every(v=>typeof v==='string')&&typeof x.target==='string'&&Object.hasOwn(periods,x.frequency)}
function validate(r){if(!r||!Array.isArray(r.readableRoles)||!Array.isArray(r.editableRoles)||!r.profiles||typeof r.profiles!=='object')throw Error();const readableRoles=r.readableRoles.filter(x=>Object.hasOwn(catalog,x)),editableRoles=r.editableRoles.filter(x=>readableRoles.includes(x));const profiles=Object.create(null);for(const role of readableRoles){const p=r.profiles[role];if(p!==undefined){if(!Number.isSafeInteger(p.version)||p.version<1||!Array.isArray(p.indicators)||!p.indicators.every(validKpi))throw Error();profiles[role]=p}}return {readableRoles,editableRoles,profiles}}
function items(){return remote?.profiles[selected]?.indicators||catalog[selected].indicators}
function field(label,value,max,change){const labelEl=el('label',label,'role-field');const input=el('input',undefined,'form-control');input.type='text';input.maxLength=max;input.value=value;input.oninput=()=>change(input.value);labelEl.append(input);return labelEl}
function setStatus(text){message=text;const status=document.getElementById('roleProfileStatus');if(status)status.textContent=text;}
async function readProfiles(){
 const run=++seq;loading=true;remote=null;message=tr('Loading authorised KPI settings…','A carregar indicadores autorizados…','正在載入授權指標設定…');render();
 try{const r=await TCMSDashboard.profileRequest('role.profile.read');if(run!==seq||session!==TCMSDashboard.session)return;remote=validate(r);if(!remote.readableRoles.includes(selected))selected=remote.readableRoles[0]||session.role;message=''}
 catch{if(run!==seq)return;message=tr('Saved settings are unavailable. The suggested definitions below are not confirmed current settings.','Configurações guardadas indisponíveis. Os indicadores sugeridos abaixo não são configurações confirmadas.','無法取得已儲存設定。以下建議指標並非已確認的目前設定。')}
 finally{if(run===seq){loading=false;render()}}
}
function startEdit(){if(!canEdit())return;draft=structuredClone(items());editing=true;message='';render()}
async function save(){
 if(!canEdit()||!draft?.length||draft.length>12||draft.some(x=>!x.title.some(v=>v.trim())||!x.measure.some(v=>v.trim()))) {setStatus(tr('Each indicator needs a name and measurement method.','Cada indicador precisa de nome e método de medição.','每個指標須有名稱及衡量方式。'));return}
 const run=++seq,role=selected,expectedVersion=remote.profiles[role]?.version||0;
 loading=true;message=tr('Saving…','A guardar…','儲存中…');render();
 try{const result=await TCMSDashboard.profileRequest('role.profile.save',{role,expectedVersion,indicators:draft});if(run!==seq||session!==TCMSDashboard.session)return;if(result?.role!==role||result.version!==expectedVersion+1||!Array.isArray(result.indicators)||!result.indicators.every(validKpi))throw Error();remote.profiles[role]={version:result.version,indicators:result.indicators};editing=false;draft=null;message=tr('Saved and recorded in the revision history.','Guardado e registado no histórico de revisões.','已儲存並記錄於修訂歷程。')}
 catch{if(run!==seq)return;message=tr('Save not confirmed. Copy your changes if needed, then reload the latest settings before retrying.','Gravação não confirmada. Copie as alterações se necessário e recarregue as configurações antes de tentar novamente.','未確認儲存。必要時複製修改內容，再重新載入最新設定後重試。')}
 finally{if(run===seq){loading=false;render()}}
}
function render(){
 if(!dialog?.open||!session||!catalog[selected])return;
 const p=catalog[selected];heading.textContent=tr('Role Description','Descrição da Função','職務說明');closeButton.setAttribute('aria-label',tr('Close','Fechar','關閉'));content.replaceChildren();
 const choices=remote?.readableRoles||[selected];if(choices.length>1){const wrap=el('label',tr('Role','Função','職務'),'role-field');const select=el('select',undefined,'form-control');for(const role of choices){const o=el('option',local(catalog[role].name));o.value=role;select.append(o)}select.value=selected;select.disabled=editing||loading;select.onchange=()=>{selected=select.value;message='';render()};wrap.append(select);content.append(wrap)}
 const summary=el('section',undefined,'role-summary');summary.append(el('h3',local(p.name)),el('p',local(p.department)+(p.reportsTo?' · '+tr('Reports to: ','Reporta a: ','直屬主管：')+local(catalog[p.reportsTo].name):''),'text-muted'));
 if(p.planned)summary.append(el('p',tr('Role profile available; independent operational workspace and assignments are pending migration.','Perfil disponível; área operacional independente e atribuições aguardam migração.','職務資料可用；獨立營運工作區及角色指派尚待遷移。'),'role-notice'));
 if(['hr_facility_lead','administrator'].includes(selected))summary.append(el('p',tr('Transitional workspace: legacy access is still in use. Separate Facilities and Auditor permissions are pending deployment.','Área de transição: acesso anterior ainda em uso. Permissões separadas de Instalações e Auditoria aguardam publicação.','過渡工作區：仍使用原有權限；獨立設施與稽核權限尚待部署。'),'role-notice'));
 summary.append(el('h4',tr('Responsibilities','Responsabilidades','工作職責')));
 const ul=el('ul');for(const d of p.duties)ul.append(el('li',local(d)));summary.append(ul);content.append(summary);
 const section=el('section',undefined,'role-kpis');const bar=el('div',undefined,'role-toolbar');bar.append(el('h3',tr('Key Performance Indicators','Indicadores de Desempenho','關鍵績效指標')));
 if(!editing&&canEdit())bar.append(btn(tr('Edit KPIs','Editar indicadores','編輯指標'),startEdit,true));section.append(bar);
 section.append(el('p',tr('Role-wide indicator definitions, not individual scores. No target is assumed until it is set.','Definições gerais da função, não notas individuais. Nenhuma meta é presumida até ser definida.','職務通用指標，非個人績效評分。未設定前不預設目標。'),'text-muted'));
 const status=el('p',message,'role-status');status.id='roleProfileStatus';status.setAttribute('role','status');section.append(status);
 if(!remote&&!loading&& !session.previewOnly)section.append(btn(tr('Retry saved settings','Recarregar configurações','重新載入設定'),readProfiles));
 if(!editing){
  for(const x of items()){const card=el('article',undefined,'role-kpi');card.append(el('h4',local(x.title)),el('p',local(x.measure)),el('p',tr('Target: ','Meta: ','目標：')+(x.target||tr('Not set','Não definida','未設定'))+' · '+local(periods[x.frequency]),'role-kpi-meta'));section.append(card)}
  section.append(el('p',remote?.profiles[selected]?tr('Saved revision ','Revisão guardada ','已儲存版本 ')+remote.profiles[selected].version:tr('Suggested starting indicators','Indicadores iniciais sugeridos','建議初始指標'),'text-muted'));
 }else{
  section.append(el('p',tr('Edit names and measurement methods in this interface language. Existing translations are preserved. Blank translations use the available text.','Edite nomes e métodos no idioma da interface. Traduções existentes são preservadas; traduções vazias usam o texto disponível.','以目前介面語言編輯名稱及衡量方式；保留既有翻譯，缺漏翻譯使用可用文字。'),'text-muted'));
  draft.forEach((x,index)=>{const card=el('article',undefined,'role-kpi role-edit');const tools=el('div',undefined,'role-toolbar');tools.append(el('strong',tr('Indicator','Indicador','指標')+' '+(index+1)));const remove=btn(tr('Remove','Remover','移除'),()=>{draft.splice(index,1);render()});remove.disabled=draft.length===1||loading;tools.append(remove);card.append(tools,field(tr('Name','Nome','名稱'),x.title[i()]||'',100,v=>x.title[i()]=v),field(tr('Measurement method','Método de medição','衡量方式'),x.measure[i()]||'',250,v=>x.measure[i()]=v),field(tr('Target','Meta','目標'),x.target,80,v=>x.target=v));const label=el('label',tr('Frequency','Frequência','頻率'),'role-field'),sel=el('select',undefined,'form-control');for(const [k,v] of Object.entries(periods)){const opt=el('option',local(v));opt.value=k;sel.append(opt)}sel.value=x.frequency;sel.onchange=()=>x.frequency=sel.value;label.append(sel);card.append(label);section.append(card)});
  const actions=el('div',undefined,'role-toolbar role-actions');const add=btn(tr('Add indicator','Adicionar indicador','新增指標'),()=>{draft.push({id:crypto.randomUUID(),title:['','',''],measure:['','',''],target:'',frequency:'monthly'});render()});add.disabled=draft.length>=12||loading;
  const cancel=btn(tr('Cancel','Cancelar','取消'),()=>{draft=null;editing=false;message='';render()});cancel.disabled=loading;
  const reload=btn(tr('Reload latest','Recarregar','重新載入'),()=>{if(confirm(tr('Discard unsaved changes?','Descartar alterações não guardadas?','放棄未儲存變更？'))){editing=false;draft=null;readProfiles()}});reload.disabled=loading;
  const saveButton=btn(tr('Save KPIs','Guardar indicadores','儲存指標'),save,true);saveButton.disabled=loading;
  actions.append(add,cancel,reload,saveButton);section.append(actions);if(loading)for(const input of section.querySelectorAll('input,select'))input.disabled=true;
 }
 content.append(section)
}
function open(){
 session=TCMSDashboard.session;if(!session||!catalog[session.role])return;
 selected=session.role;remote=null;draft=null;editing=false;loading=false;message='';dialog.showModal();
 if(session.previewOnly){message=tr('Read-only preview. Sign in with verified operational access to load saved KPI settings.','Pré-visualização. Inicie sessão com acesso operacional verificado para carregar indicadores guardados.','唯讀預覽；已驗證的營運存取才能載入儲存指標。');render()}else readProfiles();
}
document.addEventListener('DOMContentLoaded',()=>{
 const host=document.querySelector('.hero-actions');if(!host)return;button=btn('',open);button.id='roleProfileButton';button.hidden=true;host.prepend(button);
 dialog=el('dialog',undefined,'role-profile-dialog');dialog.id='roleProfileDialog';dialog.setAttribute('aria-labelledby','roleProfileHeading');const head=el('header',undefined,'role-dialog-header');heading=el('h2');heading.id='roleProfileHeading';closeButton=btn('×',()=>dialog.close());head.append(heading,closeButton);content=el('div',undefined,'role-dialog-content');dialog.append(head,content);document.body.append(dialog);
 dialog.addEventListener('close',()=>{seq++;session=null;remote=null;draft=null;editing=false;loading=false;content.replaceChildren();button?.focus()});
 document.getElementById('langSelect')?.addEventListener('change',()=>{update();if(dialog.open)render()});document.getElementById('ownerRoleSelect')?.addEventListener('change',reset);update()
});
const oldRender=renderDataForRole;renderDataForRole=role=>{oldRender(role);update()};
const oldHero=updateHeroBanner;updateHeroBanner=role=>{oldHero(role);update()};
window.addEventListener('tcms-dashboard-cleared',reset);
})();
