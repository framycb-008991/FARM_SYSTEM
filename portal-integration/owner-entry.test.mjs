import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../docs/owner.js',import.meta.url),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
function fixture({hash='',verified=true,otpStatus=200}={}){
 const fields=new Map(),calls=[];
 const el=id=>{if(!fields.has(id))fields.set(id,{id,value:'',hidden:false,disabled:false,handlers:{},reportValidity:()=>true,addEventListener(event,fn){this.handlers[event]=fn;}});return fields.get(id);};
 const window={addEventListener(){}},document={getElementById:el,querySelectorAll:()=>[],documentElement:{}};
 const fetch=async(url,options)=>{calls.push({url,method:options.method,body:options.body});
 if(url.includes('/auth/v1/otp?'))return Response.json({}, {status:otpStatus});
 if(url.includes('grant_type=password'))return Response.json({access_token:'test-session'});
 if(url.includes('tcms-farm-owner')&&JSON.parse(options.body).operation==='dashboard.check')return Response.json({module:'TCMS3',ownerKind:'module_owner',verified:true,dashboardReady:true,roleCount:12});
 if(url.includes('tcms-farm-owner'))return Response.json(verified?{module:'TCMS3',ownerKind:'module_owner',verified:true}:{error:'ACCESS_DENIED'},{status:verified?200:403});
 return Response.json({});};
 vm.runInNewContext(source,{window,document,fetch,location:{hash,search:'',pathname:'/FARM_SYSTEM/owner.html'},history:{replaceState(){}},URLSearchParams,AbortSignal,encodeURIComponent});
 const submit=async(id,submitter)=>el(id).handlers.submit({preventDefault(){},target:el(id),submitter});
 return {el,calls,submit};
}
test('password sign-in verifies owner before granting entry, no email request',async()=>{const f=fixture();f.el('ownerEmail').value='test@example.test';f.el('ownerPassword').value='test-password';await f.submit('ownerForm',f.el('passwordLogin'));assert.equal(f.calls.length,2);assert(f.calls[0].url.includes('grant_type=password'));assert(f.calls[1].url.includes('tcms-farm-owner'));assert.equal(f.el('ownerPassword').value,'');assert.equal(f.el('setupPassword').hidden,true);assert.equal(f.el('signOut').hidden,false)});
test('owner denial never displays password setup',async()=>{const f=fixture({verified:false,hash:'#access_token=test&token_type=bearer&type=magiclink'});await tick();assert.equal(f.el('setupPassword').hidden,true);assert.equal(f.el('signOut').hidden,true);assert.equal(f.calls.length,1)});
test('verified email owner may set a password only after fresh authorization check',async()=>{const f=fixture({hash:'#access_token=test&token_type=bearer&type=magiclink'});await tick();assert.equal(f.el('setupPassword').hidden,false);f.el('newPassword').value='a-unique-test-password';f.el('confirmPassword').value='a-unique-test-password';await f.submit('setupPassword');assert.equal(f.calls[1].url.includes('tcms-farm-owner'),true);assert.equal(f.calls[2].method,'PUT');assert.equal(f.calls[2].url.endsWith('/auth/v1/user'),true);assert.equal(f.el('setupPassword').hidden,true);assert.equal(f.el('newPassword').value,'');assert.equal(f.el('confirmPassword').value,'')});
test('email rejection or rate limit is not presented as delivery',async()=>{const f=fixture({otpStatus:429});f.el('ownerEmail').value='test@example.test';await f.submit('ownerForm',f.el('send'));assert.match(f.el('ownerStatus').textContent,/temporarily limited/);assert.equal(JSON.parse(f.calls[0].body).create_user,false)});


test('dashboard check remains hidden until owner verified and displays only readiness',async()=>{const f=fixture({hash:'#access_token=test&token_type=bearer&type=magiclink'});await tick();assert.equal(f.el('dashboardCheck').hidden,false);await f.el('dashboardCheck').handlers.click();assert.equal(JSON.parse(f.calls[1].body).operation,'dashboard.check');assert.match(f.el('ownerStatus').textContent,/12 original role views authorized/);await f.el('signOut').handlers.click();assert.equal(f.el('dashboardCheck').hidden,true);});
