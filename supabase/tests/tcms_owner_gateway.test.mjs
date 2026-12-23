import fs from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const BASE='https://vjzpljgenxmurntkymho.supabase.co',ORIGIN='https://framycb-008991.github.io';
const actor='123e4567-e89b-42d3-a456-426614174000',session='123e4567-e89b-42d3-a456-426614174001';
const realSource=fs.readFileSync(new URL('../functions/tcms-farm-owner/index.ts',import.meta.url),'utf8');
const syntheticHash=createHash('sha256').update(actor).digest('hex');
const source=realSource.replace(/const STANDALONE_OWNER_HASH='[0-9a-f]{64}';/,"const STANDALONE_OWNER_HASH='"+syntheticHash+"';");
const activeTime=Date.parse('2026-12-23T05:00:00Z'),expiry='2026-12-30T04:14:12.000Z';

const jwt=(changes={})=>'e30.'+Buffer.from(JSON.stringify({iss:BASE+'/auth/v1',sub:actor,session_id:session,role:'authenticated',aud:'authenticated',exp:activeTime/1000+300,...changes})).toString('base64url')+'.test';
const setup=(user={id:actor,email_confirmed_at:'2026-12-23T00:00:00Z'},bound=true,authStatus=200,now=activeTime,useRealSource=false)=>{
 let handler;const calls=[];const context={Deno:{env:{get:k=>({SUPABASE_URL:BASE,SUPABASE_SERVICE_ROLE_KEY:'test-only'})[k]},serve:f=>handler=f},atob,Response,Date:class extends Date{static now(){return now}},AbortSignal,TextDecoder,TextEncoder,crypto,Uint8Array,fetch:async(url,opts)=>{calls.push({url,opts});return url.endsWith('/user')?Response.json(user,{status:authStatus}):url.endsWith('/tcms3_dispatch')?Response.json({module:'TCMS3',ownerKind:'module_owner',userId:actor,role:'administrator',roles:['top_management','farm_technician','production_manager','administrator','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','driver','warehouse_assistant','cook','cleaning_assistant'],records:{employees:[{secret:'test synthetic'}]}}):Response.json(bound)}};
 vm.runInNewContext(useRealSource?realSource:source,context);return {calls,handler};
};
const request=(token=jwt(),origin=ORIGIN,body='{}')=>new Request(BASE+'/functions/v1/tcms-farm-owner',{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body});
test('owner verify denies other origin before auth',async()=>{const t=setup();assert.equal((await t.handler(request(jwt(),'https://attacker.example'))).status,403);assert.equal(t.calls.length,0)});
test('central issuer cannot enter owner route',async()=>{const t=setup();assert.equal((await t.handler(request(jwt({iss:'https://central.example/auth/v1'})))).status,401);assert.equal(t.calls.length,0)});
test('forged or expired JWT denied',async()=>{const t=setup({},false,401);assert.equal((await t.handler(request())).status,401);assert.equal(t.calls.length,1);assert.equal((await t.handler(request(jwt({exp:0})))).status,401)});
test('verified but unbound account denied',async()=>{const t=setup({id:actor,email_confirmed_at:'2026-12-23'},false);assert.equal((await t.handler(request())).status,403);assert.equal(t.calls.length,2)});
test('verified user plus current owner binding can verify only',async()=>{const t=setup();const r=await t.handler(request());assert.equal(r.status,200);assert.deepEqual(await r.json(),{module:'TCMS3',ownerKind:'module_owner',verified:true,standaloneActive:true,standaloneExpiresAt:expiry});assert.deepEqual(JSON.parse(t.calls[1].opts.body),{p_actor:actor,p_session:session});assert.equal(t.calls[1].opts.headers.authorization,'Bearer test-only')});
test('unconfirmed email cannot verify',async()=>{const t=setup({id:actor},true);assert.equal((await t.handler(request())).status,403);assert.equal(t.calls.length,1)});


test('dashboard check only returns readiness, not private data',async()=>{const t=setup();const r=await t.handler(request(jwt(),ORIGIN,JSON.stringify({operation:'dashboard.check'})));assert.equal(r.status,200);assert.deepEqual(await r.json(),{module:'TCMS3',ownerKind:'module_owner',verified:true,dashboardReady:true,roleCount:12,standaloneActive:true,standaloneExpiresAt:expiry});const p=JSON.parse(t.calls[2].opts.body);assert.equal(p.p_actor,actor);assert.equal(p.p_issuer,BASE+'/auth/v1');assert.equal(p.p_operation,'dashboard.snapshot');assert.deepEqual(p.p_payload,{role:'administrator'})});
test('dashboard check denies unbound user before private RPC',async()=>{const t=setup({id:actor,email_confirmed_at:'2026-12-23'},false);assert.equal((await t.handler(request(jwt(),ORIGIN,'{"operation":"dashboard.check"}'))).status,403);assert.equal(t.calls.length,2)});
test('rejects writes, actor injection, oversized and malformed input',async()=>{for(const body of ['{"operation":"plots.create"}','{"operation":"dashboard.check","actor":"fake"}','x'.repeat(256*1024+1),'[1]','{']){const t=setup();assert.equal((await t.handler(request(jwt(),ORIGIN,body))).status,400);assert.equal(t.calls.length,0)}});


test('approved owner can use allowlisted operations during fixed seven-day window',async()=>{const t=setup();const r=await t.handler(request(jwt(),ORIGIN,'{"operation":"dashboard.snapshot","payload":{"role":"administrator"}}'));assert.equal(r.status,200);const b=await r.json();assert.equal(b.result.ownerKind,'module_owner');assert.equal(b.standaloneExpiresAt,expiry);const p=JSON.parse(t.calls[2].opts.body);assert.equal(p.p_actor,actor);assert.equal(p.p_issuer,BASE+'/auth/v1');assert.equal(p.p_operation,'dashboard.snapshot');assert.equal(p.p_global_locked,false)});
test('expired and not-yet-active mode deny all record reads and writes before dispatch',async()=>{for(const now of [Date.parse(expiry),Date.parse(expiry)+10000,Date.parse('2026-12-23T04:13:00Z')]){for(const op of ['dashboard.snapshot','plots.create','dashboard.record.submit','dashboard.record.review']){const t=setup(undefined,true,200,now);const r=await t.handler(request(jwt({exp:now/1000+300}),ORIGIN,JSON.stringify({operation:op,payload:{}})));assert.equal(r.status,403);assert.equal((await r.json()).error,'TEMPORARY_MODE_EXPIRED');assert.equal(t.calls.length,2)}}});
test('different verified local owner does not receive temporary allowance',async()=>{const t=setup(undefined,true,200,activeTime,true);const r=await t.handler(request(jwt(),ORIGIN,'{"operation":"dashboard.snapshot","payload":{}}'));assert.equal(r.status,403);assert.equal(t.calls.length,2)});
test('owner grant and actor injection are explicitly disallowed; revoked session cannot dispatch',async()=>{for(const body of ['{"operation":"access.decide","payload":{}}','{"operation":"dashboard.snapshot","payload":{"actor":"other"}}','{"operation":"dashboard.snapshot","payload":{},"issuer":"other"}']){const t=setup();assert.equal((await t.handler(request(jwt(),ORIGIN,body))).status,400);assert.equal(t.calls.length,0)}const revoked=setup(undefined,false);assert.equal((await revoked.handler(request(jwt(),ORIGIN,'{"operation":"plots.create","payload":{}}'))).status,403);assert.equal(revoked.calls.length,2)});
