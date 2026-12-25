// Official DB Timetables adapter (German local time, railway section only).
import {berlin} from './core.js';
const BASE='https://apis.deutschebahn.com/db-api-marketplace/apis/timetables/v1/';
export const STATIONS={nauheim:{id:'8004210',name:'Nauheim Bahnhof'},darmstadt:{id:'8000068',name:'Darmstadt Hbf'}};
export const DB_NOTICE='Nur Zugabschnitt Nauheim Bahnhof ↔ Darmstadt Hbf. Kein Bus-/Straßenbahnabschnitt bis Schloss.';
export const dbConfigured=env=>!!(env.DB_CLIENT_ID?.trim()&&env.DB_API_KEY?.trim());
const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ß/g,'ss').replace(/[^a-z0-9]/g,'');
const aliases={
  nauheim:new Set(['nauheim','nauheimbgrossgerau','nauheimbeigrossgerau','nauheimbf','nauheimbahnhof','nauheimbgrossgeraubahnhof']),
  darmstadt:new Set(['darmstadthbf','darmstadthauptbahnhof','darmstadthbfdb'])
};
const hasStop=(path,station)=>String(path||'').split('|').some(x=>aliases[station].has(normalize(x)));
export function dbAllowed(settings){
  const a=settings.stops?.origin,b=settings.stops?.destination;
  return (!a||['3011326','8004210'].includes(a.id)||aliases.nauheim.has(normalize(a.name)))&&
    (!b||['3016016','8000068'].includes(b.id)||['darmstadtschloss','darmstadthbf','darmstadthauptbahnhof'].includes(normalize(b.name)));
}
const decode=s=>s.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi,(m,k)=>{
  if(k[0]==='#'){
    const n=k[1].toLowerCase()==='x'?parseInt(k.slice(2),16):parseInt(k.slice(1),10);
    return n>=0&&n<=0x10ffff?String.fromCodePoint(n):'';
  }
  return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[k.toLowerCase()]??m;
});
const attr=s=>Object.fromEntries([...s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(m=>[m[1],decode(m[2]??m[3])]));
// Limited read-only parser for the documented Timetables XML structure.
// No DTD, external entities or arbitrary XML expansion; reject non-Timetable responses.
export function parseBoard(xml){
  if(typeof xml!=='string'||xml.length>2000000||/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('Unerwartetes DB-XML.');
  const cleaned=xml.replace(/<\?xml[^?]*\?>|<!--[\s\S]*?-->/g,'').trim();
  if(!/^<timetable(?:\s|\/?>)/i.test(cleaned)||!/(?:<\/timetable\s*>|^<timetable[^>]*\/>\s*)$/i.test(cleaned))throw Error('DB lieferte keine Bahnhofstafel.');
  const result=[];
  // Every s element is a station stop, ar/dp/tl are its event/label nodes.
  // This parser supports self-closing event tags and nested message nodes.
  const chunks=cleaned.matchAll(/<s(?=\s|>)([^>]*?)(?:\/>|>([\s\S]*?)<\/s\s*>)/g);
  for(const [,raw,inner=''] of chunks){
    const attrs=attr(raw);if(!attrs.id)continue;
    const stop={id:attrs.id,ar:{},dp:{},tl:{},messages:[]};
    for(const [,tag,value] of inner.matchAll(/<(ar|dp|tl|m)(?=\s|\/?>)([^>]*)>/g)){
      const a=attr(value);
      if(tag==='m')stop.messages.push(a);
      else stop[tag]={...stop[tag],...a};
    }
    result.push(stop);
  }
  // An XML response containing stops that were not parsed is not a successful empty board.
  if(/<s(?=\s|>)/.test(cleaned)&&!result.length)throw Error('DB-Stationsdaten konnten nicht gelesen werden.');
  return result;
}
const merge=(a,b)=>({...a,...b,ar:{...a?.ar,...b.ar},dp:{...a?.dp,...b.dp},tl:{...a?.tl,...b.tl},messages:[...(a?.messages||[]),...b.messages]});
export function mergeBoards(plans,changes){
  const byId=new Map();
  for(const x of [...plans.flat(),...changes]){
    byId.set(x.id,merge(byId.get(x.id),x));
  }
  return [...byId.values()];
}
const journeyId=id=>String(id).replace(/-\d+$/,'');
const stopIndex=id=>Number(String(id).match(/-(\d+)$/)?.[1]??NaN);
function parseTime(v){
  if(!/^\d{10}$/.test(v||''))return null;
  const y=2000+Number(v.slice(0,2)),m=Number(v.slice(2,4)),d=Number(v.slice(4,6)),h=Number(v.slice(6,8)),min=Number(v.slice(8));
  if(m<1||m>12||d<1||d>31||h>23||min>59)return null;
  const stamp=Date.UTC(y,m-1,d,h,min),dt=new Date(stamp);
  if(dt.getUTCMonth()!==m-1||dt.getUTCDate()!==d)return null;
  return {date:dt.toISOString().slice(0,10),time:v.slice(6,8)+':'+v.slice(8),stamp};
}
const wallStamp=d=>{const b=berlin(d);return Date.parse(b.date+'T'+b.time+':00Z')};
const isCancelled=e=>e?.cs==='c'||(!e?.cs&&e?.ps==='c');
const timeInfo=(e,name)=>{
  const p=parseTime(e.pt),a=parseTime(e.ct);
  // A missing changed time is not a realtime confirmation.
  const delay=p&&a?Math.round((a.stamp-p.stamp)/60000):null;
  const track=e.pp||'',rtTrack=e.cp||'';
  return {name,planned:p?.time||null,date:p?.date||null,actual:a?.time||null,rtDate:a?.date||null,delay,track,rtTrack,changedTrack:!!(track&&rtTrack&&track!==rtTrack),cancelled:isCancelled(e)};
};
function label(s){
  const c=s.tl.c||'',l=s.dp.l||s.ar.l||'';
  if(l&&/^\d+$/.test(l)&&c)return c+' '+l;
  if(l&&/[a-z]/i.test(l))return l.replace(/^(RB|RE|S)(\d)/i,'$1 $2');
  return [c,s.tl.n].filter(Boolean).join(' ')||'Zug';
}
// Only map well-known passenger message codes. Unknown codes stay clearly marked.
const reasons={'1':'Weitere Informationen folgen','10':'Tiere auf der Strecke','11':'Unwetter','15':'Vandalismus','20':'Tiere im Gleis','21':'Warten auf Reisende'};
function notices(stop,line,time){
  const out=[];
  for(const m of stop?.messages||[]){
    if(m.del==='1'||m.del==='true')continue;
    let text=m.text||m.txt||m.message||'';
    const code=String(m.c||'');
    if(!text&&m.t==='d'&&code)text=reasons[code]||'Verspätungsgrund (DB-Code '+code+')';
    if(!text&&m.t==='h'&&code)text='Verkehrshinweis (DB-Code '+code+')';
    if(!text)continue;
    out.push({id:m.id||code,type:'disruption',text:(line+' '+(time||'')+': '+text).slice(0,500)});
  }
  return out;
}
const unique=arr=>[...new Map(arr.map(x=>[x.text,x])).values()];
export function buildRailRoutes(originBoard,destBoard,dir,now=new Date()){
  const a=dir==='hin'?'nauheim':'darmstadt',b=dir==='hin'?'darmstadt':'nauheim';
  const fromName=STATIONS[a].name,toName=STATIONS[b].name,clock=wallStamp(now);
  const matches=new Map();
  for(const stop of destBoard){
    if(!stop.ar.pt&&!stop.ar.ct&&!isCancelled(stop.ar))continue;
    const id=journeyId(stop.id);
    if(!matches.has(id))matches.set(id,[]);
    matches.get(id).push(stop);
  }
  const trips=[];
  for(const s of originBoard){
    const e=s.dp,p=parseTime(e.pt),act=parseTime(e.ct);
    if(!p&&!act)continue;
    const check=act?.stamp??p.stamp;
    if(check<clock-10*60000||check>clock+3*3600000)continue;
    const dests=matches.get(journeyId(s.id))||[];
    const j=dests.find(d=>Number.isFinite(stopIndex(d.id))&&stopIndex(d.id)>stopIndex(s.id))
      ||dests.find(d=>{const art=parseTime(d.ar.pt)||parseTime(d.ar.ct);return art&&art.stamp>=(p?.stamp??act.stamp)&&art.stamp-(p?.stamp??act.stamp)<2*3600000;});
    // A verified matching later arrival OR the documented onward path identifies the corridor.
    if(!j&&!hasStop(e.ppth,b)&&!hasStop(e.cpth,b))continue;
    // Do not infer a cancellation just because a destination stop/arrival record is absent.
    const from=timeInfo(e,fromName),to=timeInfo(j?.ar||{},toName);
    const line=label(s),cancelled=from.cancelled||to.cancelled;
    const delays=[from.delay,to.delay].filter(Number.isFinite);
    const messages=unique([...notices(s,line,from.planned||from.actual),...notices(j,line,from.planned||from.actual)]);
    const leg={id:s.id,line,walking:false,from,to,cancelled,messages};
    trips.push({id:'db|'+s.id,from,to,legs:[leg],lines:[line],maxDelay:delays.length?Math.max(0,...delays):null,cancelled,feasible:!cancelled,changes:0,messages,url:null});
  }
  trips.sort((x,y)=>(Date.parse((x.from.rtDate||x.from.date)+'T'+(x.from.actual||x.from.planned)+':00Z')||0)-(Date.parse((y.from.rtDate||y.from.date)+'T'+(y.from.actual||y.from.planned)+':00Z')||0));
  const shown=trips.slice(0,6);
  return {direction:dir,source:'DB',scope:'rail',sourceNote:DB_NOTICE,origin:fromName,destination:toName,
    originId:STATIONS[a].id,destinationId:STATIONS[b].id,updatedAt:now.toISOString(),trips:shown,messages:unique(shown.flatMap(t=>t.messages))};
}
export function hourSlots(now){
  const slots=[];
  // UTC steps account for midnight and DST; repeated local hours are fetched only once.
  for(const h of [-1,0,1,2]){
    const p=berlin(new Date(now.getTime()+h*3600000)),date=p.date.slice(2).replace(/-/g,''),hour=p.time.slice(0,2);
    slots.push(date+'/'+hour);
  }
  return [...new Set(slots)];
}
async function requestBoard(env,path){
  let r;
  try{r=await fetch(BASE+path,{headers:{'DB-Client-ID':env.DB_CLIENT_ID.trim(),'DB-Api-Key':env.DB_API_KEY.trim(),Accept:'application/xml'},redirect:'manual',signal:AbortSignal.timeout(10000)});}catch{throw Error('DB momentan nicht erreichbar.');}
  if(!r.ok)throw Error('DB antwortet mit HTTP '+r.status+(r.status===401||r.status===403?' – Client-ID, API-Key und Timetables-Abonnement prüfen.':'.'));
  return parseBoard(await r.text());
}
const relevantPlan=(stop,other)=>hasStop(stop.dp.ppth,other)||hasStop(stop.ar.ppth,other)||hasStop(stop.dp.cpth,other)||hasStop(stop.ar.cpth,other);
// Two stations, 4 hourly plan slices each, cached; one full-change request each per snapshot.
// Store only relevant planned stops; live changes are merged by their exact stop id.
export async function fetchRailSnapshot(env,{read,write},now=new Date()){
  const slots=hourSlots(now),boards={};
  for(const station of ['nauheim','darmstadt']){
    const other=station==='nauheim'?'darmstadt':'nauheim',eva=STATIONS[station].id,key='db:plan:'+station;
    const old=(await read(key))||{},plans={};
    const tasks=slots.map(async slot=>{
      const hit=old[slot];
      if(hit&&Date.now()-hit.at<60*60000)plans[slot]=hit;
      else plans[slot]={at:Date.now(),stops:(await requestBoard(env,'plan/'+eva+'/'+slot)).filter(s=>relevantPlan(s,other))};
    });
    const [changes]=await Promise.all([requestBoard(env,'fchg/'+eva),...tasks]);
    await write(key,plans);
    const planned=Object.values(plans).flatMap(x=>x.stops);
    const ids=new Set(planned.map(s=>s.id));
    const selected=changes.filter(s=>ids.has(s.id)||relevantPlan(s,other));
    boards[station]=mergeBoards([planned],selected);
  }
  return {hin:buildRailRoutes(boards.nauheim,boards.darmstadt,'hin',now),zurueck:buildRailRoutes(boards.darmstadt,boards.nauheim,'zurueck',now)};
}
