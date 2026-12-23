import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('playwright');
const here=path.dirname(fileURLToPath(import.meta.url)),out=path.join(here,'.build'),docs=path.join(here,'../docs');
const root='https://framycb-008991.github.io/FARM_SYSTEM/',origin=new URL(root).origin,owner=root+'owner.html',dash=root+'owner-dashboard/';
const roles=['top_management','farm_technician','production_manager','administrator','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','driver','warehouse_assistant','cook','cleaning_assistant'];
const map={top_management:'top_management',farm_technician:'farm_technician',production_manager:'production_manager',administrator:'administrator',admin_manager:'admin_ops',finance_compliance_lead:'admin_ops',operations_support_lead:'admin_ops',hr_facility_lead:'admin_ops',driver:'ops_entry',warehouse_assistant:'ops_entry',cook:'ops_entry',cleaning_assistant:'ops_entry'};
const actor='123e4567-e89b-42d3-a456-426614174000',point='123e4567-e89b-42d3-a456-426614174009';
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
const ctx=await browser.newContext({viewport:{width:1366,height:800}});let calls=[],plots=[],signedIn=false;
try{
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  const send=(value,status=200)=>r.fulfill({status,contentType:'application/json',headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'apikey,authorization,content-type','Access-Control-Allow-Methods':'POST,OPTIONS'},body:JSON.stringify(value)});
  if(u.origin==='https://vjzpljgenxmurntkymho.supabase.co'){
   if(r.request().method()==='OPTIONS')return send({});
   if(u.pathname==='/auth/v1/token'){signedIn=true;return send({access_token:'synthetic-owner-session'})}
   if(u.pathname==='/auth/v1/logout'){signedIn=false;return send({})}
   if(u.pathname!='/functions/v1/tcms-farm-owner')return send({},404);
   if(!signedIn||r.request().headers().authorization!=='Bearer synthetic-owner-session')return send({error:'UNAUTHENTICATED'},401);
   const b=r.request().postDataJSON();calls.push(b);
   if(!b.operation)return send({module:'TCMS3',ownerKind:'module_owner',verified:true});
   if(b.operation==='dashboard.check')return send({module:'TCMS3',ownerKind:'module_owner',verified:true,dashboardReady:true,roleCount:12});
   if(b.operation==='dashboard.snapshot'){const role=b.payload.role||'administrator';return send({result:{module:'TCMS3',userId:actor,ownerKind:'module_owner',role,roles,authorizedCollections:role==='finance_compliance_lead'?['opsProcurementRequests']:[],records:{},truncated:false}})}
   if(b.operation==='points.read')return send({result:[{id:point,name:'Synthetic point'}]});
   if(b.operation==='plots.read')return send({result:{plots}});
   if(b.operation==='plots.create'||b.operation==='plots.update'){const p=b.payload;const row={...p,areaHectares:1,version:p.expectedVersion?p.expectedVersion+1:1};plots=[row];return send({result:{plot:row}})}
   return send({error:'ACCESS_DENIED'},403);
  }
  if(u.origin!==origin||!u.pathname.startsWith('/FARM_SYSTEM/'))return r.abort();
  if(u.pathname.startsWith('/FARM_SYSTEM/owner-dashboard/')){
   const f=u.pathname.slice('/FARM_SYSTEM/owner-dashboard/'.length)||'index.html',p=path.resolve(out,f);if(!p.startsWith(out+path.sep)||!fs.existsSync(p))return r.fulfill({status:404});
   return r.fulfill({contentType:f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':f.endsWith('.png')?'image/png':'text/html',body:fs.readFileSync(p)});
  }
  const f=u.pathname.slice('/FARM_SYSTEM/'.length)||'index.html',p=path.resolve(docs,f);
  if(!p.startsWith(docs+path.sep)||!fs.existsSync(p))return r.fulfill({status:404});
  return r.fulfill({contentType:f.endsWith('.js')?'text/javascript':f.endsWith('.css')?'text/css':'text/html',body:fs.readFileSync(p)});
 });
 const locked=await ctx.newPage();await locked.goto(dash);await locked.locator('#authModalBackdrop').waitFor({state:'visible'});assert.equal(await locked.locator('body.authenticated').count(),0);assert.equal(calls.length,0);await locked.close();
 const page=await ctx.newPage();await page.goto(owner);assert.equal(await page.locator('#dashboardLaunch').isVisible(),false);
 await page.locator('#ownerEmail').fill('synthetic@example.test');await page.locator('#ownerPassword').fill('synthetic-test-only-password');await page.locator('#passwordLogin').click();
 await page.locator('#dashboardLaunch').waitFor({state:'visible'});const popupPromise=page.waitForEvent('popup');await page.locator('#dashboardLaunch').click();const popup=await popupPromise;
 const errors=[];popup.on('pageerror',e=>errors.push(e.message));await popup.waitForSelector('body.authenticated',{timeout:15000});
 assert(await popup.locator('#ownerRoleWrap').isVisible());
 for(const role of roles){await popup.locator('#ownerRoleSelect').selectOption(role);await popup.waitForFunction(r=>TCMSDashboard.session?.role===r&&document.body.classList.contains('authenticated'),role,{timeout:15000});assert(await popup.locator('#interface_'+map[role]).isVisible(),role);console.log('PASS independent owner role',role)}
 for(const locale of ['pt-MZ','zh-TW','en-GB']){await popup.locator('#langSelect').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))},locale);assert.equal(await popup.evaluate(()=>currentLocale),locale)}
 await popup.locator('#ownerRoleSelect').selectOption('production_manager');await popup.waitForFunction(()=>TCMSDashboard.session?.role==='production_manager'&&document.body.classList.contains('authenticated'));
 // Live UI uses only the synthetic broker in this test; no production writes.
 await popup.locator('#ownerRoleSelect').selectOption('farm_technician');await popup.waitForFunction(()=>TCMSDashboard.session?.role==='farm_technician'&&document.body.classList.contains('authenticated'));
 assert.match(await popup.locator('#migrationBanner').innerText(),/LAYOUT PREVIEW/);await assert.rejects(popup.evaluate(()=>TCMSDashboard.gis('plots.read')));await popup.locator('[data-tab=ft_map]').click();assert.equal(calls.some(b=>['plots.create','plots.read','dashboard.snapshot','dashboard.record.submit'].includes(b.operation)),false);
 await popup.setViewportSize({width:390,height:844});await popup.locator('#ownerRoleSelect').selectOption('driver');await popup.waitForFunction(()=>TCMSDashboard.session?.role==='driver'&&document.body.classList.contains('authenticated'));assert.equal(await popup.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
 assert(!popup.url().includes('synthetic-owner-session'));assert.deepEqual(errors,[]);
 await page.locator('#signOut').click();await page.locator('#ownerForm').waitFor({state:'visible'});assert.equal(await page.locator('#dashboardLaunch').isVisible(),false);
 await popup.waitForEvent('close',{timeout:5000}).catch(()=>assert(popup.isClosed()));
 console.log('PASS independent owner login, roles, record/write lock, languages, mobile, direct-route lock, logout');
}finally{await ctx.close();await browser.close()}
