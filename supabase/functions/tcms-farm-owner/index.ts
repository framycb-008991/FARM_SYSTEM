// Owner-only verification endpoint for the independent Farm project.
// Independent verified owner access approved until Portal integration is completed.
// No change to central Portal gateway. Existing owner session check remains mandatory.
const ORIGIN='https://framycb-008991.github.io';
const BASE='https://vjzpljgenxmurntkymho.supabase.co';
const ISSUER=BASE+'/auth/v1';
const ROLES=['top_management','farm_technician','production_manager','administrator','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','driver','warehouse_assistant','cook','cleaning_assistant','farm_coordinator','production_point_supervisor','facilities_supervisor','maintenance_technician','system_auditor'];
// The existing owner hash is pinned; a server-only control closes independent access at cutover.
const STANDALONE_OWNER_HASH='b2d5f07025453b30440305c4113d0fcaeeb42c60ce2b6e8a19565dac7516655e';
const STANDALONE_OPS=new Set(['dashboard.snapshot','points.read','plots.read','plots.create','plots.update','dashboard.record.submit','dashboard.record.review','role.profile.read','role.profile.save','staff.directory.read','staff.directory.create']);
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
  if(['points.read','plots.read'].includes(body.operation)&&Object.keys(payload).length)return respond({error:'VALIDATION_ERROR'},400);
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
  if(STANDALONE_OPS.has(body.operation)){
   // The only exception to the unavailable central lock is this specifically approved owner
   // while the server-side handover control is enabled. Never permit access/role grants.
   if(!active)return respond({error:'TEMPORARY_MODE_EXPIRED'},403);
   const response=await fetch(BASE+'/rest/v1/rpc/'+(body.operation.startsWith('staff.directory.')?'tcms3_staff_registry':body.operation.startsWith('role.profile.')?'tcms3_role_profiles':'tcms3_dispatch'),{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_issuer:ISSUER,p_actor:u.id,p_global_locked:false,p_operation:body.operation,p_payload:body.payload,p_correlation:crypto.randomUUID()}),cache:'no-store',signal:AbortSignal.timeout(7000),redirect:'error'});
   if(!response.ok)return respond({error:'SERVICE_UNAVAILABLE'},503);
   const data=await response.json();
   if(data?.error){const code=Object.hasOwn(ERROR_STATUS,data.error)?ERROR_STATUS[data.error]:503;return respond({error:code===503?'SERVICE_UNAVAILABLE':data.error},code);}
   if(body.operation==='dashboard.snapshot'&&(data?.module!=='TCMS3'||data.ownerKind!=='module_owner'||data.userId!==u.id||data.role!==(body.payload.role||'administrator')))return respond({error:'ACCESS_DENIED'},403);
   // Display-only profile of the authenticated actor, never an authorization claim.
   // No employee number is asserted before central HR integration and no remote avatar URL is returned.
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

