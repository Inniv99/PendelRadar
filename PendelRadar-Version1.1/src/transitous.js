// Transitous / MOTIS 2, opt-in after coordination with the service operators.
import {berlin,clean} from './core.js';
const BASE='https://api.transitous.org/api/v5/plan';
export const TRANSITOUS_CACHE_MS=5*60000;
export const TRANSITOUS_NOTICE='Transitous: Zug, Bus und Tram einschließlich Fußwegen zu nahen Haltestellen. Nur regionale Verbindungen bis 120 Min.; nicht alle Ausfälle und Störungen sind in der Routensuche enthalten.';
const STOPS={origin:{id:'3011326',name:'Nauheim Bahnhof',coord:'49.9423877,8.4493888'},destination:{id:'3016016',name:'Darmstadt Schloss',coord:'49.8728655,8.6552303'}};
const MODES=new Set(['REGIONAL_RAIL','SUBURBAN','TRAM','BUS','SUBWAY']);
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
export function transitousAllowed(s){
  const a=s.stops?.origin,b=s.stops?.destination;
  return (!a||['3011326','8004210'].includes(a.id)||['nauheimbahnhof','nauheimbf','nauheimbgrossgerau','nauheimbeigrossgerau'].includes(norm(a.name)))&&
    (!b||b.id==='3016016'||norm(b.name)==='darmstadtschloss');
}
export function transitousConfigured(env){
  return env.TRANSITOUS_AUTOMATION_APPROVED==='yes'&&typeof env.TRANSITOUS_CONTACT==='string'&&
    /^(https:\/\/[^\s]+|mailto:[^\s@]+@[^\s@]+\.[^\s@]+)$/.test(env.TRANSITOUS_CONTACT)&&!/[\r\n]/.test(env.TRANSITOUS_CONTACT);
}
const epoch=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))?Date.parse(x):null;
const wall=x=>x===null?null:berlin(new Date(x));
function timeInfo(leg,which,walking){
  const p=leg[which==='from'?'from':'to']||{};
  const dep=which==='from';
  const plan=epoch(p[dep?'scheduledDeparture':'scheduledArrival']??leg[dep?'scheduledStartTime':'scheduledEndTime']);
  const actual=epoch(p[dep?'departure':'arrival']??leg[dep?'startTime':'endTime']);
  const live=!walking&&leg.realTime===true&&actual!==null;
  const planned=wall(plan),rt=live?wall(actual):null;
  const track=walking?'':clean(p.scheduledTrack),rtTrack=live?clean(p.track):'';
  return {name:clean(p.name),planned:planned?.time||null,date:planned?.date||null,actual:rt?.time||null,rtDate:rt?.date||null,
    delay:live&&plan!==null?Math.round((actual-plan)/60000):null,track,rtTrack,changedTrack:!!(track&&rtTrack&&track!==rtTrack),cancelled:!walking&&(leg.cancelled===true||p.cancelled===true)};
}
export function normalizeTransitous(raw,dir,now=new Date()){
  if(!Array.isArray(raw?.itineraries)||!raw.itineraries.every(i=>Array.isArray(i?.legs)&&i.legs.length>0&&i.legs.every(l=>typeof l.mode==='string'&&epoch(l.startTime)!==null&&epoch(l.endTime)!==null)))throw Error('Transitous lieferte eine unerwartete Antwort.');
  const [a,b]=dir==='hin'?[STOPS.origin,STOPS.destination]:[STOPS.destination,STOPS.origin];
  let excluded=0;
  const trips=raw.itineraries.flatMap(i=>{
    const duration=(epoch(i.endTime)-epoch(i.startTime))/1000;
    if(epoch(i.startTime)===null||epoch(i.endTime)===null||duration<0||duration>7200||!i.legs.some(l=>MODES.has(l.mode))||i.legs.some(l=>l.mode!=='WALK'&&!MODES.has(l.mode))){excluded++;return [];}
    const legs=i.legs.map((l,n)=>{
      const walking=l.mode==='WALK',from=timeInfo(l,'from',walking),to=timeInfo(l,'to',walking);
      const line=walking?'Fußweg':clean(l.routeShortName||l.displayName)||'ÖPNV';
      return {id:clean(l.tripId)||String(n),line,walking,from,to,cancelled:from.cancelled||to.cancelled,messages:[]};
    });
    const transit=legs.filter(l=>!l.walking),first=legs[0],last=legs.at(-1);
    // Retain full itinerary times for endpoints, but never label walking estimates as live.
    const from={...first.from,name:a.name},to={...last.to,name:b.name};
    const delays=transit.flatMap(l=>[l.from.delay,l.to.delay]).filter(Number.isFinite);
    const cancelled=transit.some(l=>l.cancelled),maxDelay=delays.length?Math.max(0,...delays):null;
    const id=[dir,...transit.flatMap(l=>[l.id,l.from.name,l.from.date,l.from.planned])].join('|');
    return [{id,from,to,legs,lines:transit.map(l=>l.line),maxDelay,cancelled,feasible:!cancelled,changes:Number.isInteger(i.transfers)?i.transfers:Math.max(0,transit.length-1),messages:[],url:null}];
  });
  return {direction:dir,updatedAt:now.toISOString(),source:'Transitous',scope:'full',origin:a.name,destination:b.name,originId:a.id,destinationId:b.id,
    sourceNote:TRANSITOUS_NOTICE+(excluded?' '+excluded+' unpassende Routenvorschläge ausgeblendet.':''),trips,messages:[]};
}
export async function fetchTransitous(env,dir){
  if(!transitousConfigured(env))throw Error('Transitous ist bis zur Abstimmung deaktiviert.');
  const [a,b]=dir==='hin'?[STOPS.origin,STOPS.destination]:[STOPS.destination,STOPS.origin];
  const url=new URL(BASE);url.search=new URLSearchParams({fromPlace:a.coord,toPlace:b.coord,transitModes:[...MODES].join(',')});
  let r;try{r=await fetch(url,{headers:{Accept:'application/json','User-Agent':'PendelRadar/1.1 ('+env.TRANSITOUS_CONTACT+')'},redirect:'manual',signal:AbortSignal.timeout(15000)});}catch{throw Error('Transitous momentan nicht erreichbar.');}
  if(!r.ok)throw Error('Transitous antwortet mit HTTP '+r.status+'.');
  let raw;try{raw=await r.json();}catch{throw Error('Transitous lieferte kein gültiges JSON.');}
  return normalizeTransitous(raw,dir);
}
