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
