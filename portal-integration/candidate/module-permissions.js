import {farm} from './farm.js?v=farm29';
import {node,field,rawNode,api} from './modules.js?v=20261130-permissions1';
import {imsRequest} from './ims.js?v=20261130-permissions1';
import {logisticsRequest} from './logistics.js?v=20261130-permissions1';
import {educationRequest} from './education-request.js?v=20261209-delivery1';
export function managedModules(owner,ims,warehouse,transport,education,farmState,purchase){
 const all=[['transport','Transportation',transport],['warehouse','Item Movement (Warehouse)',warehouse?.allowed===true&&warehouse?.level===4],['ims','Information Management System',ims?.allowed===true&&ims?.is_admin===true],['education','Education & Vocational Training',education?.allowed===true&&education?.roles?.includes('administrator')===true],['farm','Farm Management',farmState?.allowed===true&&farmState?.is_admin===true],['procurement','Procurement',purchase?.allowed===true&&purchase?.permissions?.admin===true]];
 return all.filter(x=>owner||x[2]);
}
export async function renderModulePermissions(root,client,context,active,transportRenderer){
 const owner=context.platform_role==='system_owner';
 const [ims,warehouse,transport,education,farmResult,purchase]=await Promise.allSettled([imsRequest(client,'access'),logisticsRequest(client,'access'),api(client,'directory',{offset:0}),educationRequest(client),farm.access(client,context),import('./procurement.js?v=tcms11').then(m=>m.procurementRequest(client))]);
 if(!active())return;
 const options=managedModules(owner,ims.value,warehouse.value,transport.status==='fulfilled',education.value,farmResult.value,purchase.value);
 root.replaceChildren();
 if(!options.length){root.append(node('p','No module administration access is assigned to your account.'));return;}
 const filters=node('fieldset');filters.className='permission-filters';
 const grid=node('div');grid.className='assignment-grid';
 const reset=node('button','Clear filters');reset.type='button';
 filters.append(node('legend','Filter by module'),node('p','Select one or more modules to compare access. Filters do not change permissions.'),grid,reset);
 const empty=node('p','Select a module to view permissions.');empty.setAttribute('role','status');
 root.append(filters,empty);
 const controls=[];
 function update(){
   empty.hidden=controls.some(x=>x.checked);
   reset.disabled=!empty.hidden;
 }
 reset.addEventListener('click',()=>{for(const box of controls)if(box.checked){box.checked=false;box.onchange();}});
 const tasks=[];
 for(const chosen of options){
  const box=node('input');box.type='checkbox';box.value=chosen[0];box.checked=['#farm','#procurement'].includes(globalThis.location?.hash)?chosen[0]===globalThis.location.hash.slice(1):controls.length===0;
  const label=node('label');label.append(box,node('span',chosen[1]));grid.append(label);controls.push(box);
  const panel=node('section');panel.className='permission-results';panel.id='results-'+chosen[0];box.setAttribute('aria-controls',panel.id);root.append(panel);
  let revision=0;
  box.onchange=()=>{
    update();panel.hidden=!box.checked;
    if(box.checked)return draw();
    revision++;panel.replaceChildren();
  };
  tasks.push(box.onchange());
  async function draw(){
   const current=++revision,live=()=>active()&&box.checked&&current===revision;
   panel.replaceChildren();
  panel.append(node('h2',chosen[1]));
  if(!chosen[2]){panel.append(node('p','Administration is unavailable or has not been assigned in this module.'));return;}
  if(chosen[0]==='procurement'){
    const open=node('a','Manage Procurement permissions');open.href='./procurement-launch.html';open.className='nav-action';panel.append(open);return;
  }
  if(chosen[0]==='farm'){
    panel.append(node('p','Farm access requests and production-point permissions. Protected owner identities cannot be changed here.'));
    const open=node('button','Open module →');
    farm.bind(open,client,context,live);
    const queue=node('section');panel.append(queue);
    try{
      const state=await farm.access(client,context);
      if(!state?.is_admin)throw Error();
      const rows=await farm.call(client,context,'access.review',state.protectedOwner?{includeExisting:true}:{});
      const points=rows.length&&state.canDecide?await farm.call(client,context,'points.read'):[];
      if(!live())return;
      if(!rows.length)queue.append(node('p','No access requests or manageable members.'));
      for(const row of rows){
        const form=node('form');
        form.id='farm-'+row.user_id;
        form.append(rawNode('p',row.user_id+' · '+row.state));
        if(!state.canDecide){queue.append(form);continue;}
        const roles=[['reader','Reader'],['farm_technician','Farm technician'],['production_manager','Production manager']];
        if(state.protectedOwner)roles.push(...[['administrator','Administration & Audit'],['top_management','Top Management'],['farm_coordinator','Farm Coordinator'],['production_point_supervisor','Production Point Supervisor'],['admin_manager','Administrative Manager'],['finance_compliance_lead','Finance & Compliance Lead'],['operations_support_lead','Operations Supervisor'],['hr_facility_lead','HR Supervisor'],['facilities_supervisor','Facilities Supervisor'],['driver','Driver'],['warehouse_assistant','Warehouse Assistant'],['cook','Cook'],['cleaning_assistant','Cleaning Assistant'],['maintenance_technician','Maintenance Technician'],['system_auditor','System Auditor']]);
        const role=field(form,'role','Role',{choices:roles});if(row.role&&roles.some(x=>x[0]===row.role))role.value=row.role;
        const scope=node('fieldset');
        scope.append(node('legend',({pt:'Pontos de produção',zh:'生產據點'})[document.documentElement.lang.split('-')[0]]||'Production points'));
        const checks=points.map(point=>{
          const label=node('label'),box=node('input');
          box.type='checkbox';box.value=point.id;box.checked=Array.isArray(row.productionPointIds)&&row.productionPointIds.includes(point.id);
          box.style.cssText='width:1.1rem;height:1.1rem;min-height:0;margin-right:.5rem';
          label.append(box,rawNode('span',point.name));scope.append(label);return box;
        });
        form.append(scope);
        const reason=field(form,'reason','Reason for change',{required:true,maxLength:500});
        const approve=node('button',row.state==='approved'?'Save role & points':'Approve'),reject=node('button',row.state==='approved'?'Revoke':'Reject');
        approve.disabled=!checks.some(box=>box.checked);
        scope.onchange=()=>{approve.disabled=!checks.some(box=>box.checked);};
        form.append(approve,reject);queue.append(form);
        form.onsubmit=async event=>{
          event.preventDefault();
          if(!live()||reject.disabled||!reason.value.trim()||!event.submitter||event.submitter===approve&&approve.disabled)return;
          approve.disabled=reject.disabled=true;
          const state=event.submitter===approve?'approved':row.state==='approved'?'revoked':'rejected';
          try{
            const decision=await farm.call(client,context,'access.decide',{userId:row.user_id,version:row.version,state,reason:reason.value.trim(),...(state==='approved'?{role:role.value,productionPointIds:checks.filter(box=>box.checked).map(box=>box.value)}:{})});
            if(decision.state!==state)throw Error();
            if(live())await draw();
          }catch{if(live())form.replaceChildren(node('p','Delivery not confirmed. Retry.'));}
        };
      }
    }catch{if(live())queue.append(node('p','Delivery not confirmed. Retry.'));}
    if(!live())return;
    panel.append(node('p','Changes are saved and checked in the selected module.'),open);
    return;
  }
  if(chosen[0]==='transport'){await transportRenderer(panel,live);return;}
  if(chosen[0]==='education'){panel.append(node('p','Review Education roles in the Education module.'));const open=node('a','Open module →');open.href='./education.html';open.className='nav-action';panel.append(open);return;}
  const request=chosen[0]==='ims'?(a,p)=>imsRequest(client,a,p):(a,p)=>logisticsRequest(client,a,p);
  const isIMS=chosen[0]==='ims';
  const message=node('p','Loading permissions…');message.setAttribute('role','status');panel.append(message);
  try{
   const rows=await request(isIMS?'access_queue':'queue');if(!live())return;
   const roles=isIMS?(await request('access_roles')).map(r=>[r.code,r.name]):[['VIEWER','Viewer'],['OPERATOR','Operator'],['MANAGER','Manager'],['ADMIN','Administrator']];
   if(!live())return;message.textContent='';
   panel.append(node('p','Changes are saved and checked in the selected module.'));
   const refresh=node('button','Refresh user permissions');refresh.type='button';refresh.addEventListener('click',draw);panel.append(refresh);
   for(const row of rows){
    const id=isIMS?row.user_id:row.portal_id;
    const card=node('article');card.append(rawNode('h3',row.requester_label||row.display_name||id),rawNode('p',row.email||id),node('p',row.status));panel.append(card);
    const currentRole=node('p');
    const assigned=row.status==='approved'&&row.role_code&&(!isIMS||row.active!==false);
    currentRole.append(node('strong','Role'),node('span',' · '),assigned?rawNode('span',roles.find(r=>r[0]===row.role_code)?.[1]||row.role_code):node('span','No active role'));
    card.append(currentRole);
    if(id===context.user_id||row.protected_owner||id==='d053b3a4-72fb-484e-8a76-20a911f5875e'){card.append(node('p','Protected account'));continue;}
    const form=node('form');form.id='module-access-'+chosen[0]+'-'+id;
    const decision=field(form,'decision','Decision',{choices:[['approved','Approve / update role'],['rejected','Reject request'],['revoked','Revoke access']]});
    const role=field(form,'role','Role',{choices:roles,value:row.role_code||roles[0][0]});
    const reason=field(form,'reason','Reason for decision',{required:true,minLength:5,maxLength:500});
    const save=node('button','Save access decision');save.type='submit';form.append(save);const details=node('details');details.append(node('summary','Manage permissions'),form);card.append(details);
    form.addEventListener('submit',async e=>{
     e.preventDefault();if(!live()||save.disabled)return;save.disabled=true;
     try{
      await request(isIMS?'access_decide':'decide',isIMS?{user_id:id,version:row.version,status:decision.value,role_code:role.value,reason:reason.value.trim()}:{portal_id:id,version:row.version,status:decision.value,role:role.value,reason:reason.value.trim()});
      if(live())await draw();
     }catch(error){if(live()){message.textContent=error.message;save.disabled=false;}}
    });
   }
  }catch(error){if(live()){panel.replaceChildren(node('p','Unable to verify module administration access.'));}}
 }
 }
 await Promise.all(tasks);
}
