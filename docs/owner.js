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
const by=id=>document.getElementById(id);let lang='en',status='ready',token=null,generation=0;
function render(){const t=copy[lang];document.documentElement.lang=lang==='zh'?'zh-Hant':lang;document.querySelectorAll('[data-copy]').forEach(el=>el.textContent=t[el.dataset.copy]);by('ownerStatus').textContent=t[status];by('ownerForm').hidden=status==='checking'||status==='verified';by('signOut').hidden=status!=='verified';}
function set(s){status=s;render();}
by('ownerLanguage').addEventListener('change',e=>{if(Object.hasOwn(copy,e.target.value)){lang=e.target.value;render();}});
async function verify(access){
 const check=++generation;token=null;set('checking');
 try{const r=await fetch(BASE+'/functions/v1/tcms-farm-owner',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+access,'Content-Type':'application/json'},body:'{}',cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});const result=await r.json();
 if(check!==generation)return;
 if(!r.ok||result.module!=='TCMS3'||result.ownerKind!=='module_owner'||result.verified!==true)throw Error();
 token=access;set('verified');
 }catch{if(check===generation){token=null;set('denied');}}
}
by('ownerForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!e.target.reportValidity()||by('send').disabled)return;const email=by('ownerEmail').value.trim();by('send').disabled=true;
 try{const response=await fetch(BASE+'/auth/v1/otp?redirect_to='+encodeURIComponent(REDIRECT),{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email,create_user:false,gotrue_meta_security:{}}),credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});if(response.status===429)set('limited');else if(!response.ok)set('failed');else set('sent');}catch{set('failed');}finally{by('ownerEmail').value='';by('send').disabled=false;}
});
by('signOut').addEventListener('click',async()=>{const active=token;token=null;generation++;set('signedOut');if(active)try{await fetch(BASE+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+active},credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});}catch{}});
window.addEventListener('pagehide',()=>{token=null;generation++;set('ready');});window.addEventListener('pageshow',e=>{if(e.persisted){token=null;generation++;set('ready');}});
const callback=new URLSearchParams(location.hash.slice(1));const access=callback.get('access_token');const type=callback.get('type');
if(location.hash||location.search)history.replaceState(null,'',location.pathname);
render();
if(access&&['invite','magiclink'].includes(type)&&callback.get('token_type')?.toLowerCase()==='bearer')verify(access);else if(callback.has('error')||access)set('denied');
})();