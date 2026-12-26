// TCMS3 gateway — original FARM_SYSTEM operational backend.
// Central Portal tokens are never sent to the Farm browser or trusted from payloads.
const allowedOperations = new Set([
 'access.status','access.request','access.review','access.decide','points.read',
 'plots.read','plots.create','plots.update','dashboard.snapshot','dashboard.record.submit','dashboard.record.review','role.profile.read','role.profile.save','staff.directory.read','staff.directory.create',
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
  // A narrowly allowlisted RPC is the only caller of private business functions.
  const result=await fetch(farmUrl+'/rest/v1/rpc/'+(body.operation.startsWith('staff.directory.')?'tcms3_staff_registry':body.operation.startsWith('role.profile.')?'tcms3_role_profiles':'tcms3_dispatch'),{method:'POST',headers:{apikey:farmKey,authorization:'Bearer '+farmKey,'Content-Type':'application/json'},body:JSON.stringify({p_issuer:actor.issuer,p_actor:actor.userId,p_global_locked:actor.globalLocked,p_operation:body.operation,p_payload:payload,p_correlation:correlationId}),signal:AbortSignal.timeout(7000),redirect:'error'});
  if(!result.ok)return fail('SERVICE_UNAVAILABLE',503);
  const data=await result.json();
  if(data&&typeof data==='object'&&!Array.isArray(data)&&data.error)return fail(Object.hasOwn(localStatuses,data.error)?data.error:'SERVICE_UNAVAILABLE',localStatuses[data.error]??503);
  return reply({result:data});
 } catch {return fail('SERVICE_UNAVAILABLE',503);}
});