const launchUrl='https://framycb-008991.github.io/FARM_SYSTEM/';
const dashboardUrl=new URL('dashboard/',launchUrl).href;
const origin=new URL(launchUrl).origin;
const gateway='https://vjzpljgenxmurntkymho.supabase.co/functions/v1/tcms-farm';
const operations=new Set(['access.status','access.request','points.read','plots.read','plots.create','plots.update','access.review','dashboard.snapshot','dashboard.record.submit','dashboard.record.review','role.profile.read','role.profile.save','staff.directory.read','staff.directory.create','tasks.read','tasks.create','tasks.transition','executive.summary','environment.forecast','environment.imagery']);
export const farmRoles=['top_management','farm_coordinator','production_manager','production_point_supervisor','farm_technician','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','facilities_supervisor','driver','warehouse_assistant','cook','cleaning_assistant','maintenance_technician','administrator','system_auditor'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const permitted=(p,keys)=>Object.keys(p).every(k=>keys.includes(k));
export function validPayload(op,p={},panel=false){
 if(!plain(p)||new TextEncoder().encode(JSON.stringify(p)).length>240000)return false;
 if(op==='access.decide')return panel&&permitted(p,['userId','version','state','role','reason','productionPointIds'])&&uuid.test(p.userId||'')&&Number.isSafeInteger(p.version)&&p.version>0&&['approved','rejected','suspended','revoked'].includes(p.state)&&typeof p.reason==='string'&&p.reason.trim().length>0&&p.reason.length<=500&&(p.state!=='approved'||(['reader',...farmRoles].includes(p.role)&&Array.isArray(p.productionPointIds)&&p.productionPointIds.length>=1&&p.productionPointIds.length<=100&&p.productionPointIds.every(v=>typeof v==='string'&&uuid.test(v))));
 if(op==='access.review')return permitted(p,panel?['includeExisting']:[])&&(p.includeExisting===undefined||typeof p.includeExisting==='boolean');
 if(op==='dashboard.snapshot')return permitted(p,['role'])&&(p.role===undefined||farmRoles.includes(p.role));
 if(op==='plots.create'||op==='plots.update')return permitted(p,['id','productionPointId','name','status','geometry','crop','style','expectedVersion'])&&typeof p.id==='string'&&p.id.length<=128&&(!p.productionPointId||uuid.test(p.productionPointId));
 if(op==='dashboard.record.submit')return permitted(p,['collection','id','fieldId','reportType','qtyKg','notes','harvestDate','cycleId','data','formId'])&&uuid.test(p.id||'')&&typeof p.collection==='string';
 if(op==='dashboard.record.review')return permitted(p,['collection','id','decision','expectedVersion','assigneeKey'])&&typeof p.id==='string'&&p.id.length<=128&&Number.isSafeInteger(p.expectedVersion)&&p.expectedVersion>0;
 if(op==='role.profile.save')return permitted(p,['role','expectedVersion','indicators'])&&farmRoles.includes(p.role)&&Number.isSafeInteger(p.expectedVersion)&&Array.isArray(p.indicators)&&p.indicators.length<=12;
 if(op==='staff.directory.read')return permitted(p,['offset'])&&(p.offset===undefined||Number.isSafeInteger(p.offset)&&p.offset>=0);
 if(op==='staff.directory.create')return permitted(p,['id','fullName','email','phone','requestedRole'])&&uuid.test(p.id||'')&&farmRoles.includes(p.requestedRole);
 const scoped={'tasks.read':['role','status','page','search','scope','offset','filter'],'tasks.create':['role','id','title','detail','targetRole','pointId','startDate','dueDate','priority','assigneeId'],'tasks.transition':['role','id','expectedVersion','action','note','startDate','dueDate'],'executive.summary':['role','from','to'],'environment.forecast':['role'],'environment.imagery':['role']};
 if(Object.hasOwn(scoped,op))return permitted(p,scoped[op])&&farmRoles.includes(p.role);
 return operations.has(op)&&Object.keys(p).length===0;
}
const identity=s=>s.user.id+':'+JSON.parse(atob(s.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).session_id;
async function session(client,ctx){
 const {data:{session:s},error}=await client.auth.getSession();
 if(error||!s||s.user.id!==ctx.user_id||ctx.can_enter!==true||ctx.module_eligibility?.farm===false||identity(s).endsWith(':undefined'))throw Error();
 return s;
}
async function call(client,ctx,operation,payload={},pin){
 // Decisions remain exclusively in the authenticated Portal permissions panel; never in a child.
 if(!validPayload(operation,payload,true))throw Error();
 const s=await session(client,ctx);
 const expected=pin||identity(s);
 if(identity(s)!==expected)throw Error();
 const r=await fetch(gateway,{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',
 headers:{Authorization:'Bearer '+s.access_token,'Content-Type':'application/json'},
 body:JSON.stringify({operation,payload}),signal:AbortSignal.timeout(8500)});
 const data=await r.json();
 if(!r.ok||data.result==null||identity(await session(client,ctx))!==expected)throw Error();
 return data.result;
}
export function validRequest(e,child){
 const d=e.data;
 return e.source===child&&e.origin===origin&&d?.module==='TCMS3'&&d.version===1&&d.type==='tcms.module.request'&&
 typeof d.id==='string'&&uuid.test(d.id)&&operations.has(d.operation)&&validPayload(d.operation,d.payload??{},false);
}
let disconnect;
function bind(button,client,ctx,active){
 button.type='button';
 button.addEventListener('click',async()=>{
  if(!active())return;
  disconnect?.();
  const child=window.open('about:blank','_blank');
  if(!child)return alert('Allow pop-ups to open Farm.');
  let stopped=false,pin,busy=false,subscription;
  const send=data=>child.postMessage({...data,module:'TCMS3',version:1},origin);
  function stop(){
   if(stopped)return;
   stopped=true;
   clearInterval(timer);subscription?.unsubscribe();
   window.removeEventListener('message',receive);window.removeEventListener('pagehide',stop);
   if(!child.closed)send({type:'tcms.module.closed'});
  }
  async function receive(e){
   if(stopped||!validRequest(e,child))return;
   if(busy){send({type:'tcms.module.response',id:e.data.id,ok:false,error:'BUSY'});return;}
   if(!active()){stop();return;}
   busy=true;
   const response={type:'tcms.module.response',id:e.data.id};
   try{
    const result=await call(client,ctx,e.data.operation,e.data.payload??{},pin);
    if(!stopped&&active())send({...response,ok:true,result});
   }catch{if(!stopped)send({...response,ok:false,error:'SERVICE_UNAVAILABLE'});}
   finally{busy=false;}
  }
  const timer=setInterval(()=>{if(child.closed)stop();},2000);
  disconnect=stop;
  window.addEventListener('pagehide',stop);
  try{
   pin=identity(await session(client,ctx));
   if(stopped||!active())throw Error();
   subscription=client.auth.onAuthStateChange((_,s)=>{if(!s||identity(s)!==pin)stop();}).data.subscription;
   window.addEventListener('message',receive);
   const status=await call(client,ctx,'access.status',{},pin);
   if(stopped||!active())throw Error();
   child.location.replace(status.state==='approved'&&status.dashboardRole?dashboardUrl:launchUrl);
  }catch{stop();child.close();}
 });
}
async function access(client,ctx){
 if(ctx.module_eligibility?.farm===false)return null;
 const health=await fetch(gateway,{cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(3500)});
 if(!health.ok)throw Error();
 const info=await health.json();
 if(info.configured!==true||info.module!=='TCMS3'||info.version!==1)throw Error();
 const s=await call(client,ctx,'access.status');
 if(s.module!=='TCMS3')throw Error();
 const allowed=s.state==='approved'&&s.permissions?.includes('farm.points.read')===true;
 return {allowed,is_admin:allowed&&s.permissions.includes('farm.access.review'),
  canDecide:allowed&&s.permissions.includes('farm.access.decide'),
  protectedOwner:allowed&&['module_owner','system_owner'].includes(s.ownerKind),status:s.state,dashboardRole:s.dashboardRole??null};
}
export const farm={enabled:true,access,bind,call};
