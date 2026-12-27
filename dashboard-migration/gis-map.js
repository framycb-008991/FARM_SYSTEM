/* ==========================================================================
   MECUZI FARM MANAGEMENT SYSTEM — Interactive Plot Map (Leaflet + GeoJSON)
   Deliverables B & C of the GIS plot-mapping feature.

   ONE tile/GeoJSON base, TWO cleanly separated modes (deliverable C):
     FarmMap.initReadOnly(containerId)  — Executive view: color-coded plot
       polygons with click popups (crop metadata, area, status). There are
       NO edit controls in this mode — and the API independently rejects
       writes from executive roles, so this is presentation, not security.
     FarmMap.initEditor(containerId)    — Field dashboard (Technician /
       Production Manager): point-by-point clicks or GPS walk-and-track
       (navigator.geolocation.watchPosition), polygon editing, crop metadata
       form, and an offline queue (localStorage) that syncs on reconnect —
       same offline-first pattern as every other field entry.

   Requires: Leaflet 1.9.x (CDN in index.html), js/geo.js (FarmGeo), i18n t().
   ========================================================================== */

(function (global) {
  'use strict';

  const MECUZI_CENTER = [-19.34, 34.24]; // approximate Ponto C, never survey coordinates
  const MAP_ZOOM = 17;
  const MAP_MAX_ZOOM = 22;
  const msg = (en,pt,zh) => currentLocale==='pt-MZ'?pt:currentLocale==='zh-TW'?zh:en;
  const unavailable=()=>msg('Unable to load or confirm the record. Check your TCMS session and retry.','Não foi possível carregar ou confirmar o registo. Verifique a sessão TCMS e tente novamente.','無法載入或確認記錄。請檢查 TCMS 工作階段後重試。');
  const validId=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
  function validPlot(p){return p&&validId(p.id)&&validId(p.productionPointId)&&typeof p.name==='string'&&p.name.length<=200&&Number.isSafeInteger(p.version)&&p.version>0&&Number(p.areaHectares)>0&&['on-track','attention-needed','fallow','harvest','active'].includes(p.status)&&p.geometry?.type==='Polygon'&&p.geometry.coordinates?.length===1&&p.geometry.coordinates[0]?.length<=2001&&p.geometry.coordinates[0]?.length>=4&&p.geometry.coordinates[0].every(v=>v.length===2&&FarmGeo.isValidPosition(v))}
  function validBoundary(b){const g=b?.geometry,ring=g?.coordinates?.[0];return validId(b?.farmId)&&typeof b.name==='string'&&b.name.length<=200&&g?.type==='Polygon'&&g.coordinates.length===1&&Array.isArray(ring)&&ring.length>=4&&ring.length<=2001&&ring.every(v=>Array.isArray(v)&&v.length===2&&FarmGeo.isValidPosition(v))&&Number(b.declaredAreaHectares)>0}
  async function fetchPlots(){const data=await TCMSDashboard.gis('plots.read');if(!Array.isArray(data.plots)||!data.plots.every(validPlot))throw Error('invalid plot response');const boundaries=data.farmBoundaries??[];if(!Array.isArray(boundaries)||!boundaries.every(validBoundary))throw Error('invalid perimeter response');return {plots:data.plots,boundaries:TCMSDashboard.session?.training?[]:boundaries}}
  async function fetchPoints(){const data=await TCMSDashboard.gis('points.read');if(!Array.isArray(data)||!data.every(p=>validId(p.id)&&typeof p.name==='string'))throw Error('invalid point response');return data}
  const readQueue=()=>[];const flushQueue=async()=>({synced:0,remaining:0});
  // Color-coding: deterministic per crop type (executive map legend, §C).
  const CROP_PALETTE = ['#2B7B13', '#C77700', '#1F6FB2', '#7B2BBF', '#B23030', '#0D8A8A', '#8A6D1D'];
  function cropColor(cropType) {
    if (!cropType) return '#6B7280';
    cropType=String(cropType).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    for(const [re,color] of [[/cashew|caju|腰果/,'#72B737'],[/maize|corn|milho|玉米/,'#F5B82E'],[/moringa|辣木/,'#00A99A'],[/vegetable|hortic|蔬菜/,'#A478E5']])if(re.test(cropType))return color;
    let h = 0;
    for (let i = 0; i < cropType.length; i++) h = (h * 31 + cropType.charCodeAt(i)) >>> 0;
    return CROP_PALETTE[h % CROP_PALETTE.length];
  }

  function plotStyle(plot) {
    const color=cropColor(plot.crop?.cropType), v=plot.mapStyle;
    const valid=v&&/^#[0-9a-f]{6}$/i.test(v.strokeColor)&&/^#[0-9a-f]{6}$/i.test(v.fillColor)&&Number.isInteger(v.weight)&&v.weight>=1&&v.weight<=8&&Number.isFinite(v.fillOpacity)&&v.fillOpacity>=0&&v.fillOpacity<=.85&&['solid','dashed'].includes(v.dash);
    return {color:valid?v.strokeColor:color,weight:valid?v.weight:3,fillColor:valid?v.fillColor:color,fillOpacity:valid?v.fillOpacity:.42,dashArray:(valid?v.dash==='dashed':plot.status==='fallow')?'6 4':null};
  }
  function live(inst){return TCMSDashboard.session===inst.session&&Object.values(instances).includes(inst)}
  function mapButton(label,fn){const b=document.createElement('button');b.type='button';b.className='btn btn-secondary btn-sm';b.textContent=label;b.onclick=fn;return b}
  function showDevice(inst,pos,pan){if(!live(inst))return;const lat=pos.coords.latitude,lng=pos.coords.longitude,accuracy=pos.coords.accuracy;if(!Number.isFinite(lat)||!Number.isFinite(lng)||!Number.isFinite(accuracy))return;
    if(inst.device)inst.map.removeLayer(inst.device);
    inst.device=L.layerGroup([L.circle([lat,lng],{radius:Math.max(1,accuracy),color:'#2576DB',weight:1,fillOpacity:.10,interactive:false}),L.circleMarker([lat,lng],{radius:8,color:'#fff',weight:3,fillColor:'#2176ED',fillOpacity:1,className:'gis-device-location'}).bindTooltip(msg('Your location','A sua localização','您的位置')+' · ±'+Math.round(accuracy)+' m')]).addTo(inst.map);
    if(pan)inst.map.setView([lat,lng],Math.max(16,inst.map.getZoom()),{animate:false});
  }
  function installMapTools(inst,id){
    const el=document.getElementById(id),wrap=document.createElement('div');wrap.className='gis-tools';
    const row=document.createElement('div');row.className='gis-tool-row';const status=document.createElement('small');status.className='gis-status';status.setAttribute('role','status');
    const allowed=!inst.session.training&&!inst.session.previewOnly;
    const sat=mapButton(msg('Show satellite','Mostrar satélite','顯示衛星'),()=>{if(inst.imagery){hideImagery(id);sat.textContent=msg('Show satellite','Mostrar satélite','顯示衛星');status.textContent=msg('Coordinate grid','Grelha de coordenadas','座標網格')}else loadSatellite(id)});
    sat.disabled=!allowed;inst.satButton=sat;inst.satStatus=status;
    const fit=mapButton(msg('Fit farm','Enquadrar machamba','顯示全農場'),()=>{if(inst.perimeterBounds?.isValid())inst.map.fitBounds(inst.perimeterBounds,{padding:[18,18],maxZoom:17});else if(inst.plotBounds?.isValid())inst.map.fitBounds(inst.plotBounds,{padding:[18,18],maxZoom:19});else inst.map.setView(MECUZI_CENTER,15)});
    const gps=mapButton(msg('◎ My location','◎ Minha localização','◎ 目前位置'),()=>{if(inst.device){inst.map.removeLayer(inst.device);inst.device=null;return}if(!navigator.geolocation)return showToast(t('map.gps_unavailable'),'warning');gps.disabled=true;navigator.geolocation.getCurrentPosition(pos=>{gps.disabled=false;showDevice(inst,pos,true)},()=>{gps.disabled=false;if(live(inst))showToast(msg('Location unavailable. Allow browser location permission and retry.','Localização indisponível. Autorize a localização no navegador.','無法取得位置，請允許瀏覽器定位後重試。'),'warning')},{enableHighAccuracy:true,timeout:12000,maximumAge:5000})});
    gps.disabled=!allowed;row.append(sat,fit,gps);wrap.append(row,status);el.before(wrap);inst.tools=wrap;
    status.textContent=allowed?msg('Satellite available · historical 2016 imagery','Satélite disponível · imagem histórica de 2016','可使用衛星底圖・2016 年歷史影像'):msg('Private coordinate grid','Grelha de coordenadas privada','私密座標網格');
    if(allowed){L.circleMarker(MECUZI_CENTER,{radius:5,color:'#fff',weight:2,fillColor:'#FF6500',fillOpacity:1}).bindTooltip(msg('Ponto C · approximate weather reference','Ponto C · referência meteorológica aproximada','C 區・約略氣象參考位置')).addTo(inst.map)}
    L.control.scale({imperial:false,position:'bottomleft'}).addTo(inst.map);
  }
  async function loadSatellite(id){
    const inst=instances[id];if(!inst||!live(inst)||inst.session.training||inst.session.previewOnly||inst.loadingImagery)return false;
    inst.loadingImagery=true;inst.satButton.disabled=true;const save=inst.editor?.saveButton,prior=save?.disabled;if(save)save.disabled=true;inst.satStatus.textContent=msg('Loading satellite…','A carregar satélite…','載入衛星影像…');
    try{
      // Prefer the checked-in-release regional image. No owner bridge or external
      // map requests, and no precise plot coordinates leave the dashboard.
      const env=global.TCMSPublicEnvironment;
      if(env?.canUse(inst.session)&&await displayImage(inst,env.satellitePath,env.bounds,'local'))return true;
      if(!live(inst))return false;
      const r=inst.imageData||await TCMSDashboard.workspaceRequest('environment.imagery',{});
      if(!live(inst))return false;if(!await showImagery(id,r))throw Error('imagery invalid');inst.imageData=r;return true;
    }
    catch{if(live(inst)){inst.satStatus.textContent=msg('Satellite unavailable · retry Show satellite','Satélite indisponível · tente novamente','衛星影像無法載入・請重試');inst.satButton.textContent=msg('Show satellite','Mostrar satélite','顯示衛星')}return false}
    finally{inst.loadingImagery=false;if(live(inst)){inst.satButton.disabled=false;if(save)save.disabled=prior}}
  }

  // Reject crossing or overlapping non-adjacent edges before saving.
  function simpleRing(ring){const n=ring.length-1,turn=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]),between=(a,b,c)=>c[0]>=Math.min(a[0],b[0])&&c[0]<=Math.max(a[0],b[0])&&c[1]>=Math.min(a[1],b[1])&&c[1]<=Math.max(a[1],b[1]);
    if(new Set(ring.slice(0,n).map(p=>p.join(','))).size!==n)return false;
    for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){if(i===0&&j===n-1)continue;const a=ring[i],b=ring[i+1],c=ring[j],d=ring[j+1],u=turn(a,b,c),v=turn(a,b,d),x=turn(c,d,a),y=turn(c,d,b);if((u*v<0&&x*y<0)||(u===0&&between(a,b,c))||(v===0&&between(a,b,d))||(x===0&&between(c,d,a))||(y===0&&between(c,d,b)))return false}return true}
  /* --- Shared rendering ----------------------------------------------------- */
  function popupHtml(plot) {
    const c=plot.crop||{}, el=document.createElement('div');
    for(const v of [plot.name,t('map.popup_crop')+': '+(c.cropType?t(c.cropType):'—')+(c.variety?' ('+c.variety+')':''),t('map.popup_stage')+': '+(c.stage?t(c.stage):'—'),t('map.popup_area')+': '+Number(plot.areaHectares).toFixed(2)+' ha',t('map.popup_status')+': '+(plot.status==='active'?msg('Active / mapped','Activo / mapeado','已啟用／繪製'):t('map.status_'+String(plot.status).replace('-','_')))]){
      const line=document.createElement('div');line.textContent=v;el.append(line)
    }return el;
  }
  const instances = {}; // containerId -> { map, layerGroup, editor? }

  // Leaflet loads async from the CDN — wait for it, and degrade gracefully
  // if the device is offline (the rest of the app keeps working, §11-style).
  function whenLeafletReady(containerId, cb, attempts = 25) {
    if (typeof L !== 'undefined') return cb();
    if (attempts <= 0) {
      const el = document.getElementById(containerId);
      if (el) el.innerHTML = `<div style="padding: 1rem; font-size: 12px; color: var(--color-text-muted);">${t('map.lib_unavailable')}</div>`;
      return;
    }
    return new Promise(resolve=>setTimeout(()=>resolve(whenLeafletReady(containerId,cb,attempts-1)),300));
  }

  function refreshMapSize(inst){setTimeout(()=>{if(Object.values(instances).includes(inst))inst.map.invalidateSize({animate:false, pan:false})},50)}

  function initBase(containerId) {
    if (instances[containerId]) return instances[containerId];
    const map = L.map(containerId, {
      center: MECUZI_CENTER,
      zoom: MAP_ZOOM,
      minZoom: 3,
      maxZoom: MAP_MAX_ZOOM,
      zoomControl: true,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
      zoomSnap: 1,
      zoomDelta: 1
    });
    document.getElementById(containerId).classList.add('gis-grid');
    const layerGroup = L.layerGroup().addTo(map);
    instances[containerId] = { map, layerGroup, session: TCMSDashboard.session };
    installMapTools(instances[containerId],containerId);
    return instances[containerId];
  }

  async function renderPlots(inst, onPlotClick) {
    const session=TCMSDashboard.session;inst.satButton.disabled=true;let data;try{data=await fetchPlots()}finally{if(live(inst)&&!inst.session.training&&!inst.session.previewOnly)inst.satButton.disabled=false}const {plots,boundaries}=data;
    if(session!==TCMSDashboard.session||!Object.values(instances).includes(inst))return [];
    inst.layerGroup.clearLayers();
    const perimeter=L.geoJSON(boundaries.map(b=>({type:'Feature',geometry:b.geometry,properties:b})),{style:{color:'#ff6d19',weight:3,fillColor:'#ffb15d',fillOpacity:.045,dashArray:'8 5',className:'farm-perimeter'},onEachFeature:(f,layer)=>{const panel=document.createElement('div'),title=document.createElement('strong'),detail=document.createElement('div');title.textContent=f.properties.name+' · '+msg('Farm perimeter','Perímetro da machamba','農場邊界');detail.textContent=Number(f.properties.declaredAreaHectares).toLocaleString()+' ha · '+msg('declared area (source file)','área declarada (ficheiro de origem)','申報面積（來源檔案）');panel.append(title,detail);layer.bindPopup(panel);const label=document.createElement('span');label.textContent=title.textContent+' · '+Number(f.properties.declaredAreaHectares)+' ha';layer.bindTooltip(label,{sticky:true})}}).addTo(inst.layerGroup);
    inst.perimeterBounds=perimeter.getBounds();
    const gj = L.geoJSON(plots.map(p => ({ type: 'Feature', geometry: p.geometry, properties: p })), {
      style: f => plotStyle(f.properties),
      onEachFeature: (f, layer) => {
        if(!inst.editor)layer.bindPopup(popupHtml(f.properties));
        if(!inst.editor){const label=document.createElement('span');label.textContent=f.properties.name;layer.bindTooltip(label,{permanent:true,direction:'center',className:'v2-plot-label'});}
        if (onPlotClick) layer.on('click', () => onPlotClick(f.properties,layer));
      }
    }).addTo(inst.layerGroup);
    // Keep every map focused on the configured farm location. Fitting to
    // stored plot bounds could move the viewport away from the requested
    // coordinates when existing plots are elsewhere in the dataset.
    inst.plotBounds=gj.getBounds();
    inst.legend?.remove();if(plots.length&&inst.tools){const legend=document.createElement('div');legend.className='gis-legend';const seen=new Set();for(const p of plots){const col=plotStyle(p).fillColor,label=p.crop?.cropType||msg('No crop','Sem cultura','無作物'),key=label+'|'+col;if(seen.has(key))continue;seen.add(key);const entry=document.createElement('span'),swatch=document.createElement('i');swatch.style.backgroundColor=col;entry.append(swatch,document.createTextNode(label));legend.append(entry)}inst.tools.append(legend);inst.legend=legend}

    if(inst.perimeterBounds.isValid())inst.map.fitBounds(inst.perimeterBounds,{maxZoom:17,padding:[15,15],animate:false});else if(plots.length&&gj.getBounds().isValid())inst.map.fitBounds(gj.getBounds(),{maxZoom:19,padding:[15,15],animate:false});
    return plots;
  }

  function focusReadOnly(containerId,plotId){
    const inst=instances[containerId];if(!inst||inst.editor)return;
    inst.focusId=plotId;
    inst.layerGroup.eachLayer(group=>{if(typeof group.eachLayer!=='function')return;group.eachLayer(layer=>{if(layer.feature?.properties?.id===plotId&&layer.getBounds){if(layer.getBounds().isValid()){inst.map.fitBounds(layer.getBounds(),{maxZoom:18,padding:[24,24],animate:false});layer.openPopup()}}})});
  }
  function fitReadOnly(containerId){const inst=instances[containerId];if(!inst||inst.editor)return;inst.map.closePopup();if(inst.perimeterBounds?.isValid()){inst.map.fitBounds(inst.perimeterBounds,{maxZoom:17,padding:[18,18],animate:false});return}inst.layerGroup.eachLayer(group=>{if(group.getBounds&&group.getBounds().isValid())inst.map.fitBounds(group.getBounds(),{maxZoom:19,padding:[18,18],animate:false})})}
  function destroyReadOnly(containerId){
    const inst=instances[containerId];if(!inst||inst.editor)return;delete instances[containerId];inst.map.stop();inst.map.remove();inst.tools?.remove();
  }
  function initReadOnly(containerId,onPlotClick,focusId){
    const session=TCMSDashboard.session;
    if(!session)return;
    return whenLeafletReady(containerId,async()=>{if(session!==TCMSDashboard.session||!document.getElementById(containerId))return;const inst=initBase(containerId);refreshMapSize(inst);try{await renderPlots(inst,onPlotClick);if(focusId&&instances[containerId]===inst)focusReadOnly(containerId,focusId)}catch{if(instances[containerId]===inst)showToast(unavailable(),'warning')}return inst});
  }
  /* --- Mode 2: Editor (deliverable B) --------------------------------------- */
  function editorToolbarHtml() {
    return `
      <div class="map-toolbar">
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="points">${t('map.btn_add_points')}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="gps">${t('map.btn_gps_track')}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="select">${msg('Select / edit','Seleccionar / editar','選取／編輯')}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="undo">${t('map.btn_undo')}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="redo">${msg('Redo','Refazer','重做')}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="clear">${msg('New / clear','Novo / limpar','新增／清除')}</button>
        <span class="badge badge-neutral" data-map-points>0 ${t('map.points')}</span>
        <span class="badge badge-warning" data-map-queue style="display:none"></span>
        <span data-map-area class="gis-area"></span>
        <button type="button" class="btn btn-primary btn-sm" data-map-action="sync">${t('map.btn_sync')}</button>
      </div>`;
  }

  function editorFormHtml() {
    const stageOptions = ['stages.vegetative', 'stages.flowering_maturing', 'stages.fruit_ripening', 'stages.staggered_harvest', 'stages.pruning_health', 'stages.harrowing_contouring']
      .map(k => `<option value="${k}">${t(k)}</option>`).join('');
    const statusOptions = ['active', 'on-track', 'attention-needed', 'fallow', 'harvest']
      .map(s => `<option value="${s}">${s==='active'?msg('Active / mapped','Activo / mapeado','已啟用／繪製'):t('map.status_' + s.replace('-', '_'))}</option>`).join('');
    return `
      <div class="gis-edit-panel">
        <div class="gis-tool-row"><strong>${msg('Vertex editing','Editar vértices','編輯頂點')}</strong><span data-map-selection>${msg('Select a vertex on the map','Seleccione um vértice no mapa','選取地圖上的頂點')}</span>
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="insert">${msg('Insert vertex','Inserir vértice','插入頂點')}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="remove">${msg('Delete vertex','Eliminar vértice','刪除頂點')}</button></div>
        <div class="gis-tool-row"><label>${msg('Latitude','Latitude','緯度')} <input type="number" step="any" min="-90" max="90" data-map-field="lat" aria-label="Latitude"></label><label>${msg('Longitude','Longitude','經度')} <input type="number" step="any" min="-180" max="180" data-map-field="lng" aria-label="Longitude"></label><button type="button" class="btn btn-secondary btn-sm" data-map-action="move">${msg('Apply position','Aplicar posição','套用座標')}</button></div>
        <div class="gis-tool-row gis-styles"><strong>${msg('Polygon style','Estilo do polígono','多邊形樣式')}</strong><label><input type="checkbox" data-map-field="auto" checked> ${msg('Crop colours','Cores da cultura','作物配色')}</label>
        <label>${msg('Outline','Contorno','邊線')} <input type="color" data-map-field="strokeColor" value="#72b737"></label><label>${msg('Fill','Preenchimento','填色')} <input type="color" data-map-field="fillColor" value="#72b737"></label><label>${msg('Width','Espessura','線寬')} <input type="number" min="1" max="8" step="1" data-map-field="weight" value="3"></label>
        <label>${msg('Opacity','Opacidade','透明度')} <input type="range" min="0" max="85" step="5" data-map-field="opacity" value="40"></label><label>${msg('Line','Linha','線型')} <select data-map-field="dash"><option value="solid">${msg('Solid','Contínua','實線')}</option><option value="dashed">${msg('Dashed','Tracejada','虛線')}</option></select></label></div>
      </div>
      <div class="map-meta-form"><select class="form-control" data-map-field="point" aria-label="Production point"></select>
        <input type="text" class="form-control" data-map-field="name" placeholder="${t('map.f_name')}" required>
        <input type="text" class="form-control" data-map-field="cropType" maxlength="150" placeholder="${msg('Crop name (optional)','Cultura (opcional)','作物名稱（選填）')}" aria-label="${msg('Crop name','Cultura','作物名稱')}">
        <input type="text" class="form-control" data-map-field="variety" placeholder="${t('map.f_variety')}">
        <input type="date" class="form-control" data-map-field="plantingDate" title="${t('map.f_planting_date')}">
        <select class="form-control" data-map-field="stage"><option value="">${msg('Stage not recorded','Fase não registada','未登記階段')}</option>${stageOptions}</select>
        <select class="form-control" data-map-field="status">${statusOptions}</select>
        <button type="button" class="btn btn-primary btn-sm" data-map-action="save">${t('map.btn_save_plot')}</button>
      </div>`;
  }

  async function initEditor(containerId) {
    const s=TCMSDashboard.session;if(!s)return;if(s.training||s.previewOnly||s.ownerKind&&!s.ownerOperationalWrites){initReadOnly(containerId);return null}
    whenLeafletReady(containerId, () => initEditorInner(containerId));
    return instances[containerId] || null;
  }

  async function initEditorInner(containerId) {
    if(!TCMSDashboard.session)return;
    const inst = initBase(containerId);
    if (inst.editor) { refreshMapSize(inst); return inst; }

    const container = document.getElementById(containerId).parentElement;
    container.insertAdjacentHTML('afterbegin', editorToolbarHtml());
    container.insertAdjacentHTML('beforeend', editorFormHtml());

    const ed = {
      drawing: null, // null | 'points' | 'gps'
      latlngs: [],
      watchId: null,
      polyline: L.polygon([], { color: '#FFD166', weight: 3, interactive:false }).addTo(inst.map), vertices:L.layerGroup().addTo(inst.map), selected:-1, undo:[], redo:[],
      editingPlotId: null, version:null, retry:null, busy:false, pointIds:[]
    };
    inst.editor = ed;

    const pointsBadge = container.querySelector('[data-map-points]');
    const queueBadge = container.querySelector('[data-map-queue]');
    const field = (k) => container.querySelector(`[data-map-field="${k}"]`);

    const action=k=>container.querySelector('[data-map-action="'+k+'"]');const save=action('save');ed.saveButton=save;save.disabled=true;
    const boundSession=TCMSDashboard.session;action('points').disabled=true;action('gps').disabled=true;
    try{const points=await fetchPoints();if(TCMSDashboard.session!==boundSession)return;for(const p of points){const o=document.createElement('option');o.value=p.id;o.textContent=p.name;field('point').append(o);ed.pointIds.push(p.id)}save.disabled=true;if(!points.length)showToast(msg('No assigned production points.','Sem pontos de produção atribuídos.','沒有已指派的生產區。'),'warning')}catch{showToast(unavailable(),'warning')}
    function history(){ed.undo.push(ed.latlngs.map(p=>p.slice()));if(ed.undo.length>50)ed.undo.shift();ed.redo=[]}
    function styleValue(){if(field('auto').checked)return null;return {strokeColor:field('strokeColor').value,fillColor:field('fillColor').value,weight:Math.min(8,Math.max(1,Math.round(Number(field('weight').value)||3))),fillOpacity:Number(field('opacity').value)/100,dash:field('dash').value}}
    function paint(){const style=plotStyle({crop:{cropType:field('cropType').value},status:field('status').value,mapStyle:styleValue()});ed.polyline.setStyle({...style,fill:ed.latlngs.length>=3});ed.polyline.setLatLngs(ed.latlngs);ed.polyline.bringToFront();if(field('auto').checked){field('strokeColor').value=style.color;field('fillColor').value=style.fillColor;field('weight').value=style.weight;field('opacity').value=Math.round(style.fillOpacity*100);field('dash').value=style.dashArray?'dashed':'solid'}for(const k of ['strokeColor','fillColor','weight','opacity','dash'])field(k).disabled=field('auto').checked}
    function selectVertex(i){ed.selected=i;refreshCapture()}
    function refreshCapture() {
      paint();ed.vertices.clearLayers();
      ed.latlngs.forEach((p,i)=>{const marker=L.marker(p,{draggable:true,bubblingMouseEvents:false,icon:L.divIcon({className:'gis-vertex'+(i===ed.selected?' selected':''),html:String(i+1),iconSize:[23,23],iconAnchor:[11,11]}),zIndexOffset:i===ed.selected?1000:500}).addTo(ed.vertices);
        marker.on('click',()=>{if(!ed.busy)selectVertex(i)});
        marker.on('dragstart',()=>{if(ed.busy){marker.dragging.disable();return}history();ed.selected=i});
        marker.on('drag',()=>{if(ed.busy)return;const q=marker.getLatLng();ed.latlngs[i]=[q.lat,q.lng];ed.polyline.setLatLngs(ed.latlngs);field('lat').value=q.lat.toFixed(7);field('lng').value=q.lng.toFixed(7)});
        marker.on('dragend',()=>refreshCapture());
      });
      if(ed.selected>=ed.latlngs.length)ed.selected=-1;
      const selected=ed.latlngs[ed.selected];field('lat').value=selected?selected[0].toFixed(7):'';field('lng').value=selected?selected[1].toFixed(7):'';
      field('lat').disabled=field('lng').disabled=!selected;action('insert').disabled=!selected||ed.latlngs.length<2||ed.latlngs.length>=1999;action('remove').disabled=!selected;action('move').disabled=!selected;action('undo').disabled=!ed.undo.length;action('redo').disabled=!ed.redo.length;
      container.querySelector('[data-map-selection]').textContent=selected?msg('Vertex ','Vértice ','頂點 ')+(ed.selected+1):msg('Select or drag a vertex','Seleccione ou arraste um vértice','選取或拖曳頂點');
      pointsBadge.textContent = ed.latlngs.length+' '+t('map.points');
      const built=FarmGeo.polygonFromCapturedLatLngs(ed.latlngs);container.querySelector('[data-map-area]').textContent=built.ok?msg('Area: ','Área: ','面積：')+FarmGeo.areaHectares(built.geometry).toFixed(2)+' ha':'';
    }
    for(const key of ['cropType','status','auto','strokeColor','fillColor','weight','opacity','dash'])field(key).addEventListener('input',paint);
    action('move').onclick=()=>{if(ed.busy||ed.selected<0||!field('lat').value||!field('lng').value)return;const pt=[Number(field('lat').value),Number(field('lng').value)];if(!FarmGeo.isValidPosition([pt[1],pt[0]]))return showToast(msg('Invalid coordinates','Coordenadas inválidas','無效座標'),'warning');history();ed.latlngs[ed.selected]=pt;refreshCapture()};
    action('insert').onclick=()=>{if(ed.busy||ed.selected<0||ed.latlngs.length<2||ed.latlngs.length>=1999)return;history();const a=ed.latlngs[ed.selected],b=ed.latlngs[(ed.selected+1)%ed.latlngs.length];ed.latlngs.splice(++ed.selected,0,[(a[0]+b[0])/2,(a[1]+b[1])/2]);refreshCapture()};
    action('remove').onclick=()=>{if(ed.busy||ed.selected<0)return;history();ed.latlngs.splice(ed.selected,1);ed.selected=Math.min(ed.selected,ed.latlngs.length-1);refreshCapture()};
    action('redo').onclick=()=>{if(ed.busy||!ed.redo.length)return;ed.undo.push(ed.latlngs.map(p=>p.slice()));ed.latlngs=ed.redo.pop();ed.selected=-1;refreshCapture()};
    function refreshQueueBadge() {
      const n = readQueue().length;
      queueBadge.style.display = n ? '' : 'none';
      queueBadge.textContent = `${n} ${t('map.queued')}`;
    }
    function stopGps() {
      if (ed.watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(ed.watchId);
      ed.watchId = null;
    }
    ed.stopGps=stopGps;action('select').onclick=()=>{stopGps();ed.drawing=null;action('points').classList.remove('active');action('gps').classList.remove('active');showToast(msg('Click a saved crop polygon or drag a numbered vertex.','Clique num talhão guardado ou arraste um vértice numerado.','點選已儲存的作物地塊或拖曳編號頂點。'),'navy')};

    // Point-by-point capture: click/tap vertices directly on the satellite map
    inst.map.on('click', (e) => {
      if (ed.drawing !== 'points'||ed.latlngs.length>=1999||ed.busy) return;
      history();ed.latlngs.push([e.latlng.lat, e.latlng.lng]);ed.selected=ed.latlngs.length-1;
      refreshCapture();
    });

    container.querySelector('[data-map-action="points"]').addEventListener('click', (e) => {
      stopGps();
      ed.drawing = ed.drawing === 'points' ? null : 'points';action('gps').classList.remove('active');
      e.target.classList.toggle('active', ed.drawing === 'points');
    });

    // Walk-and-track: continuous GPS capture (HTML5 Geolocation watchPosition)
    container.querySelector('[data-map-action="gps"]').addEventListener('click', (e) => {
      if (ed.watchId != null) { stopGps(); ed.drawing = null; e.target.classList.remove('active'); return; }
      if (!navigator.geolocation) { showToast(t('map.gps_unavailable'), 'error'); return; }
      ed.drawing = 'gps';action('points').classList.remove('active');
      e.target.classList.add('active');
      ed.watchId = navigator.geolocation.watchPosition((pos) => {
        if (pos.coords.accuracy > 30||ed.latlngs.length>=1999||ed.busy||TCMSDashboard.session!==boundSession) return; // drop noisy fixes
        const pt = [pos.coords.latitude, pos.coords.longitude];
        const last = ed.latlngs[ed.latlngs.length - 1];
        if (last && Math.abs(last[0] - pt[0]) < 0.00003 && Math.abs(last[1] - pt[1]) < 0.00003) return; // ~3m
        showDevice(inst,pos,false);history();ed.latlngs.push(pt);ed.selected=ed.latlngs.length-1;
        refreshCapture();
      }, () => showToast(t('map.gps_unavailable'), 'error'),
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 });
    });

    container.querySelector('[data-map-action="undo"]').addEventListener('click', () => {
      if(ed.busy||!ed.undo.length)return;ed.redo.push(ed.latlngs.map(p=>p.slice()));ed.latlngs=ed.undo.pop();ed.selected=-1;
      refreshCapture();
    });
    container.querySelector('[data-map-action="clear"]').addEventListener('click', () => {
      stopGps();
      ed.drawing = null;action('points').classList.remove('active');action('gps').classList.remove('active');
      if(ed.busy)return;if(ed.originalLayer){ed.originalLayer.setStyle({...plotStyle(ed.originalLayer.feature.properties),opacity:1});ed.originalLayer=null}ed.latlngs = [];ed.selected=-1;ed.undo=[];ed.redo=[];field('auto').checked=true;for(const k of ['name','cropType','variety','plantingDate','stage'])field(k).value='';
      ed.editingPlotId = null;ed.version=null;ed.retry=null;field('point').disabled=false;
      refreshCapture();
    });

    container.querySelector('[data-map-action="sync"]').addEventListener('click', async () => {
      try{await renderPlots(inst,loadForEdit)}catch{showToast(unavailable(),'warning')}
    });

    // Load an existing plot into the editor for boundary/metadata edits
    async function loadForEdit(plot,layer) {
      if(ed.busy||ed.drawing||!ed.pointIds.includes(plot.productionPointId)||ed.editingPlotId===plot.id)return;
      if(ed.latlngs.length){showToast(msg('Save or clear the current edit before selecting another plot.','Guarde ou limpe a edição antes de seleccionar outro talhão.','請先儲存或清除目前編輯，再選擇其他地塊。'),'warning');return}if(layer){ed.originalLayer=layer;layer.setStyle({opacity:.15,fillOpacity:0})}
      stopGps();ed.editingPlotId = plot.id;ed.version=plot.version;ed.retry=null;field('point').value=plot.productionPointId;field('point').disabled=true;
      ed.latlngs = plot.geometry.coordinates[0].slice(0, -1).map(p => [p[1], p[0]]);
      ed.selected=-1;ed.undo=[];ed.redo=[];
      field('name').value = plot.name;
      if (plot.crop) {
        field('cropType').value = plot.crop.cropType || '';
        field('variety').value = plot.crop.variety || '';
        field('plantingDate').value = plot.crop.plantingDate ? String(plot.crop.plantingDate).slice(0, 10) : '';
        field('stage').value = plot.crop.stage || '';
      }else{for(const key of ['cropType','variety','plantingDate','stage'])field(key).value=''}
      field('status').value = plot.status;field('auto').checked=!plot.mapStyle;const st=plotStyle(plot);field('strokeColor').value=st.color;field('fillColor').value=st.fillColor;field('weight').value=st.weight;field('opacity').value=Math.round(st.fillOpacity*100);field('dash').value=st.dashArray?'dashed':'solid';refreshCapture();
      showToast(t('map.editing'), 'navy');
    }

    container.querySelector('[data-map-action="save"]').addEventListener('click', async () => {
      const built = FarmGeo.polygonFromCapturedLatLngs(ed.latlngs);
      if(built.ok&&!simpleRing(built.geometry.coordinates[0])){showToast(msg('Polygon edges cross or repeat. Adjust vertices before saving.','As linhas cruzam-se ou repetem-se. Ajuste os vértices antes de guardar.','多邊形邊線交叉或重疊，請調整頂點再儲存。'),'warning');return;}
      if (!built.ok) { showToast(t(built.error), 'error'); return; }
      const name = field('name').value.trim();
      if (!name) { showToast(t('map.f_name'), 'error'); return; }
      const crop = {
        cropType: field('cropType').value.trim(),
        variety: field('variety').value.trim(),
        plantingDate: field('plantingDate').value || null,
        stage: field('stage').value
      };
      if(!crop.cropType&&(crop.variety||crop.plantingDate||crop.stage)){showToast(msg('Enter the crop name before adding crop details.','Introduza o nome da cultura antes de adicionar os detalhes.','請先輸入作物名稱。'),'warning');return;}
      const payload = { name, geometry: built.geometry, status: field('status').value, mapStyle:styleValue(), ...(crop.cropType?{crop}:{}) };

      if(ed.busy||inst.loadingImagery||TCMSDashboard.session!==boundSession||!ed.pointIds.includes(field('point').value))return;
      payload.productionPointId=field('point').value;
      const operation=ed.editingPlotId?'plots.update':'plots.create';
      if(ed.editingPlotId){payload.id=ed.editingPlotId;payload.expectedVersion=ed.version}
      else {const key=JSON.stringify(payload);if(!ed.retry||ed.retry.key!==key)ed.retry={key,id:crypto.randomUUID()};payload.id=ed.retry.id}
      ed.busy=true;save.disabled=true;stopGps();
      try{
        const result=await TCMSDashboard.gis(operation,payload);
        if(TCMSDashboard.session!==boundSession||!validPlot(result.plot)||result.plot.id!==payload.id||result.plot.productionPointId!==payload.productionPointId||result.plot.version!==(operation==='plots.create'?1:payload.expectedVersion+1))throw Error('unconfirmed');
        showToast(msg('Plot saved. Refresh verified records to see it in production and reporting.','Talhão guardado. Actualize os registos verificados para o ver nos painéis.','地塊已儲存。刷新已驗證紀錄以查看生產與報告資料。'),'success');
        ed.drawing=null;action('points').classList.remove('active');action('gps').classList.remove('active');ed.originalLayer=null;ed.latlngs=[];ed.undo=[];ed.redo=[];ed.selected=-1;ed.editingPlotId=null;ed.version=null;ed.retry=null;field('point').disabled=false;refreshCapture();
        await renderPlots(inst,loadForEdit);
      }catch{if(TCMSDashboard.session===boundSession)showToast(unavailable(),'warning')}
      finally{ed.busy=false;save.disabled=!ed.pointIds.length}
    });
    refreshMapSize(inst);
    await renderPlots(inst, loadForEdit).catch(() => showToast(unavailable(),'warning'));
    refreshCapture();refreshQueueBadge();await loadSatellite(containerId);if(live(inst)){save.disabled=!ed.pointIds.length;action('points').disabled=false;action('gps').disabled=false;}
    return inst;
  }

  function pause(){for(const inst of Object.values(instances)){inst.editor?.stopGps?.();if(inst.editor)inst.editor.drawing=null;if(inst.device){inst.map.removeLayer(inst.device);inst.device=null}}}
  function clear(){pause();for(const [id,inst] of Object.entries(instances)){const el=document.getElementById(id);delete instances[id];inst.map.stop();inst.map.remove();inst.tools?.remove();el?.parentElement?.querySelector('.map-toolbar')?.remove();el?.parentElement?.querySelector('.map-meta-form')?.remove();el?.parentElement?.querySelector('.gis-edit-panel')?.remove()}}
  global.addEventListener('tcms-dashboard-cleared',clear);
  global.addEventListener('pagehide',clear);
  function initEnvironment(containerId,withPlots){
    if(!TCMSDashboard.session)return;
    if(withPlots)return initReadOnly(containerId);
    return whenLeafletReady(containerId,()=>{if(TCMSDashboard.session&&document.getElementById(containerId)){const inst=initBase(containerId);refreshMapSize(inst);return inst}});
  }
  function displayImage(inst,url,bounds,kind){
    if(!live(inst))return Promise.resolve(false);
    if(inst.imagery)inst.map.removeLayer(inst.imagery);
    return new Promise(resolve=>{
      const overlay=L.imageOverlay(url,bounds,{interactive:false,opacity:1,alt:'Historical Sentinel-2 satellite imagery',attribution:'<a href="https://s2maps.eu" target="_blank" rel="noopener noreferrer">Sentinel-2 cloudless</a> by EOX IT Services GmbH · modified Copernicus Sentinel data 2016 &amp; 2017 · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>'});
      let done=false;const finish=ok=>{if(done)return;done=true;clearTimeout(timer);overlay.off('load',loaded);overlay.off('error',failed);
        if(!live(inst))return resolve(false);
        if(!ok){if(inst.map.hasLayer(overlay))inst.map.removeLayer(overlay);if(inst.imagery===overlay)inst.imagery=null;return resolve(false)}
        inst.imagery=overlay;inst.satButton.textContent=msg('Hide satellite','Ocultar satélite','隱藏衛星');inst.satStatus.textContent=msg('Sentinel-2 · 2016 archive','Sentinel-2 · arquivo de 2016','Sentinel-2・2016 年歷史影像')+(kind==='local'?msg(' · bundled imagery',' · imagem incluída','・內建影像'):'');resolve(true)};
      const loaded=()=>finish(true),failed=()=>finish(false),timer=setTimeout(failed,7000);
      overlay.on('load',loaded);overlay.on('error',failed);inst.imagery=overlay;overlay.addTo(inst.map);overlay.bringToBack();
      inst.map.fitBounds(inst.perimeterBounds?.isValid()?inst.perimeterBounds:bounds,{maxZoom:17,padding:[10,10],animate:false});
    });
  }
  function showImagery(containerId,r){
    const inst=instances[containerId],s=TCMSDashboard.session;
    if(!inst||!s||s.training||s.previewOnly||r?.source!=='EOxCloudless'||r.year!==2016||JSON.stringify(r.bounds)!=='[[-19.36,34.21],[-19.3,34.27]]'||typeof r.jpeg!=='string'||r.jpeg.length>1334000||!/^\/9j\/[A-Za-z0-9+/=]+$/.test(r.jpeg))return Promise.resolve(false);
    return displayImage(inst,'data:image/jpeg;base64,'+r.jpeg,r.bounds,'gateway');
  }
  function hideImagery(containerId){const inst=instances[containerId];if(inst?.imagery){inst.map.removeLayer(inst.imagery);inst.imagery=null}}
  global.FarmMap = { initEnvironment,loadSatellite,showImagery,hideImagery,initReadOnly, focusReadOnly, fitReadOnly, destroyReadOnly, colorForCrop:cropColor, initEditor, flushQueue, readQueue,pause,clear };

})(typeof window !== 'undefined' ? window : globalThis);
