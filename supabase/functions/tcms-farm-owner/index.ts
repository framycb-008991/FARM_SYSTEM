// Owner-only verification endpoint for the independent Farm project.
// Readiness check exercises the original snapshot authorization without returning farm records.
const ORIGIN='https://framycb-008991.github.io';
const BASE='https://vjzpljgenxmurntkymho.supabase.co';
const ISSUER=BASE+'/auth/v1';
const ROLES=['top_management','farm_technician','production_manager','administrator','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','driver','warehouse_assistant','cook','cleaning_assistant'];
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
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512){await reader.cancel();return respond({error:'VALIDATION_ERROR'},400);}raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}
  body=JSON.parse(raw);
  if(!body||typeof body!=='object'||Array.isArray(body)||!(Object.keys(body).length===0||(Object.keys(body).length===1&&body.operation==='dashboard.check')))return respond({error:'VALIDATION_ERROR'},400);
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
  if(body.operation==='dashboard.check'){
   // Use only the verified local issuer and actor, never identity or role from the browser.
   // This is read-only and deliberately returns no snapshot records or identifiers.
   const probe=await fetch(BASE+'/rest/v1/rpc/tcms3_dispatch',{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_issuer:ISSUER,p_actor:u.id,p_global_locked:false,p_operation:'dashboard.snapshot',p_payload:{role:'administrator'},p_correlation:crypto.randomUUID()}),cache:'no-store',signal:AbortSignal.timeout(7000),redirect:'error'});
   if(!probe.ok)return respond({error:'SERVICE_UNAVAILABLE'},503);
   const data=await probe.json();
   const roles=data?.roles;
   if(data?.module!=='TCMS3'||data.ownerKind!=='module_owner'||data.userId!==u.id||data.role!=='administrator'||!Array.isArray(roles)||roles.length!==ROLES.length||!ROLES.every(x=>roles.includes(x)))return respond({error:'ACCESS_DENIED'},403);
   return respond({module:'TCMS3',ownerKind:'module_owner',verified:true,dashboardReady:true,roleCount:ROLES.length},200);
  }
  return respond({module:'TCMS3',ownerKind:'module_owner',verified:true},200);
 }catch{return respond({error:'SERVICE_UNAVAILABLE'},503);}
});
