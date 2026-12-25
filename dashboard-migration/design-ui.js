/* Presentation-inspired shared visual language. No data, permission or session
   changes; the existing authoritative role and navigation functions still run. */
(function () {
  'use strict';
  const locales = ['en-GB', 'pt-MZ', 'zh-TW'];
  const terms = {
    'app.title':['TCMS3 — Farm Management','TCMS3 — Gestão Agrícola','TCMS3 — 農場管理'],
    'app.search_placeholder':['Search records…','Pesquisar registos…','搜尋紀錄…'],
    'app.sidebar_role_title':['WORKSPACE','ÁREA DE TRABALHO','工作區'],
    'app.access_section':['ACCESS','ACESSO','權限'],
    'app.btn_logout':['Sign out','Sair','登出'],
    'roles.top_management':['Top Management','Direcção','高階管理'],
    'roles.farm_technician':['Agricultural Technician','Técnico Agrícola','農業技術員'],
    'roles.production_manager':['Production Manager','Gestor de Produção','生產經理'],
    'roles.administrator':['System Administrator','Administrador do Sistema','系統管理員'],
    'roles.admin_manager':['Administration Manager','Gestor Administrativo','行政經理'],
    'roles.finance_compliance_lead':['Finance Officer','Técnico de Finanças','財務專員'],
    'roles.operations_support_lead':['Operations Supervisor','Supervisor de Operações','營運主管'],
    'roles.hr_facility_lead':['HR Officer','Técnico de RH','人資專員'],
    'nav.ft_newreport':['New Report','Novo Registo','新增田間紀錄'],
    'nav.ft_syncstatus':['Sync Status','Sincronização','同步狀態'],
    'nav.pm_review':['Review Queue','Revisões','審核佇列'],
    'nav.pm_assignments':['Assignments','Atribuições','田塊分配'],
    'nav.pm_reports':['Quality & Metrics','Qualidade e Métricas','品質與指標'],
    'nav.adm_employees':['Employees & PINs','Colaboradores e PINs','員工與 PIN'],
    'nav.adm_rolesfields':['Roles & Fields','Permissões e Talhões','角色與田塊'],
    'nav.adm_audit':['Audit Log','Auditoria','稽核紀錄'],
    'nav.ops_finance':['Finance','Finanças','財務'],
    'nav.ops_operations':['Operations & Logistics','Operações e Logística','營運與物流'],
    'nav.ops_hr':['HR & Facilities','RH e Instalações','人資與設施'],
    'nav.ops_reports':['Reports','Relatórios','報告'],
    'nav.entry_form':['New Entry','Novo Registo','新增紀錄'],
    'nav.entry_sync':['Sync Status','Sincronização','同步狀態'],
    'tm.yield_title':['Harvest & Yield','Colheita e Rendimento','收穫與產量'],
    'ft.myfields_title':['Assigned Fields','Talhões Atribuídos','已指派田塊'],
    'ft.newreport_title':['Field Report','Registo de Campo','田間紀錄'],
    'ft.syncstatus_title':['Field Sync Queue','Fila de Sincronização','田間同步佇列'],
    'pm.review_title':['Reports to Review','Registos para Revisão','待審核紀錄'],
    'pm.assignments_title':['Field & Team Assignments','Atribuições de Talhões','田塊與團隊分配'],
    'pm.scorecard_title':['Submission Performance','Desempenho das Submissões','提交績效'],
    'adm.employees_title':['Employee Directory','Directório de Colaboradores','員工名錄'],
    'adm.fields_metadata_title':['Field & Water Infrastructure','Talhões e Infraestruturas de Água','田塊與水源設施'],
    'adm.audit_title':['System Activity','Actividade do Sistema','系統活動'],
    'adm.settings_title':['Security & Operations','Segurança e Operações','安全與營運'],
    'adm.btn_create_employee':['Create Employee','Criar Colaborador','新增員工'],
    'ops.overview_title':['Unit Overview','Resumo das Unidades','單位總覽'],
    'ops.reports_title':['Consolidated Reports','Relatórios Consolidados','綜合報告'],
    'ops.settings_title':['Department Settings','Configurações do Departamento','部門設定'],
    'entry.sync_title':['Operational Sync Queue','Fila de Sincronização','營運同步佇列'],
    'access.full_desc':['Authorised areas','Áreas autorizadas','已授權區域'],
    'access.limited_desc':['Admin & audit only','Só admin. e auditoria','僅管理與稽核'],
    'design.location':['Mecuzi · Mozambique','Mecuzi · Moçambique','Mecuzi · 莫三比克'],
    'design.climate_alerts':['Climate alerts','Alertas climáticos','氣候警示'],
    'design.climate_summary':['Climate summary','Resumo climático','氣候摘要'],
    'design.language':['Language','Idioma','語言'],
    'design.ai_unavailable':['AI assistant — not enabled','Assistente IA — não activado','AI 助理 — 尚未啟用'],
    'design.refresh':['Refresh','Actualizar','刷新'],
    'design.role':['Dashboard view','Vista do painel','儀表板檢視'],
    'design.search':['Search records','Pesquisar registos','搜尋紀錄'],
    'design.menu':['Menu','Menu','選單'],
    'design.close':['Close','Fechar','關閉'],
    'design.alert_toggle':['Toggle climate alerts','Abrir ou fechar alertas','展開或收合氣候警示']
  };
  for(const [key,values] of Object.entries(terms)) locales.forEach((locale,i)=>{I18N_DICTIONARY[locale][key]=values[i]});
  const byId = id=>document.getElementById(id);
  const group = role => ['farm_technician','production_manager'].includes(role)?'field': ['top_management','operations_support_lead','warehouse_assistant','driver'].includes(role)?'crop':'aerial';

  function renderHeader() {
    const session=TCMSDashboard.session, role=AppState.currentRole;
    if (session?.ownerKind) document.body.dataset.ownerView='true'; else delete document.body.dataset.ownerView;
    const hero=byId('roleHeroBanner'), item=ROLE_NAV_CONFIG[role]?.find(x=>x.id===AppState.currentTab);
    if(hero) hero.dataset.photo=group(role);
    if(byId('heroBannerTitle')) byId('heroBannerTitle').textContent=item?t(item.i18n):role?t('roles.'+role):'—';
    const rolePill=byId('roleLabelPill');
    if(rolePill) rolePill.title=byId('currentRoleLabel')?.textContent||'';
    const select=byId('ownerRoleSelect');
    if(select){
      for(const opt of select.options)opt.textContent=t('roles.'+opt.value);
      select.title=select.selectedOptions[0]?.textContent||t('design.role');
      select.setAttribute('aria-label',t('design.role'));
    }
    if(byId('ownerRoleLabel'))byId('ownerRoleLabel').textContent=t('design.role');
    if(byId('refreshRecords'))byId('refreshRecords').textContent=t('design.refresh');
    const ai=byId('openCopilotBtn');
    if(ai){ai.title=t('design.ai_unavailable');ai.setAttribute('aria-label',t('design.ai_unavailable'))}
    byId('langSelect')?.setAttribute('aria-label',t('design.language'));
    byId('toggleAlertsBtn')?.setAttribute('aria-label',t('design.alert_toggle'));
    byId('langSelect')?.parentElement?.setAttribute('title',t('design.language'));
    byId('globalSearchInput')?.setAttribute('aria-label',t('design.search'));
    const sidebar=byId('sidebarAccessDescription');
    if(sidebar)sidebar.parentElement.title=sidebar.textContent;
    const menu=byId('mobileHeaderMenuBtn');
    if(menu)byId('mobileHeaderMenuLabel').textContent=t(menu.getAttribute('aria-expanded')==='true'?'design.close':'design.menu');
    document.title=t('app.title');
    document.querySelector('.brand-app-name')?.setAttribute('title',t('app.title'));
  }

  const priorRender=renderDataForRole;
  renderDataForRole=role=>{priorRender(role);renderHeader()};
  const priorTab=switchTab;
  switchTab=tab=>{priorTab(tab);renderHeader()};
  const priorHero=updateHeroBanner;
  updateHeroBanner=role=>{priorHero(role);renderHeader()};
  const priorAlerts=renderClimateAlerts;
  renderClimateAlerts=()=>{
    priorAlerts();
    const session=TCMSDashboard.session;
    if(!session)return;
    const wrapper=byId('topAlertBar'), hasScope=session.collections.includes('climateAlerts')||session.collections.includes('climateSummary');
    if(wrapper){
      wrapper.hidden=!hasScope;
      wrapper.classList.toggle('quiet-alert',byId('alertCountBadge')?.textContent==='0');
    }
    const summary=byId('admClimateSummary');
    if(summary){
      summary.hidden=!session.collections.includes('climateSummary');
      if(!summary.hidden && session.role==='administrator'){
        const heading=document.createElement('h2');
        heading.className='card-title';
        heading.textContent=t('design.climate_summary');
        // The renderer replaces its children before each update.
        summary.prepend(heading);
      }
    }
  };
  document.addEventListener('DOMContentLoaded',()=>{
    applyTranslations();
    renderHeader();
    byId('langSelect')?.addEventListener('change',renderHeader);
    byId('lockedLanguage')?.addEventListener('change',renderHeader);
    byId('ownerRoleSelect')?.addEventListener('change',renderHeader);
    byId('mobileHeaderMenuBtn')?.addEventListener('click',renderHeader);
    const toggle=byId('toggleAlertsBtn'),wrap=byId('topAlertBar');
    if(toggle)toggle.setAttribute('aria-label',t('design.alert_toggle'));
    // The legacy header handler also receives bubbled clicks; stop the toggle
    // button's click before it toggles the drawer a second time.
    toggle?.addEventListener('click',e=>{e.stopPropagation();toggle.setAttribute('aria-expanded',String(wrap.classList.contains('open')))});
    byId('alertBarHeader')?.addEventListener('click',()=>toggle?.setAttribute('aria-expanded',String(wrap.classList.contains('open'))));
  });
})();
