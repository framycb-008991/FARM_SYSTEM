/* Role profiles are organisational definitions, not permission grants or measured results.
 * Stable legacy service identifiers are mapped to approved professional titles.
 * New roles have profiles before operational access is activated. */
(function(global){
'use strict';
const tr=x=>x.split('|');
const profile=(name,department,reportsTo,duties,metrics,planned=false)=>({
 name:tr(name),department:tr(department),reportsTo,duties:duties.map(tr),planned,
 indicators:metrics.map(([name,measure,frequency],i)=>({id:'kpi-'+(i+1),title:tr(name),measure:tr(measure),target:'',frequency}))
});
const governance='Governance|Governação|治理',production='Production|Produção|生產',administration='Administration|Administração|行政',systems='System Governance|Governação do Sistema|系統治理';
const data={
top_management:profile('Top Management|Direcção|高階管理',governance,null,[
 'Set strategic objectives and approve plans, budgets and major decisions within delegated authority.|Definir objectivos estratégicos e aprovar planos, orçamentos e decisões dentro da autoridade delegada.|訂定策略目標，並依授權審核計畫、預算與重大決策。',
 'Review verified production, finance, climate and operational summaries; monitor risks and resource use.|Analisar resumos verificados de produção, finanças, clima e operações; acompanhar riscos e recursos.|檢視已核實的生產、財務、氣候與營運摘要；監督風險及資源。',
 'Hold the Farm Coordinator accountable without bypassing independent review or individual privacy.|Responsabilizar o Coordenador da Machamba sem contornar a revisão independente ou a privacidade.|督導農場協調員，維持獨立審核及個人隱私。'],[
 ['Strategic milestone completion|Cumprimento de metas estratégicas|策略里程碑完成率','Completed milestones ÷ milestones due × 100|Metas concluídas ÷ metas previstas × 100|已完成里程碑 ÷ 到期里程碑 × 100','quarterly'],
 ['Budget oversight|Supervisão orçamental|預算監督','Review approved actual expenditure against approved budget|Comparar despesa aprovada com orçamento aprovado|比較已核准實際支出與核准預算','monthly'],
 ['Management review completion|Revisões de gestão|管理審查完成率','Reviews completed ÷ reviews scheduled × 100|Revisões realizadas ÷ previstas × 100|已完成審查 ÷ 預定審查 × 100','quarterly']]),
farm_coordinator:profile('Farm Coordinator|Coordenador da Machamba|農場協調員',governance,'top_management',[
 'Coordinate Production and Administration, align work plans, resolve cross-department bottlenecks and escalate risks.|Coordenar Produção e Administração, alinhar planos, resolver bloqueios e encaminhar riscos.|協調生產與行政，整合工作計畫，解決跨部門問題並提報風險。',
 'Consolidate verified progress and present recommendations to Top Management; respect approval limits.|Consolidar progresso verificado e apresentar recomendações à Direcção; respeitar limites de aprovação.|彙整已核實進度並向高階管理提出建議；遵守核准權限。'],[
 ['Work plan delivery|Execução do plano de trabalho|工作計畫達成率','Completed actions ÷ actions due × 100|Acções concluídas ÷ previstas × 100|已完成事項 ÷ 到期事項 × 100','monthly'],
 ['Cross-department follow-up|Seguimento interdepartamental|跨部門追蹤','Actions closed on time ÷ actions due × 100|Acções encerradas no prazo ÷ previstas × 100|準時結案 ÷ 到期事項 × 100','monthly'],
 ['Reporting timeliness|Pontualidade dos relatórios|報告準時率','Reports delivered on time ÷ reports due × 100|Relatórios pontuais ÷ previstos × 100|準時提交報告 ÷ 到期報告 × 100','monthly']],true),
production_manager:profile('Production Manager|Gestor de Produção|生產經理',production,'farm_coordinator',[
 'Plan annual and seasonal crop cycles, assign production areas and coordinate labour, inputs and harvests.|Planear ciclos anuais e sazonais, atribuir áreas e coordenar mão-de-obra, insumos e colheitas.|規劃年度及季節作物週期，分配生產區並協調人力、資材與採收。',
 'Review agronomic, harvest and weather submissions; approve only other authorised authors’ records.|Rever registos agronómicos, colheitas e clima; aprovar apenas registos de outros autores autorizados.|審查農務、採收與氣象紀錄；只核准其他授權人員的紀錄。',
 'Monitor yields, crop health and production risks; guide point supervisors and technicians.|Acompanhar rendimentos, saúde das culturas e riscos; orientar supervisores e técnicos.|監測產量、作物健康與生產風險；指導生產點主管及技術員。'],[
 ['Production plan attainment|Cumprimento do plano de produção|生產計畫達成率','Verified harvest kg ÷ approved target kg × 100, by crop and cycle|Kg de colheita verificada ÷ meta aprovada × 100, por cultura e ciclo|按作物與週期計算核實採收公斤 ÷ 核准目標公斤 × 100','monthly'],
 ['Review turnaround|Tempo de revisão|審查時效','Median time from submission to review decision|Tempo mediano entre envio e decisão|從提交至審查決定的時間中位數','weekly'],
 ['Crop cycle closure|Encerramento de ciclos|作物週期結案率','Cycles closed by approved due date ÷ cycles due × 100|Ciclos encerrados no prazo aprovado ÷ previstos × 100|在核准期限結案的週期 ÷ 到期週期 × 100','monthly']]),
production_point_supervisor:profile('Production Point Supervisor|Supervisor do Ponto de Produção|生產點主管',production,'production_manager',[
 'Coordinate daily work, attendance, tasks and resources within assigned production points A, B or C.|Coordenar trabalho diário, presença, tarefas e recursos nos pontos A, B ou C atribuídos.|協調所屬 A、B 或 C 生產點的日常工作、出勤、任務與資源。',
 'Verify completeness of field observations, escalate anomalies and communicate with the Production Manager; do not self-approve.|Verificar completude das observações, encaminhar anomalias e comunicar ao Gestor de Produção; não auto-aprovar.|確認田間觀察完整、提報異常並與生產經理溝通；不可自行核准。'],[
 ['Daily task completion|Conclusão de tarefas diárias|每日任務完成率','Completed planned tasks ÷ tasks due × 100|Tarefas concluídas ÷ previstas × 100|已完成任務 ÷ 到期任務 × 100','weekly'],
 ['Observation completeness|Completude das observações|觀察紀錄完整率','Complete required observations ÷ observations due × 100|Observações completas ÷ previstas × 100|完整必要觀察 ÷ 到期觀察 × 100','weekly'],
 ['Issue escalation|Comunicação de ocorrências|異常提報時效','Issues escalated within agreed response time ÷ issues requiring escalation × 100|Ocorrências comunicadas no prazo ÷ ocorrências a comunicar × 100|於約定時限提報異常 ÷ 應提報異常 × 100','monthly']],true),
farm_technician:profile('Agricultural Technician|Técnico Agrícola|農業技術員',production,'production_point_supervisor',[
 'Monitor assigned fields and crops; record planting, crop condition, pest observations, weather and harvest quantities accurately.|Monitorar talhões e culturas atribuídos; registar plantio, estado, pragas, clima e quantidades de colheita.|監測所屬地塊與作物，準確記錄種植、作物狀況、病蟲害、氣象與採收量。',
 'Submit timely field reports with supporting evidence; correct flagged records and escalate agronomic risks.|Submeter relatórios pontuais com evidências; corrigir registos sinalizados e encaminhar riscos agronómicos.|準時提交有佐證的田間報告；更正退回紀錄並提報農務風險。'],[
 ['Field reporting timeliness|Pontualidade dos registos|田間報告準時率','Reports submitted on time ÷ required reports × 100|Registos pontuais ÷ obrigatórios × 100|準時提交報告 ÷ 應提交報告 × 100','weekly'],
 ['First-pass acceptance|Aceitação inicial|首次審查通過率','Reports accepted without correction ÷ reviewed reports × 100|Registos aceites sem correcção ÷ revistos × 100|無須更正即通過 ÷ 已審查報告 × 100','monthly'],
 ['Observation coverage|Cobertura das observações|觀察覆蓋率','Assigned fields observed ÷ scheduled fields × 100|Talhões observados ÷ previstos × 100|已觀察地塊 ÷ 排定地塊 × 100','weekly']]),
admin_manager:profile('Administration Manager|Gestor Administrativo|行政經理',administration,'farm_coordinator',[
 'Lead Finance, Operations & Logistics, HR and Facilities; coordinate kitchen services and departmental budgets.|Liderar Finanças, Operações e Logística, RH e Instalações; coordenar cozinha e orçamentos.|領導財務、營運物流、人資與設施；協調廚房服務及部門預算。',
 'Review eligible departmental submissions and expenditure within authority; ensure supporting records and separate approval.|Rever registos e despesas departamentais dentro da autoridade; assegurar evidências e aprovação independente.|依授權審查部門紀錄及支出；確保佐證與獨立核准。',
 'Coordinate administrative reporting, resource availability, staff support and corrective action.|Coordenar relatórios administrativos, recursos, apoio aos colaboradores e acções correctivas.|協調行政報告、資源供應、員工支援及改善措施。'],[
 ['Administrative reporting|Relatórios administrativos|行政報告準時率','Departmental reports on time ÷ reports due × 100|Relatórios pontuais ÷ previstos × 100|準時部門報告 ÷ 到期報告 × 100','monthly'],
 ['Review backlog|Pendências de revisão|待審積壓','Number of eligible submissions awaiting review beyond agreed period|Número de registos elegíveis pendentes além do prazo|超過約定期限仍待審的合格提交件數','weekly'],
 ['Corrective action closure|Encerramento de acções correctivas|改善事項結案率','Corrective actions closed on time ÷ actions due × 100|Acções correctivas encerradas no prazo ÷ previstas × 100|準時結案改善事項 ÷ 到期事項 × 100','monthly']]),
finance_compliance_lead:profile('Finance Officer|Técnico de Finanças|財務專員',administration,'admin_manager',[
 'Maintain accurate budget, cost, payment, procurement and reconciliation records with supporting documents.|Manter registos de orçamento, custos, pagamentos, aquisições e reconciliações com evidências.|維護預算、成本、付款、採購與對帳紀錄及佐證。',
 'Prepare financial reports and flag discrepancies; submit for independent approval and do not audit or approve own transactions.|Preparar relatórios e sinalizar divergências; submeter a aprovação independente, sem auditar ou aprovar as próprias operações.|編製財務報表並提報差異；送交獨立核准，不稽核或核准自身交易。'],[
 ['Reconciliation completion|Reconciliações concluídas|對帳完成率','Reconciliations completed ÷ reconciliations due × 100|Reconciliações concluídas ÷ previstas × 100|已完成對帳 ÷ 到期對帳 × 100','monthly'],
 ['Document completeness|Completude documental|單據完整率','Transactions with required supporting documents ÷ transactions reviewed × 100|Operações com documentos obrigatórios ÷ revistas × 100|具完整必要單據交易 ÷ 已審查交易 × 100','monthly'],
 ['Reporting timeliness|Pontualidade dos relatórios|財報準時率','Financial reports delivered on time ÷ reports due × 100|Relatórios financeiros pontuais ÷ previstos × 100|準時財報 ÷ 到期財報 × 100','monthly']]),
operations_support_lead:profile('Operations Supervisor|Supervisor de Operações|營運主管',administration,'admin_manager',[
 'Coordinate transport, warehouse, inventory, post-harvest handling, field requisitions, fuel and utility readings.|Coordenar transporte, armazém, inventário, pós-colheita, requisições, combustível e leituras de serviços.|協調運輸、倉庫、庫存、採後處理、田間請領、燃料及公用設施讀數。',
 'Verify operational submissions and stock movement requests through authorised independent review; coordinate repairs with Facilities.|Verificar registos e pedidos de movimentos de stock por revisão independente autorizada; coordenar reparações com Instalações.|透過授權獨立審核確認營運紀錄及庫存異動；與設施協調維修。'],[
 ['Inventory accuracy|Exactidão do inventário|庫存準確率','Counted items matching system balance ÷ items counted × 100|Artigos com contagem igual ao sistema ÷ contados × 100|盤點與系統相符品項 ÷ 盤點品項 × 100','monthly'],
 ['Transport fulfilment|Cumprimento do transporte|運輸履約率','Completed scheduled trips ÷ trips due × 100|Viagens concluídas ÷ previstas × 100|已完成排定行程 ÷ 到期行程 × 100','weekly'],
 ['Utility reading coverage|Cobertura de leituras|公用設施讀數完整率','Submitted required readings ÷ scheduled readings × 100|Leituras obrigatórias submetidas ÷ previstas × 100|已提交必要讀數 ÷ 排定讀數 × 100','weekly']]),
hr_facility_lead:profile('HR Officer|Técnico de Recursos Humanos|人資專員',administration,'admin_manager',[
 'Maintain confidential employee records, attendance, leave, workforce onboarding and welfare coordination within delegated access.|Manter confidenciais os registos de pessoal, presenças, licenças, integração e bem-estar dentro do acesso delegado.|依授權維護機密人事、出勤、休假、入職與員工福利資料。',
 'Support staffing and compliance documentation, conduct follow-up and escalate employee concerns.|Apoiar documentação de pessoal e conformidade, acompanhar assuntos e encaminhar preocupações.|支援人力及合規文件、追蹤工作事項並提報員工疑慮。',
 'Coordinate with Facilities but do not own repairs, infrastructure or inventory. Some HR workflows await Portal integration.|Coordenar com Instalações sem assumir reparações, infra-estruturas ou inventário. Alguns fluxos de RH aguardam integração.|與設施協調但不負責維修、基礎設施或庫存；部分人資流程待入口整合。'],[
 ['Attendance completeness|Completude de presenças|出勤紀錄完整率','Complete attendance records ÷ required records × 100|Registos completos de presença ÷ obrigatórios × 100|完整出勤紀錄 ÷ 必要紀錄 × 100','weekly'],
 ['Employee record completeness|Completude dos registos de pessoal|人事資料完整率','Active records meeting documentation requirements ÷ active records × 100|Registos activos completos ÷ registos activos × 100|符合文件要求的在職紀錄 ÷ 在職紀錄 × 100','monthly'],
 ['Welfare follow-up|Seguimento do bem-estar|員工關懷追蹤率','Due welfare actions completed ÷ due actions × 100; report aggregates only|Acções de bem-estar concluídas ÷ previstas × 100; apenas agregados|已完成到期關懷事項 ÷ 到期事項 × 100；僅呈現彙總資料','monthly']]),
facilities_supervisor:profile('Facilities Supervisor|Supervisor de Instalações|設施主管',administration,'admin_manager',[
 'Maintain buildings, accommodation, sanitation, water and energy infrastructure, kitchen facilities and shared spaces.|Manter edifícios, alojamento, saneamento, infra-estruturas de água e energia, cozinha e espaços comuns.|維護建築、住宿、衛生、供水供電基礎設施、廚房設備及公共空間。',
 'Supervise Cleaning Assistants and Maintenance Technicians; plan inspections, preventive maintenance, repairs, waste coordination and facility safety.|Supervisionar Auxiliares de Limpeza e Técnicos de Manutenção; planear inspecções, manutenção preventiva, reparações, coordenação de resíduos e segurança das instalações.|督導清潔助理及維修技術員；規劃檢查、預防維護、維修、廢棄物協調及設施安全。',
 'Request maintenance materials through authorised procurement; Operations retains utility readings and stock control; HR retains personnel matters.|Solicitar materiais pela aquisição autorizada; Operações mantém leituras e stock; RH mantém assuntos de pessoal.|透過授權採購請領維修資材；營運負責讀數及庫存；人資負責人事。'],[
 ['Preventive maintenance compliance|Cumprimento da manutenção preventiva|預防維護達成率','Scheduled maintenance completed on time ÷ tasks due × 100|Manutenção prevista concluída no prazo ÷ tarefas previstas × 100|準時完成排定維護 ÷ 到期任務 × 100','monthly'],
 ['Facility availability|Disponibilidade das instalações|設施可用率','Time facilities available ÷ scheduled availability time × 100|Tempo disponível ÷ tempo previsto × 100|設施可用時間 ÷ 預定可用時間 × 100','monthly'],
 ['Response time|Tempo de resposta|回應時間','Median time from maintenance ticket to initial response|Tempo mediano do pedido à resposta inicial|維修通報至初次回應時間中位數','weekly'],
 ['Outstanding maintenance|Manutenção pendente|未完成維修','Number of open work orders past agreed due date|Número de ordens abertas além do prazo|超過約定期限未結案工單件數','weekly'],
 ['Hygiene compliance|Conformidade de higiene|衛生符合率','Passed hygiene checks ÷ completed checks × 100|Verificações conformes ÷ realizadas × 100|通過衛生檢查 ÷ 完成檢查 × 100','weekly'],
 ['Maintenance expenditure|Despesa de manutenção|維修支出','Approved maintenance expenditure compared with approved budget|Comparar despesa de manutenção aprovada com orçamento|比較已核准維修支出與核准預算','monthly']],true),
driver:profile('Driver|Motorista|司機',administration,'operations_support_lead',[
 'Complete assigned transport, record trips, mileage, fuel and vehicle checks; report breakdowns promptly.|Executar transporte atribuído, registar viagens, quilometragem, combustível e verificações; comunicar avarias.|執行指派運輸，記錄行程、里程、燃料與車輛檢查；及時提報故障。',
 'Follow approved schedules and safe operating procedures. Submit records for supervisor review.|Cumprir horários e procedimentos seguros; submeter registos à revisão do supervisor.|遵循核准行程與安全作業程序，提交紀錄供主管審查。'],[
 ['Trip log completeness|Completude das viagens|行程紀錄完整率','Complete trip logs ÷ trips performed × 100|Registos completos ÷ viagens efectuadas × 100|完整行程紀錄 ÷ 實際行程 × 100','weekly'],
 ['Pre-trip checks|Verificações antes da viagem|行前檢查完成率','Documented checks ÷ required checks × 100|Verificações documentadas ÷ obrigatórias × 100|已記錄檢查 ÷ 必要檢查 × 100','weekly'],
 ['Fuel recording|Registo de combustível|燃料紀錄完整率','Complete fuel records ÷ refuelling events × 100|Registos completos ÷ abastecimentos × 100|完整燃料紀錄 ÷ 加油次數 × 100','weekly']]),
warehouse_assistant:profile('Warehouse Assistant|Auxiliar de Armazém|倉庫助理',administration,'operations_support_lead',[
 'Record stock receipts, issues, counts and damage for authorised review; store materials safely and keep locations organised.|Registar entradas, saídas, contagens e danos para revisão autorizada; armazenar materiais com segurança e organização.|記錄入庫、出庫、盤點與損壞以供授權審查；安全有序地存放資材。',
 'Report stock discrepancies; do not change system balances without independent approval.|Comunicar divergências; não alterar saldos sem aprovação independente.|提報庫存差異；未經獨立核准不得更改系統餘額。'],[
 ['Stock movement completeness|Completude dos movimentos|庫存異動完整率','Complete movements submitted ÷ movements performed × 100|Movimentos completos ÷ efectuados × 100|完整異動提交 ÷ 實際異動 × 100','weekly'],
 ['Count completion|Conclusão de contagens|盤點完成率','Counts completed ÷ counts scheduled × 100|Contagens concluídas ÷ previstas × 100|已完成盤點 ÷ 排定盤點 × 100','weekly'],
 ['Damage reporting|Comunicação de danos|損壞回報率','Recorded damage incidents ÷ identified damage incidents × 100|Danos registados ÷ identificados × 100|已記錄損壞事件 ÷ 已發現事件 × 100','monthly']]),
cook:profile('Cook|Cozinheiro/a|廚師',administration,'admin_manager',[
 'Prepare meals according to authorised schedules, record meals served, food stock usage and restock requests.|Preparar refeições conforme horários autorizados, registar refeições, consumo e pedidos de reposição.|依核准時程備餐，記錄供餐、食材使用及補貨請求。',
 'Maintain kitchen cleanliness and report facility issues to Facilities; follow approved food handling procedures.|Manter a cozinha limpa, comunicar problemas a Instalações e seguir procedimentos autorizados de manuseamento.|維持廚房整潔並向設施回報問題；遵循核准食品處理程序。'],[
 ['Meal service completion|Cumprimento do serviço de refeições|供餐完成率','Meals served as scheduled ÷ planned meal services × 100|Serviços realizados ÷ previstos × 100|依時完成供餐 ÷ 計畫供餐 × 100','weekly'],
 ['Food stock recording|Registo de stock alimentar|食材庫存紀錄完整率','Complete stock logs ÷ required logs × 100|Registos completos ÷ obrigatórios × 100|完整庫存紀錄 ÷ 必要紀錄 × 100','weekly'],
 ['Kitchen checklist completion|Listas de higiene da cozinha|廚房檢查表完成率','Completed required hygiene checks ÷ scheduled checks × 100|Verificações concluídas ÷ previstas × 100|已完成衛生檢查 ÷ 排定檢查 × 100','weekly']]),
cleaning_assistant:profile('Cleaning Assistant|Auxiliar de Limpeza|清潔助理',administration,'facilities_supervisor',[
 'Clean assigned facilities, complete hygiene checklists, segregate waste and report facility anomalies or basic maintenance needs.|Limpar instalações atribuídas, preencher listas de higiene, separar resíduos e comunicar anomalias ou manutenção básica.|清潔所屬設施、填寫衛生檢查表、分類廢棄物並回報異常或基本維修需求。',
 'Perform only assigned safe tasks; report work requiring specialist repair to the Facilities Supervisor.|Executar apenas tarefas seguras atribuídas; comunicar reparações especializadas ao Supervisor de Instalações.|僅執行指定安全任務；專業維修須向設施主管提報。'],[
 ['Cleaning completion|Conclusão da limpeza|清潔完成率','Completed cleaning tasks ÷ tasks scheduled × 100|Tarefas de limpeza concluídas ÷ previstas × 100|已完成清潔任務 ÷ 排定任務 × 100','daily'],
 ['Checklist compliance|Cumprimento das listas|檢查表符合率','Checks passing hygiene requirements ÷ checks completed × 100|Verificações conformes ÷ realizadas × 100|符合衛生要求檢查 ÷ 完成檢查 × 100','weekly'],
 ['Anomaly reporting|Comunicação de anomalias|異常回報時效','Anomalies reported in agreed time ÷ identified anomalies × 100|Anomalias comunicadas no prazo ÷ identificadas × 100|約定期限回報異常 ÷ 已發現異常 × 100','weekly']]),
maintenance_technician:profile('Maintenance Technician|Técnico de Manutenção|維修技術員',administration,'facilities_supervisor',[
 'Carry out assigned preventive maintenance, inspections and authorised routine repairs of buildings, water, sanitation, energy infrastructure and equipment.|Executar manutenção preventiva, inspecções e reparações de rotina autorizadas de edifícios, água, saneamento, infra-estruturas de energia e equipamentos.|執行指派的預防維護、檢查及授權的建築、供水、衛生、能源設施與設備例行維修。',
 'Record maintenance work orders, faults, labour, materials used and completion evidence; escalate unresolved defects to the Facilities Supervisor.|Registar ordens de manutenção, avarias, mão-de-obra, materiais utilizados e evidências de conclusão; encaminhar avarias não resolvidas ao Supervisor de Instalações.|記錄維修工單、故障、工時、使用資材及完工佐證；未解決故障提報設施主管。',
 'Work within training and authorisation; request materials through approved channels and refer specialist or hazardous repairs to qualified personnel.|Trabalhar dentro da formação e autorização; solicitar materiais por canais aprovados e encaminhar reparações especializadas ou perigosas a pessoal qualificado.|依訓練與授權執行工作，透過核准管道申請資材；專業或危險維修交由合格人員處理。'],[
 ['Preventive maintenance completion|Conclusão da manutenção preventiva|預防維護完成率','Preventive maintenance tasks completed on time ÷ tasks due × 100|Tarefas preventivas concluídas no prazo ÷ tarefas previstas × 100|準時完成預防維護任務 ÷ 到期任務 × 100','monthly'],
 ['Work order completion|Conclusão de ordens de trabalho|工單完成率','Work orders completed on time ÷ work orders due × 100|Ordens concluídas no prazo ÷ ordens previstas × 100|準時完成工單 ÷ 到期工單 × 100','weekly'],
 ['Repair response time|Tempo de resposta a avarias|維修回應時間','Median time from assigned service request to documented initial response|Tempo mediano desde a atribuição do pedido até à resposta inicial registada|指派維修請求至有紀錄初次回應時間中位數','weekly'],
 ['Maintenance record completeness|Completude dos registos de manutenção|維修紀錄完整率','Complete maintenance records ÷ completed work orders × 100|Registos de manutenção completos ÷ ordens concluídas × 100|完整維修紀錄 ÷ 已完成工單 × 100','monthly'],
 ['Repeat repair rate|Taxa de reparações repetidas|重複維修率','Repeat repairs for the same fault within an agreed period ÷ completed repairs × 100|Reparações repetidas da mesma avaria no período acordado ÷ reparações concluídas × 100|約定期間內同一故障重複維修 ÷ 已完成維修 × 100','monthly']],true),
module_owner:profile('Farm Module Owner|Responsável do Módulo Agrícola|農場模組擁有者',systems,null,[
 'Govern TCMS3 configuration, integration, access policy and continuity through a verified protected identity.|Governar configuração, integração, acessos e continuidade do TCMS3 através de identidade protegida verificada.|透過已驗證的受保護身分管理 TCMS3 設定、整合、存取政策及持續運作。',
 'Maintain separation of duties, authorise role definitions and oversee remediation; no self-approval of operational transactions.|Manter segregação de funções, autorizar definições de funções e acompanhar correcções; sem auto-aprovação de operações.|維持職責分離、授權角色定義及監督改善；不得自行核准營運交易。'],[
 ['Integration milestone completion|Marcos de integração|整合里程碑完成率','Verified milestones completed ÷ milestones due × 100|Marcos verificados concluídos ÷ previstos × 100|已核實完成里程碑 ÷ 到期里程碑 × 100','monthly'],
 ['Access review completion|Revisões de acesso|權限審查完成率','Access reviews completed ÷ reviews scheduled × 100|Revisões concluídas ÷ previstas × 100|完成權限審查 ÷ 排定審查 × 100','quarterly'],
 ['Remediation follow-up|Seguimento de correcções|改善追蹤率','Remediation actions closed ÷ actions due × 100|Correcções encerradas ÷ previstas × 100|已結案改善事項 ÷ 到期事項 × 100','monthly']]),
administrator:profile('System Administrator|Administrador do Sistema|系統管理員',systems,'module_owner',[
 'Administer authorised user and permission settings, system configuration and support; verify identity through the approved Portal.|Administrar utilizadores, permissões, configuração e suporte autorizados; verificar identidade pelo Portal aprovado.|管理授權使用者及權限設定、系統配置與支援；透過核准入口驗證身分。',
 'Monitor system activity and escalate security issues. Separate independent audit from administration; do not grant own privileges.|Monitorar actividade e encaminhar questões de segurança. Separar auditoria independente da administração; não atribuir privilégios próprios.|監測系統活動並提報資安問題；獨立稽核與管理分離，不得自行授權。'],[
 ['Access request handling|Tratamento de acessos|存取請求處理時效','Eligible requests handled within agreed time ÷ requests due × 100|Pedidos elegíveis tratados no prazo ÷ previstos × 100|時限內處理合格請求 ÷ 到期請求 × 100','monthly'],
 ['Permission review|Revisão de permissões|權限審查完成率','Scheduled permission checks completed ÷ checks due × 100|Verificações concluídas ÷ previstas × 100|完成權限檢查 ÷ 到期檢查 × 100','quarterly'],
 ['Support resolution|Resolução de suporte|支援結案率','Support issues resolved within agreed time ÷ issues due × 100|Pedidos de suporte resolvidos no prazo ÷ previstos × 100|時限內解決支援問題 ÷ 到期問題 × 100','monthly']]),
system_auditor:profile('System Auditor|Auditor do Sistema|系統稽核員',systems,'module_owner',[
 'Independently inspect authorised audit trails, access changes and approval evidence; report control gaps without modifying source records.|Inspeccionar de forma independente trilhos de auditoria, alterações de acesso e evidências; comunicar lacunas sem alterar registos de origem.|獨立檢查授權稽核軌跡、權限異動與核准佐證；報告控制缺失而不更改原始紀錄。',
 'Escalate findings and track corrective actions. Do not administer accounts, grant access or approve transactions under audit.|Encaminhar constatações e acompanhar correcções; não administrar contas, atribuir acessos ou aprovar operações auditadas.|提報發現並追蹤改善；不得管理帳戶、授權或核准受稽核交易。'],[
 ['Audit plan completion|Cumprimento do plano de auditoria|稽核計畫完成率','Audit checks completed ÷ checks scheduled × 100|Verificações de auditoria concluídas ÷ previstas × 100|已完成稽核檢查 ÷ 排定檢查 × 100','quarterly'],
 ['Finding follow-up|Seguimento das constatações|稽核發現追蹤率','Findings followed up by deadline ÷ findings due × 100|Constatações acompanhadas no prazo ÷ previstas × 100|期限內追蹤發現 ÷ 到期發現 × 100','monthly'],
 ['Evidence completeness|Completude das evidências|稽核佐證完整率','Audited cases with complete evidence ÷ cases reviewed × 100|Casos auditados com evidência completa ÷ revistos × 100|具完整佐證稽核案件 ÷ 審查案件 × 100','monthly']],true)
};
global.TCMSRoleCatalog=Object.freeze(data);
})(window);
