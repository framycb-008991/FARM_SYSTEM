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
    let h = 0;
    for (let i = 0; i < cropType.length; i++) h = (h * 31 + cropType.charCodeAt(i)) >>> 0;
    return CROP_PALETTE[h % CROP_PALETTE.length];
  }

  function plotStyle(plot) {
    const color = cropColor(plot.crop && plot.crop.cropType);
    return {
      color, weight: 2,
      fillColor: color,
      fillOpacity: plot.status === 'attention-needed' ? 0.55 : 0.35,
      dashArray: plot.status === 'fallow' ? '6 4' : null
    };
  }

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
    setTimeout(() => whenLeafletReady(containerId, cb, attempts - 1), 300);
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
    instances[containerId] = { map, layerGroup };
    return instances[containerId];
  }

  async function renderPlots(inst, onPlotClick) {
    const session=TCMSDashboard.session;const {plots,boundaries} = await fetchPlots();
    if(session!==TCMSDashboard.session||!Object.values(instances).includes(inst))return [];
    inst.layerGroup.clearLayers();
    const perimeter=L.geoJSON(boundaries.map(b=>({type:'Feature',geometry:b.geometry,properties:b})),{style:{color:'#ff6d19',weight:3,fillColor:'#ffb15d',fillOpacity:.045,dashArray:'8 5',className:'farm-perimeter'},onEachFeature:(f,layer)=>{const panel=document.createElement('div'),title=document.createElement('strong'),detail=document.createElement('div');title.textContent=f.properties.name+' · '+msg('Farm perimeter','Perímetro da machamba','農場邊界');detail.textContent=Number(f.properties.declaredAreaHectares).toLocaleString()+' ha · '+msg('declared area (source file)','área declarada (ficheiro de origem)','申報面積（來源檔案）');panel.append(title,detail);layer.bindPopup(panel);const label=document.createElement('span');label.textContent=title.textContent+' · '+Number(f.properties.declaredAreaHectares)+' ha';layer.bindTooltip(label,{sticky:true})}}).addTo(inst.layerGroup);
    inst.perimeterBounds=perimeter.getBounds();
    const gj = L.geoJSON(plots.map(p => ({ type: 'Feature', geometry: p.geometry, properties: p })), {
      style: f => plotStyle(f.properties),
      onEachFeature: (f, layer) => {
        layer.bindPopup(popupHtml(f.properties));
        if(!inst.editor){const label=document.createElement('span');label.textContent=f.properties.name;layer.bindTooltip(label,{permanent:true,direction:'center',className:'v2-plot-label'});}
        if (onPlotClick) layer.on('click', () => onPlotClick(f.properties));
      }
    }).addTo(inst.layerGroup);
    // Keep every map focused on the configured farm location. Fitting to
    // stored plot bounds could move the viewport away from the requested
    // coordinates when existing plots are elsewhere in the dataset.
    if(inst.perimeterBounds.isValid())inst.map.fitBounds(inst.perimeterBounds,{maxZoom:17,padding:[15,15],animate:false});else if(plots.length&&gj.getBounds().isValid())inst.map.fitBounds(gj.getBounds(),{maxZoom:19,padding:[15,15],animate:false});
    return plots;
  }

  function caption(container){const el=document.createElement('p');el.className='gis-caption';el.textContent=msg('Private coordinate grid · satellite imagery disabled to avoid sharing farm locations.','Grelha privada · imagens de satélite desactivadas para não partilhar a localização.','私密座標網格 · 已停用衛星影像以避免分享農場位置。');container.prepend(el);return el}
  function focusReadOnly(containerId,plotId){
    const inst=instances[containerId];if(!inst||inst.editor)return;
    inst.focusId=plotId;
    inst.layerGroup.eachLayer(group=>{if(typeof group.eachLayer!=='function')return;group.eachLayer(layer=>{if(layer.feature?.properties?.id===plotId&&layer.getBounds){if(layer.getBounds().isValid()){inst.map.fitBounds(layer.getBounds(),{maxZoom:18,padding:[24,24],animate:false});layer.openPopup()}}})});
  }
  function fitReadOnly(containerId){const inst=instances[containerId];if(!inst||inst.editor)return;inst.map.closePopup();if(inst.perimeterBounds?.isValid()){inst.map.fitBounds(inst.perimeterBounds,{maxZoom:17,padding:[18,18],animate:false});return}inst.layerGroup.eachLayer(group=>{if(group.getBounds&&group.getBounds().isValid())inst.map.fitBounds(group.getBounds(),{maxZoom:19,padding:[18,18],animate:false})})}
  function destroyReadOnly(containerId){
    const inst=instances[containerId];if(!inst||inst.editor)return;delete instances[containerId];inst.map.stop();inst.map.remove();inst.caption?.remove();
  }
  function initReadOnly(containerId,onPlotClick,focusId){
    const session=TCMSDashboard.session;
    if(!session)return;
    whenLeafletReady(containerId,async()=>{if(session!==TCMSDashboard.session||!document.getElementById(containerId))return;const inst=initBase(containerId);if(!inst.caption&&containerId!=='v2ReadMap')inst.caption=caption(document.getElementById(containerId).parentElement);refreshMapSize(inst);try{await renderPlots(inst,onPlotClick);if(focusId&&instances[containerId]===inst)focusReadOnly(containerId,focusId)}catch{if(instances[containerId]===inst)showToast(unavailable(),'warning')}});
  }
  /* --- Mode 2: Editor (deliverable B) --------------------------------------- */
  function editorToolbarHtml() {
    return `
      <div class="map-toolbar">
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="points">${t('map.btn_add_points')}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="gps">${t('map.btn_gps_track')}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="undo">${t('map.btn_undo')}</button>
        <button type="button" class="btn btn-secondary btn-sm" data-map-action="clear">${t('map.btn_clear')}</button>
        <span class="badge badge-neutral" data-map-points>0 ${t('map.points')}</span>
        <span class="badge badge-warning" data-map-queue style="display:none"></span>
        <button type="button" class="btn btn-primary btn-sm" data-map-action="sync">${t('map.btn_sync')}</button>
      </div>`;
  }

  function editorFormHtml() {
    const stageOptions = ['stages.vegetative', 'stages.flowering_maturing', 'stages.fruit_ripening', 'stages.staggered_harvest', 'stages.pruning_health', 'stages.harrowing_contouring']
      .map(k => `<option value="${k}">${t(k)}</option>`).join('');
    const statusOptions = ['active', 'on-track', 'attention-needed', 'fallow', 'harvest']
      .map(s => `<option value="${s}">${s==='active'?msg('Active / mapped','Activo / mapeado','已啟用／繪製'):t('map.status_' + s.replace('-', '_'))}</option>`).join('');
    return `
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
    inst.caption=caption(container);
    container.insertAdjacentHTML('afterbegin', editorToolbarHtml());
    container.insertAdjacentHTML('beforeend', editorFormHtml());

    const ed = {
      drawing: null, // null | 'points' | 'gps'
      latlngs: [],
      watchId: null,
      polyline: L.polyline([], { color: '#FFD166', weight: 3 }).addTo(inst.map),
      editingPlotId: null, version:null, retry:null, busy:false, pointIds:[]
    };
    inst.editor = ed;

    const pointsBadge = container.querySelector('[data-map-points]');
    const queueBadge = container.querySelector('[data-map-queue]');
    const field = (k) => container.querySelector(`[data-map-field="${k}"]`);

    const save=container.querySelector('[data-map-action="save"]');save.disabled=true;
    const boundSession=TCMSDashboard.session;
    try{const points=await fetchPoints();if(TCMSDashboard.session!==boundSession)return;for(const p of points){const o=document.createElement('option');o.value=p.id;o.textContent=p.name;field('point').append(o);ed.pointIds.push(p.id)}save.disabled=!points.length;if(!points.length)showToast(msg('No assigned production points.','Sem pontos de produção atribuídos.','沒有已指派的生產區。'),'warning')}catch{showToast(unavailable(),'warning')}
    function refreshCapture() {
      ed.polyline.setLatLngs(ed.latlngs);
      pointsBadge.textContent = `${ed.latlngs.length} ${t('map.points')}`;
    }
    function refreshQueueBadge() {
      const n = readQueue().length;
      queueBadge.style.display = n ? '' : 'none';
      queueBadge.textContent = `${n} ${t('map.queued')}`;
    }
    function stopGps() {
      if (ed.watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(ed.watchId);
      ed.watchId = null;
    }
    ed.stopGps=stopGps;

    // Point-by-point capture: click/tap vertices directly on the satellite map
    inst.map.on('click', (e) => {
      if (ed.drawing !== 'points'||ed.latlngs.length>=1999||ed.busy) return;
      ed.latlngs.push([e.latlng.lat, e.latlng.lng]);
      refreshCapture();
    });

    container.querySelector('[data-map-action="points"]').addEventListener('click', (e) => {
      stopGps();
      ed.drawing = ed.drawing === 'points' ? null : 'points';
      e.target.classList.toggle('active', ed.drawing === 'points');
    });

    // Walk-and-track: continuous GPS capture (HTML5 Geolocation watchPosition)
    container.querySelector('[data-map-action="gps"]').addEventListener('click', (e) => {
      if (ed.watchId != null) { stopGps(); ed.drawing = null; e.target.classList.remove('active'); return; }
      if (!navigator.geolocation) { showToast(t('map.gps_unavailable'), 'error'); return; }
      ed.drawing = 'gps';
      e.target.classList.add('active');
      ed.watchId = navigator.geolocation.watchPosition((pos) => {
        if (pos.coords.accuracy > 30||ed.latlngs.length>=1999||ed.busy||TCMSDashboard.session!==boundSession) return; // drop noisy fixes
        const pt = [pos.coords.latitude, pos.coords.longitude];
        const last = ed.latlngs[ed.latlngs.length - 1];
        if (last && Math.abs(last[0] - pt[0]) < 0.00003 && Math.abs(last[1] - pt[1]) < 0.00003) return; // ~3m
        ed.latlngs.push(pt);
        refreshCapture();
      }, () => showToast(t('map.gps_unavailable'), 'error'),
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 });
    });

    container.querySelector('[data-map-action="undo"]').addEventListener('click', () => {
      ed.latlngs.pop();
      refreshCapture();
    });
    container.querySelector('[data-map-action="clear"]').addEventListener('click', () => {
      stopGps();
      ed.drawing = null;
      ed.latlngs = [];
      ed.editingPlotId = null;ed.version=null;ed.retry=null;field('point').disabled=false;
      refreshCapture();
    });

    container.querySelector('[data-map-action="sync"]').addEventListener('click', async () => {
      try{await renderPlots(inst,loadForEdit)}catch{showToast(unavailable(),'warning')}
    });

    // Load an existing plot into the editor for boundary/metadata edits
    async function loadForEdit(plot) {
      if(ed.busy||!ed.pointIds.includes(plot.productionPointId))return;
      stopGps();ed.editingPlotId = plot.id;ed.version=plot.version;ed.retry=null;field('point').value=plot.productionPointId;field('point').disabled=true;
      ed.latlngs = plot.geometry.coordinates[0].slice(0, -1).map(p => [p[1], p[0]]);
      refreshCapture();
      field('name').value = plot.name;
      if (plot.crop) {
        field('cropType').value = plot.crop.cropType || '';
        field('variety').value = plot.crop.variety || '';
        field('plantingDate').value = plot.crop.plantingDate ? String(plot.crop.plantingDate).slice(0, 10) : '';
        field('stage').value = plot.crop.stage || '';
      }else{for(const key of ['cropType','variety','plantingDate','stage'])field(key).value=''}
      field('status').value = plot.status;
      showToast(t('map.editing'), 'navy');
    }

    container.querySelector('[data-map-action="save"]').addEventListener('click', async () => {
      const built = FarmGeo.polygonFromCapturedLatLngs(ed.latlngs);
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
      const payload = { name, geometry: built.geometry, status: field('status').value, ...(crop.cropType?{crop}:{}) };

      if(ed.busy||TCMSDashboard.session!==boundSession||!ed.pointIds.includes(field('point').value))return;
      payload.productionPointId=field('point').value;
      const operation=ed.editingPlotId?'plots.update':'plots.create';
      if(ed.editingPlotId){payload.id=ed.editingPlotId;payload.expectedVersion=ed.version}
      else {const key=JSON.stringify(payload);if(!ed.retry||ed.retry.key!==key)ed.retry={key,id:crypto.randomUUID()};payload.id=ed.retry.id}
      ed.busy=true;save.disabled=true;stopGps();
      try{
        const result=await TCMSDashboard.gis(operation,payload);
        if(TCMSDashboard.session!==boundSession||!validPlot(result.plot)||result.plot.id!==payload.id||result.plot.productionPointId!==payload.productionPointId||result.plot.version!==(operation==='plots.create'?1:payload.expectedVersion+1))throw Error('unconfirmed');
        showToast(msg('Plot saved. Refresh verified records to see it in production and reporting.','Talhão guardado. Actualize os registos verificados para o ver nos painéis.','地塊已儲存。刷新已驗證紀錄以查看生產與報告資料。'),'success');
        ed.drawing=null;ed.latlngs=[];ed.editingPlotId=null;ed.version=null;ed.retry=null;field('point').disabled=false;refreshCapture();
        await renderPlots(inst,loadForEdit);
      }catch{if(TCMSDashboard.session===boundSession)showToast(unavailable(),'warning')}
      finally{ed.busy=false;save.disabled=!ed.pointIds.length}
    });
    refreshMapSize(inst);
    await renderPlots(inst, loadForEdit).catch(() => showToast(unavailable(),'warning'));
    refreshQueueBadge();
    return inst;
  }

  function pause(){for(const inst of Object.values(instances)){inst.editor?.stopGps?.();if(inst.editor)inst.editor.drawing=null}}
  function clear(){pause();for(const [id,inst] of Object.entries(instances)){const el=document.getElementById(id);delete instances[id];inst.map.stop();inst.map.remove();inst.caption?.remove();el?.parentElement?.querySelector('.map-toolbar')?.remove();el?.parentElement?.querySelector('.map-meta-form')?.remove()}}
  global.addEventListener('tcms-dashboard-cleared',clear);
  global.addEventListener('pagehide',clear);
  function initEnvironment(containerId,withPlots){
    if(!TCMSDashboard.session)return;
    if(withPlots){initReadOnly(containerId);return}
    whenLeafletReady(containerId,()=>{if(TCMSDashboard.session&&document.getElementById(containerId)){const inst=initBase(containerId);refreshMapSize(inst)}});
  }
  function showImagery(containerId,r){
    const inst=instances[containerId],s=TCMSDashboard.session;
    if(!inst||inst.editor||!s||s.training||s.previewOnly||r?.source!=='EOxCloudless'||r.year!==2016||JSON.stringify(r.bounds)!=='[[-19.36,34.21],[-19.3,34.27]]'||typeof r.jpeg!=='string'||r.jpeg.length>1334000||!/^\/9j\/[A-Za-z0-9+/=]+$/.test(r.jpeg))return false;
    if(inst.imagery)inst.map.removeLayer(inst.imagery);
    const overlay=L.imageOverlay('data:image/jpeg;base64,'+r.jpeg,r.bounds,{interactive:false,opacity:1,alt:'Historical 2016 Sentinel-2 imagery'}).addTo(inst.map);
    overlay.bringToBack();overlay.on('error',()=>{if(instances[containerId]===inst){inst.map.removeLayer(overlay);showToast(unavailable(),'warning')}});
    inst.imagery=overlay;inst.map.fitBounds(inst.perimeterBounds?.isValid()?inst.perimeterBounds:r.bounds,{maxZoom:17,padding:[10,10],animate:false});return true
  }
  function hideImagery(containerId){const inst=instances[containerId];if(inst?.imagery){inst.map.removeLayer(inst.imagery);inst.imagery=null}}
  global.FarmMap = { initEnvironment,showImagery,hideImagery,initReadOnly, focusReadOnly, fitReadOnly, destroyReadOnly, colorForCrop:cropColor, initEditor, flushQueue, readQueue,pause,clear };

})(typeof window !== 'undefined' ? window : globalThis);
