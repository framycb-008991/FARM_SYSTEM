// TCMS3 gateway — original FARM_SYSTEM operational backend.
// Central Portal tokens are never sent to the Farm browser or trusted from payloads.
const allowedOperations = new Set([
 'access.status','access.request','access.review','access.decide','points.read',
 'plots.read','plots.create','plots.update','dashboard.snapshot','dashboard.record.submit','dashboard.record.review','role.profile.read','role.profile.save','staff.directory.read','staff.directory.create','tasks.read','tasks.create','tasks.transition','executive.summary','environment.forecast','environment.imagery',
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY=256*1024;
// Public TCMS identity contract, confirmed in the central Portal's docs/farm-connection.txt.
// These HTTPS addresses are public configuration, not credentials. Explicit Edge settings override them.
const centralDefaults=Object.freeze({origin:'https://fernandocossa-bot.github.io',context:'https://yvrrfedbaugqfgrvnmar.supabase.co/functions/v1/tcms3-context',issuer:'https://yvrrfedbaugqfgrvnmar.supabase.co/auth/v1'});
const centralDenials=new Set(['PASSWORD_CHANGE_REQUIRED','ACCOUNT_DISABLED','GLOBAL_LOCKED']);
const localStatuses = {ACCESS_PENDING:403,ACCESS_DENIED:403,GLOBAL_LOCKED:403,VALIDATION_ERROR:400,CONFLICT:409,NOT_FOUND:404};
function validOrigin(value) {
 try { const u=new URL(value); return u.protocol==='https:'&&u.origin===value; } catch { return false; }
}
function validContextUrl(value) {
 try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&!u.search;}catch{return false;}
}
async function limitedJson(request) {
 if(!request.body) return null;
 const reader=request.body.getReader();let size=0;const decoder=new TextDecoder();let raw='';
 try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BODY){await reader.cancel();return null;}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();return JSON.parse(raw);}catch{return null;}finally{reader.releaseLock();}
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

Deno.serve(async request=>{
 const correlationId=crypto.randomUUID();
 const portalOrigin=Deno.env.get('TCMS_PORTAL_ORIGIN')??centralDefaults.origin;
 const centralContext=Deno.env.get('TCMS_PORTAL_CONTEXT_URL')??centralDefaults.context;
 const issuer=Deno.env.get('TCMS_PORTAL_ISSUER')??centralDefaults.issuer;
 const farmUrl=Deno.env.get('SUPABASE_URL');
 const farmKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 const configured=Boolean(validOrigin(portalOrigin)&&validContextUrl(centralContext)&&issuer&&validOrigin(farmUrl)&&farmKey);
 const origin=request.headers.get('origin');
 const headers=new Headers({'Cache-Control':'no-store','Vary':'Origin','X-Correlation-ID':correlationId,'Content-Type':'application/json'});
 if(origin&&origin===portalOrigin&&validOrigin(portalOrigin))headers.set('Access-Control-Allow-Origin',origin);
 const reply=(body,status=200)=>Response.json({...body,correlationId},{status,headers});
 const fail=(error,status)=>reply({error},status);
 if(origin&&(!validOrigin(portalOrigin)||origin!==portalOrigin))return fail('ACCESS_DENIED',403);
 if(request.method==='OPTIONS'){
  headers.set('Access-Control-Allow-Headers','authorization,content-type,apikey,x-client-info');
  headers.set('Access-Control-Allow-Methods','GET, POST, OPTIONS');
  return new Response(null,{status:204,headers});
 }
 if(request.method==='GET')return reply({module:'TCMS3',version:1,configured},configured?200:503);
 if(request.method!=='POST')return fail('VALIDATION_ERROR',405);
 const authorization=request.headers.get('authorization');
 if(!authorization||!/^Bearer \S+$/i.test(authorization))return fail('UNAUTHENTICATED',401);
 if(!configured)return fail('SERVICE_UNAVAILABLE',503);
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return fail('VALIDATION_ERROR',400);
 const body=await limitedJson(request);
 if(!body||typeof body!=='object'||Array.isArray(body)||!allowedOperations.has(body.operation))return fail('VALIDATION_ERROR',400);
 const payload=body.payload??{};
 if(typeof payload!=='object'||Array.isArray(payload))return fail('VALIDATION_ERROR',400);
 try {
  // Only the trusted central service derives identity and current global status.
  const contextResponse=await fetch(centralContext,{method:'POST',headers:{authorization,'X-Correlation-ID':correlationId},signal:AbortSignal.timeout(5000),redirect:'error'});
  if(contextResponse.status===401)return fail('UNAUTHENTICATED',401);
  if(contextResponse.status===403){const denial=await contextResponse.json().catch(()=>null);if(centralDenials.has(denial?.error))return fail(denial.error,403);}
  if(!contextResponse.ok)return fail('SERVICE_UNAVAILABLE',503);
  const actor=await contextResponse.json();
  if(actor?.issuer!==issuer||typeof actor?.userId!=='string'||!uuid.test(actor.userId))return fail('UNAUTHENTICATED',401);
  if(actor.active===false)return fail('ACCOUNT_DISABLED',403);
  if(actor.passwordChangeRequired===true)return fail('PASSWORD_CHANGE_REQUIRED',403);
  if(actor.active!==true||actor.passwordChangeRequired!==false||typeof actor.globalLocked!=='boolean')return fail('SERVICE_UNAVAILABLE',503);
  let verifiedPortalProfiles=new Map();
  // Pull verified assignments on either Portal owner review route. The central inbox independently authenticates protected owners; the staging RPC repeats the protected binding check. Never accept target IDs from the browser.
  if(body.operation==='access.review'&&(Object.keys(payload).length===0||(Object.keys(payload).length===1&&typeof payload.includeExisting==='boolean'))&&!actor.globalLocked&&issuer===centralDefaults.issuer){
   try{
    const inbox=await fetch('https://yvrrfedbaugqfgrvnmar.supabase.co/functions/v1/farm-assignment-inbox',{
     method:'POST',headers:{authorization},signal:AbortSignal.timeout(4500),redirect:'error'});
    if(inbox.ok){
     const {rows}=await inbox.json();
     if(Array.isArray(rows)&&rows.length&&rows.every(r=>r&&typeof r.user_id==='string'&&uuid.test(r.user_id))){
      const staged=await fetch(farmUrl+'/rest/v1/rpc/tcms3_stage_assignments',{
       method:'POST',headers:{apikey:farmKey,authorization:'Bearer '+farmKey,'Content-Type':'application/json'},
       body:JSON.stringify({p_actor:actor.userId,p_issuer:actor.issuer,p_targets:rows.map(r=>r.user_id)}),
       signal:AbortSignal.timeout(2000),redirect:'error'});
      if(!staged.ok)console.warn('Farm staging unavailable',correlationId);
      else for(const r of rows){if(r.user_id===actor.userId||verifiedPortalProfiles.has(r.user_id))continue;verifiedPortalProfiles.set(r.user_id,{portalIdentityVerified:true,portalDisplayName:typeof r.name==='string'&&r.name.length<=120?r.name:null,portalEmail:typeof r.email==='string'&&r.email.length<=254?r.email:null});}
     }else if(!Array.isArray(rows)||rows.length)console.warn('Farm assignment inbox returned invalid data',correlationId);
    }else console.warn('Farm assignment inbox unavailable',correlationId);
   }catch{console.warn('Farm assignment sync deferred',correlationId);}
  }
  // Existing memberships remain available even when sync is unavailable.
  const result=await fetch(farmUrl+'/rest/v1/rpc/'+((body.operation.startsWith('tasks.')||body.operation.startsWith('executive.')||body.operation.startsWith('environment.'))?'tcms3_workspaces':body.operation.startsWith('staff.directory.')?'tcms3_staff_registry':body.operation.startsWith('role.profile.')?'tcms3_role_profiles':'tcms3_dispatch'),{method:'POST',headers:{apikey:farmKey,authorization:'Bearer '+farmKey,'Content-Type':'application/json'},body:JSON.stringify({p_issuer:actor.issuer,p_actor:actor.userId,p_global_locked:actor.globalLocked,p_operation:body.operation.startsWith('environment.')?'environment.authorize':body.operation,p_payload:payload,p_correlation:correlationId}),signal:AbortSignal.timeout(7000),redirect:'error'});
  if(!result.ok)return fail('SERVICE_UNAVAILABLE',503);
  const data=await result.json();
  if(data&&typeof data==='object'&&!Array.isArray(data)&&data.error)return fail(Object.hasOwn(localStatuses,data.error)?data.error:'SERVICE_UNAVAILABLE',localStatuses[data.error]??503);
  if(body.operation.startsWith('environment.')){if(data?.allowed!==true)return fail('ACCESS_DENIED',403);return reply({result:await environmentData(body.operation)});}
  if(body.operation==='access.review'&&Array.isArray(data)&&verifiedPortalProfiles.size)return reply({result:data.map(r=>({...r,...(verifiedPortalProfiles.get(r.user_id)||{})}))});
  return reply({result:data});
 } catch {return fail('SERVICE_UNAVAILABLE',503);}
});
