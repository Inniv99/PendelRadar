import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import {generateKeyPairSync, randomBytes} from 'node:crypto';
import worker from '../src/worker.js';
import {defaultSettings} from '../src/core.js';
function d1(){
  const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../schema.sql',import.meta.url),'utf8'));
  const api={prepare(sql){
    const arr=[];
    return {bind(...v){arr.push(...v);return this},async first(){return db.prepare(sql).get(...arr)||null},async all(){return {results:db.prepare(sql).all(...arr)}},async run(){return db.prepare(sql).run(...arr)}}
  },async batch(stmts){return Promise.all(stmts.map(s=>s.run()))}};
  return api;
}
function keys(){const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});const p=publicKey.export({format:'jwk'}),s=privateKey.export({format:'jwk'});return {pub:Buffer.concat([Buffer.from([4]),Buffer.from(p.x,'base64url'),Buffer.from(p.y,'base64url')]).toString('base64url'),priv:s.d}}
test('worker integration: protected API, RMV search & cache, subscription, encrypted test and scheduled dedup',async()=>{
  const server=keys(),client=keys(),token=randomBytes(32).toString('base64url');
  const env={DB:d1(),ACCESS_TOKEN:token,RMV_ACCESS_ID:'test-only-key',VAPID_PUBLIC_KEY:server.pub,VAPID_PRIVATE_KEY:server.priv,VAPID_SUBJECT:'mailto:test@example.com'};
  let rmvCount=0,pushCount=0,lastUrl=null;
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async (input,init)=>{
    const u=new URL(String(input));lastUrl=u;
    if(u.hostname==='www.rmv.de'){
      assert.equal(u.searchParams.get('accessId'),'test-only-key');
      if(u.pathname.endsWith('location.name'))return Response.json({stopLocationOrCoordLocation:[{StopLocation:{name:'Nauheim Bahnhof',id:'A=1',extId:'101'}}]});
      rmvCount++;
      assert.equal(u.searchParams.get('rtMode'),'INFOS');
      return Response.json({Trip:[{LegList:{Leg:[{type:'JNY',Product:[{line:'RB 75'}],Origin:{name:'Nauheim',date:'2026-07-06',time:'07:10:00',rtTime:'07:18:00'},Destination:{name:'Schloss',date:'2026-07-06',time:'07:55:00',rtTime:'08:03:00'}}]}}]});
    }
    if(u.hostname==='web.push.apple.com'){
      pushCount++;assert.match(init.headers.authorization||init.headers.Authorization,/^vapid /i);assert.equal(init.headers['content-encoding'],'aes128gcm');assert.ok(init.body.byteLength>100);return new Response(null,{status:201});
    }
    throw Error('Unexpected mocked fetch');
  };
  const request=async(path,method='GET',body,auth=true)=>worker.fetch(new Request('https://app.example/api/'+path,{method,headers:auth?{Authorization:'Bearer '+token,'Content-Type':'application/json'}:{},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env);
  try{
    assert.equal((await request('settings','GET',undefined,false)).status,401);
    assert.deepEqual((await (await request('stops?q=Nauheim')).json()).stops,[{id:'101',name:'Nauheim Bahnhof'}]);
    const s=defaultSettings();s.enabled=true;s.stops={origin:{id:'101',name:'Nauheim'},destination:{id:'202',name:'Schloss'}};s.windows=[{direction:'hin',days:[1],start:'06:00',end:'09:00'}];
    assert.equal((await request('settings','PUT',s)).status,200);
    const d=await (await request('route?direction=hin')).json();assert.equal(d.trips[0].maxDelay,8);assert.equal(lastUrl.searchParams.get('originId'),'101');
    await request('route?direction=hin');assert.equal(rmvCount,1);
    await request('route?direction=zurueck');assert.equal(lastUrl.searchParams.get('originId'),'202');
    const sub={endpoint:'https://web.push.apple.com/TEST',expirationTime:null,keys:{p256dh:client.pub,auth:randomBytes(16).toString('base64url')}};
    assert.equal((await request('push/subscribe','POST',{...sub,endpoint:'https://example.com/'})).status,400);
    assert.equal((await request('push/subscribe','POST',sub)).status,200);
    const testResponse=await request('push/test','POST',{endpoint:sub.endpoint});assert.equal(testResponse.status,200,await testResponse.text());
    assert.equal(pushCount,1);
    const cron=async()=>{let p;worker.scheduled({scheduledTime:Date.parse('2026-07-06T05:30Z')},env,{waitUntil(v){p=v}});await p;};
    await cron();assert.equal(pushCount,2);
    await cron();assert.equal(pushCount,2);
    const health=(await (await request('settings')).json()).health;
    assert.equal(health.sent,0);
    assert.equal((await request('push/unsubscribe','POST',{endpoint:sub.endpoint})).status,200);
  }finally{globalThis.fetch=oldFetch}
});

test('DB fallback works without RMV stops; shared cache, RMV priority, background push, unrelated route blocked',async()=>{
  const {berlin}=await import('../src/core.js');
  const server=keys(),client=keys(),token=randomBytes(32).toString('base64url');
  const env={DB:d1(),ACCESS_TOKEN:token,DB_CLIENT_ID:'test-client',DB_API_KEY:'test-secret',VAPID_PUBLIC_KEY:server.pub,VAPID_PRIVATE_KEY:server.priv,VAPID_SUBJECT:'mailto:test@example.com'};
  const now=new Date(),date=new Date(now.getTime()+10*60000);
  const ts=d=>{const b=berlin(d);return b.date.slice(2).replaceAll('-','')+b.time.replace(':','')};
  const depart=ts(date),departActual=ts(new Date(date.getTime()+8*60000)),arrival=ts(new Date(date.getTime()+20*60000));
  const planA='<timetable><s id="222-2612250000-1"><tl c="RB" n="7532"/><dp pt="'+depart+'" l="75" pp="1" ppth="Darmstadt Hbf"/></s></timetable>';
  const planB='<timetable><s id="222-2612250000-2"><ar pt="'+arrival+'" ppth="Nauheim(b Groß Gerau)"/></s></timetable>';
  const chgA='<timetable><s id="222-2612250000-1"><dp ct="'+departActual+'"/></s></timetable>';
  let calls=0,pushCount=0,rmvFail=false;
  const old=globalThis.fetch;
  globalThis.fetch=async (input,init)=>{
    const u=new URL(String(input));
    if(u.hostname==='apis.deutschebahn.com'){
      calls++;assert.equal(init.headers['DB-Client-ID'],'test-client');assert.equal(init.headers['DB-Api-Key'],'test-secret');
      const a=u.pathname.includes('8004210');return new Response(u.pathname.includes('/plan/')?(a?planA:planB):(a?chgA:'<timetable/>'));
    }
    if(u.hostname==='www.rmv.de')return rmvFail?new Response(null,{status:503}):Response.json({Trip:[]});
    if(u.hostname==='web.push.apple.com'){pushCount++;return new Response(null,{status:201});}
    throw Error('Unexpected mocked fetch');
  };
  const request=async(path,method='GET',body)=>worker.fetch(new Request('https://app.example/api/'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env);
  try{
    const info=await (await request('settings')).json();
    assert.equal(info.rmvConfigured,false);assert.equal(info.dbConfigured,true);assert.equal(info.dbAllowed,true);
    const d=await (await request('route?direction=hin')).json();assert.equal(d.source,'DB',JSON.stringify(d));assert.equal(d.destination,'Darmstadt Hbf');assert.equal(d.trips[0].maxDelay,8);
    const initialCalls=calls;const back=await (await request('route?direction=zurueck')).json();assert.equal(back.origin,'Darmstadt Hbf');assert.equal(calls,initialCalls);
    const s=defaultSettings();s.enabled=true;s.windows=[{direction:'hin',days:[1],start:'06:00',end:'09:00'}];
    await request('settings','PUT',s);
    const sub={endpoint:'https://web.push.apple.com/TEST',expirationTime:null,keys:{p256dh:client.pub,auth:randomBytes(16).toString('base64url')}};
    assert.equal((await request('push/subscribe','POST',sub)).status,200);
    let scheduled;worker.scheduled({scheduledTime:Date.parse('2026-07-06T05:30Z')},env,{waitUntil(v){scheduled=v}});await scheduled;
    assert.equal(pushCount,1);const health=(await (await request('settings')).json()).health;assert.equal(health.sources.hin,'DB');assert.equal(health.sent,1);
    // A configured working RMV source always takes priority, including valid empty replies.
    env.RMV_ACCESS_ID='test-rmv';s.stops={origin:{id:'3011326',name:'Nauheim Bahnhof'},destination:{id:'3016016',name:'Darmstadt Schloss'}};
    await request('settings','PUT',s);
    const r=await (await request('route?direction=hin')).json();assert.equal(r.source,'RMV');assert.equal(r.destination,'Darmstadt Schloss');
    rmvFail=true;const different=await (await request('route?direction=zurueck')).json();assert.equal(different.source,'DB');
    delete env.RMV_ACCESS_ID;s.stops.destination={id:'999',name:'Frankfurt Hbf'};
    await request('settings','PUT',s);
    assert.equal((await request('route?direction=hin')).status,400);
  }finally{globalThis.fetch=old;}
});

test('Transitous opt-in gates all calls, caches independently and wins before DB',async()=>{
  const token=randomBytes(32).toString('base64url'),env={DB:d1(),ACCESS_TOKEN:token};
  const old=globalThis.fetch;
  let calls=0,rmvCalls=0;
  globalThis.fetch=async (u,opts)=>{
    const url=new URL(String(u));
    if(url.hostname==='www.rmv.de'){rmvCalls++;return Response.json({Trip:[]});}
    assert.equal(url.hostname,'api.transitous.org');calls++;return Response.json({itineraries:[]});
  };
  const request=async(path,method='GET',body)=>worker.fetch(new Request('https://app.example/api/'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env);
  try{
    assert.equal((await request('route')).status,400);assert.equal(calls,0);
    env.TRANSITOUS_CONTACT='https://example.com';assert.equal((await request('route')).status,400);assert.equal(calls,0);
    env.TRANSITOUS_AUTOMATION_APPROVED='yes';
    env.DB_CLIENT_ID='mock';env.DB_API_KEY='mock';
    assert.equal((await (await request('settings')).json()).transitousConfigured,true);
    assert.equal((await (await request('route')).json()).source,'Transitous');
    await request('route');assert.equal(calls,1);
    assert.equal((await (await request('route?direction=zurueck')).json()).source,'Transitous');assert.equal(calls,2);
    const s=defaultSettings();s.stops={origin:{id:'3011326',name:'Nauheim Bahnhof'},destination:{id:'3016016',name:'Darmstadt Schloss'}};
    env.RMV_ACCESS_ID='test-rmv';await request('settings','PUT',s);
    assert.equal((await (await request('route')).json()).source,'RMV');assert.equal(rmvCalls,1);assert.equal(calls,2);
    delete env.RMV_ACCESS_ID;delete env.DB_CLIENT_ID;delete env.DB_API_KEY;
    s.stops.destination={id:'9999',name:'Frankfurt Hbf'};await request('settings','PUT',s);
    assert.equal((await request('route')).status,400);assert.equal(calls,2);
    delete env.TRANSITOUS_AUTOMATION_APPROVED;s.stops.destination=null;await request('settings','PUT',s);
    assert.equal((await request('route')).status,400);assert.equal(calls,2);
  }finally{globalThis.fetch=old;}
});
