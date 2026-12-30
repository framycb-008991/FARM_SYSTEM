import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const source=fs.readFileSync(new URL('../functions/tcms-farm/index.ts',import.meta.url),'utf8');
const origin='https://portal.example.test', issuer='https://issuer.example.test', actor='123e4567-e89b-12d3-a456-426614174000';
const env={TCMS_PORTAL_ORIGIN:origin,TCMS_PORTAL_CONTEXT_URL:'https://context.example.test/validate',TCMS_PORTAL_ISSUER:issuer,SUPABASE_URL:'https://farm.example.test',SUPABASE_SERVICE_ROLE_KEY:'test-server-only'};
const session={issuer,userId:actor,active:true,passwordChangeRequired:false,globalLocked:false};
let handler; globalThis.Deno={env:{get:key=>env[key]},serve:fn=>{handler=fn}};vm.runInThisContext(source);
let calls=[],identity=session,denial=null,rpcResult={state:'approved'};
globalThis.fetch=async (url,options)=>{calls.push({url,options});if(url===env.TCMS_PORTAL_CONTEXT_URL)return denial?Response.json({error:denial},{status:403}):Response.json(identity);return Response.json(rpcResult)};
function req(body,headers={}){return new Request('https://farm.example.test/tcms-farm',{method:'POST',headers:{origin,authorization:'Bearer central-token','content-type':'application/json',...headers},body:JSON.stringify(body)})}
test('health without config is safe',async()=>{const old=env.SUPABASE_SERVICE_ROLE_KEY;delete env.SUPABASE_SERVICE_ROLE_KEY;const r=await handler(new Request('https://farm.example.test/tcms-farm'));assert.equal(r.status,503);assert.equal((await r.json()).configured,false);env.SUPABASE_SERVICE_ROLE_KEY=old});
test('forged origin blocked before dependencies',async()=>{calls=[];assert.equal((await handler(req({operation:'access.status'},{origin:'https://attacker.test'}))).status,403);assert.equal(calls.length,0)});
test('missing bearer blocked',async()=>{calls=[];assert.equal((await handler(req({operation:'access.status'},{authorization:''}))).status,401);assert.equal(calls.length,0)});
test('arbitrary operation blocked',async()=>{calls=[];assert.equal((await handler(req({operation:'execute_sql'}))).status,400);assert.equal(calls.length,0)});
test('wrong identity issuer blocked',async()=>{identity={...session,issuer:'wrong'};calls=[];assert.equal((await handler(req({operation:'access.status'}))).status,401);assert.equal(calls.length,1);identity=session});
test('disabled account blocked',async()=>{identity={...session,active:false};calls=[];assert.equal((await handler(req({operation:'plots.read'}))).status,403);assert.equal(calls.length,1);identity=session});
test('mandatory password change blocked',async()=>{identity={...session,passwordChangeRequired:true};calls=[];assert.equal((await handler(req({operation:'plots.read'}))).status,403);assert.equal(calls.length,1);identity=session});
test('actor is server verified and central token is not forwarded to RPC',async()=>{calls=[];rpcResult={state:'approved'};const r=await handler(req({operation:'access.status',payload:{actor:'attacker',role:'admin'}}));assert.equal(r.status,200);const payload=JSON.parse(calls[1].options.body);assert.equal(payload.p_actor,actor);assert.equal(payload.p_issuer,issuer);assert.equal(calls[1].options.headers.authorization,'Bearer test-server-only');assert.equal(calls[0].options.headers.authorization,'Bearer central-token');assert.equal((await r.json()).result.state,'approved')});
test('local denial and conflict returned distinctly',async()=>{rpcResult={error:'ACCESS_DENIED'};assert.equal((await handler(req({operation:'plots.read'}))).status,403);rpcResult={error:'CONFLICT'};assert.equal((await handler(req({operation:'plots.update'}))).status,409);rpcResult={state:'approved'}});
test('oversized payload blocked before dependencies',async()=>{calls=[];assert.equal((await handler(req({operation:'access.status',payload:{text:'x'.repeat(262145)}}))).status,400);assert.equal(calls.length,0)});

test('documented production central default fails closed without bearer',async()=>{const keys=['TCMS_PORTAL_ORIGIN','TCMS_PORTAL_CONTEXT_URL','TCMS_PORTAL_ISSUER'];const saved=keys.map(k=>env[k]);keys.forEach(k=>delete env[k]);try{const r=await handler(new Request('https://farm.example.test/tcms-farm'));assert.equal(r.status,200);assert.equal((await r.json()).configured,true);assert.equal((await handler(new Request('https://farm.example.test/tcms-farm',{method:'POST',headers:{origin:'https://fernandocossa-bot.github.io','content-type':'application/json'},body:'{}'}))).status,401);}finally{keys.forEach((k,i)=>env[k]=saved[i])}});

test('dashboard snapshot derives actor from central verifier, never from role payload',async()=>{calls=[];rpcResult={module:'TCMS3',role:'farm_technician',records:{}};const r=await handler(req({operation:'dashboard.snapshot',payload:{role:'administrator',userId:'forged'}}));assert.equal(r.status,200);const request=JSON.parse(calls[1].options.body);assert.equal(request.p_actor,actor);assert.equal(request.p_operation,'dashboard.snapshot');assert.equal(request.p_payload.role,'administrator');});

test('central task requests use verified identity and service-only workspace RPC',async()=>{calls=[];identity=session;rpcResult={tasks:[],targetRoles:[],points:[],assignees:[]};const r=await handler(req({operation:'tasks.read',payload:{role:'operations_support_lead'}}));assert.equal(r.status,200);assert(calls[1].url.endsWith('/tcms3_workspaces'));const p=JSON.parse(calls[1].options.body);assert.equal(p.p_actor,actor);assert.equal(p.p_issuer,issuer);assert.equal(p.p_operation,'tasks.read');assert.equal(p.p_global_locked,false);rpcResult={state:'approved'}});
test('central forecast denied before sending any data to external provider if authorization fails',async()=>{calls=[];identity=session;rpcResult={error:'ACCESS_DENIED'};const r=await handler(req({operation:'environment.forecast',payload:{role:'driver'}}));assert.equal(r.status,403);assert.equal(calls.length,2);assert.equal(JSON.parse(calls[1].options.body).p_operation,'environment.authorize');rpcResult={state:'approved'}});

test('authorized central forecast uses the fixed rounded Ponto C reference without any credentials',async()=>{const originalFetch=globalThis.fetch;calls=[];identity=session;rpcResult={allowed:true};const time='2026-12-27T00:00:00Z';globalThis.fetch=async(url,options)=>{if(url.startsWith('https://api.met.no/')){calls.push({url,options});return Response.json({properties:{meta:{updated_at:time},timeseries:[{time,data:{instant:{details:{air_temperature:25,wind_speed:2}},next_6_hours:{summary:{symbol_code:'fair_day'},details:{precipitation_amount:0}}}}]}})}return originalFetch(url,options)};try{const r=await handler(req({operation:'environment.forecast',payload:{role:'production_manager',lat:80,lon:80}}));assert.equal(r.status,200);const data=(await r.json()).result;assert.equal(data.region,'Mecuzi · Ponto C (approximate)');assert.equal(data.forecast[0].maxC,25);const provider=calls.filter(c=>c.url.startsWith('https://api.met.no/'));assert.equal(provider.length,1);assert.equal(provider[0].url,'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=-19.34&lon=34.24');assert.equal(provider[0].options.headers.authorization,undefined);assert.equal(provider[0].options.headers.apikey,undefined)}finally{globalThis.fetch=originalFetch;rpcResult={state:'approved'}}});

test('verified assignment inbox stages Portal targets before the owner queue, never browser targets',async()=>{
 const oldFetch=globalThis.fetch,oldIssuer=env.TCMS_PORTAL_ISSUER,oldIdentity=identity;
 const central='https://yvrrfedbaugqfgrvnmar.supabase.co/auth/v1',inbox='https://yvrrfedbaugqfgrvnmar.supabase.co/functions/v1/farm-assignment-inbox',target='123e4567-e89b-42d3-a456-426614174099';
 env.TCMS_PORTAL_ISSUER=central;identity={...session,issuer:central};calls=[];
 globalThis.fetch=async(url,options)=>{calls.push({url,options});if(url===env.TCMS_PORTAL_CONTEXT_URL)return Response.json(identity);if(url===inbox)return Response.json({rows:[{user_id:target,name:'Synthetic'}, {user_id:target}]});if(url.endsWith('/tcms3_stage_assignments'))return Response.json(1);return Response.json([{user_id:target,state:'pending',version:1}]);};
 try{
  for(const payload of [{includeExisting:true},{}]){
   calls=[];const resp=await handler(req({operation:'access.review',payload}));
   assert.equal(resp.status,200);const row=(await resp.json()).result[0];assert.equal(row.state,'pending');assert.equal(row.portalIdentityVerified,true);assert.equal(row.portalDisplayName,'Synthetic');
   assert.equal(calls.length,4);assert.equal(calls[1].url,inbox);assert.equal(calls[1].options.headers.authorization,'Bearer central-token');
   assert(calls[2].url.endsWith('/tcms3_stage_assignments'));assert.deepEqual(JSON.parse(calls[2].options.body),{p_actor:actor,p_issuer:central,p_targets:[target,target]});
   assert.equal(calls[2].options.headers.authorization,'Bearer test-server-only');assert(calls[3].url.endsWith('/tcms3_dispatch'));
  }
  calls=[];await handler(req({operation:'access.status'}));assert.equal(calls.length,2);
  calls=[];await handler(req({operation:'access.review',payload:{includeExisting:true,targets:['forged']}}));assert.equal(calls.length,2);
  calls=[];identity={...identity,globalLocked:true};await handler(req({operation:'access.review',payload:{includeExisting:true}}));assert.equal(calls.length,2);assert.equal(JSON.parse(calls[1].options.body).p_global_locked,true);
 }finally{globalThis.fetch=oldFetch;env.TCMS_PORTAL_ISSUER=oldIssuer;identity=oldIdentity;}
});
test('unavailable, denied or malformed assignment feed preserves existing review and never stages unverified IDs',async()=>{
 const oldFetch=globalThis.fetch,oldIssuer=env.TCMS_PORTAL_ISSUER,oldIdentity=identity,central='https://yvrrfedbaugqfgrvnmar.supabase.co/auth/v1';
 env.TCMS_PORTAL_ISSUER=central;identity={...session,issuer:central};
 try{for(const response of [()=>Response.json({}, {status:403}),()=>Response.json({rows:[{user_id:'forged'}]}),()=>Response.json({rows:[null]}),()=>{throw Error('down')}]){
  calls=[];globalThis.fetch=async(url,options)=>{calls.push({url,options});if(url===env.TCMS_PORTAL_CONTEXT_URL)return Response.json(identity);if(url.endsWith('/farm-assignment-inbox'))return response();return Response.json([{user_id:actor,state:'pending',version:1}]);};
  const r=await handler(req({operation:'access.review',payload:{includeExisting:true}}));assert.equal(r.status,200);assert.equal((await r.json()).result.length,1);assert(!calls.some(x=>x.url.endsWith('/tcms3_stage_assignments')));
 }}finally{globalThis.fetch=oldFetch;env.TCMS_PORTAL_ISSUER=oldIssuer;identity=oldIdentity;}
});
