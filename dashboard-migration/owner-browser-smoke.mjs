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
const ctx=await browser.newContext({viewport:{width:1366,height:800}});let calls=[],plots=[],signedIn=false,ledger=[];const stock={id:'123e4567-e89b-42d3-a456-426614174021',item:'Synthetic inventory',category:'Synthetic',unit:'kg',quantity:10,threshold:3,status:'v.ok',version:1};const expires=new Date(Date.now()+3600000).toISOString(),mode={standaloneActive:true,standaloneExpiresAt:expires,standaloneMode:'until_portal_integration'};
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
   if(!b.operation)return send({module:'TCMS3',ownerKind:'module_owner',verified:true,...mode});
   if(b.operation==='dashboard.check')return send({module:'TCMS3',ownerKind:'module_owner',verified:true,dashboardReady:true,roleCount:12,...mode});
   if(b.operation==='dashboard.snapshot'){const role=b.payload.role||'administrator';return send({result:{module:'TCMS3',userId:actor,ownerKind:'module_owner',role,roles,authorizedCollections:role==='finance_compliance_lead'?['opsProcurementRequests','opsStockReconciliations','inventoryStockOptions']:role==='operations_support_lead'?['opsInventory','opsWarehouseLedger']:role==='driver'?['opsEntries']:[],records:role==='finance_compliance_lead'?{inventoryStockOptions:[{id:stock.id,item:stock.item,unit:stock.unit,category:stock.category,version:1}]}:role==='operations_support_lead'?{opsInventory:[stock],opsWarehouseLedger:ledger}:{},truncated:false},standaloneExpiresAt:expires,standaloneMode:mode.standaloneMode,ownerOperationalWrites:true})}
   if(b.operation==='points.read')return send({result:[{id:point,name:'Synthetic point'}]});
   if(b.operation==='plots.read')return send({result:{plots}});
   if(b.operation==='dashboard.record.submit'&&b.payload.collection==='opsProcurementRequests'){const p=b.payload;return send({result:{record:{...p.data,id:p.id,version:1,createdBy:actor,updatedAt:'2026-12-23',status:'v.pendente',syncStatus:'synced'}}})}
   if(b.operation==='dashboard.record.submit'&&b.payload.collection==='opsWarehouseLedger'){const p=b.payload;const row={...p.data,id:p.id,version:1,createdBy:actor,item:stock.item,unit:stock.unit,balance:null,status:'v.pendente',syncStatus:'synced'};ledger=[row];return send({result:{record:row}})}
   if(b.operation==='dashboard.record.submit'&&b.payload.collection==='opsStockReconciliations'){const p=b.payload;return send({result:{record:{...p.data,id:p.id,version:1,createdBy:actor,item:stock.item,unit:stock.unit,systemQty:stock.quantity,variance:p.data.physicalQty-stock.quantity,syncStatus:'synced'}}})}
   if(b.operation==='dashboard.record.submit'&&b.payload.collection==='opsEntries'){const p=b.payload;return send({result:{record:{id:p.id,formId:p.formId,data:p.data,submittedBy:actor,version:1,status:'pending_review',reviewStatus:'pending_review',syncStatus:'synced'}}})}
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
 const design=await popup.evaluate(()=>({primary:getComputedStyle(document.documentElement).getPropertyValue('--color-primary-dark').trim(),font:getComputedStyle(document.body).fontFamily,sidebar:getComputedStyle(document.documentElement).getPropertyValue('--sidebar-width').trim()}));
 assert.equal(design.primary.toUpperCase(),'#0D3600','brand palette must survive the build');assert.match(design.font,/Poppins/,'body must use the farm design system');assert.equal(design.sidebar,'250px','desktop sidebar design token must survive the build');
 for(const role of roles){await popup.locator('#ownerRoleSelect').selectOption(role);await popup.waitForFunction(r=>TCMSDashboard.session?.role===r&&document.body.classList.contains('authenticated'),role,{timeout:15000});assert(await popup.locator('#interface_'+map[role]).isVisible(),role);console.log('PASS independent owner role',role)}
 for(const locale of ['pt-MZ','zh-TW','en-GB']){await popup.locator('#langSelect').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))},locale);assert.equal(await popup.evaluate(()=>currentLocale),locale)}
 await popup.locator('#ownerRoleSelect').selectOption('production_manager');await popup.waitForFunction(()=>TCMSDashboard.session?.role==='production_manager'&&document.body.classList.contains('authenticated'));
 // Live UI uses only the synthetic broker in this test; no production writes.
 await popup.locator('#ownerRoleSelect').selectOption('farm_technician');await popup.waitForFunction(()=>TCMSDashboard.session?.role==='farm_technician'&&document.body.classList.contains('authenticated'));
 assert.match(await popup.locator('#migrationBanner').innerText(),/Independent owner access until Portal integration/);await popup.locator('[data-tab=ft_map]').click();const m=popup.locator('#ftMapEditor');await m.waitFor();const panel=m.locator('..');await panel.locator('[data-map-field=point] option').waitFor({state:'attached'});await panel.locator('[data-map-action=points]').click();await m.click({position:{x:100,y:100}});await m.click({position:{x:170,y:100}});await m.click({position:{x:150,y:180}});await panel.locator('[data-map-field=name]').fill('Synthetic plot');await panel.locator('[data-map-action=save]').click();
 for(let i=0;i<30&&!plots.length;i++)await new Promise(r=>setTimeout(r,100));assert.equal(plots[0]?.name,'Synthetic plot');assert(calls.some(b=>b.operation==='plots.create'));
 await popup.locator('#ownerRoleSelect').selectOption('finance_compliance_lead');await popup.waitForFunction(()=>TCMSDashboard.session?.role==='finance_compliance_lead'&&document.body.classList.contains('authenticated'));
 await popup.locator('[data-tab=ops_finance]').click();const form=popup.locator('#opsFinanceContent details[data-unit-collection=opsProcurementRequests]');await form.waitFor({state:'visible'});await form.locator('summary').click();const inputs=form.locator('input');for(const [i,v] of ['2026-12-23','Synthetic item','1','Synthetic supplier','10'].entries())await inputs.nth(i).fill(v);await form.locator('button[type=submit]').click();await popup.waitForFunction(()=>MECUZI_DATA.opsProcurementRequests.length===1);assert.equal(await popup.evaluate(()=>MECUZI_DATA.opsProcurementRequests[0].status),'v.pendente');
 const count=popup.locator('details[data-unit-collection=opsStockReconciliations]');await count.waitFor({state:'visible'});await count.locator('summary').click();await count.locator('input[type=date]').fill('2026-12-23');await count.locator('select').selectOption(stock.id);await count.locator('input[type=number]').nth(0).fill('9');await count.locator('input[type=number]').nth(1).fill('25');await count.locator('button[type=submit]').click();await popup.waitForFunction(()=>MECUZI_DATA.opsStockReconciliations.length===1);assert.equal(await popup.evaluate(()=>MECUZI_DATA.opsStockReconciliations[0].variance),-1);
 await popup.locator('#ownerRoleSelect').selectOption('operations_support_lead');await popup.waitForFunction(()=>TCMSDashboard.session?.role==='operations_support_lead'&&document.body.classList.contains('authenticated'));await popup.locator('[data-tab=ops_operations]').click();
 const movement=popup.locator('details[data-unit-collection=opsWarehouseLedger]');await movement.waitFor({state:'visible'});await movement.locator('summary').click();await movement.locator('input[type=date]').fill('2026-12-23');await movement.locator('select').nth(0).selectOption(stock.id);await movement.locator('select').nth(1).selectOption('v.saida');await movement.locator('input[type=number]').fill('2');await movement.locator('button[type=submit]').click();await popup.waitForFunction(()=>MECUZI_DATA.opsWarehouseLedger.length===1);assert.equal(await popup.evaluate(()=>MECUZI_DATA.opsInventory[0].quantity),10);assert.equal(await popup.evaluate(()=>MECUZI_DATA.opsWarehouseLedger[0].status),'v.pendente');assert(!Object.hasOwn(calls.find(b=>b.operation==='dashboard.record.submit'&&b.payload.collection==='opsWarehouseLedger').payload.data,'balance'));
 await popup.setViewportSize({width:390,height:844});await popup.locator('#ownerRoleSelect').selectOption('driver');await popup.waitForFunction(()=>TCMSDashboard.session?.role==='driver'&&document.body.classList.contains('authenticated'));assert.equal(await popup.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
 assert.equal(await popup.evaluate(()=>TCMSDashboard.session.ownerOperationalWrites),true);
 const sent=await popup.evaluate(()=>MockAPI.submitOpsEntry(null,{id:crypto.randomUUID(),formId:'trip_log',data:{destination:'Synthetic',purpose:'Synthetic',km:1,fuelL:1}}));assert.equal(sent.ok,true);assert(calls.some(b=>b.operation==='dashboard.record.submit'&&b.payload.collection==='opsEntries'));
 assert(!popup.url().includes('synthetic-owner-session'));assert.deepEqual(errors,[]);
 await page.locator('#signOut').click();await page.locator('#ownerForm').waitFor({state:'visible'});assert.equal(await page.locator('#dashboardLaunch').isVisible(),false);
 await popup.waitForEvent('close',{timeout:5000}).catch(()=>assert(popup.isClosed()));
 console.log('PASS independent owner login, roles, synthetic GIS and procurement edits, languages, mobile, direct-route lock, logout');
}finally{await ctx.close();await browser.close()}

