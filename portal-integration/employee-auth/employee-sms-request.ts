// CENTRAL PORTAL ONLY. Reference Edge Function; keep disabled until staging, CAPTCHA,
// verified Auth phone enrolment, SMS provider/rate limits, and cost approval are configured.
import {createClient} from 'npm:@supabase/supabase-js@2.117.2';
const origin='https://fernandocossa-bot.github.io';
const generic={message:'If the details are eligible, a one-time code will arrive.'};
Deno.serve(async req=>{
 const headers=new Headers({'Cache-Control':'no-store','Content-Type':'application/json','Vary':'Origin'});
 if(req.headers.get('origin')!==origin)return Response.json({error:'ACCESS_DENIED'},{status:403,headers});
 headers.set('Access-Control-Allow-Origin',origin);
 if(req.method==='OPTIONS'){headers.set('Access-Control-Allow-Methods','POST,OPTIONS');headers.set('Access-Control-Allow-Headers','content-type,apikey');return new Response(null,{status:204,headers})}
 if(req.method!=='POST')return Response.json({error:'VALIDATION_ERROR'},{status:405,headers});
 if(Deno.env.get('TCMS_SMS_OTP_ENABLED')!=='true')return Response.json({error:'SERVICE_UNAVAILABLE'},{status:503,headers});
 try{
  const length=Number(req.headers.get('content-length')||0);if(length>8192)return Response.json({error:'VALIDATION_ERROR'},{status:400,headers});
  const reader=req.body?.getReader();if(!reader)return Response.json({error:'VALIDATION_ERROR'},{status:400,headers});
  let size=0,raw='';const decoder=new TextDecoder();
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return Response.json({error:'VALIDATION_ERROR'},{status:400,headers})}raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode()}finally{reader.releaseLock()}
  const b=JSON.parse(raw);if(!b||Object.keys(b).length!==3||typeof b.employeeNumber!=='string'||!/^TZ-[0-9]{6,18}$/.test(b.employeeNumber)||typeof b.phone!=='string'||!/^\+[1-9][0-9]{7,14}$/.test(b.phone)||typeof b.captchaToken!=='string'||b.captchaToken.length<20||b.captchaToken.length>4096)return Response.json({error:'VALIDATION_ERROR'},{status:400,headers});
  const url=Deno.env.get('SUPABASE_URL'),adminKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),anonKey=Deno.env.get('SUPABASE_ANON_KEY');if(!url||!adminKey||!anonKey)return Response.json({error:'SERVICE_UNAVAILABLE'},{status:503,headers});
  const options={auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input:RequestInfo|URL,init?:RequestInit)=>fetch(input,{...init,signal:AbortSignal.timeout(8000)})}};
  const admin=createClient(url,adminKey,options);
  const allowed=await admin.rpc('core_employee_sms_eligible',{p_employee_number:b.employeeNumber,p_phone:b.phone});
  if(!allowed.error&&allowed.data===true){
   const auth=createClient(url,anonKey,options);
   // Supabase Auth must enforce CAPTCHA, verified enrolled phone and its OTP rate limits.
   // No account can be created here; never return the provider's detailed message.
   await auth.auth.signInWithOtp({phone:b.phone,options:{shouldCreateUser:false,captchaToken:b.captchaToken}});
  }
  return Response.json(generic,{status:202,headers});
 }catch{return Response.json(generic,{status:202,headers})}
});
