// Narrow, read-only Farm access inbox. Does not replace either production gateway.
const ORIGIN='https://framycb-008991.github.io';
const BASE='https://vjzpljgenxmurntkymho.supabase.co',ISSUER=BASE+'/auth/v1';
const STANDALONE_OWNER_HASH='b2d5f07025453b30440305c4113d0fcaeeb42c60ce2b6e8a19565dac7516655e';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function claims(token){
 try{const parts=token.split('.');if(parts.length!==3)return null;const b=parts[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(b.padEnd(Math.ceil(b.length/4)*4,'=')))}catch{return null}
}
async function pinned(id){const b=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id)));return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('')===STANDALONE_OWNER_HASH}
Deno.serve(async req=>{
 const headers={'Access-Control-Allow-Origin':ORIGIN,'Vary':'Origin','Cache-Control':'no-store','Content-Type':'application/json','X-Content-Type-Options':'nosniff'};
 const respond=(value,status)=>Response.json(value,{status,headers});
 if(req.headers.get('origin')!==ORIGIN)return respond({error:'ACCESS_DENIED'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Headers':'authorization,content-type,apikey','Access-Control-Allow-Methods':'POST, OPTIONS'}});
 if(req.method!=='POST')return respond({error:'METHOD_NOT_ALLOWED'},405);
 const token=req.headers.get('authorization')||'';
 if(!/^Bearer [^\s]+$/.test(token)||token.length>12000)return respond({error:'UNAUTHENTICATED'},401);
 const c=claims(token.slice(7));
 if(!c||c.iss!==ISSUER||c.role!=='authenticated'||c.aud!=='authenticated'||!UUID.test(c.sub)||!UUID.test(c.session_id)||!Number.isFinite(c.exp)||c.exp<=Date.now()/1000)return respond({error:'UNAUTHENTICATED'},401);
 try{
  if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')||!req.body)return respond({error:'VALIDATION_ERROR'},400);
  const reader=req.body.getReader();let raw='',size=0;const decoder=new TextDecoder();
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024){await reader.cancel();return respond({error:'VALIDATION_ERROR'},400)}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode()}finally{reader.releaseLock()}
  const b=JSON.parse(raw);
  if(!b||Array.isArray(b)||Object.keys(b).length!==2||b.operation!=='access.inbox'||!b.payload||Object.getPrototypeOf(b.payload)!==Object.prototype||Object.keys(b.payload).length!==0)return respond({error:'VALIDATION_ERROR'},400);
 }catch{return respond({error:'VALIDATION_ERROR'},400)}
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!key||Deno.env.get('SUPABASE_URL')!==BASE)return respond({error:'SERVICE_UNAVAILABLE'},503);
 try{
  // Auth validates the signature and current identity. No body/client identity is used.
  const auth=await fetch(ISSUER+'/user',{headers:{apikey:key,authorization:token},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!auth.ok)return respond({error:'UNAUTHENTICATED'},401);
  const u=await auth.json();
  if(u.id!==c.sub||!u.email_confirmed_at||u.is_anonymous===true||!await pinned(u.id))return respond({error:'ACCESS_DENIED'},403);
  // RPC additionally verifies the active auth session, protected binding, independent gate and approved central alias.
  const rpc=await fetch(BASE+'/rest/v1/rpc/tcms3_owner_access_inbox',{method:'POST',headers:{apikey:key,authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({p_actor:u.id,p_session:c.session_id}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)});
  if(!rpc.ok)return respond({error:'SERVICE_UNAVAILABLE'},503);
  const r=await rpc.json();
  if(r?.error)return respond({error:'ACCESS_DENIED'},403);
  if(!Array.isArray(r?.rows)||r.rows.length>100||!Number.isSafeInteger(r.pendingCount)||r.pendingCount<r.rows.length||typeof r.hasMore!=='boolean'||r.rows.some(x=>!UUID.test(x?.user_id)||x.state!=='pending'||!Number.isSafeInteger(x.version)||x.version<1))return respond({error:'SERVICE_UNAVAILABLE'},503);
  return respond({result:{pendingCount:r.pendingCount,hasMore:r.hasMore,rows:r.rows.map(x=>({user_id:x.user_id,state:'pending',version:x.version,requestedAt:x.requestedAt??null}))}},200);
 }catch{return respond({error:'SERVICE_UNAVAILABLE'},503)}
});
