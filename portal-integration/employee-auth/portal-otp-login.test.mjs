import test from 'node:test';import assert from 'node:assert/strict';import {makeEmployeeOtpLogin} from './portal-otp-login.mjs';
test('email and SMS never create a new Auth identity and verified SMS calls central access check',async()=>{
 let calls=[],checked=0;
 const client={auth:{signInWithOtp:async p=>{calls.push(p);return {error:null}},verifyOtp:async p=>{calls.push(p);return {data:{session:{user:{id:'mock'}}},error:null}}}};
 const auth=makeEmployeeOtpLogin({client,smsEndpoint:'https://example.invalid/employee-sms-request',redirectTo:'https://fernandocossa-bot.github.io/tcms-portal/index.html',checkAccess:async()=>{checked++},fetcher:async(u,o)=>{calls.push(JSON.parse(o.body));return {status:202}}});
 await auth.emailLink('test@example.invalid','captcha');assert.equal(calls[0].options.shouldCreateUser,false);
 await assert.rejects(auth.verifySms('123456'));await assert.rejects(auth.sendSms('fake','+258111111111','captcha'));
 await auth.sendSms('TZ-000001','+258111111111','captcha');assert.equal(calls[1].employeeNumber,'TZ-000001');assert.equal(checked,0);await auth.verifySms('123456');assert.equal(calls[2].type,'sms');assert.equal(checked,1);
});
