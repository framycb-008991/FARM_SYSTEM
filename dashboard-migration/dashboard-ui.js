/* Original dashboard UI adapter. Loads after the unmodified original app.js. */
(function(){
'use strict';
const labels={
 'en-GB':{title:'Secure TCMS access',detail:'Open the Farm module from the TCMS Portal. No separate account or demo login is available.',loading:'Checking your verified dashboard permissions…',unavailable:'This feature requires further Portal or backend integration.',empty:'No verified records available.',portal:'Continue to TCMS Portal',role:'Administrator dashboard view',logout:'Return to entry',read:'Verified records · online submissions',truncated:'Not all records are displayed. Export is disabled until paging is implemented.'},
 'pt-MZ':{title:'Acesso seguro TCMS',detail:'Abra o módulo agrícola no Portal TCMS. Não existe conta separada nem acesso de demonstração.',loading:'A verificar as permissões do painel…',unavailable:'Esta operação ainda não está activada durante a migração.',empty:'Sem registos verificados disponíveis.',portal:'Continuar para o Portal TCMS',role:'Vista de administrador',logout:'Voltar à entrada',read:'Registos verificados · submissões online',truncated:'Nem todos os registos são apresentados. A exportação está desactivada.'},
 'zh-TW':{title:'TCMS 安全存取',detail:'請從 TCMS 入口網站開啟農場模組。不提供獨立帳戶或示範登入。',loading:'正在驗證儀表板權限…',unavailable:'遷移期間尚未啟用此功能。',empty:'沒有已驗證的紀錄。',portal:'前往 TCMS 入口網站',role:'管理員儀表板檢視',logout:'返回入口',read:'已驗證紀錄 · 線上提交',truncated:'未顯示所有紀錄，已停用匯出。'}};
const writeLabels={
'en-GB':{save:'Save to server',saved:'Saved to server',invalid:'Check all required fields.',uncertain:'Save not confirmed. Retry the same form or reload to check records.',review:'Review saved',online:'Online only'},
'pt-MZ':{save:'Guardar no servidor',saved:'Guardado no servidor',invalid:'Verifique todos os campos obrigatórios.',uncertain:'Gravação não confirmada. Repita o mesmo formulário ou recarregue para verificar.',review:'Revisão guardada',online:'Apenas online'},
'zh-TW':{save:'儲存至伺服器',saved:'已儲存至伺服器',invalid:'請檢查所有必填欄位。',uncertain:'尚未確認儲存。請重試相同表單或重新載入確認紀錄。',review:'已儲存審核結果',online:'僅限線上'}
};
const wcopy=()=>writeLabels[currentLocale]||writeLabels['en-GB'];
const copy=()=>{const l=labels[currentLocale]||labels['en-GB'];if(!TCMSDashboard.ownerMode||TCMSDashboard.session?.previewOnly===false)return l;const p={'en-GB':{read:'Layout preview · no live data or writes',empty:'Live data is not available in the preview.',unavailable:'This action is disabled in the layout preview.'},'pt-MZ':{read:'Pré-visualização · sem dados reais',empty:'Os dados reais não estão disponíveis nesta pré-visualização.',unavailable:'Esta ação está desativada na pré-visualização.'},'zh-TW':{read:'版面預覽 · 不含實際資料或寫入',empty:'預覽不提供實際資料。',unavailable:'此功能在預覽中已停用。'}};return {...l,...(p[currentLocale]||p['en-GB'])}};
const byId=id=>document.getElementById(id);
function note(el,text){if(el){el.replaceChildren();const p=document.createElement('p');p.className='migration-note';p.textContent=text;el.append(p)}}
const disabled=()=>showToast(copy().unavailable,'warning');
// GIS rows intentionally contain actual metadata only; missing forecasts, dates and assignments stay unknown.
const present=(v)=>v===null||v===undefined||v===''?'—':String(v);
const localized=(v)=>v===null||v===undefined||v===''?'—':present(t(v));
const fieldName=f=>present(f.name||(f.nameKey?localized(f.nameKey):null)||f.id);
const fieldArea=f=>typeof f.areaHa==='number'&&Number.isFinite(f.areaHa)?f.areaHa.toLocaleString(currentLocale,{maximumFractionDigits:2})+' ha':'—';
const fieldCrop=f=>localized(f.cropType||f.cropKey);
const fieldLocation=f=>present(f.locationName||localized(f.locationKey));
const plotStatus=v=>v==='active'?unitText('Active / mapped','Activo / mapeado','已啟用／繪製'):v?localized('map.status_'+String(v).replace('-','_')):'—';
function tableRows(id,rows,n){const b=byId(id);if(!b)return;b.replaceChildren();if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=n;td.className='migration-note';td.textContent=copy().empty;tr.append(td);b.append(tr);return}for(const values of rows){const tr=document.createElement('tr');for(const v of values){const td=document.createElement('td');td.textContent=present(v);tr.append(td)}b.append(tr)}}
renderTmOverviewTable=()=>tableRows('tmOverviewTableBody',MECUZI_DATA.fields.map(f=>[fieldName(f),fieldLocation(f),fieldArea(f),fieldCrop(f),present(f.assignedTechName),typeof f.yieldForecastKg==='number'&&Number.isFinite(f.yieldForecastKg)?(f.yieldForecastKg/1000).toFixed(2)+' t':'—',plotStatus(f.status)]),7);
function fieldCards(id,allowReport){const container=byId(id);if(!container)return;container.replaceChildren();if(!MECUZI_DATA.fields.length){note(container,copy().empty);return}for(const f of MECUZI_DATA.fields){const card=document.createElement('article');card.className='card';const head=document.createElement('div');head.className='card-header';const name=document.createElement('strong');name.textContent=fieldName(f);const area=document.createElement('span');area.className='badge badge-neutral';area.textContent=fieldArea(f);head.append(name,area);card.append(head);for(const [label,value] of [[t('tm.th_location'),fieldLocation(f)],[t('tm.th_crop'),fieldCrop(f)],[t('tm.th_status'),plotStatus(f.status)]]){const p=document.createElement('p');p.className='text-muted';p.textContent=label+': '+value;card.append(p)}if(allowReport){const button=document.createElement('button');button.className='btn btn-primary btn-sm';button.type='button';button.textContent=t('ft.btn_new_field_report');button.onclick=()=>{switchTab('ft_newreport');const sel=byId('reportFieldSelect');if(sel){sel.value=f.id;sel.dispatchEvent(new Event('change',{bubbles:true}))}};card.append(button)}container.append(card)}}
renderTmFieldsGrid=()=>fieldCards('tmFieldsGrid',false);
renderFtMyFields=()=>{const badge=byId('ftTechnicianBadge');if(badge)badge.textContent=TCMSDashboard.session?.ownerKind?unitText('Owner · authorized plots','Administrador · talhões autorizados','管理員 · 已授權地塊'):present(AppState.currentUser?.name);fieldCards('ftMyFieldsGrid',true)};
renderPmAssignments=()=>tableRows('pmAssignmentsTableBody',MECUZI_DATA.fields.map(f=>[fieldName(f),fieldArea(f),fieldLocation(f),present(f.assignedTechName),unitText('Managed through the Portal','Gerido no Portal','由入口網站管理')]),5);
renderPmCropCycles=()=>{
 const rows=MECUZI_DATA.cropCycles.map(c=>[c.id,localized(c.fieldNameKey),localized(c.cropKey),present(c.plantingDate),present(c.expectedHarvestDate),typeof c.progressPercent==='number'&&Number.isFinite(c.progressPercent)?c.progressPercent+'%':'—',c.sourceKind==='mapped_current_crop'?(c.stageKey?localized(c.stageKey):plotStatus(c.statusKey)):localized(c.statusKey)]);
 tableRows('pmCropCyclesTableBody',rows,7);
 const b=byId('pmCropCyclesTableBody'),card=b?.closest('.card'),title=card?.querySelector('.card-title'),button=card?.querySelector('.card-header button');
 if(title){title.removeAttribute('data-i18n');title.textContent=unitText('Registered crops & verified cycles','Culturas registadas e ciclos verificados','已登記作物與驗證週期')}
 if(button){button.removeAttribute('data-i18n');button.textContent=unitText('Open plot & crop editor','Abrir editor de talhões e culturas','開啟地塊與作物編輯器');button.onclick=()=>switchTab('pm_map')}
};

const originalRender=renderDataForRole,originalSwitch=switchRole,originalTab=switchTab;
const originalLocale=()=>{const l=copy();for(const [id,val] of [['authStepTitle',l.title],['securePortalText',l.detail],['securePortalLink',l.portal],['migrationBanner',TCMSDashboard.session?.truncated?l.truncated:l.read],['ownerRoleLabel',l.role]]){const e=byId(id);if(e)e.textContent=val}if(TCMSDashboard.ownerMode){const ownerCopy={'en-GB':['Independent administrator access','Sign in through the Farm Administrator page to open this dashboard.','Farm Administrator login'],'pt-MZ':['Acesso independente do administrador','Entre pela página do administrador para abrir este painel.','Acesso do administrador'],'zh-TW':['獨立管理員存取','請透過農場管理員頁面登入以開啟儀表板。','農場管理員登入']}[currentLocale]||['Independent administrator access','Sign in through the Farm Administrator page to open this dashboard.','Farm Administrator login'];for(const [id,value] of [['authStepTitle',ownerCopy[0]],['securePortalText',ownerCopy[1]],['securePortalLink',ownerCopy[2]]])if(byId(id))byId(id).textContent=value;if(byId('securePortalLink'))byId('securePortalLink').href='../owner.html';const preview=byId('migrationBanner');if(preview&&TCMSDashboard.session?.previewOnly!==false)preview.textContent=({'en-GB':'LAYOUT PREVIEW — No live farm records or writes. Awaiting TCMS security integration.','pt-MZ':'PRÉ-VISUALIZAÇÃO — Sem registos reais nem gravações. Aguarda integração de segurança TCMS.','zh-TW':'版面預覽 — 不含實際農場紀錄，無法寫入。等待 TCMS 安全整合。'})[currentLocale]||'LAYOUT PREVIEW — No live farm records or writes.';if(preview&&TCMSDashboard.session?.previewOnly===false){const labels={'en-GB':'Temporary independent mode · expires ','pt-MZ':'Modo independente temporário · expira ','zh-TW':'臨時獨立模式 · 到期 '};const portalLabels={'en-GB':'Independent owner access until Portal integration · session expires ','pt-MZ':'Acesso independente até à integração do Portal · sessão expira ','zh-TW':'獨立管理員存取至 Portal 整合完成 · 本次登入到期 '};const selected=TCMSDashboard.session.standaloneMode==='until_portal_integration'?portalLabels:labels;preview.textContent=(selected[currentLocale]||selected['en-GB'])+new Date(TCMSDashboard.session.standaloneExpiresAt).toISOString().replace('T',' ').slice(0,16)+' UTC';}}const refresh=byId('refreshRecords');if(refresh){refresh.hidden=!TCMSDashboard.session||TCMSDashboard.session.previewOnly;refresh.style.display=refresh.hidden?'none':'';refresh.textContent=unitText('Refresh verified records','Actualizar registos verificados','刷新已驗證紀錄');refresh.title=unitText('Refresh data; unsaved entries are discarded.','Actualizar dados; entradas não guardadas são descartadas.','刷新資料；未儲存輸入將被捨棄。')}formLabels();const exp=document.querySelector("[onclick=\"exportOpsReport('xlsx')\"]");if(exp){exp.removeAttribute("data-i18n");exp.textContent="CSV"}const pdf=document.querySelector("[onclick=\"exportOpsReport('pdf')\"]");if(pdf)pdf.disabled=true;const ai=byId('openCopilotBtn');if(ai){ai.disabled=true;ai.title=l.unavailable}};
openAuthModal=()=>{byId('authModalBackdrop')?.classList.add('open');originalLocale()};
closeAuthModal=()=>{if(TCMSDashboard.session)byId('authModalBackdrop')?.classList.remove('open')};
guardRoleInterface=role=>TCMSDashboard.session?.role===role?role:TCMSDashboard.session?.role||null;
switchRole=role=>{if(TCMSDashboard.session?.role===role)originalSwitch(role)};
switchTab=tab=>{const role=TCMSDashboard.session?.role;if(role&&ROLE_NAV_CONFIG[role]?.some(x=>x.id===tab)){FarmMap?.pause?.();const main=document.querySelector('.app-main-content');if(main)main.scrollLeft=0;originalTab(tab)}};
updateHeroBanner=role=>{if(byId('heroBannerTitle'))byId('heroBannerTitle').textContent=t('roles.'+role);if(byId('heroBannerSubtitle'))byId('heroBannerSubtitle').textContent=copy().read};
applyAlertVisibility=()=>{};
renderClimateAlerts=async()=>{const chip=byId('alertCountBadge');if(chip)chip.textContent='—';note(byId('alertCardsGrid'),copy().empty);for(const id of ['tmClimateSummary','admClimateSummary','ftClimateContent'])note(byId(id),copy().unavailable)};
renderClimateThresholds=async()=>{const el=byId('climateThresholdsTableBody');if(el)el.replaceChildren()};
renderInvestorOverview=()=>{const m=investorMetrics();const no=copy().empty,u=t('investor.unavailable');const k=byId('investorKpis');if(k){k.replaceChildren();const blocks=[['investor.kpi_output',m.rows.length?(m.outputKg/1000).toFixed(1)+' t':u],['investor.kpi_attainment',m.targetKg?(m.outputKg/m.targetKg*100).toFixed(1)+'%':u],['investor.kpi_variance',m.rows.length&&m.targetKg?((m.outputKg-m.targetKg)/1000).toFixed(1)+' t':u],['investor.kpi_value',m.rows.length?'MZN '+m.recordedValue.toLocaleString(currentLocale):u],['investor.kpi_footprint',m.fields.length?m.fields.length+' · '+m.areaHa.toFixed(1)+' ha':u],['investor.kpi_alerts',u]];for(const [label,val] of blocks){const a=document.createElement('article');a.className='investor-kpi';const s=document.createElement('span');s.className='kpi-label';s.textContent=t(label);const b=document.createElement('strong');b.textContent=val;a.append(s,b);k.append(a)}}
 for(const id of ['investorTrendChart','investorMix','investorTakeaways','investorQuality','investorRisk','investorProvenance','investorScenarioResult','migrationTrendChart'])note(byId(id),no);
 if(m.rows.length){const chart=byId('investorTrendChart');if(chart){chart.replaceChildren();for(const r of m.rows){const el=document.createElement('div');el.className='chart-column';el.textContent=t(r.periodKey)+' · '+((Number(r.cajuKg||0)+Number(r.feijaoKg||0))/1000).toFixed(1)+' t';chart.append(el)}}}
 note(byId('investorImpact'),m.fields.length?m.fields.length+' · '+m.areaHa.toFixed(1)+' ha':no)};
 renderInvestorScenario=()=>note(byId('investorScenarioResult'),copy().unavailable);
renderPmScorecardTable=()=>{const b=byId('pmScorecardTableBody');if(!b)return;b.replaceChildren();for(const s of MECUZI_DATA.scorecards){const row=document.createElement('tr');for(const value of [s.name,s.empNo,t(s.pointKey),s.punctuality,s.grade,s.score]){const td=document.createElement('td');td.textContent=value??'—';row.append(td)}b.append(row)}};
renderOpsOverview=async()=>{note(byId('opsOverviewKpis'),copy().empty);const b=byId('opsOverviewTableBody');if(b){b.replaceChildren();for(const unit of ['finance','operations','hr_services']){const row=document.createElement('tr');const entries=MECUZI_DATA.opsEntries.filter(e=>e.unit===unit);const total=Object.entries(ADMIN_OPS_ENTITY_REGISTRY).filter(([,m])=>m.unit===unit).reduce((s,[entity])=>s+(MECUZI_DATA[unitCollectionName(entity)]||[]).length,0);for(const v of [t('ops.section_'+(unit==='hr_services'?'hr':unit)),String(entries.filter(e=>e.reviewStatus==='pending_review').length),String(total),'—']){const td=document.createElement('td');td.textContent=v;row.append(td)}b.append(row)}}};

function lockUi(){AppState.claims=null;AppState.currentUser=null;AppState.accessToken=null;AppState.currentRole=null;AppState.currentTab=null;document.body.classList.remove('authenticated');byId('ownerRoleSelect')?.replaceChildren();byId('ownerRoleWrap')?.setAttribute('hidden','');document.querySelectorAll('.role-interface-container').forEach(x=>{x.style.display='none';x.querySelectorAll('tbody').forEach(y=>y.replaceChildren())});updateAccountUi();openAuthModal()}
let hadAuthenticated=false;
window.addEventListener('tcms-dashboard-cleared',()=>{if(hadAuthenticated){const layout=document.querySelector('.app-layout');if(layout)layout.remove();hadAuthenticated=false}lockUi()});
function applySession(claims){AppState.claims=claims;AppState.accessToken=claims;AppState.currentUser={name:claims.name,employeeNumber:claims.sub||'',role:claims.role};hadAuthenticated=true;document.body.classList.add('authenticated');closeAuthModal();updateAccountUi();originalLocale();routeToRoleDashboard(claims.role);
 const selector=byId('ownerRoleSelect'),wrap=byId('ownerRoleWrap');if(selector&&wrap){wrap.hidden=!claims.ownerKind;selector.replaceChildren();for(const role of claims.roles){const option=document.createElement('option');option.value=role;option.textContent=t('roles.'+role);selector.append(option)}selector.value=claims.role}
 // The original write and export controls remain visible for migration QA but cannot perform the old mock actions.
 document.querySelectorAll('.app-layout button, .app-layout input[type=submit]').forEach(b=>{const action=b.getAttribute('onclick')||'';if((claims.previewOnly&&!b.matches('.sidebar-nav-btn')&&((b.type==='submit'&&b.form)||/^(save|submit|approve|flag|review|export|sync)/i.test(action)))||(b.type==='submit'&&b.form&&claims.ownerKind&&!claims.ownerOperationalWrites)||/^(export(?!OpsReport)|resetEmployee|showProvision|saveClimate|triggerBatch|openFire|simulateCamera|submitOps|toggleOffline)/.test(action)){b.disabled=true;b.title=copy().unavailable}});
}
restoreSession=async()=>{openAuthModal();if(!TCMSDashboard.hasPortal)return;const msg=byId('securePortalText');if(msg)msg.textContent=copy().loading;try{applySession(await TCMSDashboard.snapshot())}catch{lockUi()}};
logout=()=>{TCMSDashboard.exit();if(!TCMSDashboard.ownerMode)location.replace('../')};handleAuthSubmitStep1=disabled;loadDemoAccounts=async()=>{};toggleOfflineMode=disabled;openCopilot=disabled;sendCopilotPrompt=disabled;
renderDataForRole=role=>{if(TCMSDashboard.session?.role!==role)return;originalRender(role);if(role==='farm_technician')renderFieldSelectOptions();for(const item of ROLE_NAV_CONFIG[role]||[])delete item.badge;originalLocale()};
// Only these migrated forms can write; unconfirmed retries retain their UUID in memory.
let inFlight=false;const retryIds=new Map();
window.addEventListener('tcms-dashboard-cleared',()=>retryIds.clear());
function requestId(payload){const key=JSON.stringify(payload);if(!retryIds.has(key))retryIds.set(key,crypto.randomUUID());return [key,retryIds.get(key)]}
function formLabels(){for(const b of document.querySelectorAll('#ftReportForm button[type=submit] span:first-child,#opsEntryFormContent button[type=submit] span:first-child')){b.removeAttribute('data-i18n');b.textContent=wcopy().save}
 for(const b of document.querySelectorAll('#ftFormOfflineBadge,#opsEntryFormContent .badge-neutral')){if(b.id==='ftFormOfflineBadge'||b.closest('.card-header')){b.removeAttribute('data-i18n');b.textContent=wcopy().online}}
}
// Warehouse movement/count forms select a verified inventory item and never accept a manually supplied system quantity.
const warehouseMovement=OPS_ENTRY_FORMS.warehouse_assistant.find(f=>f.formId==='stock_movement');
const warehouseCount=OPS_ENTRY_FORMS.warehouse_assistant.find(f=>f.formId==='daily_count');
const warehouseDate={k:'date',t:'date',l:'ops.th.date'},warehouseItem={k:'inventoryId',t:'inventory',l:'entry.f_item'};
warehouseMovement.fields=[warehouseDate,warehouseItem,{k:'type',t:'select',l:'entry.f_mov_type',options:['v.entrada','v.saida']},{k:'quantity',t:'number',l:'entry.f_quantity'}];
warehouseCount.fields=[warehouseDate,warehouseItem,{k:'countedQty',t:'number',l:'entry.f_counted'}];
const renderFieldsOriginal=renderOpsEntryFields;
renderOpsEntryFields=(role,id)=>{
 renderFieldsOriginal(role,id);byId('opsEntryFormContent')?.querySelectorAll('.warehouse-entry-note').forEach(n=>n.remove());formLabels();
 if(role!=='warehouse_assistant'||!['stock_movement','daily_count'].includes(id))return;
 const input=byId('opsEntryField_inventoryId');if(!input)return;
 const select=document.createElement('select');select.className='form-control';select.required=true;select.id=input.id;select.setAttribute('aria-label',unitText('Registered inventory item','Artigo registado','已登記庫存品項'));
 const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=unitText('Select a registered item','Seleccionar artigo registado','選擇已登記品項');select.append(placeholder);
 for(const row of MECUZI_DATA.inventoryStockOptions||[]){const o=document.createElement('option');o.value=row.id;o.textContent=[row.item,row.unit,row.category,'#'+row.id.slice(-8)].filter(Boolean).join(' · ');select.append(o)}
 input.replaceWith(select);
 const qty=byId(id==='stock_movement'?'opsEntryField_quantity':'opsEntryField_countedQty');if(qty){qty.min=id==='stock_movement'?'0.000001':'0';qty.max='1000000000';qty.step='any'}
 const note=document.createElement('p');note.className='migration-note warehouse-entry-note';note.textContent=id==='stock_movement'?unitText('Stock changes only after a separate authorized reviewer approves this movement. Do not enter the same movement again in the ledger.','O stock só muda após aprovação por outro revisor autorizado. Não volte a lançar o mesmo movimento no livro.','由另一位授權審核者核准後才更新庫存。請勿重複登記至帳簿。'):unitText('Enter the physical quantity. The system balance is captured at submission; a count does not change stock.','Introduza a quantidade física. O saldo do sistema é registado no envio; a contagem não altera o stock.','輸入實際數量。提交時將擷取系統餘額；盤點不會調整庫存。');
 if(select.options.length<=1){note.textContent=unitText('No registered inventory items. Ask Operations Support to register actual inventory first.','Sem artigos registados. Solicite primeiro o registo do inventário ao Apoio Operacional.','尚無已登記品項。請先由營運支援登記實際庫存。');const button=byId('opsEntryFields')?.querySelector('button[type=submit]');if(button)button.disabled=true}
 byId('opsEntryFormContent')?.prepend(note);
};
// Show server-captured warehouse details beside the original submission status.
const renderWarehouseSyncOriginal=renderOpsEntrySyncTable;
renderOpsEntrySyncTable=()=>{
 renderWarehouseSyncOriginal();
 const tbody=byId('opsEntrySyncTableBody');if(!tbody||TCMSDashboard.session?.role!=='warehouse_assistant')return;
 const entries=MECUZI_DATA.opsEntries.filter(r=>r.submittedBy===TCMSDashboard.session.sub);
 for(const tr of tbody.querySelectorAll('tr')){
  const row=entries.find(r=>r.id===tr.cells[0]?.querySelector('strong')?.textContent);if(!row||!['stock_movement','daily_count'].includes(row.formId))continue;
  const d=row.data||{},summary=document.createElement('small');summary.style.display='block';
  const parts=[d.item,d.date].filter(Boolean);
  if(row.formId==='stock_movement'){parts.push(t(d.type),[d.quantity,d.unit].filter(v=>v!=null).join(' '));if(row.postedLedgerId)parts.push(unitText('Posted to ledger','Lançado no livro','已登入帳簿'))}
  else{parts.push(unitText('Physical','Físico','實際')+': '+(d.countedQty??'—'),unitText('System at submission','Sistema no envio','提交時系統')+': '+(d.expectedQty??'—'),unitText('Variance','Diferença','差異')+': '+(d.variance??'—'))}
  summary.textContent=parts.join(' · ');tr.cells[1]?.append(summary);
 }
};
renderFieldSelectOptions=()=>{const select=byId('reportFieldSelect');if(!select)return;select.replaceChildren();for(const f of MECUZI_DATA.fields){const o=document.createElement('option');o.value=f.id;o.textContent=(f.name||t(f.nameKey||f.id))+' ('+(f.areaHa??'—')+' ha)';select.append(o)}};
async function saveForm(e,method,payload,after){if(inFlight)return;const session=TCMSDashboard.session;if(!session||(session.ownerKind&&!session.ownerOperationalWrites)){disabled();return}const [key,id]=requestId(payload);const button=e.target.querySelector('button[type=submit]');inFlight=true;if(button)button.disabled=true;
 try{const r=await method(null,{...payload,id});if(TCMSDashboard.session!==session)return;if(!r.ok){showToast(wcopy().uncertain,'error');return}retryIds.delete(key);e.target.reset();showToast(wcopy().saved,'success');after()}finally{inFlight=false;if(button)button.disabled=false}}
handleFieldReportSubmit=async e=>{e.preventDefault();const raw=byId('reportQtyInput').value,fieldId=byId('reportFieldSelect').value,notes=byId('reportNotesInput').value,reportType=byId('reportTypeInput').value;const qtyKg=Number(raw);
 if(!raw||!fieldId||!Number.isFinite(qtyKg)||qtyKg<0||qtyKg>1e9||notes.length>2000){showToast(wcopy().invalid,'warning');return}
 const extra={};if(reportType==='harvest'){extra.harvestDate=byId('harvestDate')?.value||'';extra.cycleId=byId('harvestCycle')?.value||'';if(!extra.harvestDate||qtyKg<=0){showToast(wcopy().invalid,'warning');return}}
 await saveForm(e,MockAPI.createFieldReport,{fieldId,reportType,data:{qtyKg,notes},...extra},()=>{const b=byId('ftReportForm').querySelector('[data-type=harvest]');if(b)selectReportType('harvest',b);renderFtSyncStatusTable();switchTab('ft_syncstatus')})};
submitOpsEntryForm=async(e,role)=>{e.preventDefault();if(role!==TCMSDashboard.session?.role)return;const f=(OPS_ENTRY_FORMS[role]||[]).find(x=>x.formId===AppState.currentEntryFormId);if(!f)return;const data={};for(const field of f.fields){const raw=byId('opsEntryField_'+field.k)?.value??'';const v=field.t==='number'?Number(raw):raw.trim();if(!raw.trim()||(field.t==='number'&&(!Number.isFinite(v)||v<0||v>(field.k==='completedPct'?100:1e9)))||(field.t==='select'&&!field.options.includes(v))||(field.t==='inventory'&&!MECUZI_DATA.inventoryStockOptions.some(row=>row.id===v))||(field.t==='date'&&!/^\d{4}-\d{2}-\d{2}$/.test(v))||(f.formId==='stock_movement'&&field.k==='quantity'&&v<=0)||(field.t==='text'&&v.length>500)){showToast(wcopy().invalid,'warning');return}data[field.k]=v}
 await saveForm(e,MockAPI.submitOpsEntry,{formId:f.formId,data},()=>{renderOpsEntrySyncTable();switchTab('entry_sync')})};
async function reviewRecord(method,id,decision,after){if(inFlight)return;const session=TCMSDashboard.session;inFlight=true;try{const r=await method(null,id,decision);if(TCMSDashboard.session!==session)return;if(!r.ok){showToast(wcopy().uncertain,'warning');return}showToast(wcopy().review,'success');await after()}finally{inFlight=false}}
approveReport=id=>reviewRecord(MockAPI.reviewFieldReport,id,'approved',async()=>{const session=TCMSDashboard.session;if(!session)return;try{applySession(await TCMSDashboard.snapshot(session.role));switchTab('pm_review')}catch{renderPmReviewQueue();showToast(wcopy().uncertain,'warning')}});
flagReport=id=>reviewRecord(MockAPI.reviewFieldReport,id,'flagged',renderPmReviewQueue);
reviewOpsEntry=(id,decision,section)=>reviewRecord(MockAPI.reviewOpsSubmission,id,decision,()=>renderOpsSection(section,{operations:'opsOperationsContent',hr_services:'opsHrContent'}[section],AppState.currentRole));
// Add record intake at original unit tables; warehouse stock posts only after independent approval.
const unitText=(en,pt,zh)=>currentLocale==='pt-MZ'?pt:currentLocale==='zh-TW'?zh:en;
const unitStatuses=['v.em_curso','v.excedido','v.desvio_15','v.pago','v.pendente','v.conforme','v.divergencia','v.submetido','v.pronto','v.rascunho','v.ok','v.stock_baixo','v.distribuido','v.concluido','v.secagem','v.rececao_triagem','v.armazenado','v.normal','v.anomalia_120','v.encaminhado','v.envio_mensal','v.agendado','v.servido','v.repor_breve','v.parcial'];
const ledgerView=OPS_SECTIONS.operations.find(v=>v.entity==='warehouse_ledger_entry');if(ledgerView)ledgerView.reviewable=true;
const oldOpsSection=renderOpsSection;
renderOpsSection=async(section,containerId,role)=>{
 const session=TCMSDashboard.session;if(!session||session.role!==role)return;
 await oldOpsSection(section,containerId,role);
 if(TCMSDashboard.session!==session)return;
 const container=byId(containerId),cards=container?.querySelectorAll(':scope > .card')||[];
 for(const [index,view] of OPS_SECTIONS[section].entries()){
  const col=unitCollectionName(view.entity),definition=TCMSUnitSchema[col],card=cards[index];
  if(!definition||!card||!session.collections.includes(col)||role!=='admin_manager'&&ADMIN_OPS_UNIT_LEAD_ROLE[section]!==role)continue;
  const panel=document.createElement('details'),summary=document.createElement('summary');summary.textContent=unitText('Add verified record','Adicionar registo','新增紀錄');panel.className='unit-add-record';panel.dataset.unitCollection=col;panel.append(summary);
  if(col==='opsWarehouseLedger'||col==='opsStockReconciliations'){const note=document.createElement('p');note.className='migration-note';note.textContent=col==='opsWarehouseLedger'?unitText('Request a movement for a registered item. Stock changes only after approval by a different authorized reviewer; balance is calculated by the server.','Solicite um movimento de um artigo registado. O saldo só muda após aprovação por outro revisor autorizado; é calculado pelo servidor.','選擇已登記庫存品項。由另一位授權審核者核准後才更新庫存，餘額由伺服器計算。'):unitText('Enter the physical count and valuation. The system quantity is captured from inventory at submission; reconciliation does not adjust stock.','Introduza a contagem física e o valor. A quantidade do sistema é obtida do inventário no envio; a reconciliação não altera o stock.','輸入實際盤點數與金額。系統數量於提交時從庫存取得；盤點不調整庫存。');panel.append(note)}
  const form=document.createElement('form');form.dataset.unitForm='1';form.className='map-meta-form';const controls={};
  for(const [key,type] of Object.entries(definition.fields)){
   const label=document.createElement('label');label.className='form-label';label.textContent=type==='inventory'?unitText('Registered inventory item','Artigo em inventário','已登記庫存品項'):t(view.cols.find(c=>c.f===key)?.h||key);
   const values=type==='status'?unitStatuses:type==='movement'?['v.entrada','v.saida']:type==='priority'?['v.baixa','v.media','v.alta']:null;
   const input=document.createElement(values||type==='inventory'?'select':'input');input.className='form-control';input.required=true;
   if(type==='inventory'){const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=unitText('Select an item','Seleccionar artigo','選擇品項');input.append(placeholder);const catalog=session.collections.includes('opsInventory')?MECUZI_DATA.opsInventory:MECUZI_DATA.inventoryStockOptions;for(const row of catalog||[]){const opt=document.createElement('option');opt.value=row.id;opt.textContent=[row.item,row.unit,row.category,'#'+row.id.slice(-8)].filter(Boolean).join(' · ');input.append(opt)}}
   else if(values){for(const val of values){const option=document.createElement('option');option.value=val;option.textContent=t(val);input.append(option)}}
   else if(['money','number','integer','percent'].includes(type)){input.type='number';input.min='0';input.max=type==='percent'?'100':'1000000000';input.step=type==='integer'?'1':type==='money'?'0.01':'any'}
   else{input.type=type==='month'?'month':type==='date'?'date':'text';input.maxLength=500}
   label.append(input);form.append(label);controls[key]=[input,type];
  }
  const button=document.createElement('button');button.type='submit';button.className='btn btn-primary';button.textContent=col==='opsWarehouseLedger'?unitText('Submit for approval','Submeter para aprovação','送交審核'):wcopy().save;form.append(button);
  if(controls.inventoryId&&controls.inventoryId[0].options.length<=1){button.disabled=true;const note=document.createElement('p');note.className='migration-note';note.textContent=unitText('No registered inventory items. Create an inventory record first.','Sem artigos registados. Crie primeiro um registo de inventário.','尚無庫存品項。請先建立庫存紀錄。');panel.append(note)}
  form.addEventListener('submit',async e=>{e.preventDefault();if(inFlight||TCMSDashboard.session!==session||!form.reportValidity())return;
   const data={};for(const [key,[input,type]] of Object.entries(controls))data[key]=['money','number','integer','percent'].includes(type)?Number(input.value):input.value.trim();
   const [key,id]=requestId({collection:col,data});inFlight=true;button.disabled=true;
   try{const res=await MockAPI.createUnitRecord(null,view.entity,{id,data});if(TCMSDashboard.session!==session)return;if(!res.ok){showToast(wcopy().uncertain,'warning');return}retryIds.delete(key);showToast(wcopy().saved,'success');await renderOpsSection(section,containerId,role)}finally{inFlight=false;button.disabled=false}
  });panel.append(form);card.append(panel);
  if(col==='opsWarehouseLedger')for(const button of card.querySelectorAll('button[onclick^="reviewOpsRecord("]')){const action=button.getAttribute('onclick')||'';if(MECUZI_DATA.opsWarehouseLedger.some(row=>row.createdBy===session.sub&&action.includes("'"+row.id+"'"))){button.disabled=true;button.title=unitText('A different reviewer must approve your request.','Outro revisor deve aprovar o pedido.','必須由另一位審核者核准。')}}
 }
};
reviewOpsRecord=(entity,id,decision,section)=>reviewRecord((_,rid,d)=>MockAPI.reviewUnitRecord(null,entity,rid,d),id,decision,()=>renderOpsSection(section,{finance:'opsFinanceContent',operations:'opsOperationsContent',hr_services:'opsHrContent'}[section],AppState.currentRole));

// Only the complete, currently authorized snapshot can support a report. Exclude wellbeing and first-aid data.
function reportDate(row){const date=row.date||row.generatedAt||row.period||row.updatedAt;return typeof date==='string'&&/^\d{4}-\d{2}(-\d{2})?/.test(date)?date.slice(0,10):null}
generateOpsReport=()=>{
 const session=TCMSDashboard.session;if(session?.role!=='admin_manager'||session.truncated){disabled();return}
 const from=byId('opsReportFrom').value,to=byId('opsReportTo').value,period=byId('opsReportPeriod').value,section=byId('opsReportSection').value;
 if(!from||!to||from>to){showToast(unitText('Select a valid start and end date.','Seleccione datas de início e fim válidas.','請選擇有效的起訖日期。'),'warning');return}
 const sections=section==='all'?['finance','operations','hr_services']:[section];const report={period,from,to,sections:{}};
 let undated=0;for(const unit of sections){report.sections[unit]={};for(const view of OPS_SECTIONS[unit]||[]){
  if(['wellbeing_note','first_aid_log'].includes(view.entity))continue;const col=unitCollectionName(view.entity);if(!session.collections.includes(col))continue;
  const rows=MECUZI_DATA[col]||[];let count=0;for(const r of rows){const d=reportDate(r);if(!d){undated++;continue}if(d.length===7?d>=from.slice(0,7)&&d<=to.slice(0,7):d>=from&&d<=to)count++}
  report.sections[unit][view.entity]={count};
 }}
 AppState.lastOpsReport=report;renderOpsReportResults(report);const noteEl=document.createElement('p');noteEl.className='migration-note';noteEl.textContent=unitText('Verified record counts only. Undated records excluded: ','Contagem de registos verificados. Sem data, excluídos: ','僅統計已驗證紀錄。排除無日期紀錄：')+undated;byId('opsReportResults').prepend(noteEl);showToast(t('ops.report_generated'),'success')
};
exportOpsReport=fmt=>{
 if(TCMSDashboard.session?.role!=='admin_manager'||!AppState.lastOpsReport||TCMSDashboard.session.truncated){disabled();return}
 if(fmt!=='xlsx'){disabled();return}
 const report=AppState.lastOpsReport;
 const csv=v=>'"'+String(v).replace(/"/g,'""')+'"';const rows=[['Unit','Record type','Count'],...Object.entries(report.sections).flatMap(([unit,items])=>Object.entries(items).map(([entity,a])=>[unit,entity,a.count]))];
 const url=URL.createObjectURL(new Blob([rows.map(r=>r.map(csv).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='farm-report-'+report.from+'-'+report.to+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
};
window.addEventListener('tcms-dashboard-cleared',()=>{AppState.lastOpsReport=null});
// Production planning and harvest reporting. All actual quantities are independently approved reports.
const pText=(en,pt,zh)=>unitText(en,pt,zh);
const quantityText=v=>typeof v==='number'&&Number.isFinite(v)?v.toLocaleString(currentLocale,{maximumFractionDigits:3})+' kg':'—';
const cycleKind=k=>k==='plan'?pText('Plan','Plano','計畫'):k==='history'?pText('Historical cycle','Ciclo histórico','歷史週期'):pText('Current mapped crop','Cultura actual no mapa','目前地圖作物');
const periodName=v=>v==='undated'?pText('Date not recorded','Data não registada','未登記日期'):present(v);
function headerTexts(tbody,labels){const h=tbody?.closest('table')?.querySelector('thead tr');if(!h)return;h.replaceChildren();for(const label of labels){const th=document.createElement('th');th.textContent=label;h.append(th)}}
function newCard(title){const card=document.createElement('div');card.className='card';const head=document.createElement('div');head.className='card-header';const span=document.createElement('span');span.className='card-title';span.textContent=title;head.append(span);card.append(head);return card}
function makeControl(form,label,type,id,required=true){const wrap=document.createElement('label');wrap.className='form-label';wrap.textContent=label;const el=document.createElement(type==='select'?'select':'input');if(type!=='select')el.type=type;el.className='form-control';el.id=id;el.required=required;wrap.append(el);form.append(wrap);return [el,wrap]}
function choice(select,value,label){const o=document.createElement('option');o.value=value;o.textContent=label;select.append(o)}
function cycleForm(card){
 const session=TCMSDashboard.session;if(session?.role!=='production_manager'||!session.collections.includes('cropCycles')||session.previewOnly||session.ownerKind&&!session.ownerOperationalWrites)return;
 const panel=document.createElement('details');panel.id='productionCycleFormPanel';panel.className='unit-add-record';const title=document.createElement('summary');title.textContent=pText('Register plan or historical cycle','Registar plano ou ciclo histórico','登記計畫或歷史週期');panel.append(title);
 const n=document.createElement('p');n.className='migration-note';n.textContent=pText('A plan is a target, not an actual harvest. Historical cycles record observed dates only. Another authorized reviewer must approve. GIS crops are not changed.','Um plano é uma meta, não uma colheita real. Ciclos históricos registam datas observadas. Outro revisor autorizado deve aprovar. O mapa não é alterado.','計畫是目標而非實際收成。歷史週期僅記錄實際日期。必須由另一位授權者審核；地圖作物不會變更。');panel.append(n);
 const form=document.createElement('form');form.dataset.cycleForm='1';form.className='map-meta-form';const [field]=makeControl(form,pText('Registered field','Talhão registado','已登記地塊'),'select','cycleField');choice(field,'',pText('Select a field','Seleccionar talhão','選擇地塊'));for(const f of MECUZI_DATA.fields)choice(field,f.id,fieldName(f)+' · '+fieldLocation(f));
 const [kind]=makeControl(form,pText('Record type','Tipo de registo','紀錄類型'),'select','cycleKind');choice(kind,'plan',cycleKind('plan'));choice(kind,'history',cycleKind('history'));
 const [crop]=makeControl(form,pText('Crop','Cultura','作物'),'text','cycleCrop');crop.maxLength=150;
 const [variety]=makeControl(form,pText('Variety (optional)','Variedade (opcional)','品種（選填）'),'text','cycleVariety',false);variety.maxLength=200;
 const [start,startWrap]=makeControl(form,pText('Planned planting date','Data prevista de plantio','預計種植日期'),'date','cyclePlanting');
 const [end,endWrap]=makeControl(form,pText('Expected harvest date','Data prevista de colheita','預計採收日期'),'date','cycleExpected');
 const [complete,completeWrap]=makeControl(form,pText('Actual completion date','Data real de conclusão','實際完成日期'),'date','cycleCompleted',false);
 const [target]=makeControl(form,pText('Target kg (optional)','Meta em kg (opcional)','目標公斤（選填）'),'number','cycleTarget',false);target.min='0.000001';target.max='1000000000';target.step='any';
 const state=()=>{const history=kind.value==='history';completeWrap.hidden=!history;complete.required=history;end.required=!history;startWrap.firstChild.textContent=history?pText('Actual planting date','Data real de plantio','實際種植日期'):pText('Planned planting date','Data prevista de plantio','預計種植日期');if(!history)complete.value='';};
 kind.addEventListener('change',state);state();
 const button=document.createElement('button');button.className='btn btn-primary';button.type='submit';button.textContent=pText('Submit for approval','Submeter para aprovação','送交審核');button.disabled=field.options.length<=1;form.append(button);
 form.addEventListener('submit',async e=>{e.preventDefault();if(!form.reportValidity()||TCMSDashboard.session!==session)return;let d={fieldId:field.value,cropType:crop.value.trim(),variety:variety.value.trim(),kind:kind.value,plantingDate:start.value,expectedHarvestDate:end.value||null,completedDate:complete.value||null,targetKg:target.value?Number(target.value):null};await saveForm(e,MockAPI.createCropCycle,{data:d},renderPmCropCycles)});
 panel.append(form);card.append(panel);
}
renderPmCropCycles=()=>{
 const body=byId('pmCropCyclesTableBody'),card=body?.closest('.card');if(!card)return;card.querySelector('#productionCycleFormPanel')?.remove();const header=card.querySelector('.card-title');if(header){header.removeAttribute('data-i18n');header.textContent=pText('Production plans, crop history & current register','Planos de produção, histórico e culturas actuais','生產計畫、歷史與目前作物')}
 const button=card.querySelector('.card-header button');if(button){button.removeAttribute('data-i18n');button.textContent=pText('Open plot & crop editor','Abrir editor de talhões e culturas','開啟地塊與作物編輯器');button.onclick=()=>switchTab('pm_map')}
 headerTexts(body,[pText('Field / crop','Talhão / cultura','地塊 / 作物'),pText('Record type','Tipo','類型'),pText('Planting','Plantio','種植'),pText('Expected harvest','Colheita prevista','預計採收'),pText('Completed','Conclusão','完成'),pText('Target / approved actual','Meta / real aprovado','目標 / 已核准實際'),pText('Status / review','Estado / revisão','狀態 / 審核')]);
 body.replaceChildren();const session=TCMSDashboard.session;
 for(const c of MECUZI_DATA.cropCycles){
  const mapped=c.sourceKind==='mapped_current_crop',recorded=c.sourceKind==='recorded_cycle',actual=MECUZI_DATA.harvestSummary.filter(r=>r.cycleId===c.id).reduce((n,r)=>n+(r.quantityKg||0),0),hasActual=MECUZI_DATA.harvestSummary.some(r=>r.cycleId===c.id);
  const tr=document.createElement('tr');tr.dataset.cycleId=c.id;
  const status=mapped?localized(c.stageKey||c.statusKey):recorded?t('status.'+c.reviewStatus):localized(c.statusKey);
  for(const value of [localized(c.fieldNameKey)+' · '+localized(c.cropKey),cycleKind(c.kind),present(c.plantingDate),present(c.expectedHarvestDate),present(c.completedDate),quantityText(c.targetKg)+' / '+(!session?.truncated&&hasActual?quantityText(actual):'—'),status]){const td=document.createElement('td');td.textContent=value;tr.append(td)}
  if(recorded&&c.reviewStatus==='pending_review'){const td=tr.lastElementChild;const self=c.submittedBy===session?.sub;for(const [decision,label] of [['approved',t('pm.btn_approve')],['flagged',t('pm.btn_flag')]]){const b=document.createElement('button');b.className='btn btn-secondary btn-sm';b.type='button';b.textContent=label;b.disabled=self;b.onclick=()=>reviewRecord(MockAPI.reviewCropCycle,c.id,decision,renderPmCropCycles);td.append(b)}if(self){const text=document.createElement('small');text.style.display='block';text.textContent=pText('Another reviewer required','Outro revisor necessário','需另一位審核者');td.append(text)}}
  body.append(tr);
 }
 if(!body.children.length)tableRows('pmCropCyclesTableBody',[],7);
 cycleForm(card);
};
function approvedHarvestRows(){return MECUZI_DATA.harvestSummary.filter(r=>typeof r.quantityKg==='number'&&r.quantityKg>=0&&typeof r.reportCount==='number')}
function harvestLabels(){return [pText('Harvest month','Mês da colheita','採收月份'),pText('Registered field','Talhão registado','已登記地塊'),pText('Crop','Cultura','作物'),pText('Approved kg','Kg aprovados','已核准公斤'),pText('Approved reports','Relatórios aprovados','已核准報告'),pText('Cycle','Ciclo','週期')]}
function harvestValues(r){return [periodName(r.period),localized(r.fieldNameKey),r.cropKey?localized(r.cropKey):pText('Not recorded','Não registada','未登記'),quantityText(r.quantityKg),r.reportCount,r.cycleId?localized(MECUZI_DATA.cropCycles.find(c=>c.id===r.cycleId)?.cropKey||r.cycleId):'—']}
function renderHarvestTable(id){const b=byId(id);headerTexts(b,harvestLabels());const card=b?.closest('.card');if(card){const t=card.querySelector('.card-title');if(t){t.removeAttribute('data-i18n');t.textContent=pText('Independently approved harvest reports','Relatórios de colheita aprovados','獨立核准採收報告')}card.querySelector('.harvest-summary-note')?.remove();const p=document.createElement('p');p.className='migration-note harvest-summary-note';p.textContent=TCMSDashboard.session?.truncated?pText('Partial results: snapshot limit reached. Totals are suppressed.','Resultados parciais: limite atingido. Totais omitidos.','部分結果：已達資料上限，不顯示總計。'):pText('Actual recorded kilograms only — grouped by field, crop, month and cycle. Targets and prices are not included.','Apenas kg reais registados — por talhão, cultura, mês e ciclo. Sem metas nem preços.','僅計算實際紀錄公斤，依地塊、作物、月份及週期分組，不含目標或價格。');card.append(p)}
 tableRows(id,approvedHarvestRows().sort((a,b)=>String(b.period).localeCompare(String(a.period))).map(harvestValues),6)}
renderTmYieldTable=()=>renderHarvestTable('tmYieldTableBody');
function renderHarvestTrend(id){const container=byId(id);if(!container)return;container.replaceChildren();const session=TCMSDashboard.session;if(session?.truncated){note(container,pText('Partial results — refresh or request a paginated report.','Resultados parciais — solicite um relatório paginado.','部分結果，需分頁報告。'));return}
 const months=new Map();for(const r of approvedHarvestRows()){if(r.period==='undated')continue;months.set(r.period,(months.get(r.period)||0)+r.quantityKg)}if(!months.size){note(container,copy().empty);return}const max=Math.max(...months.values(),1);
 for(const [month,qty] of [...months].sort(([a],[b])=>a.localeCompare(b))){const row=document.createElement('div');row.style.margin='8px 0';const text=document.createElement('strong');text.textContent=month+' · '+quantityText(qty);const track=document.createElement('div');track.style.cssText='background:#e2e8de;height:10px;border-radius:5px;margin-top:4px';const bar=document.createElement('div');bar.style.cssText='background:var(--color-primary);height:100%;border-radius:5px';bar.style.width=(qty/max*100)+'%';track.append(bar);row.append(text,track);container.append(row)}}
const investorOriginal=renderInvestorOverview;
renderInvestorOverview=()=>{investorOriginal();const k=byId('investorKpis'),rows=approvedHarvestRows(),session=TCMSDashboard.session;if(k){k.replaceChildren();const blocks=[[pText('Approved harvest','Colheita aprovada','已核准採收'),!session?.truncated&&rows.length?quantityText(rows.reduce((n,r)=>n+r.quantityKg,0)):'—'],[pText('Approved reports','Relatórios aprovados','已核准報告'),!session?.truncated&&rows.length?rows.reduce((n,r)=>n+r.reportCount,0):'—'],[pText('Registered fields','Talhões registados','已登記地塊'),session?.truncated?'—':MECUZI_DATA.fields.length]];for(const [label,val] of blocks){const a=document.createElement('article');a.className='investor-kpi';const s=document.createElement('span');s.className='kpi-label';s.textContent=label;const b=document.createElement('strong');b.textContent=val;a.append(s,b);k.append(a)}}for(const id of ['migrationTrendChart','investorTrendChart'])renderHarvestTrend(id);const trend=byId('migrationTrendChart')?.closest('.card')?.querySelector('.card-title');if(trend){trend.removeAttribute('data-i18n');trend.textContent=pText('Approved harvest by month','Colheita aprovada por mês','每月已核准採收')}};
const scoreOriginal=renderPmScorecardTable;
renderPmScorecardTable=()=>{scoreOriginal();const pane=byId('pane_pm_reports');if(!pane)return;pane.querySelector('#pmHarvestCard')?.remove();const card=newCard(pText('Approved harvest','Colheita aprovada','已核准採收'));card.id='pmHarvestCard';const wrap=document.createElement('div');wrap.className='table-responsive';const table=document.createElement('table');table.className='custom-table';const head=document.createElement('thead');head.append(document.createElement('tr'));const body=document.createElement('tbody');body.id='pmHarvestTableBody';table.append(head,body);wrap.append(table);card.append(wrap);pane.prepend(card);renderHarvestTable(body.id)};
function renderHarvestControls(){
 const form=byId('ftReportForm'),field=byId('reportFieldSelect');if(!form||!field)return;
 let box=byId('harvestReportControls');if(!box){box=document.createElement('div');box.id='harvestReportControls';box.className='form-grid-2';const [date]=makeControl(box,pText('Actual harvest date','Data real da colheita','實際採收日期'),'date','harvestDate');const [cycle]=makeControl(box,pText('Approved crop cycle (optional)','Ciclo aprovado (opcional)','已核准週期（選填）'),'select','harvestCycle',false);const n=document.createElement('p');n.className='migration-note';n.textContent=pText('Choose the approved cycle for historical harvests; otherwise the current mapped crop is captured if available. Missing crop remains unclassified.','Selecione o ciclo aprovado para colheitas históricas; caso contrário, é registada a cultura actual do mapa, se disponível. Sem cultura, fica não classificada.','歷史採收請選擇已核准週期；否則記錄目前地圖作物。如無作物資料則保留未分類。');box.append(n);field.closest('.form-grid-2')?.after(box);
 field.addEventListener('change',renderHarvestControls);date.max=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Maputo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 }
 const harvest=byId('reportTypeInput')?.value==='harvest';box.hidden=!harvest;box.style.display=harvest?'':'none';const date=byId('harvestDate'),cycle=byId('harvestCycle'),old=cycle.value;date.required=harvest;date.disabled=!harvest;cycle.disabled=!harvest;cycle.replaceChildren();choice(cycle,'',pText('Use current mapped crop if available','Usar cultura actual do mapa se disponível','使用目前地圖作物（若有）'));for(const c of MECUZI_DATA.cropCycleOptions.filter(c=>c.fieldId===field.value))choice(cycle,c.id,localized(c.cropKey)+' · '+cycleKind(c.kind)+' · '+present(c.plantingDate));if([...cycle.options].some(o=>o.value===old))cycle.value=old;const q=byId('reportQtyInput');if(q){q.step='any';q.min=harvest?'0.000001':'0';q.max='1000000000'}
}
const originalReportSelect=selectReportType;
selectReportType=(type,b)=>{originalReportSelect(type,b);renderHarvestControls()};
const previousFieldSelect=renderFieldSelectOptions;
renderFieldSelectOptions=()=>{if(TCMSDashboard.session?.role!=='farm_technician'){byId('reportFieldSelect')?.replaceChildren();byId('harvestCycle')?.replaceChildren();return}previousFieldSelect();renderHarvestControls()};
const previousPmReview=renderPmReviewQueue;
renderPmReviewQueue=()=>{previousPmReview();for(const tr of byId('pmReviewTableBody')?.querySelectorAll('tr')||[]){const id=tr.cells[0]?.querySelector('strong')?.textContent,r=MECUZI_DATA.fieldReports.find(a=>a.id===id);if(!r)continue;if(r.reportType==='harvest'){const detail=document.createElement('small');detail.style.display='block';detail.textContent=[r.harvestDate||pText('Date not recorded','Data não registada','未登記日期'),r.cropKey||pText('Crop not recorded','Cultura não registada','未登記作物')].join(' · ');tr.cells[3]?.append(detail)}if(r.technicianId===TCMSDashboard.session?.sub)for(const b of tr.querySelectorAll('button'))b.disabled=true}};

const blocked=['resetEmployeePin','showProvisionEmployeeModal','triggerBatchSync','exportOpsTable','exportOpsQueue','exportOpsOverview','exportCSVReport','exportPDFReport','exportCouncilBriefing','exportCouncilBriefingPdf','saveClimateThreshold','acknowledgeClimateAlert','openFireReportModal','simulateCameraCapture','syncOpsEntries','triggerOpsSync'];
for(const name of blocked)if(typeof window[name]==='function')window[name]=function(e){e?.preventDefault?.();disabled()};
document.addEventListener('DOMContentLoaded',()=>{originalLocale();byId('refreshRecords')?.addEventListener('click',async()=>{const b=byId('refreshRecords'),session=TCMSDashboard.session,tab=AppState.currentTab;if(!session||session.previewOnly||inFlight||b.disabled)return;b.disabled=true;try{FarmMap?.clear?.();applySession(await TCMSDashboard.snapshot(session.role));if(tab)switchTab(tab)}catch{showToast(wcopy().uncertain,'warning')}finally{b.disabled=false}});byId('ownerRoleSelect')?.addEventListener('change',async e=>{const role=e.target.value;if(!TCMSDashboard.session?.ownerKind||!TCMSDashboard.session.roles.includes(role))return;document.body.classList.remove('authenticated');FarmMap?.clear?.();AppState.lastOpsReport=null;byId('opsReportResults')?.replaceChildren();try{applySession(await TCMSDashboard.snapshot(role))}catch{TCMSDashboard.clear()}});byId('secureRetry')?.addEventListener('click',restoreSession);const lang=byId('langSelect');lang?.addEventListener('change',originalLocale);const locked=byId('lockedLanguage');if(locked){locked.value=currentLocale;locked.addEventListener('change',e=>{setLocale(e.target.value);if(lang)lang.value=currentLocale;originalLocale()})}document.addEventListener('submit',e=>{if(e.target.id==='ftReportForm'||e.target.closest('#opsEntryFormContent')||e.target.matches('[data-unit-form],[data-cycle-form]'))return;e.preventDefault();e.stopImmediatePropagation();disabled()},true)});
})();


