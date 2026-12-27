import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../docs/owner.js',import.meta.url),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
function fixture({hash='',verified=true,otpStatus=200,standalone=false,expired=false}={}){
 const fields=new Map(),calls=[],events={},messages=[];const expires=new Date(Date.now()+3600000).toISOString(),mode={standaloneActive:standalone,standaloneExpiresAt:expires};
 const el=id=>{if(!fields.has(id))fields.set(id,{id,value:'',hidden:false,disabled:false,handlers:{},reportValidity:()=>true,addEventListener(event,fn){this.handlers[event]=fn;}});return fields.get(id);};
 const child={closed:false,location:{origin:'https://framycb-008991.github.io',pathname:'/FARM_SYSTEM/owner-dashboard/',search:'',hash:''},postMessage(d,o){messages.push({d,o})},close(){this.closed=true},focus(){}};
 const window={addEventListener(k,v){events[k]=v},open(){return child}},document={getElementById:el,querySelectorAll:()=>[],documentElement:{}};
 const fetch=async(url,options)=>{calls.push({url,method:options.method,body:options.body});
 if(url.includes('/auth/v1/otp?'))return Response.json({}, {status:otpStatus});
 if(url.includes('grant_type=password'))return Response.json({access_token:'test-session'});
 if(url.includes('tcms-farm-owner')&&JSON.parse(options.body).operation==='dashboard.check')return Response.json({module:'TCMS3',ownerKind:'module_owner',verified:true,dashboardReady:true,roleCount:12,...mode});
 if(url.includes('tcms-farm-owner')&&JSON.parse(options.body).operation==='dashboard.snapshot')return expired?Response.json({error:'TEMPORARY_MODE_EXPIRED'},{status:403}):Response.json({result:{module:'TCMS3',ownerKind:'module_owner',role:'administrator'},standaloneExpiresAt:expires});
 if(url.includes('tcms-farm-owner')&&JSON.parse(options.body).operation==='plots.create')return expired?Response.json({error:'TEMPORARY_MODE_EXPIRED'},{status:403}):Response.json({result:{plot:{id:'synthetic'}}});
 if(url.includes('tcms-farm-owner'))return Response.json(verified?{module:'TCMS3',ownerKind:'module_owner',verified:true,...mode}:{error:'ACCESS_DENIED'},{status:verified?200:403});
 return Response.json({});};
 vm.runInNewContext(fs.readFileSync(new URL('../docs/owner-training.js',import.meta.url),'utf8'),{window});
 vm.runInNewContext(source,{window,document,fetch,location:{hash,search:'',pathname:'/FARM_SYSTEM/owner.html'},history:{replaceState(){}},URL,URLSearchParams,AbortSignal,encodeURIComponent});
 const submit=async(id,submitter)=>el(id).handlers.submit({preventDefault(){},target:el(id),submitter});
 return {el,calls,submit,events,messages,child};
}
test('password sign-in verifies owner before granting entry, no email request',async()=>{const f=fixture();f.el('ownerEmail').value='test@example.test';f.el('ownerPassword').value='test-password';await f.submit('ownerForm',f.el('passwordLogin'));assert.equal(f.calls.length,2);assert(f.calls[0].url.includes('grant_type=password'));assert(f.calls[1].url.includes('tcms-farm-owner'));assert.equal(f.el('ownerPassword').value,'');assert.equal(f.el('setupPassword').hidden,true);assert.equal(f.el('signOut').hidden,false)});
test('owner denial never displays password setup',async()=>{const f=fixture({verified:false,hash:'#access_token=test&token_type=bearer&type=magiclink'});await tick();assert.equal(f.el('setupPassword').hidden,true);assert.equal(f.el('signOut').hidden,true);assert.equal(f.calls.length,1)});
test('verified email owner may set a password only after fresh authorization check',async()=>{const f=fixture({hash:'#access_token=test&token_type=bearer&type=magiclink'});await tick();assert.equal(f.el('setupPassword').hidden,false);f.el('newPassword').value='a-unique-test-password';f.el('confirmPassword').value='a-unique-test-password';await f.submit('setupPassword');assert.equal(f.calls[1].url.includes('tcms-farm-owner'),true);assert.equal(f.calls[2].method,'PUT');assert.equal(f.calls[2].url.endsWith('/auth/v1/user'),true);assert.equal(f.el('setupPassword').hidden,true);assert.equal(f.el('newPassword').value,'');assert.equal(f.el('confirmPassword').value,'')});
test('email rejection or rate limit is not presented as delivery',async()=>{const f=fixture({otpStatus:429});f.el('ownerEmail').value='test@example.test';await f.submit('ownerForm',f.el('send'));assert.match(f.el('ownerStatus').textContent,/temporarily limited/);assert.equal(JSON.parse(f.calls[0].body).create_user,false)});


test('dashboard check remains hidden until owner verified and displays only readiness',async()=>{const f=fixture({hash:'#access_token=test&token_type=bearer&type=magiclink'});await tick();assert.equal(f.el('dashboardCheck').hidden,false);await f.el('dashboardCheck').handlers.click();assert.equal(JSON.parse(f.calls[1].body).operation,'dashboard.check');assert.match(f.el('ownerStatus').textContent,/operational role views authorized/);await f.el('signOut').handlers.click();assert.equal(f.el('dashboardCheck').hidden,true);});


test('owner-only broker validates exact child, origin, route and operation; forwards no token to child',async()=>{
 const f=fixture({hash:'#access_token=test&token_type=bearer&type=magiclink'});await tick();
 assert.equal(f.el('dashboardLaunch').hidden,false);f.el('dashboardLaunch').handlers.click();
 const d={module:'TCMS3',version:1,type:'tcms.module.request',operation:'dashboard.snapshot',payload:{},id:'123e4567-e89b-42d3-a456-426614174000'};
 const e={origin:'https://framycb-008991.github.io',source:f.child,data:d};
 await f.events.message({...e,origin:'https://evil.example'});await f.events.message({...e,source:{}});await f.events.message({...e,data:{...d,operation:'access.decide'}});await f.events.message({...e,data:{...d,operation:'plots.create'}});await f.events.message({...e,data:{...d,operation:'plots.read'}});
 f.child.location.pathname='/another-project/';await f.events.message(e);f.child.location.pathname='/FARM_SYSTEM/owner-dashboard/';f.child.location.hash='#access_token=synthetic';await f.events.message(e);f.child.location.hash='#/en-GB/dashboard/admin';assert.equal(f.calls.length,1);
 assert.equal(f.messages.length,3);assert(f.messages.every(m=>m.d.ok===false&&!Object.hasOwn(m.d,'result')));
 await f.events.message(e);assert.equal(f.calls.length,2);assert.equal(f.messages.length,4);
 assert.equal(f.messages[3].d.result.ownerKind,'module_owner');assert.equal(f.messages[3].d.result.previewOnly,true);assert.equal(Object.hasOwn(f.messages[3].d.result,'records'),false);assert.equal(JSON.parse(f.calls[1].body).operation,'dashboard.check');assert.equal(JSON.stringify(f.messages).includes('test-session'),false);
 await f.events.message({...e,data:{module:'TCMS3',version:1,type:'tcms.module.logout'}});assert.equal(f.child.closed,true);assert.equal(f.el('dashboardLaunch').hidden,true);
});
test('unverified visitor cannot open dashboard broker',async()=>{const f=fixture();f.el('dashboardLaunch').handlers.click();assert.equal(f.el('dashboardLaunch').hidden,true);assert.equal(f.calls.length,0)});


test('temporary standalone broker forwards only allowlisted operations, never access changes or credentials',async()=>{
 const f=fixture({hash:'#access_token=test&token_type=bearer&type=magiclink',standalone:true});await tick();assert.equal(f.el('dashboardLaunch').textContent,'Open dashboards');assert.equal(f.el('standaloneStatus').hidden,false);f.el('dashboardLaunch').handlers.click();
 const d={module:'TCMS3',version:1,type:'tcms.module.request',operation:'dashboard.snapshot',payload:{},id:'123e4567-e89b-42d3-a456-426614174000'},e={origin:'https://framycb-008991.github.io',source:f.child,data:d};
 await f.events.message({...e,data:{...d,operation:'access.decide'}});assert.equal(f.calls.length,1);
 assert.equal(f.messages[0].d.ok,false);await f.events.message(e);assert.equal(f.messages[1].d.result.previewOnly,false);
 await f.events.message({...e,data:{...d,operation:'plots.create',payload:{id:'synthetic'}}});assert.equal(f.messages[2].d.result.plot.id,'synthetic');assert.equal(JSON.stringify(f.messages).includes('test-session'),false);
});
test('server expiry closes child and reverts to preview without forwarding records',async()=>{const f=fixture({hash:'#access_token=test&token_type=bearer&type=magiclink',standalone:true,expired:true});await tick();f.el('dashboardLaunch').handlers.click();await f.events.message({origin:'https://framycb-008991.github.io',source:f.child,data:{module:'TCMS3',version:1,type:'tcms.module.request',id:'123e4567-e89b-42d3-a456-426614174000',operation:'dashboard.snapshot',payload:{}}});assert.equal(f.child.closed,true);assert.equal(f.el('dashboardLaunch').textContent,'Open dashboard preview');assert.equal(f.messages[0].d.type,'tcms.module.closed')});

test('verified owner training mode loads all fictional employee roles and never forwards writes',async()=>{
 const f=fixture({hash:'#access_token=test&token_type=bearer&type=magiclink',standalone:true});await tick();assert.equal(f.el('trainingLaunch').hidden,false);f.el('trainingLaunch').handlers.click();
 const d={module:'TCMS3',version:1,type:'tcms.module.request',operation:'dashboard.snapshot',payload:{role:'administrator'},id:'123e4567-e89b-42d3-a456-426614174000'},e={origin:'https://framycb-008991.github.io',source:f.child,data:d};
 await f.events.message(e);const s=f.messages.at(-1).d.result;assert.equal(s.training,true);assert.equal(s.ownerOperationalWrites,false);assert.equal(s.roles.length,17);assert.equal(new Set(s.records.employees.map(r=>r.requestedRole)).size,17);assert(s.records.employees.length>17);assert(s.records.employees.every(r=>r.employeeNumber.startsWith('TZ-TEST-')&&r.email.endsWith('@example.invalid')&&!r.phone));
 assert.equal(JSON.stringify(f.calls.map(c=>JSON.parse(c.body))).includes('dashboard.snapshot'),false);
 for(const role of s.roles){await f.events.message({...e,data:{...d,payload:{role}}});const snap=f.messages.at(-1).d.result;assert.equal(snap.role,role);assert(snap.authorizedCollections.some(c=>snap.records[c].length>0));assert.equal(snap.training,true)}
 const before=f.calls.length;for(const operation of ['staff.directory.create','dashboard.record.submit','dashboard.record.review','plots.create','role.profile.save'])await f.events.message({...e,data:{...d,operation,payload:{id:'test'}}});
 assert.equal(f.calls.length,before);
});
