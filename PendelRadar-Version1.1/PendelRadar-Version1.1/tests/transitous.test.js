import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTransitous,transitousAllowed,transitousConfigured,fetchTransitous } from '../src/transitous.js';
import {defaultSettings,eventsFor} from '../src/core.js';
const depart='2026-12-25T23:04:00Z',arrival='2026-12-25T23:22:00Z';
const make=(opts={})=>({itineraries:[{startTime:depart,endTime:arrival,transfers:0,legs:[{mode:'REGIONAL_RAIL',routeShortName:'RB75',tripId:'test-trip',realTime:true,cancelled:false,startTime:depart,endTime:arrival,scheduledStartTime:depart,scheduledEndTime:arrival,from:{name:'Nauheim Bahnhof',scheduledDeparture:depart,departure:depart,scheduledTrack:'1',track:'2'},to:{name:'Darmstadt Hauptbahnhof',scheduledArrival:arrival,arrival:arrival},...opts}]}]});
test('UTC to Berlin, real time and known/unknown delay, platform change',()=>{
  let t=normalizeTransitous(make(),'hin').trips[0];
  assert.equal(t.from.planned,'00:04');assert.equal(t.from.date,'2026-12-26');assert.equal(t.maxDelay,0);assert.equal(t.legs[0].from.changedTrack,true);
  t=normalizeTransitous(make({realTime:false}),'hin').trips[0];
  assert.equal(t.maxDelay,null);assert.equal(t.from.actual,null);assert.equal(t.legs[0].from.changedTrack,false);
});
test('delay from actual timestamps, cancellations explicit and source correctly labeled',()=>{
  const raw=make({from:{name:'Nauheim Bahnhof',scheduledDeparture:depart,departure:'2026-12-25T23:12:00Z'}});
  const data=normalizeTransitous(raw,'hin');assert.equal(data.trips[0].maxDelay,8);
  assert.match(eventsFor(data,defaultSettings())[0].body,/Transitous.*8 Min/);
  const c=normalizeTransitous(make({cancelled:true}),'zurueck');assert.equal(c.trips[0].cancelled,true);assert.match(eventsFor(c,defaultSettings())[0].body,/Ausfall/);
  assert.equal(c.origin,'Darmstadt Schloss');
});
test('filter ride sharing, long distance and overlong trips, distinguish malformed/empty',()=>{
  for(const mode of ['RIDE_SHARING','HIGHSPEED_RAIL','CAR'])assert.equal(normalizeTransitous(make({mode}),'hin').trips.length,0);
  const long=make();long.itineraries[0].endTime='2026-12-26T03:00:00Z';assert.equal(normalizeTransitous(long,'hin').trips.length,0);
  assert.throws(()=>normalizeTransitous({error:'fail'},'hin'));assert.equal(normalizeTransitous({itineraries:[]},'hin').trips.length,0);
});
test('approval, contact and correct route required',async()=>{
  assert.equal(transitousConfigured({}),false);
  assert.equal(transitousConfigured({TRANSITOUS_AUTOMATION_APPROVED:'yes'}),false);
  assert.equal(transitousAllowed(defaultSettings()),true);
  const s=defaultSettings();s.stops.destination={id:'8000068',name:'Darmstadt Hbf'};assert.equal(transitousAllowed(s),false);
  await assert.rejects(fetchTransitous({},'hin'),/deaktiviert/);
  const old=globalThis.fetch;
  globalThis.fetch=async (u,opts)=>{assert.equal(u.hostname,'api.transitous.org');assert.equal(u.searchParams.get('fromPlace'),'49.8728655,8.6552303');assert.match(u.searchParams.get('transitModes'),/TRAM/);assert.match(opts.headers['User-Agent'],/PendelRadar.*example.com/);return Response.json(make());};
  try{const d=await fetchTransitous({TRANSITOUS_AUTOMATION_APPROVED:'yes',TRANSITOUS_CONTACT:'mailto:test@example.com'},'zurueck');assert.equal(d.source,'Transitous');}finally{globalThis.fetch=old;}
});
