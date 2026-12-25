import { buildPushPayload } from '@block65/webcrypto-web-push';
import { transitousConfigured, transitousAllowed, fetchTransitous, TRANSITOUS_CACHE_MS } from './transitous.js';
import { dbConfigured, dbAllowed, fetchRailSnapshot } from './db.js';
import { defaultSettings, validateSettings, activeDirections, normalizeTrips, eventsFor, directions } from './core.js';

const RMV='https://www.rmv.de/hapi/';
const CACHE_MS=120000;
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const read=async(env,key)=>{const r=await env.DB.prepare('SELECT value FROM state WHERE key=?').bind(key).first();return r?JSON.parse(r.value):null};
const write=(env,key,val)=>env.DB.prepare('INSERT INTO state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key,JSON.stringify(val)).run();
const del=(env,key)=>env.DB.prepare('DELETE FROM state WHERE key=?').bind(key).run();
const settings=async env=>(await read(env,'settings'))||defaultSettings();
const configured=s=>!!(s.stops.origin&&s.stops.destination);
const rmvReady=env=>!!(env.RMV_ACCESS_ID&&!env.RMV_ACCESS_ID.startsWith('DEIN_'));
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
async function authorized(req,env){
  const supplied=req.headers.get('Authorization')||'';
  if(!env.ACCESS_TOKEN||env.ACCESS_TOKEN.length<24||supplied.length>400)return false;
  const [a,b]=await Promise.all([digest(supplied),digest('Bearer '+env.ACCESS_TOKEN)]);
  let v=0;for(let i=0;i<a.length;i++)v|=a.charCodeAt(i)^b.charCodeAt(i);return v===0;
}
async function body(req){
  const txt=await req.text();if(txt.length>28000)throw Error('Anfrage zu groß.');return JSON.parse(txt);
}
async function rmv(env,path,params){
  if(!env.RMV_ACCESS_ID||env.RMV_ACCESS_ID.startsWith('DEIN_'))throw Error('RMV-API-Schlüssel fehlt im Worker.');
  const url=new URL(path,RMV);
  for(const [k,v] of Object.entries({accessId:env.RMV_ACCESS_ID,format:'json',...params}))url.searchParams.set(k,String(v));
  let response;
  try{response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(15000),redirect:'manual'});}catch{throw Error('RMV momentan nicht erreichbar.');}
  if(!response.ok)throw Error('RMV antwortet mit HTTP '+response.status+'.');
  let raw;try{raw=await response.json();}catch{throw Error('RMV lieferte kein gültiges JSON.');}
  if(raw.errorCode){
    const code=String(raw.errorCode).replace(/[^A-Z0-9_-]/gi,'').slice(0,40);
    // API-Fehler sind keine Ausfälle und keine leere Fahrplanauskunft.
    throw Error('RMV meldet einen API-Fehler ('+code+'). Prüfe Schlüssel und Haltestellen.');
  }
  return raw;
}
async function stopSearch(env,q){
  const raw=await rmv(env,'location.name',{input:q,type:'S',maxNo:12});
  const entries=raw.stopLocationOrCoordLocation||raw.LocationList?.stopLocationOrCoordLocation||raw.StopLocation||[];
  const items=Array.isArray(entries)?entries:[entries];
  const result=items.map(x=>x.StopLocation||x.stopLocation||x).filter(x=>x.id&&x.name&&x.type!=='ADR'&&x.type!=='POI').map(x=>({id:String(x.extId||x.id),name:String(x.name)}));
  return [...new Map(result.map(x=>[x.id,x])).values()];
}
async function getRmvRoutes(env,s,dir,{force=false}={}){
  if(!configured(s))throw Error('Bitte zuerst die beiden RMV-Haltestellen in den Einstellungen auswählen.');
  const [a,b]=dir==='hin'?[s.stops.origin,s.stops.destination]:[s.stops.destination,s.stops.origin];
  const key='route:'+dir;
  const cache=await read(env,key);
  const same=cache?.originId===a.id&&cache?.destinationId===b.id;
  const age=same?Date.now()-Date.parse(cache.updatedAt):Infinity;
  if(same&&age<CACHE_MS&&!force)return {...cache,stale:false};
  const errKey='error:'+dir;
  const err=await read(env,errKey);
  if(err&&err.originId===a.id&&err.destinationId===b.id&&Date.now()-err.at<CACHE_MS&&!force){
    if(same&&age<86400000)return {...cache,stale:true,error:err.message};
    throw Error(err.message);
  }
  try{
    const raw=await rmv(env,'trip',{originId:a.id,destId:b.id,numF:6,rtMode:'INFOS',passlist:0});
    if(!('Trip' in raw)&&Object.keys(raw).length===0)throw Error('RMV lieferte eine unerwartete Antwort.');
    const data={...normalizeTrips(raw,dir),source:'RMV',scope:'full',origin:a.name,destination:b.name,originId:a.id,destinationId:b.id};
    await write(env,key,data);await del(env,errKey);
    return {...data,stale:false};
  }catch(e){
    const message=e instanceof Error?e.message:'Unbekannter RMV-Fehler.';
    await write(env,errKey,{at:Date.now(),originId:a.id,destinationId:b.id,message});
    if(same&&age<86400000)return {...cache,stale:true,error:message};
    throw Error(message);
  }
}
// DB snapshots are shared by both directions, so an overlapping time window
// does not cause a second set of DB calls. Separate from the RMV cache.
async function getDbRoutes(env,dir){
  const key='db:snapshot',cache=await read(env,key),saved=cache?.[dir];
  const age=saved?Date.now()-Date.parse(saved.updatedAt):Infinity;
  if(age<CACHE_MS)return {...saved,stale:false};
  const failure=await read(env,'db:error');
  if(failure&&Date.now()-failure.at<CACHE_MS){
    if(saved&&age<86400000)return {...saved,stale:true,error:failure.message};
    throw Error(failure.message);
  }
  try{
    const snapshot=await fetchRailSnapshot(env,{read:k=>read(env,k),write:(k,v)=>write(env,k,v)});
    await write(env,key,snapshot);await del(env,'db:error');
    return {...snapshot[dir],stale:false};
  }catch(e){
    const message=e instanceof Error?e.message:'DB-Abruf fehlgeschlagen.';
    await write(env,'db:error',{at:Date.now(),message});
    if(saved&&age<86400000)return {...saved,stale:true,error:message};
    throw Error(message);
  }
}
// Cache and cooldown apply even when cron requests force-refresh. The
// opt-in is evaluated before reaching this function; no calls before coordination.
async function getTransitousRoutes(env,dir){
  const key='transitous:route:'+dir, errKey='transitous:error:'+dir;
  const cache=await read(env,key),age=cache?Date.now()-Date.parse(cache.updatedAt):Infinity;
  if(age<TRANSITOUS_CACHE_MS)return {...cache,stale:false};
  const failure=await read(env,errKey);
  if(failure&&Date.now()-failure.at<TRANSITOUS_CACHE_MS){
    if(cache&&age<86400000)return {...cache,stale:true,error:failure.message};
    throw Error(failure.message);
  }
  try{
    const data=await fetchTransitous(env,dir);
    await write(env,key,data);await del(env,errKey);return {...data,stale:false};
  }catch(e){
    const message=e instanceof Error?e.message:'Transitous-Abruf fehlgeschlagen.';
    await write(env,errKey,{at:Date.now(),message});
    if(cache&&age<86400000)return {...cache,stale:true,error:message};
    throw Error(message);
  }
}
async function getRoutes(env,s,dir,options={}){
  let rmvResult=null,rmvError=null;
  if(rmvReady(env)&&configured(s)){
    try{
      rmvResult=await getRmvRoutes(env,s,dir,options);
      if(!rmvResult.stale)return {...rmvResult,source:'RMV',scope:'full'};
      rmvError=rmvResult.error||'RMV-Daten veraltet.';
    }catch(e){rmvError=e.message;}
  }else rmvError=rmvReady(env)?'Bitte RMV-Haltestellen in den Einstellungen auswählen.':'RMV-API-Schlüssel fehlt im Worker.';
  let transitResult=null,errors=[rmvError];
  if(transitousConfigured(env)&&transitousAllowed(s)){
    try{
      transitResult=await getTransitousRoutes(env,dir);
      if(!transitResult.stale)return {...transitResult,fallbackReason:rmvError};
      errors.push(transitResult.error||'Transitous-Daten veraltet.');
    }catch(e){errors.push('Transitous: '+e.message);}
  }
  if(dbConfigured(env)&&dbAllowed(s)){
    try{
      const data=await getDbRoutes(env,dir);
      if(!data.stale||(!rmvResult&&!transitResult))return {...data,fallbackReason:errors.join(' · ')};
      errors.push(data.error||'DB-Daten veraltet.');
    }catch(e){errors.push('DB: '+e.message);}
  }
  if(rmvResult)return {...rmvResult,source:'RMV',scope:'full',error:errors.join(' · ')};
  if(transitResult)return {...transitResult,error:errors.join(' · ')};
  throw Error(errors.join(' · ')+(dbConfigured(env)&&!dbAllowed(s)?' DB-Ersatz nur für Nauheim ↔ Darmstadt.':'')+(!transitousConfigured(env)?' Transitous noch deaktiviert.':''));
}
function validSubscription(s){
  if(!s||typeof s.endpoint!=='string'||s.endpoint.length>2200||typeof s.keys?.p256dh!=='string'||typeof s.keys?.auth!=='string')return false;
  let u;try{u=new URL(s.endpoint);}catch{return false;}
  const host=u.hostname;
  const allowed=host==='web.push.apple.com'||host.endsWith('.push.apple.com')||host==='fcm.googleapis.com'||host==='updates.push.services.mozilla.com'||host.endsWith('.notify.windows.com');
  return allowed&&u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&/^[\w-]{87}$/.test(s.keys.p256dh)&&/^[\w-]{22}$/.test(s.keys.auth);
}
const subscriptionRows=async env=>(await env.DB.prepare('SELECT endpoint,data FROM subscriptions LIMIT 3').all()).results;
function vapid(env){if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY||!env.VAPID_SUBJECT)throw Error('Web Push ist auf dem Worker noch nicht konfiguriert.');return {subject:env.VAPID_SUBJECT,publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY}}
async function send(env,sub,data){
  if(!validSubscription(sub))return {ok:false,status:400};
  const request=await buildPushPayload({data,options:{ttl:300,urgency:'high'}},sub,vapid(env));
  const result=await fetch(sub.endpoint,{...request,redirect:'manual',signal:AbortSignal.timeout(15000)});
  console.log('Push HTTP Status:',result.status);
  if(result.status===410||result.status===404)await env.DB.prepare('DELETE FROM subscriptions WHERE endpoint=?').bind(sub.endpoint).run();
  return {ok:result.ok,status:result.status};
}
async function runCheck(env,date=new Date()){
  const s=await settings(env), active=activeDirections(s,date);
  if(!active.length||!((rmvReady(env)&&configured(s))||(dbConfigured(env)&&dbAllowed(s))||(transitousConfigured(env)&&transitousAllowed(s))))return;
  const subs=await subscriptionRows(env); if(!subs.length)return;
  const health={checkedAt:new Date().toISOString(),directions:active,errors:[],sent:0,sources:{}};
  try{
    const events=[];
    for(const dir of active)try{
      const data=await getRoutes(env,s,dir,{force:true});
      health.sources[dir]=data.source||'RMV';
      if(data.stale){health.errors.push(data.error);continue;}
      events.push(...eventsFor(data,s));
    }catch(e){health.errors.push(e.message);}
    await env.DB.prepare('DELETE FROM sent WHERE sent_at<?').bind(Date.now()-36*3600000).run();
    for(const row of subs){
      const ids=await Promise.all(events.map(async event=>({event,key:await digest(row.endpoint+'|'+event.id)})));
      if(!ids.length)continue;
      // Chunk the D1 lookup to avoid parameter limits.
      const seen=new Set();
      for(let i=0;i<ids.length;i+=40){const keys=ids.slice(i,i+40).map(x=>x.key);
        const result=await env.DB.prepare('SELECT key FROM sent WHERE key IN ('+keys.map(()=>'?').join(',')+')').bind(...keys).all();
        for(const row of result.results)seen.add(row.key);
      }
      const pending=ids.filter(x=>!seen.has(x.key));
      if(!pending.length)continue;
      const selected=pending.slice(0,3);
      const event=selected[0].event;
      const msg={title:selected.length===1?event.title:'PendelRadar · '+selected.length+' neue Meldungen',body:selected.map(x=>x.event.body).join('\n').slice(0,750),url:'/'};
      try{
        const result=await send(env,JSON.parse(row.data),msg);
        if(result.ok){await env.DB.batch(selected.map(x=>env.DB.prepare('INSERT OR IGNORE INTO sent(key,sent_at) VALUES(?,?)').bind(x.key,Date.now())));health.sent++;}
        else health.errors.push('Push-Dienst: HTTP '+result.status);
      }catch{health.errors.push('Push konnte nicht versendet werden. Einstellungen und Schlüssel prüfen.');}
    }
  }finally{await write(env,'health',health);}
}
async function api(req,env,url){
  if(!await authorized(req,env))return json({error:'Zugriff verweigert. Bitte deinen persönlichen App-Code eingeben.'},401);
  const path=url.pathname,method=req.method;
  if(path==='/api/settings'&&method==='GET'){const s=await settings(env);return json({settings:s,health:await read(env,'health'),pushConfigured:!!(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT),rmvConfigured:rmvReady(env),dbConfigured:dbConfigured(env),dbAllowed:dbAllowed(s),transitousConfigured:transitousConfigured(env),transitousAllowed:transitousAllowed(s)});}
  if(path==='/api/settings'&&method==='PUT'){
    const s=validateSettings(await body(req)),old=await settings(env);
    if(JSON.stringify(old.stops)!==JSON.stringify(s.stops)){await del(env,'route:hin');await del(env,'route:zurueck');await del(env,'error:hin');await del(env,'error:zurueck');}
    await write(env,'settings',s);return json({settings:s});
  }
  if(path==='/api/stops'&&method==='GET'){
    const q=(url.searchParams.get('q')||'').trim();if(q.length<3||q.length>100)return json({error:'Bitte mindestens 3 Zeichen eingeben.'},400);
    return json({stops:await stopSearch(env,q)});
  }
  if(path==='/api/route'&&method==='GET'){
    const dir=url.searchParams.get('direction')||'hin';if(!directions.includes(dir))return json({error:'Unbekannte Richtung.'},400);
    return json(await getRoutes(env,await settings(env),dir));
  }
  if(path==='/api/push/key'&&method==='GET'){vapid(env);return json({publicKey:env.VAPID_PUBLIC_KEY});}
  if(path==='/api/push/subscribe'&&method==='POST'){
    vapid(env);const sub=await body(req);if(!validSubscription(sub))return json({error:'Push-Endpunkt wird nicht unterstützt.'},400);
    const exists=await env.DB.prepare('SELECT endpoint FROM subscriptions WHERE endpoint=?').bind(sub.endpoint).first();
    if(!exists&&(await subscriptionRows(env)).length>=3)return json({error:'Maximal drei Geräte. Entferne zuerst eine alte Anmeldung.'},400);
    await env.DB.prepare('INSERT INTO subscriptions(endpoint,data) VALUES(?,?) ON CONFLICT(endpoint) DO UPDATE SET data=excluded.data').bind(sub.endpoint,JSON.stringify(sub)).run();
    return json({ok:true});
  }
  if(path==='/api/push/unsubscribe'&&method==='POST'){
    const {endpoint}=await body(req);if(typeof endpoint==='string')await env.DB.prepare('DELETE FROM subscriptions WHERE endpoint=?').bind(endpoint).run();return json({ok:true});
  }
  if(path==='/api/push/test'&&method==='POST'){
    const {endpoint}=await body(req),row=await env.DB.prepare('SELECT data FROM subscriptions WHERE endpoint=?').bind(String(endpoint)).first();
    if(!row)return json({error:'Dieses Gerät ist nicht angemeldet.'},400);
    const result=await send(env,JSON.parse(row.data),{title:'PendelRadar · Test',body:'Deine Push-Mitteilungen funktionieren!',url:'/'});
    return result.ok?json({ok:true}):json({error:'Push-Dienst antwortet mit HTTP '+result.status+'.'},502);
  }
  if(path==='/api/push/clear'&&method==='POST'){
    await env.DB.prepare('DELETE FROM subscriptions').run();return json({ok:true});
  }
  return json({error:'Nicht gefunden.'},404);
}
export default {
  async fetch(req,env){
    const url=new URL(req.url);
    if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(req);
    try{return await api(req,env,url);}catch(e){return json({error:e instanceof SyntaxError?'Ungültiges JSON.':e.message||'Anfrage fehlgeschlagen.'},400);}
  },
  scheduled(controller,env,ctx){ctx.waitUntil(runCheck(env,new Date(controller.scheduledTime)).catch(async()=>{try{await write(env,'health',{checkedAt:new Date().toISOString(),errors:['Hintergrundprüfung fehlgeschlagen.'],sent:0});}catch{}}));}
};
