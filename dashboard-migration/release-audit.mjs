import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'.build');
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.relative(root,path.join(dir,e.name))])}
const allowed=new Set(['index.html','css/styles.css','js/app.js','js/i18n.js','js/read-api.js','js/environment-public.js','js/environment-release.js','js/dashboard-ui.js','js/design-ui.js','js/role-catalog.js','js/role-profiles.js','js/role-workspaces.js','js/staff-directory.js','js/workspace-v2.js','js/workspaces-phase3.js','images/farm-aerial.jpg','images/field-observation.jpg','images/crop-landscape.jpg','js/gis-map.js','js/geo.js','js/unit-schema.js','vendor/leaflet.js','vendor/leaflet.css','vendor/LEAFLET-LICENSE.txt','vendor/images/layers.png','vendor/images/layers-2x.png','vendor/images/marker-icon.png','vendor/images/marker-icon-2x.png','vendor/images/marker-shadow.png',...['tzu-chi-logo','cashew-leaf-thumb','cashew-leaf-main','cashews-thumb','cashews-main','icon-search-circle'].map(n=>'images/'+n+'.png')]);
const satellite='images/mecuzi-sentinel-2016.jpg';const built=files(root);if(built.includes(satellite)){const b=fs.readFileSync(path.join(root,satellite));assert(b.length>=1024&&b.length<=2000000&&b[0]===255&&b[1]===216&&b.at(-2)===255&&b.at(-1)===217,'Verified historical satellite JPEG');allowed.add(satellite)}if(process.argv.includes('--require-environment'))assert(built.includes(satellite),'Production deployment requires the verified satellite image');assert.deepEqual(new Set(built),allowed,'Only reviewed assets should be included');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
assert(!/class="(?:leaf-watermark-bg|hero-image-crop|sidebar-leaf-motif)"/.test(html));assert(html.includes('TCMS3 — Farm Management'));assert(/css\/styles\.css\?v=[a-f0-9]{12}/.test(html),'Stylesheet is content-versioned');assert(!html.includes('data-i18n="app.lang_label"'));assert(html.includes('id="copilotDrawer" hidden inert aria-hidden="true"'));assert(html.includes("connect-src https://api.open-meteo.com;"));assert(html.includes("form-action 'none'"));assert(!html.includes('DEMO DATA'));assert(!html.includes('200 ha Caju'));assert(!html.includes('48.5 Ton'));assert(!html.includes('data.js'));
assert(!/<(?:script|img|link|iframe)\b[^>]+(?:src|href)="https?:/i.test(html),'No remote script, map or images');
const app=fs.readFileSync(path.join(root,'js/app.js'),'utf8'),i18n=fs.readFileSync(path.join(root,'js/i18n.js'),'utf8');
assert(!/TZ112440\d{2}/.test(app),'Known demo employee identifiers must not ship');
assert(!/200 ha (?:Cashew|Caju)|200公頃腰果|65 Ton|65噸/.test(i18n),'Old financial/production figures must not ship');
for(const f of built.filter(v=>v.startsWith('js/')||v==='index.html')){
 const content=fs.readFileSync(path.join(root,f),'utf8');
 assert(!/\b(?:sb_secret_[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{20,})\b/.test(content),'No obvious credential patterns');
}
console.log('PASS public artifact allowlist, static seed/credential checks, and fixed public weather host only');
