// Wire into the existing central Portal page, using its existing Supabase client.
// This module is intentionally not deployed to the independent Farm login.
export function makeEmployeeOtpLogin({client,smsEndpoint,redirectTo,checkAccess,fetcher=fetch}){
 const endpoint=new URL(smsEndpoint),redirect=new URL(redirectTo);
 if(endpoint.protocol!=='https:'||redirect.origin!=='https://fernandocossa-bot.github.io'||!redirect.pathname.startsWith('/tcms-portal/'))throw Error('Invalid central Portal configuration');
 let smsPhone=null,requestInFlight=false;
 async function emailLink(email,captchaToken){
  const addr=String(email||'').trim().toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)||!captchaToken)throw Error('Email and verification required');
  return client.auth.signInWithOtp({email:addr,options:{shouldCreateUser:false,emailRedirectTo:redirect.href,captchaToken}});
 }
 async function sendSms(employeeNumber,phone,captchaToken){
  const number=String(employeeNumber||'').trim().toUpperCase(),mobile=String(phone||'').trim();
  if(!/^TZ-[0-9]{6,18}$/.test(number)||!/^\+[1-9][0-9]{7,14}$/.test(mobile)||!captchaToken||requestInFlight)throw Error('Employee number, registered phone and verification required');
  requestInFlight=true;smsPhone=null;
  try{const response=await fetcher(endpoint.href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({employeeNumber:number,phone:mobile,captchaToken}),cache:'no-store',credentials:'omit',redirect:'error'});if(response.status!==202)throw Error('SMS request unavailable');smsPhone=mobile;return {message:'If eligible, a one-time code will arrive.'}}finally{requestInFlight=false}
 }
 async function verifySms(code){
  if(!smsPhone||!/^\d{6}$/.test(String(code)))throw Error('Enter the six-digit code');
  const {data,error}=await client.auth.verifyOtp({phone:smsPhone,token:String(code),type:'sms'});
  if(error||!data?.session)throw Error('Sign-in not verified');
  smsPhone=null;await checkAccess(); // central context still enforces password onboarding, global lock and module roles
 }
 return {emailLink,sendSms,verifySms,clear:()=>{smsPhone=null}};
}
