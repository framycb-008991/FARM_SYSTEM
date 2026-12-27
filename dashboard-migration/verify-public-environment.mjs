/* Production release check: fetch and validate genuine upstream data.
 * A weather rate limit must never prevent publishing verified imagery. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const env=createRequire(import.meta.url)('./environment-public.js');
const here=path.dirname(fileURLToPath(import.meta.url)),out=path.join(here,'.build'),origin='https://framycb-008991.github.io';
const headers={'User-Agent':'TCMS3-Farm/1.0 (+https://github.com/framycb-008991/FARM_SYSTEM)'};
const image=await fetch(env.satelliteUrl,{headers:{...headers,Accept:'image/jpeg'},redirect:'error',signal:AbortSignal.timeout(30000)});
console.log('Live satellite HTTP',image.status,image.headers.get('content-type'));
if(!image.ok||!image.headers.get('content-type')?.toLowerCase().startsWith('image/jpeg'))throw Error('EOX did not return an image');
const bytes=Buffer.from(await image.arrayBuffer());if(bytes.length<1024||bytes.length>2000000||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('Invalid satellite JPEG');
fs.writeFileSync(path.join(out,env.satellitePath),bytes);
console.log('PASS live EOX Sentinel-2 JPEG:',bytes.length,'bytes; packaged immutable regional basemap');
let forecast=null;
try{
 const weather=await fetch(env.weatherUrl,{headers:{...headers,Origin:origin},redirect:'error',signal:AbortSignal.timeout(12000)});
 console.log('Live Open-Meteo HTTP',weather.status,'CORS:',weather.headers.get('access-control-allow-origin'));
 if(!weather.ok||!['*',origin].includes(weather.headers.get('access-control-allow-origin')))throw Error('Open-Meteo unavailable');
 forecast=env.normalize(await weather.json());
}catch(e){console.warn('Open-Meteo check unsuccessful:',e.message);
 try{const met=await fetch(env.metUrl,{headers:{...headers,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)});console.log('Live MET Norway HTTP',met.status);if(!met.ok)throw Error('MET unavailable');forecast=env.normalizeMet(await met.json());}catch(e){console.warn('MET weather check unsuccessful:',e.message)}
}
if(forecast){
 const source='window.TCMSReleaseForecast='+JSON.stringify(forecast)+';';
 fs.writeFileSync(path.join(out,'js/environment-release.js'),source);
 const html=path.join(out,'index.html'),hash=createHash('sha256').update(source).digest('hex').slice(0,12);
 fs.writeFileSync(html,fs.readFileSync(html,'utf8').replace(/js\/environment-release\.js\?v=[a-f0-9]{12}/,'js/environment-release.js?v='+hash));
 console.log('PASS live',forecast.source,'forecast:',forecast.forecast.length,'days; recently retrieved fallback packaged');
}else console.warn('No verified weather snapshot; publishing map and live retry only.');
