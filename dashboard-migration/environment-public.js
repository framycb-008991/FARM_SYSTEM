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
 let cache=null,pending=null;
 async function forecast(s){
  if(!canUse(s))throw Error('unverified environment session');
  if(cache&&Date.now()-Date.parse(cache.fetchedAt)<10*60000)return cache;
  if(pending)return pending;
  const work=(async()=>{const r=await fetch(weatherUrl,{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(7000)});if(!r.ok)throw Error('public forecast unavailable');const body=await r.text();if(body.length>200000)throw Error('public forecast too large');return cache=normalize(JSON.parse(body))})();pending=work;try{return await work}finally{if(pending===work)pending=null}
 }
 const api=Object.freeze({weatherUrl,satelliteUrl,bounds,satellitePath,canUse,normalize,forecast});
 if(typeof module==='object'&&module.exports)module.exports=api;else global.TCMSPublicEnvironment=api;
})(typeof window==='undefined'?globalThis:window);
