import fs from 'node:fs';
import {refineShell} from './design-shell.mjs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.dirname(here),legacy=path.join(root,'antigravity-programming-ai');
const out=path.resolve(process.argv[2]||path.join(here,'.build'));
if(out!==path.join(here,'.build'))throw Error('Use the dedicated generated .build directory');
fs.rmSync(out,{recursive:true,force:true});
fs.mkdirSync(path.join(out,'css'),{recursive:true});fs.mkdirSync(path.join(out,'js'),{recursive:true});fs.mkdirSync(path.join(out,'images'),{recursive:true});
const read=p=>fs.readFileSync(path.join(legacy,p),'utf8'),write=(p,c)=>fs.writeFileSync(path.join(out,p),c);
let html=read('index.html');
// Remove the static simulated values, not the original dashboard components.
html=html.replace(/(<div class="sidebar-footer-desc"[^>]*>)[\s\S]*?<\/div>/,'$1Mecuzi · TCMS3</div>')
 .replace(/(<span class="card-title" data-i18n="tm.overview_title">)[^<]*<\/span>/,'$1Executive Field Summary</span>')
 .replace(/(<span class="card-title" data-i18n="tm.trends_title">)[^<]*<\/span>/,'$1Monthly Yield Trajectory</span>')
 .replace(/(<span class="package-period"[^>]*>)[^<]*<\/span>/,'$1—</span>')
 .replace('INVESTOR VIEW · DEMO DATA','INVESTOR VIEW · VERIFIED RECORDS')
 .replace(/(<p data-i18n="tm.donors_desc">)[^<]*<\/p>/,'$1Institutional downloads are not enabled in this release.</p>');

html=html.replace(/<link[^>]+href="https:\/\/[^"]+"[^>]*>/g,'').replace(/<script[^>]+src="https:\/\/[^"]+"[^>]*><\/script>/g,'');
html=html.replace(/<h1 id="heroBannerTitle"[^>]*>[\s\S]*?<\/h1>/,'<h1 id="heroBannerTitle">—</h1>').replace(/<p id="heroBannerSubtitle"[^>]*>[\s\S]*?<\/p>/,'<p id="heroBannerSubtitle">—</p>');
html=html.replace(/<span class="alert-count-badge"[^>]*>[\s\S]*?<\/span>/,'<span class="alert-count-badge" id="alertCountBadge">—</span>');
html=html.replace(/(<div class="alert-ticker-list" id="alertTickerList">)[\s\S]*?(<\/div>)/,'$1$2');
const start=html.indexOf('<div class="alert-cards-grid" id="alertCardsGrid">'),end=html.indexOf('<!-- ====================================================================\n           INTERFACE 1:',start);
if(start<0||end<0)throw Error('Alert region changed upstream');
html=html.slice(0,start)+'<div class="alert-cards-grid" id="alertCardsGrid"></div></div></section>\n'+html.slice(end);
html=html.replace(/<div class="stat-value">[^<]*<\/div>/g,'<div class="stat-value">—</div>').replace(/<div class="stat-trend[^"]*" data-i18n="tm\.stats\.[^"]+">[^<]*<\/div>/g,'<div class="stat-trend">—</div>').replace(/<span class="badge badge-(success|warning|neutral)">(?:100%|\+18%|1 Ativo|33 Pax)<\/span>/g,'<span class="badge badge-neutral">—</span>');
const chartStart=html.indexOf('<div style="display: flex; flex-direction: column; gap: 0.75rem; padding: 0.5rem 0;">',html.indexOf('id="pane_tm_trends"'));
const chartEnd=html.indexOf('<section class="institutional-packages"',chartStart);if(chartStart<0||chartEnd<0)throw Error('Trend section changed');
html=html.slice(0,chartStart)+'<div id="migrationTrendChart" class="migration-note">—</div></div>\n'+html.slice(chartEnd);
html=html.replace(/<option value="FLD-[^"]+">[^<]*<\/option>/g,'').replace(/(<input[^>]+id="setting(?:OtpExpiry|MaxAttempts|SessionTimeout)"[^>]*)(>)/g,(_,a,b)=>a.replace(/value="[^"]*"/,'value=""')+' disabled'+b).replace('value="Twilio Verify API (+258)"','value="TCMS Portal"').replace(/onclick="showToast\('Configurações salvas com sucesso no servidor!', 'success'\)"/g,'disabled');
const authStart=html.indexOf('<div class="auth-modal-backdrop" id="authModalBackdrop">'),authEnd=html.indexOf('<!-- ========================================================================\n       AI Copilot Drawer',authStart);
if(authStart<0||authEnd<0)throw Error('Authentication region changed');
html=html.slice(0,authStart)+'<div class="auth-modal-backdrop open" id="authModalBackdrop"><div class="auth-modal-card"><div class="auth-header"><img class="auth-header-logo" src="images/tzu-chi-logo.png" alt="Tzu Chi"><h3 class="auth-title" id="authStepTitle">Secure TCMS access</h3><p class="auth-subtitle" id="securePortalText">Central sign-in required.</p></div><div class="form-group"><a class="btn btn-primary" id="securePortalLink" href="https://fernandocossa-bot.github.io/tcms-portal/home.html">Continue to TCMS Portal</a><button id="secureRetry" class="btn btn-secondary" type="button">Retry</button><select id="lockedLanguage" aria-label="Language"><option value="en-GB">English</option><option value="pt-MZ">Português</option><option value="zh-TW">繁體中文</option></select></div></div></div>\n'+html.slice(authEnd);
html=html.replace('<main class="app-main-content">','<main class="app-main-content"><div class="migration-banner" id="migrationBanner">Verified records</div><label id="ownerRoleWrap" hidden><span id="ownerRoleLabel">Module administrator view</span><select class="form-control" id="ownerRoleSelect"></select></label><button id="refreshRecords" type="button" class="btn btn-secondary btn-sm" style="margin:0 0 1rem" hidden>Refresh verified records</button>');
html=html.replace(/<script src="js\/(data|api|copilot|map)\.js"><\/script>/g,'').replace('<script src="js/app.js"></script>','<script src="js/unit-schema.js"></script><script src="js/read-api.js"></script><script src="js/environment-release.js"></script><script src="js/environment-public.js"></script><script src="js/gis-map.js"></script><script src="js/app.js"></script><script src="js/dashboard-ui.js"></script>');
// Leaflet is bundled locally, with the exact baseline version and hashes.
const leaflet=path.join(here,'node_modules','leaflet','dist');
if(!fs.existsSync(path.join(leaflet,'leaflet.js')))throw Error('Install pinned leaflet@1.9.4 before build');
const {createHash}=await import('node:crypto');
for(const [name,hash] of [['leaflet.js','20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='],['leaflet.css','p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=']]){
 const data=fs.readFileSync(path.join(leaflet,name));if(createHash('sha256').update(data).digest('base64')!==hash)throw Error('Leaflet integrity mismatch');
 fs.mkdirSync(path.join(out,'vendor'),{recursive:true});fs.writeFileSync(path.join(out,'vendor',name),data);
}
fs.copyFileSync(path.join(here,'node_modules','leaflet','LICENSE'),path.join(out,'vendor','LEAFLET-LICENSE.txt'));
fs.cpSync(path.join(leaflet,'images'),path.join(out,'vendor','images'),{recursive:true});
html=html.replace('</head>','<link rel="stylesheet" href="vendor/leaflet.css"><script src="vendor/leaflet.js"></script></head>');
html=html.replace('</head>', '<meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\' \'unsafe-inline\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data:; connect-src https://api.open-meteo.com; object-src \'none\'; base-uri \'none\'; form-action \'none\'"></head>');
html=refineShell(html);
write('index.html',html);
let app=read('js/app.js').replace(/, badge: '[^']*'/g,'').replace(/'TZ11244045';/g,"'';");
app=app.replace(/\s*<option value="TZ112440[^"]+"[^\n]+<\/option>/g,'');
app=app.replace(/const scorecards = \[[\s\S]*?\];/,'const scorecards = MECUZI_DATA.scorecards;').replace(/const empNum = `TZ112440\$\{[^}]+\}`;/,'const empNum = "";');
app=app.replace('const rows = res.data.map(e => {','const rows = res.data.filter(e=>e.unit===sectionKey).map(e => {');
write('js/app.js',app);
let i18n=read('js/i18n.js').split('\n').filter(l=>!/^\s*'(?:hero\.|fields\.fld_|audit_meta\.|alerts\.(?:water|mech|coverage|fuel)|auth\.lbl_emp_number)/.test(l)).join('\n');
const neutral={
 'app.unit_footer_desc':['Mecuzi · TCMS3','Mecuzi · TCMS3','Mecuzi · TCMS3'],
 'tm.overview_title':['Resumo Executivo dos Talhões','Executive Field Summary','田塊營運總覽'],
 'tm.trends_title':['Trajetória de Rendimento Mensal','Monthly Yield Trajectory','月產量趨勢變化'],
 'tm.donors_period':['—','—','—'],
 'tm.donors_desc':['Os ficheiros institucionais ainda não estão disponíveis.','Institutional downloads are not enabled in this release.','本版本尚未啟用機構報告下載。'],
 'tm.stats.active_fields_sub':['—','—','—'],
 'tm.stats.total_yield_sub':['—','—','—'],
 'tm.stats.critical_alerts_sub':['—','—','—'],
 'tm.stats.techs_field_sub':['—','—','—']
};
for(const [key,values] of Object.entries(neutral)){let index=0;i18n=i18n.split('\n').map(line=>line.trimStart().startsWith("'"+key+"':")?"    '"+key+"': "+JSON.stringify(values[index++]??'—')+",":line).join('\n')}
i18n=i18n.replace(/DEMO DATA/g,'VERIFIED RECORDS').replace(/Not available in demo data/g,'No verified data available');
write('js/i18n.js',i18n);
// Remove the full quoted external-font import, including semicolons inside its URL.
const baseStyles=read('css/styles.css').replace(/^[ \t]*@import\s+url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)\s*;/gmi,'');
if(/@import\b/i.test(baseStyles)||!/^\s*:root\s*\{/m.test(baseStyles)||!baseStyles.includes('--color-primary-dark: #0D3600'))throw Error('Dashboard stylesheet imports or design tokens invalid');
write('css/styles.css',baseStyles+'\n.migration-banner{color:#38532c;background:#edf5e8;padding:.65rem 1rem;border:1px solid #d0e0c8;border-radius:8px;margin-bottom:1rem}.migration-note{padding:.8rem;color:#586650}.migration-banner+label{display:block;margin:0 0 .8rem}.migration-banner+label[hidden]{display:none!important}.toast-container{pointer-events:none}.app-main-content{min-width:0;overflow-x:clip}.role-interface-container,.tab-pane,.card,.form-grid-2,.form-group{min-width:0;max-width:100%}.form-control{min-width:0;max-width:100%}#pane_ops_reports{position:relative;min-width:0}#pane_ops_reports .card{width:100%;box-sizing:border-box}html,body{max-width:100%;overflow-x:clip}.app-layout{min-width:0;max-width:100%}@media(min-width:901px){.app-layout{display:grid;grid-template-columns:var(--sidebar-width) minmax(0,1fr)}.app-main-content{grid-column:2;margin-left:0;width:100%;max-width:100%}}.unit-add-record{margin:.8rem;padding:.6rem;border:1px solid #d0e0c8;border-radius:8px}.unit-add-record summary{cursor:pointer;font-weight:600}.gis-grid{background:repeating-linear-gradient(0deg,transparent,transparent 49px,#cbd6c8 49px,#cbd6c8 50px),repeating-linear-gradient(90deg,#e9f0e7,#e9f0e7 49px,#cbd6c8 49px,#cbd6c8 50px)}.gis-caption{font-size:12px;color:#485843;margin:8px 0}');
fs.appendFileSync(path.join(out,'css/styles.css'),'\n'+fs.readFileSync(path.join(here,'design.css'),'utf8'));
for(const p of ['read-api.js','environment-public.js','dashboard-ui.js','gis-map.js','unit-schema.js','design-ui.js','role-catalog.js','role-profiles.js','role-workspaces.js','staff-directory.js','workspace-v2.js','workspaces-phase3.js'])fs.copyFileSync(path.join(here,p),path.join(out,'js',p));
fs.copyFileSync(path.join(legacy,'js','geo.js'),path.join(out,'js','geo.js'));
for(const p of ['tzu-chi-logo.png','cashew-leaf-thumb.png','cashew-leaf-main.png','cashews-thumb.png','cashews-main.png','icon-search-circle.png'])fs.copyFileSync(path.join(legacy,'images',p),path.join(out,'images',p));
for(const p of ['farm-aerial.jpg','field-observation.jpg','crop-landscape.jpg'])fs.copyFileSync(path.join(here,'design-assets',p),path.join(out,'images',p));
write('js/environment-release.js','window.TCMSReleaseForecast=null;');
// Version local CSS and JS by content so a new HTML shell never uses a stale cached stylesheet.
let generated=fs.readFileSync(path.join(out,'index.html'),'utf8');
generated=generated.replace(/(href|src)="((?:css|js)\/[a-z0-9_.-]+\.(?:css|js))"/gi,(_,attr,file)=>{
 const version=createHash('sha256').update(fs.readFileSync(path.join(out,file))).digest('hex').slice(0,12);
 return attr+'="'+file+'?v='+version+'"';
});
write('index.html',generated);
console.log('Built original dashboard layout, scoped read/write adapter and no data.js/server.js. Not a public release: '+out);

