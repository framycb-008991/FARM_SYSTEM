// Run against a locally patched Portal js/farm.js with Node 22+.
// All identities, records, API results and sessions are synthetic in memory.
// No live requests or persistent writes occur.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const {farm,validPayload}=await import(pathToFileURL(resolve(process.argv[2] || 'js/farm.js')).href);
const farmOrigin='https://framycb-008991.github.io';
const gateway='https://vjzpljgenxmurntkymho.supabase.co/functions/v1/tcms-farm';
const ctx={user_id:'synthetic-user',can_enter:true,module_eligibility:{farm:true}};
let sid='test-session-a', authChange, click, receive, opened, unsubscribed=false;
const posted=[], calls=[];
const syntheticToken=()=>`test.${Buffer.from(JSON.stringify({session_id:sid})).toString('base64url')}.test`;
const client={auth:{
 getSession:async()=>({data:{session:{user:{id:ctx.user_id},access_token:syntheticToken()}}}),
 onAuthStateChange:fn=>{authChange=fn;return {data:{subscription:{unsubscribe(){unsubscribed=true;}}}};}
}};
const child={
 closed:false,
 location:{replace:url=>{opened=url;}},
 postMessage:(data,origin)=>posted.push({data,origin}),
 close(){this.closed=true;}
};
global.window={open:()=>child,
 addEventListener:(name,fn)=>{if(name==='message')receive=fn;},
 removeEventListener:()=>{}};
global.fetch=async(url,options)=>{
 assert.equal(url,gateway);
 assert.equal(options.redirect,'error');
 assert.equal(options.credentials,'omit');
 assert.equal(options.cache,'no-store');
 assert.equal(options.headers.Authorization,'Bearer '+syntheticToken());
 calls.push(JSON.parse(options.body));
 return Response.json({result:{record:{id:'synthetic-response',version:1}}});
};

const request=(operation,payload,overrides={})=>({
 source:child,origin:farmOrigin,
 data:{module:'TCMS3',version:1,type:'tcms.module.request',id:crypto.randomUUID(),operation,payload},
 ...overrides
});
const data={collection:'fieldReports',id:crypto.randomUUID(),fieldId:'fixture-field',reportType:'harvest',qtyKg:12,notes:'Synthetic fixture, never sent'};
assert(validPayload('dashboard.record.submit',data));
assert(!validPayload('dashboard.record.submit',{...data,technicianId:'forged-actor'}));
assert(!validPayload('dashboard.record.submit',{...data,qtyKg:-1}));

farm.bind({addEventListener:(_,fn)=>click=fn},client,ctx,()=>true);
await click();
assert.equal(opened,'https://framycb-008991.github.io/FARM_SYSTEM/dashboard/');
assert.equal(typeof receive,'function');

// Untrusted windows, origins, payloads and operations do not reach the gateway.
await receive(request('dashboard.record.submit',data,{origin:'https://example.invalid'}));
await receive(request('dashboard.record.submit',data,{source:{}}));
await receive(request('dashboard.record.submit',{...data,submittedBy:'forged'}));
await receive(request('access.decide',{}));
assert.equal(calls.length,0);

// An allowed request forwards exact operation/payload to the named gateway.
const allowed=request('dashboard.record.submit',data);
await receive(allowed);
assert.deepEqual(calls,[{operation:'dashboard.record.submit',payload:data}]);
assert.equal(posted.length,1);
assert.equal(posted[0].origin,farmOrigin);
assert.equal(posted[0].data.id,allowed.data.id);
assert.equal(posted[0].data.ok,true);
assert(!JSON.stringify(posted).includes(syntheticToken()),'Credentials must not enter messages');

// A replaced login cannot reuse the original broker's authorization.
sid='test-session-b';
await receive(request('points.read',{}));
assert.equal(calls.length,1);
assert.equal(posted.at(-1).data.ok,false);

// Central logout invalidates the child; subsequent messages do not invoke gateway.
authChange('SIGNED_OUT',null);
assert(unsubscribed);
assert.equal(posted.at(-1).data.type,'tcms.module.closed');
assert.equal(posted.at(-1).origin,farmOrigin);
await receive(request('points.read',{}));
assert.equal(calls.length,1);
child.closed=true;
console.log('PASS: exact request forwarding; payload/origin/window rejection; session replacement; logout; no token in messages (synthetic only)');
