/* Production-only release check: no secrets, no synthetic provider responses.
 * Download an actual historical satellite image and verify real forecast CORS. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const env=createRequire(import.meta.url)('./environment-public.js');
const here=path.dirname(fileURLToPath(import.meta.url)),out=path.join(here,'.build'),origin='https://framycb-008991.github.io';
const headers={'User-Agent':'TCMS3-Farm/1.0 (+https://github.com/framycb-008991/FARM_SYSTEM)'};
const [image,weather]=await Promise.all([
 fetch(env.satelliteUrl,{headers:{...headers,Accept:'image/jpeg'},redirect:'error',signal:AbortSignal.timeout(30000)}),
 fetch(env.weatherUrl,{headers:{...headers,Origin:origin},redirect:'error',signal:AbortSignal.timeout(20000)})
]);
console.log('Live satellite HTTP',image.status,image.headers.get('content-type'));
console.log('Live Open-Meteo HTTP',weather.status,'CORS:',weather.headers.get('access-control-allow-origin'));
if(!image.ok||!image.headers.get('content-type')?.toLowerCase().startsWith('image/jpeg'))throw Error('EOX did not return an image');
const bytes=Buffer.from(await image.arrayBuffer());if(bytes.length<1024||bytes.length>2000000||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)throw Error('Invalid satellite JPEG');
if(!weather.ok||!['*',origin].includes(weather.headers.get('access-control-allow-origin')))throw Error('Live forecast unavailable or browser CORS not supported');
const normalized=env.normalize(await weather.json());
console.log('PASS live forecast:',normalized.forecast.length,'days; daily values and weather codes validated');
fs.writeFileSync(path.join(out,env.satellitePath),bytes);
console.log('PASS live EOX Sentinel-2 JPEG:',bytes.length,'bytes; packaged immutable regional basemap');
