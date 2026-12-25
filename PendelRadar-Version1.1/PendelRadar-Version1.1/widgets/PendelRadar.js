// PendelRadar – Scriptable (iPhone). Start this script once in the app.
// Widget parameters: hin|kompakt, hin|fahrten, hin|meldungen,
// zurueck|kompakt, zurueck|fahrten, zurueck|meldungen,
// auto|kompakt, auto|fahrten, auto|meldungen.
const KEY='pendelradar.config.v1';
const fm=FileManager.local();
const file=dir=>fm.joinPath(fm.documentsDirectory(),'pendelradar-'+dir+'.json');
const windowsFile=fm.joinPath(fm.documentsDirectory(),'pendelradar-windows.json');
const logoFile=fm.joinPath(fm.documentsDirectory(),'pendelradar-rmv-logo.png');
const C={bg:new Color('#10243B'),blue:new Color('#92C8FF'),white:new Color('#F2F7FF'),muted:new Color('#B4CBE4'),green:new Color('#78E0B0'),orange:new Color('#FFC17A'),red:new Color('#FF9CA8')};
function configRead(){try{return JSON.parse(Keychain.get(KEY))}catch{return null}}
async function setup(){
  const old=configRead(),a=new Alert();
  a.title='PendelRadar verbinden';a.message='Gib deine HTTPS-Worker-Adresse und den persönlichen App-Code ein. Der Code bleibt im iPhone-Schlüsselbund.';
  a.addTextField('https://pendelradar.…workers.dev',old?.url||'');
  a.addSecureTextField('Persönlicher App-Code',old?.token||'');a.addAction('Speichern');a.addCancelAction('Abbrechen');
  if(await a.presentAlert()===-1)return old;
  const url=a.textFieldValue(0).trim().replace(/\/+$/,'');
  const token=a.textFieldValue(1).trim();
  if(!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(url)||token.length<24){const e=new Alert();e.title='Ungültige Eingabe';e.message='Nur HTTPS-Adresse ohne Pfad und ein App-Code mit mindestens 24 Zeichen.';e.addAction('OK');await e.presentAlert();return old;}
  const req=new Request(url+'/api/settings');req.headers={Authorization:'Bearer '+token};req.timeoutInterval=15;
  try{const response=await req.loadJSON();if(response.error||!response.settings)throw Error(response.error||'Keine Einstellungen.');}
  catch(e){const a=new Alert();a.title='Verbindung fehlgeschlagen';a.message=String(e);a.addAction('OK');await a.presentAlert();return old;}
  for(const d of ['hin','zurueck'])if(fm.fileExists(file(d)))fm.remove(file(d));
  if(fm.fileExists(windowsFile))fm.remove(windowsFile);
  if(fm.fileExists(logoFile))fm.remove(logoFile);
  try{const logoReq=new Request(url+'/rmv-logo.png');logoReq.timeoutInterval=8;const logo=await logoReq.loadImage();fm.writeImage(logoFile,logo);}catch{}
  const next={url,token};Keychain.set(KEY,JSON.stringify(next));return next;
}
function parameter(raw){
  const [d,m]=String(raw||'hin|fahrten').toLowerCase().split('|').map(v=>v.trim());
  return {dir:['hin','zurueck','auto'].includes(d)?d:'hin',mode:['kompakt','fahrten','meldungen'].includes(m)?m:'fahrten'};
}
// Zeitfenster im gleichen Format wie /api/settings: Sonntag=0, Montag=1 usw.
const WEEK=7*24*60;
const MIN_DAY=24*60;
const modulo=(n,m)=>((n%m)+m)%m;
const berlinClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Berlin',
  weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function berlinWeekMinute(now){
  const parts=Object.fromEntries(berlinClock.formatToParts(now).map(x=>[x.type,x.value]));
  const day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday);
  return day*MIN_DAY+Number(parts.hour)%24*60+Number(parts.minute);
}
function minuteOfDay(t){
  if(typeof t!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))return null;
  const [h,m]=t.split(':').map(Number);return h*60+m;
}
function chooseDirection(windows,now=new Date()){
  const current=berlinWeekMinute(now),active=[],future=[];
  for(const w of Array.isArray(windows)?windows:[]){
    if(!['hin','zurueck'].includes(w?.direction)||!Array.isArray(w.days))continue;
    const start=minuteOfDay(w.start),end=minuteOfDay(w.end);
    if(start===null||end===null||start===end)continue;
    const duration=modulo(end-start,MIN_DAY);
    for(const day of new Set(w.days)){
      if(!Number.isInteger(day)||day<0||day>6)continue;
      const startWeek=day*MIN_DAY+start;
      const age=modulo(current-startWeek,WEEK);
      const until=modulo(startWeek-current,WEEK);
      if(age<duration)active.push({dir:w.direction,age});
      future.push({dir:w.direction,until:until||WEEK});
    }
  }
  // Bei Überlappung das zuletzt begonnene Fenster. Bei identischem Start Hinfahrt.
  const tie=(a,b)=>a.dir===b.dir?0:a.dir==='hin'?-1:1;
  if(active.length)return {dir:active.sort((a,b)=>a.age-b.age||tie(a,b))[0].dir,reason:'active'};
  if(future.length)return {dir:future.sort((a,b)=>a.until-b.until||tie(a,b))[0].dir,reason:'next'};
  // Nur ohne gültige Zeitfenster: 05:00–11:59 hin, sonst zurück.
  const minute=modulo(current,MIN_DAY);
  return {dir:minute>=300&&minute<720?'hin':'zurueck',reason:'fallback'};
}
async function autoDirection(c){
  let windows=null,source='live';
  if(c){
    try{
      const req=new Request(c.url+'/api/settings');
      req.headers={Authorization:'Bearer '+c.token};req.timeoutInterval=6;
      const response=await req.loadJSON();
      if(response.error||!Array.isArray(response.settings?.windows))throw Error('Keine Zeitfenster.');
      windows=response.settings.windows;
      try{fm.writeString(windowsFile,JSON.stringify({url:c.url,windows}));}catch{}
    }catch{
      source='cache';
      try{const saved=JSON.parse(fm.readString(windowsFile));
        if(saved.url===c.url&&Array.isArray(saved.windows))windows=saved.windows;
      }catch{}
    }
  }
  const picked=chooseDirection(windows);
  return {...picked,source:picked.reason==='fallback'?'fallback':source};
}
async function load(c,dir){
  try{
    const req=new Request(c.url+'/api/route?direction='+dir);req.headers={Authorization:'Bearer '+c.token};req.timeoutInterval=15;
    const d=await req.loadJSON();if(d.error&&!Array.isArray(d.trips))throw Error(d.error);if(!Array.isArray(d.trips))throw Error('Keine gültigen Daten.');
    if(!d.stale)fm.writeString(file(dir),JSON.stringify(d));return d;
  }catch(e){try{const d=JSON.parse(fm.readString(file(dir)));if(Date.now()-Date.parse(d.updatedAt)<86400000)return {...d,stale:true,error:String(e)};}catch{}return {trips:[],messages:[],stale:true,error:String(e)};}
}
const txt=(parent,str,size=12,color=C.white,bold=false)=>{const t=parent.addText(String(str));t.font=bold?Font.boldSystemFont(size):Font.systemFont(size);t.textColor=color;t.lineLimit=2;t.minimumScaleFactor=.65;return t};
function status(t){
  if(t.cancelled)return ['Ausfall',C.red];
  if(!t.feasible)return ['Anschluss!',C.orange];
  if(t.maxDelay===null)return ['Nur Plan',C.muted];
  if(t.maxDelay>0)return ['+'+t.maxDelay+' Min.',C.orange];
  if(!(t.legs||[]).filter(l=>!l.walking).every(l=>l.from.delay!==null&&l.to.delay!==null))return ['Teils live',C.muted];
  return ['Pünktlich',C.green];
}
const time=t=>t?.from?.actual||t?.from?.planned||'–:–';
function updated(d){if(!d.updatedAt)return 'Kein Abruf';const dt=new Date(d.updatedAt);if(!Number.isFinite(dt.getTime()))return 'Kein Abruf';const fmt=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});return (d.stale?'Alt: ':(d.source==='DB'?'DB: ':d.source==='Transitous'?'Transitous: ':'RMV: '))+fmt.format(dt)}
function widget(c,d,p,family){
  const w=new ListWidget();w.refreshAfterDate=new Date(Date.now()+10*60000);
  w.url=c?.url||'scriptable:///run/PendelRadar';w.backgroundColor=C.bg;w.setPadding(13,13,13,13);
  const db=d.source==='DB',transit=d.source==='Transitous',source=transit?'Transitous':db?'DB':'RMV';
  const title=(db?(p.dir==='hin'?'Darmstadt Hbf':'Nauheim ab DA Hbf'):(p.dir==='hin'?'Nach Darmstadt':'Nach Nauheim'))+(p.auto?' · Auto':''),trips=d.trips||[],messages=d.messages||[];
  const small=family==='small',large=family==='large'||family==='extraLarge',accessory=family?.startsWith('accessory');
  const next=trips.find(t=>!t.cancelled&&t.feasible)||trips[0]; const count=trips.filter(t=>t.cancelled||!t.feasible||(t.maxDelay??0)>0).length;
  if(accessory){w.setPadding(0,0,0,0);
    if(family==='accessoryCircular'){txt(w,p.mode==='meldungen'?(transit?count:messages.length):time(next),16,C.white,true);txt(w,d.stale?'Alt':(db||transit?source+' · ':'')+(p.mode==='meldungen'?(transit?'Fahrten':'Hinweise'):next?status(next)[0]:'Keine Fahrt'),9);return w;}
    if(family==='accessoryInline'){txt(w,(db||transit?source+' · ':'')+title+' · '+(d.stale?'Alt · ':'')+(p.mode==='meldungen'?(transit?count+' betroffene Fahrten':messages.length+' Hinweise'):next?time(next)+' '+status(next)[0]:'Keine Daten'),12);return w;}
    txt(w,(db||transit?source+' · ':'')+title,12,C.white,true);txt(w,(d.stale?'Alt · ':'')+(p.mode==='meldungen'?(transit?count+' betroffene Fahrten':messages.length+' Hinweise'):next?time(next)+' · '+status(next)[0]:'Keine Daten'),14,C.white,true);return w;
  }
  const header=w.addStack();header.centerAlignContent();txt(header,'PendelRadar',small?13:15,C.blue,true);header.addSpacer();if(transit){txt(header,'Transitous',10,C.muted);}else if(db){txt(header,'DB AG',10,C.muted);}else if(fm.fileExists(logoFile)){try{const logo=header.addImage(fm.readImage(logoFile));logo.imageSize=new Size(35,15);logo.resizable=true;logo.cornerRadius=2;}catch{txt(header,'RMV',10,C.muted);}}else txt(header,'RMV',10,C.muted);
  w.addSpacer(5);txt(w,title,small?12:14,C.white,true);w.addSpacer(8);
  if(!c){txt(w,'Einrichtung fehlt',16,C.orange,true);txt(w,'Skript einmal in Scriptable starten.',12,C.muted);return w;}
  if(!d.updatedAt){txt(w,'Keine Daten',17,C.orange,true);txt(w,'App öffnen und Verbindung prüfen.',12,C.muted);return w;}
  if(p.mode==='meldungen'){
    txt(w,String(transit?count:messages.length),small?31:34,C.orange,true);txt(w,transit?'Betroffene Fahrten · keine Störungstexte':source+'-Hinweise · '+count+' betroffene Fahrten',small?11:13,C.muted);
    if(!small){for(const m of messages.slice(0,large?4:1)){w.addSpacer(5);const t=txt(w,m.text,12,C.white);t.lineLimit=large?3:2}}
  }else if(p.mode==='kompakt'||small){
    txt(w,time(next),small?31:38,C.white,true);
    if(next){txt(w,status(next)[0],13,status(next)[1],true);if(next.from.actual&&next.from.actual!==next.from.planned)txt(w,'Plan '+next.from.planned,11,C.muted);if(!small)txt(w,next.lines.join(' · '),12,C.muted);}
    else txt(w,'Keine Fahrt gefunden',12,C.muted);
    if(!small&&messages.length)txt(w,messages.length+(' '+source+'-Hinweise'),12,C.orange);
  }else{
    for(const t of trips.slice(0,large?6:3)){
      const row=w.addStack();row.centerAlignContent();txt(row,time(t),17,C.white,true);row.addSpacer(8);const line=txt(row,t.lines.join(' · '),11,C.muted);line.lineLimit=1;row.addSpacer();txt(row,status(t)[0],12,status(t)[1],true);w.addSpacer(6);
    }
    if(!trips.length)txt(w,'Keine Fahrt gefunden',14,C.muted);
    if(large&&messages.length){w.addSpacer(6);txt(w,'Meldungen',14,C.orange,true);for(const m of messages.slice(0,2)){txt(w,m.text,12,C.white);w.addSpacer(4);}}
  }
  w.addSpacer();
  const autoNote=p.autoSource==='cache'?' · Zeiten alt':p.autoSource==='fallback'?' · Standard':'';
  txt(w,updated(d)+autoNote,10,d.stale||autoNote?C.orange:C.muted);
  return w;
}
async function run(){
let c=configRead(),p=parameter(args.widgetParameter),family=config.widgetFamily||'medium';
if(config.runsInApp){
  if(!c)c=await setup();
  else{
    const menu=new Alert();menu.title='PendelRadar';menu.message='Mehrere Widgets können eigene Parameter verwenden.';
    menu.addAction('Widget-Vorschau');menu.addAction('Zugang ändern');menu.addCancelAction('Schließen');
    const a=await menu.presentSheet();if(a===-1){Script.complete();return;}if(a===1)c=await setup();
  }
  const pick=new Alert();pick.title='Vorschau-Richtung';pick.addAction('Nach Darmstadt');pick.addAction('Nach Nauheim');pick.addAction('Automatisch nach Zeitfenstern');pick.addCancelAction('Abbrechen');const d=await pick.presentSheet();if(d===-1){Script.complete();return;}
  p.dir=d===2?'auto':d===1?'zurueck':'hin';
}
if(p.dir==='auto'){const selection=await autoDirection(c);p.dir=selection.dir;p.auto=true;p.autoSource=selection.source;}
const d=c?await load(c,p.dir):{trips:[],messages:[],stale:true};
const w=widget(c,d,p,family);
if(config.runsInWidget)Script.setWidget(w);else if(config.runsInApp)await w.presentMedium();Script.complete();

}
await run();
