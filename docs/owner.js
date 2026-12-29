'use strict';
(() => {
const BASE='https://vjzpljgenxmurntkymho.supabase.co';
const KEY="sb_publishable_V8-krdjo1KPvWK2rnzE_hA_5_67Kjey"; // Supabase publishable client key, never a service credential.
const REDIRECT='https://framycb-008991.github.io/FARM_SYSTEM/owner.html';
const copy={
en:{language:'Language',heading:'Farm Administrator',intro:'Independent module owner access only. Other users must enter through the TCMS Portal.',title:'Secure email sign-in',email:'Administrator email',send:'Send sign-in link',logout:'Sign out',back:'Farm entry',notice:'Keep this signed-in window open while using the Farm dashboards.',sent:'If this email is registered and eligible, a sign-in link will arrive. Check your inbox.',checking:'Verifying your administrator identity…',verified:'Administrator identity verified. You can open the original dashboard layout preview.',denied:'Access could not be verified. Contact the module administrator or use the TCMS Portal.',limited:'Too many sign-in requests. The email service is temporarily limited. Please wait before requesting another link.',failed:'The sign-in request could not be completed. No new email was confirmed. Try again later.',signedOut:'Signed out.',ready:''},
pt:{language:'Idioma',heading:'Administrador da Machamba',intro:'Acesso exclusivo do titular do módulo independente. Os restantes utilizadores devem entrar pelo Portal TCMS.',title:'Acesso seguro por email',email:'Email do administrador',send:'Enviar ligação de acesso',logout:'Terminar sessão',back:'Entrada',notice:'Mantenha esta janela aberta enquanto utiliza os painéis da machamba.',sent:'Se o email estiver registado e elegível, receberá uma ligação de acesso. Verifique a caixa de entrada.',checking:'A verificar a identidade do administrador…',verified:'Identidade do administrador verificada. Pode abrir a pré-visualização dos painéis originais.',denied:'Não foi possível verificar o acesso. Contacte o administrador ou utilize o Portal TCMS.',limited:'Demasiados pedidos de acesso. O envio de emails está temporariamente limitado. Aguarde antes de solicitar outra ligação.',failed:'Não foi possível concluir o pedido. Não foi confirmado o envio de um novo email. Tente mais tarde.',signedOut:'Sessão terminada.',ready:''},
zh:{language:'語言',heading:'農場管理員',intro:'僅限獨立模組擁有者。其他使用者必須透過 TCMS 入口網站進入。',title:'安全電子郵件登入',email:'管理員電子郵件',send:'傳送登入連結',logout:'登出',back:'返回農場入口',notice:'使用農場儀表板時，請保持此登入視窗開啟。',sent:'若此電子郵件已註冊且符合資格，將收到登入連結。請檢查收件匣。',checking:'正在驗證管理員身分…',verified:'管理員身分已驗證。您可以開啟原有儀表板版面預覽。',denied:'無法驗證存取權限。請聯絡模組管理員或透過 TCMS 入口網站登入。',limited:'登入請求過多，電子郵件服務暫時受限。請稍候再申請新連結。',failed:'無法完成登入請求，尚未確認寄出新郵件。請稍後再試。',signedOut:'已登出。',ready:''}
};
Object.assign(copy.en,{password:'Password (if already set)',passwordLogin:'Sign in with password',setupHeading:'Set your administrator password',setupInfo:'Choose a unique password of at least 16 characters. This option is available after verified email sign-in.',newPassword:'New password',confirmPassword:'Confirm password',savePassword:'Save password',passwordRequired:'Enter your password or request an email sign-in link.',mismatch:'Passwords must match and contain at least 16 characters.',passwordError:'Password could not be saved. Your session may need a fresh email sign-in.',passwordSet:'Password saved. Sign in again using your new password.',loginError:'Sign-in failed. Check your email and password, or request a new email link.'});
Object.assign(copy.pt,{password:'Palavra-passe (se já definida)',passwordLogin:'Entrar com palavra-passe',setupHeading:'Definir palavra-passe do administrador',setupInfo:'Escolha uma palavra-passe única com pelo menos 16 caracteres, após entrada verificada por email.',newPassword:'Nova palavra-passe',confirmPassword:'Confirmar palavra-passe',savePassword:'Guardar palavra-passe',passwordRequired:'Introduza a palavra-passe ou solicite ligação por email.',mismatch:'As palavras-passe devem coincidir e ter pelo menos 16 caracteres.',passwordError:'Não foi possível guardar. Poderá ser necessário um novo acesso por email.',passwordSet:'Palavra-passe guardada. Entre novamente com a nova palavra-passe.',loginError:'Não foi possível entrar. Verifique o email e a palavra-passe ou solicite ligação por email.'});
Object.assign(copy.zh,{password:'密碼（如已設定）',passwordLogin:'使用密碼登入',setupHeading:'設定管理員密碼',setupInfo:'請選擇至少 16 個字元的獨立密碼，此功能僅於電子郵件驗證後開放。',newPassword:'新密碼',confirmPassword:'確認密碼',savePassword:'儲存密碼',passwordRequired:'請輸入密碼或申請電子郵件登入連結。',mismatch:'密碼須相同，且至少 16 個字元。',passwordError:'無法儲存密碼，可能需要重新透過電子郵件驗證。',passwordSet:'密碼已儲存。請使用新密碼重新登入。',loginError:'登入失敗。請確認電子郵件與密碼，或申請新的登入連結。'});

Object.assign(copy.en,{dashboardCheck:'Test access',dashboardChecking:'Testing the original dashboard authorization…',dashboardPassed:'Dashboard access check passed: operational role views authorized. Live records and writes await ERP lock integration.',dashboardFailed:'Dashboard access check failed. Sign in again or contact the module administrator.'});
Object.assign(copy.pt,{dashboardCheck:'Testar acesso',dashboardChecking:'A testar a autorização dos painéis originais…',dashboardPassed:'Teste de acesso concluído: perfis operacionais autorizados.',dashboardFailed:'O teste falhou. Entre novamente ou contacte o administrador do módulo.'});
Object.assign(copy.zh,{dashboardCheck:'測試存取',dashboardChecking:'正在測試原有儀表板的授權…',dashboardPassed:'儀表板存取測試通過：已授權 可用角色介面。',dashboardFailed:'儀表板存取測試失敗。請重新登入或聯絡模組管理員。'});
Object.assign(copy.en,{dashboardLaunch:'Open dashboard preview',popupBlocked:'Allow pop-ups for this site, then open the dashboards again.',sessionEnded:'Administrator session ended. Sign in again.'});
Object.assign(copy.pt,{dashboardLaunch:'Pré-visualizar painéis',popupBlocked:'Permita janelas emergentes e abra novamente os painéis.',sessionEnded:'Sessão terminada. Entre novamente.'});
Object.assign(copy.zh,{dashboardLaunch:'開啟儀表板預覽',popupBlocked:'請允許此網站開啟彈出視窗，再次開啟儀表板。',sessionEnded:'管理員工作階段已結束。請重新登入。'});
Object.assign(copy.en,{dashboardLive:'Open dashboards',standaloneLive:'Temporary independent administrator mode is active. Expires:',verifiedLive:'Administrator identity verified. Open the Farm dashboards to continue.',standaloneEnded:'Temporary independent mode ended. The layout preview remains available.',dashboardPassedLive:'Dashboard access check passed: all available operational role views authorized.'});
Object.assign(copy.pt,{dashboardLive:'Painéis',standaloneLive:'Modo independente temporário ativo. Expira:',verifiedLive:'Identidade do administrador verificada. Abra os painéis para continuar.',standaloneEnded:'Modo independente temporário terminado. A pré-visualização continua disponível.',dashboardPassedLive:'Teste concluído: perfis operacionais autorizados.'});
Object.assign(copy.zh,{dashboardLive:'農場儀表板',standaloneLive:'臨時獨立管理員模式已啟用。到期時間：',verifiedLive:'管理員身分已驗證。請開啟農場儀表板。',standaloneEnded:'臨時獨立模式已結束。仍可使用版面預覽。',dashboardPassedLive:'存取測試通過：已授權 可用角色介面。'});
Object.assign(copy.en,{trainingLaunch:'Training data'});Object.assign(copy.pt,{trainingLaunch:'Dados de treino'});Object.assign(copy.zh,{trainingLaunch:'開啟訓練資料'});
const LIVE_OPS=new Set(['access.inbox','dashboard.snapshot','points.read','plots.read','plots.create','plots.update','dashboard.record.submit','dashboard.record.review','role.profile.read','role.profile.save','staff.directory.read','staff.directory.create','tasks.read','tasks.create','tasks.transition','executive.summary','environment.forecast','environment.imagery']);
let standaloneExpiry=null,standaloneMode=null;
function modeActive(){return typeof standaloneExpiry==='string'&&Number.isFinite(Date.parse(standaloneExpiry))&&Date.now()<Date.parse(standaloneExpiry)}
function setMode(v){standaloneMode=v?.standaloneMode==='until_portal_integration'?'until_portal_integration':null;standaloneExpiry=v?.standaloneActive===true&&typeof v.standaloneExpiresAt==='string'&&Number.isFinite(Date.parse(v.standaloneExpiresAt))?v.standaloneExpiresAt:null;}
function modeEnded(){standaloneExpiry=null;closeDashboard();set('standaloneEnded');}
const DASH_URL=new URL('./owner-dashboard/',REDIRECT);
const PREVIEW_ROLES=['top_management','farm_technician','production_manager','administrator','admin_manager','finance_compliance_lead','operations_support_lead','hr_facility_lead','driver','warehouse_assistant','cook','cleaning_assistant','farm_coordinator','production_point_supervisor','facilities_supervisor','maintenance_technician','system_auditor'];
const REQ_ID=/^[0-9a-f-]{36}$/i;
let child=null,busy=false,heartbeatBusy=false,trainingChild=false,trainingRole="administrator";
function childValid(){try{return !!child&&!child.closed&&child.location.origin===DASH_URL.origin&&[DASH_URL.pathname,DASH_URL.pathname+'index.html'].includes(child.location.pathname)&&!child.location.search&&(!child.location.hash||/^#\/(?:en-GB|pt-MZ|zh-TW)\/dashboard\/(?:management|technician|production|admin|ops|entry|coordination|point|facilities|maintenance|audit)$/.test(child.location.hash));}catch{return false;}}
function closeDashboard(){const w=child;child=null;busy=false;trainingChild=false;if(w&&!w.closed){try{w.postMessage({module:'TCMS3',version:1,type:'tcms.module.closed'},DASH_URL.origin);w.close();}catch{}}}
const by=id=>document.getElementById(id);let lang='en',status='ready',token=null,generation=0,setupAllowed=false;
function render(){const t=copy[lang];document.documentElement.lang=lang==='zh'?'zh-Hant':lang;document.querySelectorAll('[data-copy]').forEach(el=>el.textContent=t[el.dataset.copy]);by('ownerStatus').textContent=t[status];by('ownerForm').hidden=status==='checking'||!!token;by('setupPassword').hidden=!token||!setupAllowed;by('signOut').hidden=!token;by('dashboardCheck').hidden=!token;by('dashboardLaunch').hidden=!token;by('trainingLaunch').hidden=!token||!modeActive();by('dashboardLaunch').textContent=modeActive()?t.dashboardLive:t.dashboardLaunch;const mode=by('standaloneStatus');mode.hidden=!token||!modeActive();mode.textContent=modeActive()?(standaloneMode==='until_portal_integration'?({en:'Independent owner access until Portal integration; current sign-in expires:',pt:'Acesso independente até à integração do Portal; sessão atual expira:',zh:'獨立管理員存取至 Portal 整合完成；本次登入到期：'}[lang]):t.standaloneLive)+' '+new Date(standaloneExpiry).toLocaleString(lang==='zh'?'zh-TW':lang==='pt'?'pt-PT':'en-GB',{timeZone:'UTC',timeZoneName:'short'}):'';}
function set(s){status=s;render();}
by('ownerLanguage').addEventListener('change',e=>{if(Object.hasOwn(copy,e.target.value)){lang=e.target.value;render();}});
async function verify(access,allowSetup=false){
 const check=++generation;closeDashboard();standaloneExpiry=null;token=null;setupAllowed=false;set('checking');
 try{const r=await fetch(BASE+'/functions/v1/tcms-farm-owner',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+access,'Content-Type':'application/json'},body:'{}',cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});const result=await r.json();
 if(check!==generation)return;
 if(!r.ok||result.module!=='TCMS3'||result.ownerKind!=='module_owner'||result.verified!==true)throw Error();
 token=access;setMode(result);setupAllowed=allowSetup;set(modeActive()?'verifiedLive':'verified');
 }catch{if(check===generation){token=null;set('denied');}}
}
by('ownerForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!e.target.reportValidity()||by('send').disabled||by('passwordLogin').disabled)return;
 const email=by('ownerEmail').value.trim(),usePassword=e.submitter?.id==='passwordLogin';
 const password=usePassword?by('ownerPassword').value:'';
 by('ownerPassword').value='';
 if(usePassword&&!password){set('passwordRequired');return;}
 by('send').disabled=true;by('passwordLogin').disabled=true;
 const check=++generation;
 try{
  if(usePassword){
   const r=await fetch(BASE+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password}),credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
   if(check!==generation)return;
   if(r.status===429){set('limited');return;}
   if(!r.ok){set('loginError');return;}
   const result=await r.json();if(typeof result.access_token!=='string'){set('loginError');return;}await verify(result.access_token,false);
  }else{
   const r=await fetch(BASE+'/auth/v1/otp?redirect_to='+encodeURIComponent(REDIRECT),{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email,create_user:false,gotrue_meta_security:{}}),credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
   if(check!==generation)return;
   if(r.status===429)set('limited');else if(!r.ok)set('failed');else set('sent');
  }
 }catch{if(check===generation)set(usePassword?'loginError':'failed');}
 finally{by('ownerPassword').value='';by('send').disabled=false;by('passwordLogin').disabled=false;}
});
by('setupPassword').addEventListener('submit',async e=>{
 e.preventDefault();if(!token||!setupAllowed||by('savePassword').disabled)return;
 const a=by('newPassword'),b=by('confirmPassword'),password=a.value,confirm=b.value;
 a.value='';b.value='';
 if(password.length<16||password!==confirm){set('mismatch');return;}
 const active=token,check=generation;by('savePassword').disabled=true;
 try{
  // Recheck server-side owner binding before the authenticated Auth password update.
  const v=await fetch(BASE+'/functions/v1/tcms-farm-owner',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+active,'Content-Type':'application/json'},body:'{}',credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
  const verified=await v.json();if(!v.ok||verified.verified!==true||verified.ownerKind!=='module_owner'||check!==generation||token!==active)throw Error();
  const r=await fetch(BASE+'/auth/v1/user',{method:'PUT',headers:{apikey:KEY,Authorization:'Bearer '+active,'Content-Type':'application/json'},body:JSON.stringify({password}),credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!r.ok||check!==generation)throw Error();
  closeDashboard();standaloneExpiry=null;token=null;setupAllowed=false;generation++;set('passwordSet');
  // Best-effort revoke the onboarding session; never persist or print either credential.
  try{await fetch(BASE+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+active},credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});}catch{}
 }catch{if(check===generation)set('passwordError');}finally{by('savePassword').disabled=false;}
});
by('dashboardCheck').addEventListener('click',async()=>{
 const active=token,check=generation;if(!active||by('dashboardCheck').disabled)return;
 by('dashboardCheck').disabled=true;set('dashboardChecking');
 try{
  const r=await fetch(BASE+'/functions/v1/tcms-farm-owner',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+active,'Content-Type':'application/json'},body:JSON.stringify({operation:'dashboard.check'}),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)});
  const result=await r.json();if(check!==generation||active!==token)return;
  if(!r.ok||result.module!=='TCMS3'||result.ownerKind!=='module_owner'||result.verified!==true||result.dashboardReady!==true||![12,PREVIEW_ROLES.length].includes(result.roleCount))throw Error();
  const wasActive=!!standaloneExpiry;setMode(result);if(wasActive&&!modeActive()){modeEnded();return;}set(modeActive()?'dashboardPassedLive':'dashboardPassed');
 }catch{if(check===generation&&token===active)set('dashboardFailed');}finally{by('dashboardCheck').disabled=false;}
});
async function signOut(message='signedOut'){const active=token;closeDashboard();standaloneExpiry=null;token=null;setupAllowed=false;generation++;set(message);if(active)try{await fetch(BASE+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+active},credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});}catch{}}
by('signOut').addEventListener('click',()=>signOut());
function openDashboard(training=false){
 if(!token||training&&!modeActive())return;
 if(childValid()&&trainingChild===training){child.focus();return;}
 closeDashboard();trainingChild=training;trainingRole='administrator';
 child=window.open(DASH_URL.href,'_blank');
 if(!child){trainingChild=false;set('popupBlocked');}
}
by('dashboardLaunch').addEventListener('click',()=>openDashboard(false));
by('trainingLaunch').addEventListener('click',()=>openDashboard(true));
window.addEventListener('message',async e=>{
 const d=e.data,w=child,active=token,check=generation;
 if(!active||!w||e.origin!==DASH_URL.origin||e.source!==w||!childValid()||d?.module!=='TCMS3'||d.version!==1)return;
 if(d.type==='tcms.module.logout'){await signOut();return;}
 if(d.type!=='tcms.module.request'||!REQ_ID.test(d.id)||!d.payload||typeof d.payload!=='object'||Array.isArray(d.payload))return;
 const reply=(ok,result)=>{if(child===w&&childValid()&&token===active&&generation===check)w.postMessage({module:'TCMS3',version:1,type:'tcms.module.response',id:d.id,ok,...(ok?{result}:{})},DASH_URL.origin)};
 if(!LIVE_OPS.has(d.operation)||(!modeActive()&&d.operation!=='dashboard.snapshot')||busy){reply(false);return}
 busy=true;
 try{
  if(trainingChild){
   // Every training request revalidates the owner; NO training request reaches a business-operation RPC.
   if(!modeActive()||!['dashboard.snapshot','role.profile.read','points.read','plots.read','tasks.read','executive.summary'].includes(d.operation)){reply(false);return}
   const r=await fetch(BASE+'/functions/v1/tcms-farm-owner',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+active,'Content-Type':'application/json'},body:'{}',cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});
   const v=await r.json();if(!r.ok||v.verified!==true||v.ownerKind!=='module_owner'||v.standaloneActive!==true||v.standaloneExpiresAt!==standaloneExpiry){reply(false);if(child===w&&token===active&&generation===check)await signOut('sessionEnded');return}
   if(child!==w||token!==active||generation!==check||!trainingChild)return;
   if(d.operation==='dashboard.snapshot'){
    if(Object.keys(d.payload).some(k=>k!=='role')||(d.payload.role!==undefined&&!PREVIEW_ROLES.includes(d.payload.role))){reply(false);return}
    trainingRole=d.payload.role||'administrator';reply(true,window.TCMSOwnerTraining.snapshot(trainingRole,standaloneExpiry));
   }else if(d.operation==='role.profile.read')reply(true,{readableRoles:[trainingRole],editableRoles:[],profiles:{}});
   else if(d.operation==='tasks.read')reply(true,window.TCMSOwnerTraining.tasks(trainingRole));
   else if(d.operation==='executive.summary')reply(true,window.TCMSOwnerTraining.executive(trainingRole,d.payload));
   else if(d.operation==='points.read')reply(true,window.TCMSOwnerTraining.points());
   else reply(true,window.TCMSOwnerTraining.plots(trainingRole));
   return;
  }
  if(modeActive()){
   const body=JSON.stringify({operation:d.operation,payload:d.payload});if(body.length>256*1024){reply(false);return;}
   const r=await fetch(BASE+'/functions/v1/'+(d.operation==='access.inbox'?'tcms-farm-access-inbox':'tcms-farm-owner'),{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+active,'Content-Type':'application/json'},body,cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(19000)});
   const v=await r.json();if(child!==w||token!==active||generation!==check)return;
   if(r.status===401){await signOut('sessionEnded');return;}
   if(v.error==='TEMPORARY_MODE_EXPIRED'||!modeActive()){modeEnded();return;}
   if(!r.ok||!Object.hasOwn(v,'result')){reply(false);return;}
   if(d.operation==='dashboard.snapshot'){
    if(v.standaloneExpiresAt!==standaloneExpiry||v.result?.ownerKind!=='module_owner'){modeEnded();return;}
    reply(true,{...v.result,standaloneExpiresAt:v.standaloneExpiresAt,standaloneMode:v.standaloneMode,ownerOperationalWrites:v.standaloneMode==='until_portal_integration'&&v.ownerOperationalWrites===true,previewOnly:false});
   }else reply(true,v.result);
   return;
  }
  // The preview performs only the existing metadata-only owner readiness check.
  // It never requests private records or writes; the ERP lock contract is not yet verified.
  if(Object.keys(d.payload).some(k=>k!=='role')||(d.payload.role!==undefined&&!PREVIEW_ROLES.includes(d.payload.role))){reply(false);return;}
  const r=await fetch(BASE+'/functions/v1/tcms-farm-owner',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+active,'Content-Type':'application/json'},body:JSON.stringify({operation:'dashboard.check'}),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(19000)});
  if(r.status===401||r.status===403){reply(false);if(child===w&&token===active&&generation===check)await signOut('sessionEnded');return;}
  if(!r.ok){reply(false);return;}
  const v=await r.json();if(v.module!=='TCMS3'||v.ownerKind!=='module_owner'||v.verified!==true||v.dashboardReady!==true||![12,PREVIEW_ROLES.length].includes(v.roleCount)){reply(false);return;}
  reply(true,{module:'TCMS3',ownerKind:'module_owner',previewOnly:true,role:d.payload.role||'administrator',roles:PREVIEW_ROLES.slice(0,v.roleCount)});
 }catch{reply(false);}finally{if(child===w&&generation===check)busy=false;}
});
// Keep the displayed dashboard bound to a live local owner session even when idle.
window.setInterval?.(async()=>{
 if(standaloneExpiry&&!modeActive()){modeEnded();return;}if(!child||child.closed){child=null;return;}
 if(!token||!childValid()){closeDashboard();return;}
 if(heartbeatBusy||busy||window.navigator?.onLine===false)return;
 const active=token,check=generation;heartbeatBusy=true;
 try{const r=await fetch(BASE+'/functions/v1/tcms-farm-owner',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+active,'Content-Type':'application/json'},body:'{}',cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});const v=await r.json();if(!r.ok||v.verified!==true||v.module!=='TCMS3'||v.ownerKind!=='module_owner')throw Error();if(token===active&&generation===check&&standaloneExpiry&&(!v.standaloneActive||v.standaloneExpiresAt!==standaloneExpiry))modeEnded();}
 catch{if(token===active&&generation===check&&window.navigator?.onLine!==false)await signOut('sessionEnded');}finally{heartbeatBusy=false;}
},20000);
window.addEventListener('pagehide',()=>{closeDashboard();standaloneExpiry=null;token=null;setupAllowed=false;generation++;set('ready');});window.addEventListener('pageshow',e=>{if(e.persisted){closeDashboard();standaloneExpiry=null;token=null;setupAllowed=false;generation++;set('ready');}});
const callback=new URLSearchParams(location.hash.slice(1));const access=callback.get('access_token');const type=callback.get('type');
if(location.hash||location.search)history.replaceState(null,'',location.pathname);
render();
if(access&&['invite','magiclink'].includes(type)&&callback.get('token_type')?.toLowerCase()==='bearer')verify(access,true);else if(callback.has('error')||access)set('denied');
})();



