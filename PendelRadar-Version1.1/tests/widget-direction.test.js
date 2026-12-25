import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../widgets/PendelRadar.js',import.meta.url),'utf8').replace(/await run\(\);\s*$/,'');
const saved=new Map();
let response,offline=false;
const context=vm.createContext({
  Color:class{},FileManager:{local:()=>({documentsDirectory:()=>'/tmp',joinPath:(a,b)=>a+'/'+b,
  writeString:(p,v)=>saved.set(p,v),readString:p=>{if(!saved.has(p))throw Error('Missing');return saved.get(p)}})},
  Request:class{async loadJSON(){if(offline)throw Error('Offline');return response}},
  Date:class extends Date{constructor(...a){super(...(a.length?a:['2026-07-06T07:00:00Z']))}}
});
vm.runInContext(source+'\n globalThis.widgetTest={parameter,chooseDirection,autoDirection};',context);
const {parameter,chooseDirection,autoDirection}=context.widgetTest;
const win=(direction,days,start,end)=>({direction,days,start,end});
const defaults=[win('hin',[1,2,3,4,5],'05:30','09:00'),win('zurueck',[1,2,3,4,5],'15:00','19:00')];
const check=(windows,date,dir,reason)=>{const a=chooseDirection(windows,new Date(date));assert.equal(a.dir,dir);assert.equal(a.reason,reason)};
test('all nine parameters; existing defaults stay unchanged',()=>{
  for(const dir of ['hin','zurueck','auto'])for(const mode of ['kompakt','fahrten','meldungen']){
    const p=parameter(dir+'|'+mode);assert.equal(p.dir,dir);assert.equal(p.mode,mode);
  }
  assert.equal(parameter(null).dir,'hin');assert.equal(parameter(null).mode,'fahrten');
});
test('active and next window in Berlin, including DST-adjusted local clock',()=>{
  check(defaults,'2026-07-06T04:30:00Z','hin','active');
  check(defaults,'2026-07-06T10:00:00Z','zurueck','next');
  check(defaults,'2026-07-06T13:00:00Z','zurueck','active');
  check(defaults,'2026-12-28T05:30:00Z','hin','active');
  check(defaults,'2026-07-10T18:00:00Z','hin','next');
  check(defaults,'2026-07-12T10:00:00Z','hin','next');
});
test('overnight and week boundary',()=>{
  const windows=[win('zurueck',[6],'22:00','02:00'),win('hin',[0],'06:00','08:00')];
  check(windows,'2026-07-04T22:30:00Z','zurueck','active');
  check(windows,'2026-07-05T00:00:00Z','hin','next');
});
test('overlapping windows and ties',()=>{
  const windows=[win('hin',[1],'06:00','12:00'),win('zurueck',[1],'09:00','10:00')];
  check(windows,'2026-07-06T07:30:00Z','zurueck','active');
  check(windows,'2026-07-06T08:30:00Z','hin','active');
  check([win('zurueck',[1],'09:00','10:00'),win('hin',[1],'09:00','10:00')],'2026-07-06T07:30:00Z','hin','active');
});
test('fallback only when no valid windows',()=>{
  check([],'2026-07-06T05:00:00Z','hin','fallback');
  check([win('hin',[],'06:00','09:00')],'2026-07-06T13:00:00Z','zurueck','fallback');
  check([win('hin',[1],'99:99','09:00')],'2026-07-06T13:00:00Z','zurueck','fallback');
});
test('authenticated settings fetched, push disabled does not disable auto, last settings work offline',async()=>{
  const c={url:'https://test.workers.dev',token:'fake-token'};
  response={settings:{enabled:false,windows:[win('zurueck',[1],'07:00','10:00')]}};
  offline=false;
  let p=await autoDirection(c);assert.equal(p.dir,'zurueck');assert.equal(p.source,'live');
  offline=true;
  p=await autoDirection(c);assert.equal(p.dir,'zurueck');assert.equal(p.source,'cache');
  p=await autoDirection({...c,url:'https://different.workers.dev'});assert.equal(p.dir,'hin');assert.equal(p.source,'fallback');
  offline=false;response={settings:{windows:[]}};
  p=await autoDirection(c);assert.equal(p.dir,'hin');assert.equal(p.source,'fallback');
  offline=true;p=await autoDirection(c);assert.equal(p.dir,'hin');assert.equal(p.source,'fallback');
});
