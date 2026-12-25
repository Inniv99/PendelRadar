import test from 'node:test';
import assert from 'node:assert/strict';
import {parseBoard,mergeBoards,buildRailRoutes,hourSlots,dbAllowed,fetchRailSnapshot} from '../src/db.js';
import {defaultSettings,eventsFor} from '../src/core.js';
const now=new Date('2026-07-06T05:00:00Z');
const planA='<timetable station="Nauheim(b Groß Gerau)"><s id="-123-2607060600-4"><tl c="RB" n="75321"/><dp pt="2607060710" pp="1" l="75" ppth="Groß Gerau|Darmstadt Hbf|Dieburg"/></s><s id="987-2607060620-9"><tl c="RB" n="75322"/><dp pt="2607060720" pp="2" l="75" ppth="Wiesbaden Hbf"/></s><s id="124-2607060600-4"><tl c="RB" n="75323"/><dp pt="2607060740" pp="1" l="75" ppth="Darmstadt Hbf"/></s><s id="125-2607060600-4"><tl c="RB" n="75324"/><dp pt="2607060750" pp="1" l="75" ppth="Darmstadt Hbf"/></s></timetable>';
const changesA='<timetable><s id="-123-2607060600-4"><dp ct="2607060718" cp="2"><m id="m1" t="d" c="11"/></dp></s><s id="124-2607060600-4"><dp cs="c"/></s></timetable>';
const planB='<timetable><s id="-123-2607060600-8"><tl c="RB" n="75321"/><ar pt="2607060727" pp="4" ppth="Nauheim(b Gro&#223; Gerau)|Groß Gerau"/></s><s id="124-2607060600-8"><ar pt="2607060757" ppth="Nauheim(b Groß Gerau)"/></s><s id="987-2607060620-5"><tl c="RB" n="75322"/><dp pt="2607060702" l="75" ppth="Nauheim(b Groß Gerau)|Wiesbaden Hbf"/></s></timetable>';
const changesB='<timetable><s id="-123-2607060600-8"><ar ct="2607060734"/></s><s id="124-2607060600-8"><ar cs="c"/></s></timetable>';
test('DB XML attributes, entities, nested messages and changed data merge',()=>{
  const parsed=parseBoard(planB);assert.equal(parsed[0].ar.ppth,'Nauheim(b Groß Gerau)|Groß Gerau');
  const stops=mergeBoards([parseBoard(planA)],parseBoard(changesA));
  assert.equal(stops[0].dp.pt,'2607060710');assert.equal(stops[0].dp.ct,'2607060718');
  assert.equal(stops[0].messages[0].c,'11');
  assert.throws(()=>parseBoard('<html>Bad gateway</html>'));
  assert.throws(()=>parseBoard('<!DOCTYPE timetable><timetable/>'));
  assert.deepEqual(parseBoard('<timetable station="Nauheim"/>'),[]);
});
test('rail results: correct direction, exact trip join, cancel and unknown realtime, railway scope',()=>{
  const a=mergeBoards([parseBoard(planA)],parseBoard(changesA)),b=mergeBoards([parseBoard(planB)],parseBoard(changesB));
  const d=buildRailRoutes(a,b,'hin',now);
  assert.equal(d.source,'DB');assert.equal(d.scope,'rail');assert.equal(d.destination,'Darmstadt Hbf');
  assert.equal(d.trips.length,3);assert.equal(d.trips[0].lines[0],'RB 75');
  assert.equal(d.trips[0].from.actual,'07:18');assert.equal(d.trips[0].to.actual,'07:34');assert.equal(d.trips[0].maxDelay,8);
  assert.equal(d.trips[0].from.changedTrack,true);assert.equal(d.trips[1].cancelled,true);
  assert.equal(d.trips[2].maxDelay,null);assert.equal(d.trips[2].to.planned,null);
  assert.equal(d.trips[2].cancelled,false);
  const events=eventsFor(d,defaultSettings());assert.ok(events.every(e=>e.body.startsWith('DB · Zugabschnitt:')));
  assert.ok(events.some(e=>e.body.includes('Verspätung')));assert.ok(events.some(e=>e.body.includes('Ausfall')));
  const back=buildRailRoutes(b,a,'zurueck',now);assert.equal(back.origin,'Darmstadt Hbf');assert.equal(back.destination,'Nauheim Bahnhof');assert.equal(back.trips.length,1);
});
test('explicit cancelled arrival marks only the affected rail trip',()=>{
  const a=parseBoard(planA),b=mergeBoards([parseBoard(planB)],parseBoard('<timetable><s id="-123-2607060600-8"><ar cs="c"/></s></timetable>'));
  const d=buildRailRoutes(a,b,'hin',now);
  assert.equal(d.trips[0].cancelled,true);
});
test('DB plan slots across local midnight and DST',()=>{
  assert.deepEqual(hourSlots(new Date('2026-12-25T22:30Z')),['261225/22','261225/23','261226/00','261226/01']);
  assert.deepEqual(hourSlots(new Date('2026-03-29T00:30Z')),['260329/00','260329/01','260329/03','260329/04']);
});
test('DB fallback is valid with unselected or correct stops but not other routes',()=>{
  const s=defaultSettings();assert.equal(dbAllowed(s),true);
  s.stops={origin:{id:'3011326',name:'Nauheim Bahnhof'},destination:{id:'3016016',name:'Darmstadt Schloss'}};assert.equal(dbAllowed(s),true);
  s.stops.destination={id:'999',name:'Frankfurt Hbf'};assert.equal(dbAllowed(s),false);
});
test('DB fetch API credentials in headers, hourly cache and two directions share snapshot',async()=>{
  const old=globalThis.fetch,cache=new Map();
  let plans=0,changes=0;
  globalThis.fetch=async (input,init)=>{
    const u=new URL(String(input));assert.equal(u.hostname,'apis.deutschebahn.com');assert.equal(init.headers['DB-Client-ID'],'client');assert.equal(init.headers['DB-Api-Key'],'secret');
    assert.equal(init.redirect,'manual');
    const a=u.pathname.includes('8004210');
    if(u.pathname.includes('/plan/')){plans++;return new Response(a?planA:planB)}
    changes++;return new Response(a?changesA:changesB);
  };
  try{
    const io={read:async k=>cache.get(k),write:async(k,v)=>cache.set(k,v)},env={DB_CLIENT_ID:'client',DB_API_KEY:'secret'};
    const snap=await fetchRailSnapshot(env,io,now);assert.equal(snap.hin.trips.length,3);assert.equal(snap.zurueck.trips.length,1);assert.equal(plans,8);assert.equal(changes,2);
    await fetchRailSnapshot(env,io,now);assert.equal(plans,8);assert.equal(changes,4);
  }finally{globalThis.fetch=old;}
});
