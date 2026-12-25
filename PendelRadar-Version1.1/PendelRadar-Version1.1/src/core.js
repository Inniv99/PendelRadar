export const directions=['hin','zurueck'];
export const defaultSettings=()=>({
  stops:{origin:null,destination:null},
  enabled:false, threshold:5, types:{delay:true,cancel:true,disruption:true,platform:true}, windows:[
  {direction:'hin',days:[1,2,3,4,5],start:'05:30',end:'09:00'},
  {direction:'zurueck',days:[1,2,3,4,5],start:'15:00',end:'19:00'}]});
const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function berlin(date=new Date()){
  const p=Object.fromEntries(clock.formatToParts(date).map(x=>[x.type,x.value]));
  return {day:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(p.weekday),time:p.hour+':'+p.minute,date:p.year+'-'+p.month+'-'+p.day};
}
export function activeDirections(settings,date=new Date()){
  if(!settings.enabled)return [];
  const {day,time}=berlin(date), previous=(day+6)%7;
  return directions.filter(dir=>settings.windows.some(w=>w.direction===dir && (w.start<w.end?
    w.days.includes(day)&&time>=w.start&&time<w.end:
    w.start>w.end&&((w.days.includes(day)&&time>=w.start)||(w.days.includes(previous)&&time<w.end)))));
}
const validTime=v=>typeof v==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function validStop(x){
  if(x===null)return null;
  if(!x||typeof x.id!=='string'||!x.id||x.id.length>250||typeof x.name!=='string'||!x.name||x.name.length>200)throw Error('Ungültige Haltestelle.');
  return {id:x.id,name:x.name};
}
export function validateSettings(s){
  if(!s||typeof s.enabled!=='boolean'||!Number.isInteger(s.threshold)||s.threshold<1||s.threshold>60||!Array.isArray(s.windows)||s.windows.length>8)throw Error('Ungültige Einstellungen.');
  const windows=s.windows.map(w=>{
    if(!directions.includes(w.direction)||!validTime(w.start)||!validTime(w.end)||w.start===w.end||!Array.isArray(w.days)||w.days.some(d=>!Number.isInteger(d)||d<0||d>6))throw Error('Ungültiges Zeitfenster.');
    return {direction:w.direction,days:[...new Set(w.days)],start:w.start,end:w.end};
  });
  const types=Object.fromEntries(['delay','cancel','disruption','platform'].map(k=>[k,s.types?.[k]===true]));
  const origin=validStop(s.stops?.origin??null),destination=validStop(s.stops?.destination??null);
  if(origin&&destination&&origin.id===destination.id)throw Error('Start und Ziel dürfen nicht identisch sein.');
  return {stops:{origin,destination},enabled:s.enabled,threshold:s.threshold,types,windows};
}
export function clean(s){
  return typeof s==='string'?s.replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,'"').replace(/&#39;/gi,"'").replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/\s+/g,' ').trim().slice(0,2000):'';
}
const list=v=>Array.isArray(v)?v:v&&typeof v==='object'?[v]:[];
const flag=v=>v===true||v===1||v==='true'||v==='1';
function cancelled(x){return flag(x?.cancelled)||flag(x?.canceled)||flag(x?.isCancelled)||/^(CANCELLED|CANCELED|SOT_CANCELLED)$/i.test(String(x?.status??x?.tripStatus??''))}
function localStamp(d,t){const n=Date.parse(d+'T'+t+'Z'); return Number.isFinite(n)?n:null}
function times(s={}){
  const planned=s.time||null, actual=s.rtTime||null, date=s.date||null, rtDate=s.rtDate||date;
  let delay=null;
  if(planned&&actual&&date){let p=localStamp(date,planned), a=localStamp(rtDate,actual); if(p!==null&&a!==null){let delta=(a-p)/60000;if(!s.rtDate&&delta<-720)delta+=1440;if(!s.rtDate&&delta>720)delta-=1440;delay=Math.round(delta);}}
  const track=clean(s.track||s.platform?.text||s.platform?.name),rtTrack=clean(s.rtTrack||s.rtPlatform?.text||s.rtPlatform?.name);
  return {name:clean(s.name),planned:planned?.slice(0,5)||null,actual:actual?.slice(0,5)||null,date,rtDate,delay,track,rtTrack,changedTrack:!!(track&&rtTrack&&track!==rtTrack),cancelled:cancelled(s)};
}
function texts(x){
  const found=[];
  const message=(m,him=false)=>{
    if(!m||typeof m!=='object')return;
    const title=clean(m.head||m.header||m.title||m.summary||''), body=clean(m.text||m.description||m.lead||m.value||'');
    const t=[title,body].filter(Boolean).join(' – ').slice(0,2000);
    if(!t)return;
    const relevant=him||/ausfall|entfällt|entfallen|störung|verspät|baustelle|ersatzverkehr|ersatzbus|sperr|umleitung|anschluss|gleisänderung|fahrplanänderung|unterbrech|streik|wenden|nicht bedient/i.test(t);
    if(!relevant)return;
    let type='disruption';
    if(/ausfall|fällt aus|entfällt|entfallen|cancelled/i.test(t))type='cancel';
    else if(/gleisänderung|gleiswechsel/i.test(t))type='platform';
    found.push({id:clean(String(m.hid||m.id||m.code||'')),text:t,type});
  };
  list(x?.HimMessages?.HimMessage).forEach(m=>message(m,true));
  list(x?.HimMessage).forEach(m=>message(m,true));
  list(x?.Messages?.Message).forEach(m=>message(m,true));
  list(x?.Notes?.Note).forEach(m=>message(m));
  return found;
}
const uniqueMessages=xs=>[...new Map(xs.map(m=>[m.text,m])).values()];
export function normalizeTrips(raw,dir,now=new Date()){
  const trips=list(raw?.Trip).map(t=>{
    const legs=list(t.LegList?.Leg).map((l,i)=>{
      const from=times(l.Origin),to=times(l.Destination);
      const products=list(l.Product);
      const line=clean(products[0]?.line||products[0]?.name||products[0]?.num||l.name)||(/WALK|TRSF|FOOT/i.test(l.type)?'Fußweg':'Verbindung');
      const walking=/WALK|TRSF|FOOT/i.test(l.type||'');
      return {id:clean(String(l.JourneyDetailRef?.ref||l.idx||i)),line,walking,from,to,cancelled:cancelled(l)||from.cancelled||to.cancelled,messages:texts(l)};
    });
    if(!legs.length)return null;
    const transit=legs.filter(l=>!l.walking),from=legs[0].from,to=legs.at(-1).to;
    const delays=transit.flatMap(l=>[l.from.delay,l.to.delay]).filter(Number.isFinite);
    const maxDelay=delays.length?Math.max(0,...delays):null;
    const isCancelled=cancelled(t)||legs.some(l=>l.cancelled);
    const feasible=!(t.feasible===false||t.feasible==='false'||t.feasible===0);
    const messages=uniqueMessages([...texts(t),...legs.flatMap(l=>l.messages)]);
    const id=[dir,from.date,from.planned,to.date,to.planned,...transit.map(l=>l.line)].join('|');
    const url=list(t.links?.link||t.Links?.Link).map(l=>l.href).find(u=>typeof u==='string'&&/^https:\/\/([\w-]+\.)?rmv\.de\//i.test(u))||null;
    return {id,from,to,legs,lines:transit.map(l=>l.line),maxDelay,cancelled:isCancelled,feasible,changes:Math.max(0,transit.length-1),messages,url};
  }).filter(Boolean);
  return {direction:dir,updatedAt:now.toISOString(),trips, messages:uniqueMessages([...texts(raw),...trips.flatMap(t=>t.messages)])};
}
export function eventsFor(data,settings){
  const out=[], prefix=data.direction==='hin'?'Nach Darmstadt':'Nach Nauheim';
  const rail=data.source==='DB', transit=data.source==='Transitous';
  const push=(id,title,body)=>out.push({id:data.direction+'|'+id,title:'PendelRadar · '+prefix+(rail?' (DB)':transit?' (Transitous)':''),body:(rail?'DB · Zugabschnitt: ':transit?'Transitous: ':'')+title+' – '+body});
  const now=berlin(new Date(data.updatedAt));
  for(const t of data.trips){
    const time=t.from.planned||'?',lines=t.lines.join(' / ')||'Verbindung';
    // Nur explizit gemeldete Zustände als Ausfall/Anschlussproblem bezeichnen.
    if(t.cancelled&&settings.types.cancel)push(t.id+'|cancel','Ausfall',time+' · '+lines);
    if(!t.cancelled&&settings.types.delay&&t.maxDelay!==null&&t.maxDelay>=settings.threshold)push(t.id+'|delay|'+Math.floor(t.maxDelay/5),'Verspätung',time+' · '+lines+' · bis zu +'+t.maxDelay+' Min.');
    if(!t.cancelled&&!t.feasible&&settings.types.disruption)push(t.id+'|connection','Verbindung nicht durchführbar',time+' · '+lines);
    if(settings.types.platform)for(const l of t.legs)if(l.from.changedTrack)push(t.id+'|track|'+l.line+'|'+l.from.rtTrack,'Gleisänderung',l.line+' · '+l.from.name+' · '+l.from.track+' → '+l.from.rtTrack);
  }
  for(const m of data.messages)if(settings.types[m.type])push('message|'+now.date+'|'+m.text,(rail?'DB-Meldung':transit?'Transitous-Meldung':'RMV-Meldung'),m.text.slice(0,350));
  return [...new Map(out.map(e=>[e.id,e])).values()];
}
