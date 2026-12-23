'use strict';
(() => {
const BASE='https://vjzpljgenxmurntkymho.supabase.co';
const KEY="sb_publishable_V8-krdjo1KPvWK2rnzE_hA_5_67Kjey"; // Supabase publishable client key, never a service credential.
const REDIRECT='https://framycb-008991.github.io/FARM_SYSTEM/owner.html';
const copy={
en:{language:'Language',heading:'Farm Administrator',intro:'Independent module owner access only. Other users must enter through the TCMS Portal.',title:'Secure email sign-in',email:'Administrator email',send:'Send sign-in link',logout:'Sign out',back:'Back to Farm entry',notice:'This is the owner identity verification release. Dashboards remain staged until access is verified.',sent:'If this email is registered and eligible, a sign-in link will arrive. Check your inbox.',checking:'Verifying your administrator identity…',verified:'Administrator identity verified. The original dashboards are awaiting activation.',denied:'Access could not be verified. Contact the module administrator or use the TCMS Portal.',limited:'Too many sign-in requests. The email service is temporarily limited. Please wait before requesting another link.',failed:'The sign-in request could not be completed. No new email was confirmed. Try again later.',signedOut:'Signed out.',ready:''},
pt:{language:'Idioma',heading:'Administrador da Machamba',intro:'Acesso exclusivo do titular do módulo independente. Os restantes utilizadores devem entrar pelo Portal TCMS.',title:'Acesso seguro por email',email:'Email do administrador',send:'Enviar ligação de acesso',logout:'Terminar sessão',back:'Voltar ao sistema',notice:'Esta versão verifica a identidade do titular. Os painéis aguardam a confirmação de acesso.',sent:'Se o email estiver registado e elegível, receberá uma ligação de acesso. Verifique a caixa de entrada.',checking:'A verificar a identidade do administrador…',verified:'Identidade do administrador verificada. Os painéis originais aguardam ativação.',denied:'Não foi possível verificar o acesso. Contacte o administrador ou utilize o Portal TCMS.',limited:'Demasiados pedidos de acesso. O envio de emails está temporariamente limitado. Aguarde antes de solicitar outra ligação.',failed:'Não foi possível concluir o pedido. Não foi confirmado o envio de um novo email. Tente mais tarde.',signedOut:'Sessão terminada.',ready:''},
zh:{language:'語言',heading:'農場管理員',intro:'僅限獨立模組擁有者。其他使用者必須透過 TCMS 入口網站進入。',title:'安全電子郵件登入',email:'管理員電子郵件',send:'傳送登入連結',logout:'登出',back:'返回農場入口',notice:'此版本用於驗證擁有者身分。儀表板須待存取驗證後啟用。',sent:'若此電子郵件已註冊且符合資格，將收到登入連結。請檢查收件匣。',checking:'正在驗證管理員身分…',verified:'管理員身分已驗證。原有儀表板尚待啟用。',denied:'無法驗證存取權限。請聯絡模組管理員或透過 TCMS 入口網站登入。',limited:'登入請求過多，電子郵件服務暫時受限。請稍候再申請新連結。',failed:'無法完成登入請求，尚未確認寄出新郵件。請稍後再試。',signedOut:'已登出。',ready:''}
};
Object.assign(copy.en,{password:'Password (if already set)',passwordLogin:'Sign in with password',setupHeading:'Set your administrator password',setupInfo:'Choose a unique password of at least 16 characters. This option is available after verified email sign-in.',newPassword:'New password',confirmPassword:'Confirm password',savePassword:'Save password',passwordRequired:'Enter your password or request an email sign-in link.',mismatch:'Passwords must match and contain at least 16 characters.',passwordError:'Password could not be saved. Your session may need a fresh email sign-in.',passwordSet:'Password saved. Sign in again using your new password.',loginError:'Sign-in failed. Check your email and password, or request a new email link.'});
Object.assign(copy.pt,{password:'Palavra-passe (se já definida)',passwordLogin:'Entrar com palavra-passe',setupHeading:'Definir palavra-passe do administrador',setupInfo:'Escolha uma palavra-passe única com pelo menos 16 caracteres, após entrada verificada por email.',newPassword:'Nova palavra-passe',confirmPassword:'Confirmar palavra-passe',savePassword:'Guardar palavra-passe',passwordRequired:'Introduza a palavra-passe ou solicite ligação por email.',mismatch:'As palavras-passe devem coincidir e ter pelo menos 16 caracteres.',passwordError:'Não foi possível guardar. Poderá ser necessário um novo acesso por email.',passwordSet:'Palavra-passe guardada. Entre novamente com a nova palavra-passe.',loginError:'Não foi possível entrar. Verifique o email e a palavra-passe ou solicite ligação por email.'});
Object.assign(copy.zh,{password:'密碼（如已設定）',passwordLogin:'使用密碼登入',setupHeading:'設定管理員密碼',setupInfo:'請選擇至少 16 個字元的獨立密碼，此功能僅於電子郵件驗證後開放。',newPassword:'新密碼',confirmPassword:'確認密碼',savePassword:'儲存密碼',passwordRequired:'請輸入密碼或申請電子郵件登入連結。',mismatch:'密碼須相同，且至少 16 個字元。',passwordError:'無法儲存密碼，可能需要重新透過電子郵件驗證。',passwordSet:'密碼已儲存。請使用新密碼重新登入。',loginError:'登入失敗。請確認電子郵件與密碼，或申請新的登入連結。'});

Object.assign(copy.en,{dashboardCheck:'Test dashboard access',dashboardChecking:'Testing the original dashboard authorization…',dashboardPassed:'Dashboard access check passed: 12 original role views authorized. Full dashboards are not yet active.',dashboardFailed:'Dashboard access check failed. Sign in again or contact the module administrator.'});
Object.assign(copy.pt,{dashboardCheck:'Testar acesso aos painéis',dashboardChecking:'A testar a autorização dos painéis originais…',dashboardPassed:'Teste de acesso concluído: 12 perfis originais autorizados. Os painéis completos ainda não estão ativos.',dashboardFailed:'O teste falhou. Entre novamente ou contacte o administrador do módulo.'});
Object.assign(copy.zh,{dashboardCheck:'測試儀表板存取',dashboardChecking:'正在測試原有儀表板的授權…',dashboardPassed:'儀表板存取測試通過：已授權 12 個原有角色介面。完整儀表板尚未啟用。',dashboardFailed:'儀表板存取測試失敗。請重新登入或聯絡模組管理員。'});
const by=id=>document.getElementById(id);let lang='en',status='ready',token=null,generation=0,setupAllowed=false;
function render(){const t=copy[lang];document.documentElement.lang=lang==='zh'?'zh-Hant':lang;document.querySelectorAll('[data-copy]').forEach(el=>el.textContent=t[el.dataset.copy]);by('ownerStatus').textContent=t[status];by('ownerForm').hidden=status==='checking'||!!token;by('setupPassword').hidden=!token||!setupAllowed;by('signOut').hidden=!token;by('dashboardCheck').hidden=!token;}
function set(s){status=s;render();}
by('ownerLanguage').addEventListener('change',e=>{if(Object.hasOwn(copy,e.target.value)){lang=e.target.value;render();}});
async function verify(access,allowSetup=false){
 const check=++generation;token=null;setupAllowed=false;set('checking');
 try{const r=await fetch(BASE+'/functions/v1/tcms-farm-owner',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+access,'Content-Type':'application/json'},body:'{}',cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});const result=await r.json();
 if(check!==generation)return;
 if(!r.ok||result.module!=='TCMS3'||result.ownerKind!=='module_owner'||result.verified!==true)throw Error();
 token=access;setupAllowed=allowSetup;set('verified');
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
  token=null;setupAllowed=false;generation++;set('passwordSet');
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
  if(!r.ok||result.module!=='TCMS3'||result.ownerKind!=='module_owner'||result.verified!==true||result.dashboardReady!==true||result.roleCount!==12)throw Error();
  set('dashboardPassed');
 }catch{if(check===generation&&token===active)set('dashboardFailed');}finally{by('dashboardCheck').disabled=false;}
});
by('signOut').addEventListener('click',async()=>{const active=token;token=null;setupAllowed=false;generation++;set('signedOut');if(active)try{await fetch(BASE+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+active},credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});}catch{}});
window.addEventListener('pagehide',()=>{token=null;setupAllowed=false;generation++;set('ready');});window.addEventListener('pageshow',e=>{if(e.persisted){token=null;setupAllowed=false;generation++;set('ready');}});
const callback=new URLSearchParams(location.hash.slice(1));const access=callback.get('access_token');const type=callback.get('type');
if(location.hash||location.search)history.replaceState(null,'',location.pathname);
render();
if(access&&['invite','magiclink'].includes(type)&&callback.get('token_type')?.toLowerCase()==='bearer')verify(access,true);else if(callback.has('error')||access)set('denied');
})();
