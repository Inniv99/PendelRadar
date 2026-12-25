import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultSettings,validateSettings,activeDirections,normalizeTrips,eventsFor,berlin} from '../src/core.js';
const fixture={
 Trip:[{feasible:true,LegList:{Leg: [
 {type:'JNY',Product:[{line:'RB 75'}],Origin:{name:'Nauheim Bahnhof',date:'2026-12-25',time:'07:10:00',rtTime:'07:18:00',track:'1',rtTrack:'2'},Destination:{name:'Darmstadt Hbf',date:'2026-12-25',time:'07:30:00',rtTime:'07:36:00'},HimMessages:{HimMessage:[{head:'Baustelle',text:'Fahrplanänderung &amp; Hinweise.'}]}},
 {type:'JNY',Product:[{line:'Tram 3'}],Origin:{name:'Darmstadt Hbf',date:'2026-12-25',time:'07:40:00'},Destination:{name:'Schloss',date:'2026-12-25',time:'07:51:00'}}
 ]}},
 {feasible:false,LegList:{Leg:[{type:'JNY',cancelled:true,Product:[{line:'RB 75'}],Origin:{name:'Nauheim',date:'2026-12-25',time:'08:10:00'},Destination:{name:'Schloss',date:'2026-12-25',time:'08:57:00'}}]}}]
};
test('normalize RMV delays, tracks, no realtime, cancellations and messages',()=>{
 const d=normalizeTrips(fixture,'hin',new Date('2026-12-25T05:30Z'));
 assert.equal(d.trips.length,2);assert.equal(d.trips[0].maxDelay,8);assert.equal(d.trips[0].changes,1);assert.equal(d.trips[0].legs[0].from.changedTrack,true);
 assert.equal(d.trips[0].legs[1].from.delay,null);assert.equal(d.trips[1].cancelled,true);assert.match(d.messages[0].text,/Fahrplanänderung & Hinweise/);
 const ev=eventsFor(d,defaultSettings());assert.ok(ev.some(e=>e.body.startsWith('Ausfall')));assert.ok(ev.some(e=>e.body.includes('+8 Min.')));assert.ok(ev.some(e=>e.body.startsWith('Gleisänderung')));
});
test('unknown realtime is not pünktlich, empty is not cancelled',()=>{
 const d=normalizeTrips({Trip:[{LegList:{Leg:[{Origin:{date:'2026-12-25',time:'12:00:00'},Destination:{date:'2026-12-25',time:'12:30:00'}}]}}]},'hin');
 assert.equal(d.trips[0].maxDelay,null);assert.equal(d.trips[0].cancelled,false);
 assert.equal(eventsFor(d,defaultSettings()).length,0);assert.equal(normalizeTrips({},'hin').trips.length,0);
});
test('midnight delays with next date',()=>{
 const d=normalizeTrips({Trip:[{LegList:{Leg:{Origin:{date:'2026-12-25',time:'23:55:00',rtDate:'2026-12-26',rtTime:'00:05:00'},Destination:{date:'2026-12-26',time:'00:30:00'}}}}]},'zurueck');
 assert.equal(d.trips[0].maxDelay,10);
});
test('Berlin daylight saving, weekdays, overnight belongs to start day',()=>{
 const s=defaultSettings();s.enabled=true;s.windows=[{direction:'hin',days:[1],start:'22:00',end:'02:00'},{direction:'zurueck',days:[2],start:'23:00',end:'23:50'}];
 assert.equal(berlin(new Date('2026-07-06T20:30Z')).time,'22:30');
 assert.deepEqual(activeDirections(s,new Date('2026-07-06T20:30Z')),['hin']);
 assert.deepEqual(activeDirections(s,new Date('2026-07-06T23:30Z')),['hin']);
 assert.deepEqual(activeDirections(s,new Date('2026-07-07T00:00Z')),[]);
 assert.deepEqual(activeDirections(s,new Date('2026-07-07T21:40Z')),['zurueck']);
 s.enabled=false;assert.deepEqual(activeDirections(s,new Date('2026-07-07T21:40Z')),[]);
});
test('validate and refuse invalid settings',()=>{
 const s=defaultSettings();assert.deepEqual(validateSettings(s),s);s.windows[0].end=s.windows[0].start;assert.throws(()=>validateSettings(s));s.windows=[];s.threshold=0;assert.throws(()=>validateSettings(s));
});
test('notifications respect filters and thresholds',()=>{
 const s=defaultSettings();s.threshold=15;s.types.cancel=false;s.types.platform=false;s.types.disruption=false;
 const d=normalizeTrips(fixture,'hin');assert.deepEqual(eventsFor(d,s),[]);
});
