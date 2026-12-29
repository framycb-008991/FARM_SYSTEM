// Owner-only verification endpoint for the independent Farm project.
// Independent verified owner access approved until Portal integration is completed.
// No change to central Portal gateway. Existing owner session check remains mandatory.
const ORIGIN='https://framycb-008991.github.io';
const BASE='https://vjzpljgenxmurntkymho.supabase.co';
const ISSUER=BASE+'/auth/v1';
const ROLES=['top_management','farm_technician','production_manager','administrator','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','driver','warehouse_assistant','cook','cleaning_assistant','farm_coordinator','production_point_supervisor','facilities_supervisor','maintenance_technician','system_auditor'];
// The existing owner hash is pinned; a server-only control closes independent access at cutover.
const STANDALONE_OWNER_HASH='b2d5f07025453b30440305c4113d0fcaeeb42c60ce2b6e8a19565dac7516655e';
const STANDALONE_OPS=new Set(['access.inbox','dashboard.snapshot','points.read','plots.read','plots.create','plots.update','dashboard.record.submit','dashboard.record.review','role.profile.read','role.profile.save','staff.directory.read','staff.directory.create','tasks.read','tasks.create','tasks.transition','executive.summary','environment.forecast','environment.imagery']);
const ERROR_STATUS={ACCESS_DENIED:403,ACCESS_PENDING:403,GLOBAL_LOCKED:403,VALIDATION_ERROR:400,CONFLICT:409,NOT_FOUND:404};
async function standaloneAllowed(actor){
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(actor));
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')===STANDALONE_OWNER_HASH;
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function claims(token) {
 try {const p=token.split('.'); if(p.length!==3)return null;
 const encoded=p[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length/4)*4,'=')));}catch{return null;}
}
// Forecast uses the owner-approved, rounded Ponto C reference; imagery uses the fixed coarse perimeter region. Neither accepts client coordinates.
// Providers see no account identifier, private plot geometry, or authentication token.
// Respect provider expiry; deduplicate requests within each Edge isolate.
const weatherReference=Object.freeze({lat:-19.34,lon:34.24,label:'Mecuzi · Ponto C (approximate)'});
const region=Object.freeze({bounds:[[-19.36,34.21],[-19.30,34.27]]});
const providerCache=new Map(), providerPending=new Map();
async function environmentData(operation){
 const hit=providerCache.get(operation);if(hit&&hit.expires>Date.now())return hit.value;
 if(providerPending.has(operation))return await providerPending.get(operation);
 const work=(async()=>{
  let value,expires;
  if(operation==='environment.forecast'){
   const upstream=await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${weatherReference.lat.toFixed(2)}&lon=${weatherReference.lon.toFixed(2)}`,{headers:{'User-Agent':'TCMS3-Farm/1.0 (+https://github.com/framycb-008991/FARM_SYSTEM)','Accept':'application/json'},redirect:'error',signal:AbortSignal.timeout(5000)});
   if(!upstream.ok)throw Error('forecast unavailable');
   const j=await upstream.json(),series=j?.properties?.timeseries;
   if(!Array.isArray(series)||!series.length||series.length>300)throw Error('invalid forecast');
   const days=new Map(),valid=(n,a,b)=>typeof n==='number'&&Number.isFinite(n)&&n>=a&&n<=b?n:null;
   for(const row of series){
    const d=row?.data,t=row?.time;if(typeof t!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(t))continue;
    const day=t.slice(0,10),hour=Number(t.slice(11,13));if(!days.has(day))days.set(day,{temps:[],rain:new Map(),symbols:[],wind:[]});
    const a=days.get(day),temp=valid(d?.instant?.details?.air_temperature,-80,70),wind=valid(d?.instant?.details?.wind_speed,0,150);
    if(temp!==null)a.temps.push(temp);if(wind!==null)a.wind.push(wind);
    if([0,6,12,18].includes(hour)){const rain=valid(d?.next_6_hours?.details?.precipitation_amount,0,1000);if(rain!==null)a.rain.set(hour,rain);const symbol=d?.next_6_hours?.summary?.symbol_code;if(typeof symbol==='string'&&/^[a-z_]{1,40}$/.test(symbol))a.symbols.push(symbol)}
   }
   const forecast=[...days.entries()].sort((a,b)=>a[0].localeCompare(b[0])).slice(0,6).map(([date,x])=>({date,minC:x.temps.length?Math.min(...x.temps):null,maxC:x.temps.length?Math.max(...x.temps):null,rainMm:x.rain.size===4?[...x.rain.values()].reduce((a,b)=>a+b,0):null,maxWindMs:x.wind.length?Math.max(...x.wind):null,symbol:x.symbols[Math.floor(x.symbols.length/2)]||null}));
   if(!forecast.length||!forecast.some(d=>d.maxC!==null))throw Error('empty forecast');
   const p=Date.parse(upstream.headers.get('expires')||''),updated=j.properties?.meta?.updated_at;
   expires=Math.max(Date.now()+15*60000,Number.isFinite(p)?p:Date.now()+30*60000);
   value={source:'MET Norway',forecast,issuedAt:typeof updated==='string'&&Number.isFinite(Date.parse(updated))?updated:null,fetchedAt:new Date().toISOString(),timezone:'UTC',region:weatherReference.label};
  } else if(operation==='environment.imagery'){
   // Historical CC BY 4.0 2016 Sentinel-2 layer; fixed coarse regional rectangle. No field geometry in the URL.
   const url='https://tiles.maps.eox.at/map?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=s2cloudless_3857&STYLES=&SRS=EPSG%3A3857&BBOX=3808239.780038,-2197366.275928,3814918.949485,-2190288.093117&WIDTH=1024&HEIGHT=1024&FORMAT=image%2Fjpeg';
   const upstream=await fetch(url,{headers:{'Accept':'image/jpeg','User-Agent':'TCMS3-Farm/1.0 (+https://github.com/framycb-008991/FARM_SYSTEM)'},signal:AbortSignal.timeout(5000),redirect:'error'});
   if(!upstream.ok||!upstream.headers.get('content-type')?.toLowerCase().startsWith('image/jpeg'))throw Error('imagery unavailable');
   const bytes=new Uint8Array(await upstream.arrayBuffer());if(bytes.length<4||bytes.length>1000000||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)throw Error('invalid imagery');
   let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
   value={source:'EOxCloudless',year:2016,bounds:region.bounds,jpeg:btoa(raw),fetchedAt:new Date().toISOString()};expires=Date.now()+24*3600000;
  }else throw Error('unsupported environment operation');
  providerCache.set(operation,{expires,value});return value
 })();providerPending.set(operation,work);try{return await work}finally{providerPending.delete(operation)}
}

Deno.serve(async req=>{
 const headers={'Access-Control-Allow-Origin':ORIGIN,'Vary':'Origin','Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'};
 const respond=(body,status)=>Response.json(body,{status,headers});
 if(req.headers.get('origin')!==ORIGIN)return respond({error:'ACCESS_DENIED'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Headers':'authorization,content-type,apikey','Access-Control-Allow-Methods':'POST, OPTIONS'}});
 if(req.method!=='POST')return respond({error:'METHOD_NOT_ALLOWED'},405);
 const auth=req.headers.get('authorization')||'';
 if(!/^Bearer [^\s]+$/.test(auth)||auth.length>12000)return respond({error:'UNAUTHENTICATED'},401);
 const c=claims(auth.slice(7));
 if(!c||c.iss!==ISSUER||c.role!=='authenticated'||c.aud!=='authenticated'||!UUID.test(c.sub)||!UUID.test(c.session_id)||!Number.isFinite(c.exp)||c.exp<=Date.now()/1000)return respond({error:'UNAUTHENTICATED'},401);
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!key||Deno.env.get('SUPABASE_URL')!==BASE)return respond({error:'SERVICE_UNAVAILABLE'},503);
 let body;
 try{
  if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')||!req.body)return respond({error:'VALIDATION_ERROR'},400);
  const reader=req.body.getReader();let size=0,raw='';const decoder=new TextDecoder();
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256*1024){await reader.cancel();return respond({error:'VALIDATION_ERROR'},400);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
  body=JSON.parse(raw);
  if(!body||typeof body!=='object'||Array.isArray(body))return respond({error:'VALIDATION_ERROR'},400);
  const keys=Object.keys(body),payload=body.payload;
  if(keys.length!==0&&!(keys.length===1&&body.operation==='dashboard.check')&&!(keys.length===2&&STANDALONE_OPS.has(body.operation)&&Object.hasOwn(body,'payload')&&payload&&typeof payload==='object'&&!Array.isArray(payload)))return respond({error:'VALIDATION_ERROR'},400);
  if(body.operation==='dashboard.snapshot'&&(Object.keys(payload).some(k=>k!=='role')||(payload.role!==undefined&&!ROLES.includes(payload.role))))return respond({error:'VALIDATION_ERROR'},400);
  if(['points.read','plots.read','access.inbox'].includes(body.operation)&&Object.keys(payload).length)return respond({error:'VALIDATION_ERROR'},400);
 }catch{return respond({error:'VALIDATION_ERROR'},400);}
 try{
  // Untrusted decoded claims above are not authority; Auth verifies the signed token here.
  const authResult=await fetch(ISSUER+'/user',{headers:{apikey:key,authorization:auth},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!authResult.ok)return respond({error:'UNAUTHENTICATED'},401);
  const u=await authResult.json();
  if(u.id!==c.sub||!u.email_confirmed_at||u.is_anonymous===true)return respond({error:'ACCESS_DENIED'},403);
  const r=await fetch(BASE+'/rest/v1/rpc/tcms3_owner_session_check',{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_actor:u.id,p_session:c.session_id}),signal:AbortSignal.timeout(5000),redirect:'error'});
  if(!r.ok)return respond({error:'SERVICE_UNAVAILABLE'},503);
  if(await r.json()!==true)return respond({error:'ACCESS_DENIED'},403);
  let active=false;
  if(await standaloneAllowed(u.id)){
   const gate=await fetch(BASE+'/rest/v1/rpc/tcms3_owner_independent_enabled',{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(5000),redirect:'error'});
   if(!gate.ok)return respond({error:'SERVICE_UNAVAILABLE'},503);
   active=await gate.json()===true;
  }
  const status={standaloneActive:active,standaloneExpiresAt:new Date(c.exp*1000).toISOString(),standaloneMode:'until_portal_integration'};
  if(body.operation==='dashboard.check'){
   // Use only the verified local issuer and actor, never identity or role from the browser.
   // This is read-only and deliberately returns no snapshot records or identifiers.
   const probe=await fetch(BASE+'/rest/v1/rpc/tcms3_dispatch',{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_issuer:ISSUER,p_actor:u.id,p_global_locked:false,p_operation:'dashboard.snapshot',p_payload:{role:'administrator'},p_correlation:crypto.randomUUID()}),cache:'no-store',signal:AbortSignal.timeout(7000),redirect:'error'});
   if(!probe.ok)return respond({error:'SERVICE_UNAVAILABLE'},503);
   const data=await probe.json();
   const roles=data?.roles;
   if(data?.module!=='TCMS3'||data.ownerKind!=='module_owner'||data.userId!==u.id||data.role!=='administrator'||!Array.isArray(roles)||![12,ROLES.length].includes(roles.length)||new Set(roles).size!==roles.length||!ROLES.slice(0,roles.length).every(x=>roles.includes(x)))return respond({error:'ACCESS_DENIED'},403);
   return respond({module:'TCMS3',ownerKind:'module_owner',verified:true,dashboardReady:true,roleCount:roles.length,...status},200);
  }
  if(body.operation==='access.inbox'){
   // The separate query verifies the current local owner session and its approved central owner alias.
   // It returns pending requests only; no access decision is possible through the independent credential.
   if(!active)return respond({error:'TEMPORARY_MODE_EXPIRED'},403);
   const r=await fetch(BASE+'/rest/v1/rpc/tcms3_owner_access_inbox',{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_actor:u.id,p_session:c.session_id}),cache:'no-store',signal:AbortSignal.timeout(7000),redirect:'error'});
   if(!r.ok)return respond({error:'SERVICE_UNAVAILABLE'},503);
   const result=await r.json();
   if(result?.error)return respond({error:'ACCESS_DENIED'},403);
   if(!Array.isArray(result?.rows)||!Number.isSafeInteger(result.pendingCount)||result.pendingCount<result.rows.length||result.rows.length>100||typeof result.hasMore!=='boolean')return respond({error:'SERVICE_UNAVAILABLE'},503);
   return respond({result,standaloneExpiresAt:status.standaloneExpiresAt,standaloneMode:status.standaloneMode},200);
  }
  if(STANDALONE_OPS.has(body.operation)){
   // The only exception to the unavailable central lock is this specifically approved owner
   // while the server-side handover control is enabled. Never permit access/role grants.
   if(!active)return respond({error:'TEMPORARY_MODE_EXPIRED'},403);
   const response=await fetch(BASE+'/rest/v1/rpc/'+((body.operation.startsWith('tasks.')||body.operation.startsWith('executive.')||body.operation.startsWith('environment.'))?'tcms3_workspaces':body.operation.startsWith('staff.directory.')?'tcms3_staff_registry':body.operation.startsWith('role.profile.')?'tcms3_role_profiles':'tcms3_dispatch'),{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_issuer:ISSUER,p_actor:u.id,p_global_locked:false,p_operation:body.operation.startsWith('environment.')?'environment.authorize':body.operation,p_payload:body.payload,p_correlation:crypto.randomUUID()}),cache:'no-store',signal:AbortSignal.timeout(7000),redirect:'error'});
   if(!response.ok)return respond({error:'SERVICE_UNAVAILABLE'},503);
   const data=await response.json();
   if(data?.error){const code=Object.hasOwn(ERROR_STATUS,data.error)?ERROR_STATUS[data.error]:503;return respond({error:code===503?'SERVICE_UNAVAILABLE':data.error},code);}
   if(body.operation==='dashboard.snapshot'&&(data?.module!=='TCMS3'||data.ownerKind!=='module_owner'||data.userId!==u.id||data.role!==(body.payload.role||'administrator')))return respond({error:'ACCESS_DENIED'},403);
   // Display-only profile of the authenticated actor, never an authorization claim.
   // No employee number is asserted before central HR integration and no remote avatar URL is returned.
   if(body.operation.startsWith('environment.')){if(data?.allowed!==true)return respond({error:'ACCESS_DENIED'},403);return respond({result:await environmentData(body.operation),standaloneExpiresAt:status.standaloneExpiresAt,standaloneMode:status.standaloneMode,ownerOperationalWrites:true},200);}
   if(body.operation==='dashboard.snapshot'){
    const name=typeof u.user_metadata?.full_name==='string'?u.user_metadata.full_name.trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,120):'';
    const email=typeof u.email==='string'&&u.email.length<=254?u.email:'';
    if(name||email)data.accountProfile={displayName:name||email};
   }
   return respond({result:data,standaloneExpiresAt:status.standaloneExpiresAt,standaloneMode:status.standaloneMode,ownerOperationalWrites:true},200);
  }
  return respond({module:'TCMS3',ownerKind:'module_owner',verified:true,...status},200);
 }catch{return respond({error:'SERVICE_UNAVAILABLE'},503);}
});

