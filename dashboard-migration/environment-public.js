/* Fixed, public environmental data only. Never use plot geometry, user location,
 * identity, tokens or user-entered coordinates in these requests. */
(function(global){
 'use strict';
 const weatherUrl='https://api.open-meteo.com/v1/forecast?latitude=-19.34&longitude=34.24&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max&temperature_unit=celsius&wind_speed_unit=ms&precipitation_unit=mm&timezone=Africa%2FMaputo&forecast_days=6';
 const satelliteUrl='https://tiles.maps.eox.at/map?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=s2cloudless_3857&STYLES=&SRS=EPSG%3A3857&BBOX=3808239.780038,-2197366.275928,3814918.949485,-2190288.093117&WIDTH=1024&HEIGHT=1024&FORMAT=image%2Fjpeg';
 const bounds=[[-19.36,34.21],[-19.30,34.27]], satellitePath='images/mecuzi-sentinel-2016.jpg';
 const roles=new Set(['top_management','farm_coordinator','production_manager','production_point_supervisor','farm_technician']);
 const canUse=s=>!!s&&!s.training&&!s.previewOnly&&roles.has(s.role)&&(!s.standaloneExpiresAt||Date.parse(s.standaloneExpiresAt)>Date.now());
 function symbol(n){if(n===0)return 'clearsky_day';if(n===1)return 'fair_day';if(n===2)return 'partlycloudy_day';if(n===3)return 'cloudy';if([45,48].includes(n))return 'fog';if([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(n))return 'rain';if([71,73,75,77,85,86].includes(n))return 'snow';if([95,96,99].includes(n))return 'thunder';return null}
 function normalize(raw,now=new Date()){
  const d=raw?.daily,u=raw?.daily_units;
  if(!d||!u||raw.timezone!=='Africa/Maputo'||u.temperature_2m_max!=='°C'||u.temperature_2m_min!=='°C'||u.precipitation_sum!=='mm'||u.wind_speed_10m_max!=='m/s'||!Array.isArray(d.time)||d.time.length<1||d.time.length>6)throw Error('forecast schema invalid');
  const keys=['temperature_2m_min','temperature_2m_max','precipitation_sum','wind_speed_10m_max','weather_code'];
  if(keys.some(k=>!Array.isArray(d[k])||d[k].length!==d.time.length))throw Error('forecast schema invalid');
  const val=(v,lo,hi)=>typeof v==='number'&&Number.isFinite(v)&&v>=lo&&v<=hi?v:null;
  const forecast=d.time.map((date,i)=>{
   if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||(i&&date<=d.time[i-1]))throw Error('forecast dates invalid');
   const minC=val(d.temperature_2m_min[i],-80,70),maxC=val(d.temperature_2m_max[i],-80,70);if(minC!==null&&maxC!==null&&minC>maxC)throw Error('forecast temperature invalid');
   return {date,minC,maxC,rainMm:val(d.precipitation_sum[i],0,1000),maxWindMs:val(d.wind_speed_10m_max[i],0,150),symbol:symbol(d.weather_code[i])};
  });
  if(!forecast.some(d=>d.minC!==null&&d.maxC!==null))throw Error('empty forecast');
  return {source:'Open-Meteo',forecast,fetchedAt:now.toISOString(),timezone:'Africa/Maputo',region:'Mecuzi · Ponto C (approximate)'};
 }
 const metUrl='https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=-19.34&lon=34.24';
 function normalizeMet(raw,now=new Date()){
  const series=raw?.properties?.timeseries,days=new Map(),value=(n,lo,hi)=>typeof n==='number'&&Number.isFinite(n)&&n>=lo&&n<=hi?n:null;
  if(!Array.isArray(series)||!series.length||series.length>300)throw Error('invalid MET forecast');
  for(const row of series){const t=row?.time,d=row?.data;if(typeof t!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(t))continue;const day=t.slice(0,10),hour=Number(t.slice(11,13));if(!days.has(day))days.set(day,{temps:[],rain:new Map(),symbols:[],wind:[]});const a=days.get(day),temp=value(d?.instant?.details?.air_temperature,-80,70),wind=value(d?.instant?.details?.wind_speed,0,150);if(temp!==null)a.temps.push(temp);if(wind!==null)a.wind.push(wind);if([0,6,12,18].includes(hour)){const rain=value(d?.next_6_hours?.details?.precipitation_amount,0,1000),sym=d?.next_6_hours?.summary?.symbol_code;if(rain!==null)a.rain.set(hour,rain);if(typeof sym==='string'&&/^[a-z_]{1,40}$/.test(sym))a.symbols.push(sym)}}
  const forecast=[...days.entries()].sort((a,b)=>a[0].localeCompare(b[0])).slice(0,6).map(([date,x])=>({date,minC:x.temps.length?Math.min(...x.temps):null,maxC:x.temps.length?Math.max(...x.temps):null,rainMm:x.rain.size===4?[...x.rain.values()].reduce((a,b)=>a+b,0):null,maxWindMs:x.wind.length?Math.max(...x.wind):null,symbol:x.symbols[Math.floor(x.symbols.length/2)]||null}));
  if(!forecast.some(d=>d.maxC!==null))throw Error('empty MET forecast');const updated=raw?.properties?.meta?.updated_at;
  return {source:'MET Norway',forecast,issuedAt:typeof updated==='string'&&Number.isFinite(Date.parse(updated))?updated:null,fetchedAt:now.toISOString(),timezone:'UTC',region:'Mecuzi · Ponto C (approximate)'};
 }
 function releaseForecast(s,now=Date.now()){
   const r=global.TCMSReleaseForecast,age=now-Date.parse(r?.fetchedAt);if(!canUse(s)||!r||!Number.isFinite(age)||age<0||age>12*3600000||!['MET Norway','Open-Meteo'].includes(r.source)||!Array.isArray(r.forecast)||!r.forecast.length||r.forecast.length>6)return null;return {...r,releaseCache:true};
 }
 let cache=null,pending=null;
 async function forecast(s){
  if(!canUse(s))throw Error('unverified environment session');
  if(cache&&Date.now()-Date.parse(cache.fetchedAt)<10*60000)return cache;
  if(pending)return pending;
  const work=(async()=>{const r=await fetch(weatherUrl,{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(7000)});if(!r.ok)throw Error('public forecast unavailable');const body=await r.text();if(body.length>200000)throw Error('public forecast too large');return cache=normalize(JSON.parse(body))})();pending=work;try{return await work}finally{if(pending===work)pending=null}
 }
 const api=Object.freeze({weatherUrl,metUrl,satelliteUrl,bounds,satellitePath,canUse,normalize,normalizeMet,releaseForecast,forecast});
 if(typeof module==='object'&&module.exports)module.exports=api;else global.TCMSPublicEnvironment=api;
})(typeof window==='undefined'?globalThis:window);
