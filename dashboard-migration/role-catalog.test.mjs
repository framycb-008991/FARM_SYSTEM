import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const window={};vm.runInNewContext(fs.readFileSync(new URL('./role-catalog.js',import.meta.url),'utf8'),{window});
const roles=window.TCMSRoleCatalog;
test('17 multilingual role profiles and reporting lines',()=>{
 assert.equal(Object.keys(roles).length,17);
 assert.equal(roles.top_management.name[0],'Top Management');
 assert.equal(roles.hr_facility_lead.name[0],'HR Officer');
 assert.equal(roles.facilities_supervisor.name[0],'Facilities Supervisor');
 assert.equal(roles.system_auditor.name[0],'System Auditor');
 for(const [id,p] of Object.entries(roles)){
  for(const strings of [p.name,p.department,...p.duties]){assert.equal(strings.length,3,id);assert(strings.every(s=>s.trim()),id)}
  assert(!p.reportsTo||Object.hasOwn(roles,p.reportsTo),id);
  assert(p.indicators.length>=3,id);
  for(const k of p.indicators){assert.equal(k.target,'');assert.equal(k.title.length,3);assert.equal(k.measure.length,3);assert(k.title.every(v=>v.length<=100));assert(k.measure.every(v=>v.length<=250))}
 }
 assert.equal(roles.facilities_supervisor.indicators.length,6);
});
