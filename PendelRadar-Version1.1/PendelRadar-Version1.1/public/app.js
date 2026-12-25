const $=s=>document.querySelector(s), main=$('#main'), banner=$('#banner');
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store={get:(k,d=null)=>{try{return JSON.parse(localStorage.getItem('pr:'+k))??d}catch{return d}},set:(k,v)=>{try{localStorage.setItem('pr:'+k,JSON.stringify(v))}catch{}},del:k=>{try{localStorage.removeItem('pr:'+k)}catch{}}};
const defaults=()=>({stops:{origin:null,destination:null},enabled:false,threshold:5,types:{delay:true,cancel:true,disruption:true,platform:true},windows:[{direction:'hin',days:[1,2,3,4,5],start:'05:30',end:'09:00'},{direction:'zurueck',days:[1,2,3,4,5],start:'15:00',end:'19:00'}]});
let token=store.get('token',''), direction=store.get('direction','hin'), tab='fahrten', config=defaults(), health=null, data={}, busy=false, demo=false, pushConfigured=false, rmvConfigured=false, dbConfigured=false, dbAllowed=false, transitousConfigured=false, transitousAllowed=false, registration=null, pushKey=null, subscription=null, pushState=null, draft=null, loadSerial=0;
if(!['hin','zurueck'].includes(direction))direction='hin';
const theme=store.get('theme','auto');if(theme!=='auto')document.documentElement.dataset.theme=theme;
const timeFormatter=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',hour:'2-digit',minute:'2-digit'});
const dateFormatter=new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'});
const formatDate=v=>{try{return dateFormatter.format(new Date(v))}catch{return 'unbekannt'}};
const row=(text,action,style='secondary')=>'<button class="btn '+style+'" data-action="'+action+'">'+safe(text)+'</button>';
const notice=(text,type='')=>'<div class="notice '+type+'">'+safe(text)+'</div>';
function feedback(text,type=''){banner.textContent=text;banner.className='notice '+type;banner.hidden=!text;}
function page(h,sub){return '<h1>'+safe(h)+'</h1><p class="sub">'+safe(sub)+'</p>';}
function switchTab(name){if(!['fahrten','meldungen','widgets','settings'].includes(name))return;if(tab==='settings'&&name!=='settings'&&draft&&JSON.stringify(draft)!==JSON.stringify(config)&&!confirm('Nicht gespeicherte Änderungen verwerfen?'))return;
  tab=name;feedback('');if(tab==='settings')draft=structuredClone(config);render();if(name==='fahrten'||name==='meldungen')loadRoute(false);if(name==='settings')preparePush();window.scrollTo(0,0);}
async function api(path,method='GET',value){
  if(!token)throw Error('Bitte erst deinen App-Code eingeben.');
  const result=await fetch('/api/'+path,{method,headers:{Authorization:'Bearer '+token,...(value!==undefined?{'Content-Type':'application/json'}:{})},...(value!==undefined?{body:JSON.stringify(value)}:{})});
  let x;try{x=await result.json()}catch{throw Error('Server nicht erreichbar oder falsch eingerichtet.')}
  if(!result.ok){const err=Error(x.error||'Serverfehler ('+result.status+')');err.status=result.status;throw err;}return x;
}
function setup(){
  main.innerHTML=page('Willkommen','Dein persönlicher Assistent für Nauheim und Darmstadt.')+'<section class="panel hero"><div class="marker">Pendelstrecke</div><div class="route-node"><span class="dot"></span><span class="route">Nauheim Bahnhof</span></div><div class="route-node"><span class="dot"></span><span class="route">Darmstadt Schloss</span></div><hr><p>Verbindungen, aktuelle Verkehrsmeldungen und deine eigenen Zeitfenster – alles an einem Ort.</p></section><section class="panel"><h2>App verbinden</h2><p class="sub">Gib den persönlichen App-Code ein, den du beim Einrichten des Workers erzeugt hast.</p><form id="login"><label for="login-code">App-Code</label><input id="login-code" type="password" autocomplete="current-password" required placeholder="Persönlicher Zugriffscode" minlength="24"><button class="btn primary full" style="margin-top:12px" type="submit">Verbinden</button></form><div class="actions">'+row('Nur Vorschau ansehen','demo')+'</div><p class="small">Die Vorschau verwendet ausdrücklich fiktive Daten. Die Einrichtung ist in der beiliegenden Anleitung erklärt.</p></section>';
}
const dataFor=()=>data[direction];
const canLoad=()=>!!((config.stops.origin&&config.stops.destination&&rmvConfigured)||(dbConfigured&&dbAllowed)||(transitousConfigured&&transitousAllowed));
const sourceName=d=>d?.source==='DB'?'DB':d?.source==='Transitous'?'Transitous':'RMV';
const sourceWarning=d=>d?.source==='DB'?notice(d.sourceNote||'Nur Zugabschnitt Nauheim ↔ Darmstadt Hbf. Nicht bis Schloss.','warning'):d?.source==='Transitous'?notice(d.sourceNote||'Transitous: Nicht alle Ausfälle und Störungen sind in der Routensuche enthalten.','warning'):'';
function labels(){const d=dataFor();if(!demo&&d?.origin&&d?.destination)return [d.origin,d.destination];if(!demo&&dbConfigured&&dbAllowed&&!(transitousConfigured&&transitousAllowed)&&!(rmvConfigured&&config.stops.origin&&config.stops.destination))return direction==='hin'?['Nauheim Bahnhof','Darmstadt Hbf']:['Darmstadt Hbf','Nauheim Bahnhof'];const a=config.stops.origin?.name||'Nauheim Bahnhof',b=config.stops.destination?.name||'Darmstadt Schloss';return direction==='hin'?[a,b]:[b,a];}
function status(t){
  if(t.cancelled)return ['Ausfall','bad'];
  if(!t.feasible)return ['Anschluss gefährdet','warn'];
  if(t.maxDelay===null)return ['Keine Echtzeit','unknown'];
  if(t.maxDelay>0)return ['+'+t.maxDelay+' Min.','warn'];
  const all=t.legs.filter(l=>!l.walking).every(l=>l.from.delay!==null&&l.to.delay!==null);
  return all?['Pünktlich','ok']:['Teilweise Echtzeit','unknown'];
}
function badge(t){const [s,c]=status(t);return '<span class="pill '+c+'">'+safe(s)+'</span>'}
function timeMarkup(x){return '<div class="time">'+(x.actual&&x.actual!==x.planned?'<s>'+safe(x.planned||'–')+'</s>':'')+safe(x.actual||x.planned||'–')+'</div>'}
function timeLabel(x){return safe(x.actual||x.planned||'–')+(x.actual&&x.actual!==x.planned?' <span class="small">(Plan '+safe(x.planned)+')</span>':'')}
function segments(){return '<div class="seg" role="group" aria-label="Fahrtrichtung"><button data-dir="hin" aria-pressed="'+(direction==='hin')+'">Nach Darmstadt</button><button data-dir="zurueck" aria-pressed="'+(direction==='zurueck')+'">Nach Nauheim</button></div>'}
function msgList(messages){return messages?.length?'<ul class="messages">'+messages.map(m=>'<li>'+safe(m.text)+'</li>').join('')+'</ul>':'<div class="empty">Keine Störungsmeldungen in dieser Antwort.</div>'}
function updateBar(d){return d?'<p class="small">'+(demo?'Fiktive Beispieldaten':(d.stale?sourceName(d)+' · Gespeichert: ':sourceName(d)+'-Abruf: ')+safe(formatDate(d.updatedAt)))+'</p>':''}
function tripView(t,i){
  return '<details class="panel trip"><summary><div class="row"><div class="lines">'+t.lines.map(x=>'<span class="line">'+safe(x)+'</span>').join('')+'</div>'+badge(t)+'</div><div class="route-times"><div>'+timeMarkup(t.from)+'</div><div class="route-line"></div><div>'+timeMarkup(t.to)+'</div></div><div class="row small"><span>'+safe(t.from.date||'')+' · '+t.changes+' Umstieg'+(t.changes===1?'':'e')+'</span><span>Details ▾</span></div></summary><div class="details">'+t.legs.map(l=>'<div class="leg"><div class="row"><strong>'+safe(l.line)+'</strong>'+(l.cancelled?'<span class="pill bad">Ausfall</span>':l.walking?'':l.from.delay===null?'<span class="pill unknown">Plan</span>':l.from.delay>0?'<span class="pill warn">+'+l.from.delay+' Min.</span>':'<span class="pill ok">Echtzeit</span>')+'</div><p>'+timeLabel(l.from)+' · '+safe(l.from.name)+'</p><p>'+timeLabel(l.to)+' · '+safe(l.to.name)+'</p>'+(l.from.changedTrack?'<p class="pill warn">Gleis '+safe(l.from.track)+' → '+safe(l.from.rtTrack)+'</p>':l.from.track||l.from.rtTrack?'<p class="small">Gleis '+safe(l.from.rtTrack||l.from.track)+'</p>':'')+'</div>').join('')+(t.messages.length?msgList(t.messages):'')+(t.url?'<a class="btn secondary" href="'+safe(t.url)+'" target="_blank" rel="noopener noreferrer">Beim RMV öffnen</a>':'')+'</div></details>';
}
function routes(){
  const d=dataFor(),trips=d?.trips||[],next=trips.find(x=>!x.cancelled&&x.feasible)||trips[0], [a,b]=labels();
  const cancels=trips.filter(t=>t.cancelled).length, delays=trips.filter(t=>!t.cancelled&&t.maxDelay>0).length;
  return page('Deine Verbindung','Aktuelle Fahrten und Hinweise für deine Pendelstrecke.')+segments()+
  '<section class="panel hero"><div class="marker">'+(demo?'● Vorschau':d&&!d.stale?'● '+sourceName(d)+'-Daten':'● Verbindungsübersicht')+'</div><div class="route-node"><span class="dot"></span><span class="route">'+safe(a)+'</span></div><div class="route-node"><span class="dot"></span><span class="route">'+safe(b)+'</span></div><hr><div class="metric"><div><p class="muted small">Nächste angezeigte Fahrt</p><div class="bigtime">'+safe(next?.from.actual||next?.from.planned||'–:–')+'</div>'+(next?.from.actual&&next.from.actual!==next.from.planned?'<p class="muted small">Plan '+safe(next.from.planned)+'</p>':'')+'</div><div>'+(next?badge(next):'<span class="pill unknown">Keine Daten</span>')+'</div></div></section>'+
  (demo?notice('Vorschau: Alle Zeiten und Meldungen sind frei erfunden.','warning'):!canLoad()?notice('Wähle die RMV-Haltestellen, hinterlege DB-Zugangsdaten oder aktiviere Transitous nach Abstimmung.','warning'):'')+
  sourceWarning(d)+(d?.stale?notice('Veraltete Daten. '+(d.error||'Derzeit kein neuer Abruf möglich.'),'warning'):'')+
  (busy?'<div class="spinner"></div>':'')+
  '<div class="row">'+updateBar(d)+row('Aktualisieren','refresh')+'</div>'+
  '<div class="section-title"><h2>Auf einen Blick</h2></div><div class="statcards"><div class="stat warn"><strong>'+(d?delays:'–')+'</strong><span>Verspätet</span></div><div class="stat bad"><strong>'+(d?cancels:'–')+'</strong><span>Ausfälle</span></div><div class="stat"><strong>'+(d?d.messages.length:'–')+'</strong><span>'+sourceName(d)+'-Hinweise</span></div></div>'+
  '<div class="section-title"><h2>Nächste Verbindungen</h2><span class="small">'+(d?trips.length+' Fahrten':'')+'</span></div>'+
  (trips.length?trips.map(tripView).join(''):'<div class="panel empty">'+(busy?'Verbindungen werden geladen …':d?'Keine Verbindung in der Datenantwort gefunden.':'Noch keine Fahrplandaten.')+'</div>')+
  '<div class="section-title"><h2>Verkehrsmeldungen</h2><button class="btn secondary" data-tab="meldungen">Alle anzeigen</button></div><section class="panel">'+msgList(d?.messages)+'</section><p class="small">Angezeigt werden die für diese Strecke verfügbaren Verbindungen und Hinweise. Fehlende Echtzeit bedeutet nicht automatisch pünktlich.</p>';
}
function alerts(){
  const d=dataFor(), disruptions=d?.trips.filter(t=>t.cancelled||!t.feasible||(t.maxDelay??0)>0||t.legs.some(l=>l.from.changedTrack))||[];
  return page('Meldungen','Störungen, Ausfälle, Verspätungen und Gleisänderungen.')+segments()+ (demo?notice('Fiktive Vorschau.','warning'):'')+sourceWarning(d)+(d?.stale?notice('Veraltete Daten – '+(d.error||''),'warning'):'')+
  '<div class="row">'+updateBar(d)+row('Aktualisieren','refresh')+'</div><div class="section-title"><h2>Betroffene Fahrten</h2></div>'+(disruptions.length?disruptions.map(tripView).join(''):'<section class="panel empty">'+(d?'Keine betroffenen Fahrten in dieser Antwort erkannt.':'Noch keine Daten geladen.')+'</section>')+
  '<div class="section-title"><h2>Hinweise · '+sourceName(d)+'</h2></div><section class="panel">'+msgList(d?.messages)+'</section><section class="panel"><h2>Weitere Verkehrsmeldungen</h2><p class="sub">Nicht jede netzweite Störung ist in einer Routensuche enthalten.</p><a class="btn secondary" href="https://www.rmv.de/c/de/fahrplan/aktuelle-verkehrsmeldungen" target="_blank" rel="noopener noreferrer">Offizielle RMV-Meldungen</a> <a class="btn secondary" href="https://www.bahnhof.de/" target="_blank" rel="noopener noreferrer">DB Bahnhofstafel</a></section>';
}
function stopPicker(key,label,placeholder){const value=draft.stops[key];return '<div><label for="stop-'+key+'">'+label+'</label><div class="row" style="flex-wrap:nowrap"><input id="stop-'+key+'" placeholder="'+placeholder+'" value="'+safe(value?.name||placeholder)+'"><button class="btn secondary" data-search="'+key+'">Suchen</button></div><p class="small">'+(value?'Ausgewählt: '+safe(value.name):'Noch nicht ausgewählt.')+'</p><div id="results-'+key+'"></div></div>'}
function settingsView(){
  const s=draft||config, types={delay:'Verspätungen',cancel:'Ausfälle',disruption:'Störungen / Anschlussprobleme',platform:'Gleisänderungen'};
  return page('Einstellungen','Lege fest, wann PendelRadar dich informiert.')+
  '<section class="panel"><h2>Haltestellen</h2>'+stopPicker('origin','Start','Nauheim Bahnhof')+stopPicker('destination','Ziel','Darmstadt Schloss')+'<p class="small">Suche und bestätige den richtigen Eintrag (Nauheim bei Groß-Gerau).</p><p class="small">RMV-Schlüssel: '+(rmvConfigured?'hinterlegt':'fehlt auf dem Server')+'</p></section>'+
  '<section class="panel"><h2>Datenquellen</h2><p class="small">DB Timetables: '+(dbConfigured?'Zugangsdaten hinterlegt':'noch keine Zugangsdaten')+'</p><p class="small">Transitous: '+(transitousConfigured?'nach Abstimmung aktiviert':'bis zur Abstimmung deaktiviert')+'. '+(transitousConfigured&&!transitousAllowed?'Die Strecke passt nicht zu Transitous.':'')+'</p><p class="small">RMV ist die Hauptquelle, danach Transitous (gesamte Strecke), danach DB. DB dient automatisch als Ersatz für den Zugabschnitt Nauheim ↔ Darmstadt Hbf. '+(dbConfigured&&!dbAllowed?'Die ausgewählte Strecke passt nicht zum DB-Ersatz.':'')+'</p><p class="small">Für DB keine Haltestellensuche erforderlich. DB_CLIENT_ID und DB_API_KEY werden als Secrets beim Worker hinterlegt.</p></section>'+
  '<section class="panel"><h2>Benachrichtigungen</h2><label class="check"><input type="checkbox" data-field="enabled" '+(s.enabled?'checked':'')+'> Zeitgesteuerte Push-Mitteilungen aktiv</label><p class="small">Server prüft während aktiver Fenster ungefähr alle 5 Minuten, auch bei geschlossener App.</p><label for="threshold">Melden ab (Minuten)</label><input id="threshold" data-field="threshold" type="number" min="1" max="60" step="1" value="'+s.threshold+'">'+Object.entries(types).map(([k,v])=>'<label class="check"><input type="checkbox" data-type="'+k+'" '+(s.types[k]?'checked':'')+'> '+v+'</label>').join('')+'</section>'+
  '<section class="panel"><div class="row"><h2>Zeitfenster</h2>'+row('+ Hinzufügen','add-window')+'</div><p class="small">Zeitzone Europe/Berlin. Ein Fenster kann über Mitternacht laufen.</p>'+s.windows.map((w,i)=>'<div class="window"><div class="row"><strong>'+safe(w.direction==='hin'?'Hinfahrt':'Rückfahrt')+'</strong><button class="btn danger" data-remove="'+i+'" aria-label="Zeitfenster löschen">Löschen</button></div><label>Richtung<select data-window="'+i+'" data-key="direction"><option value="hin" '+(w.direction==='hin'?'selected':'')+'>Nach Darmstadt</option><option value="zurueck" '+(w.direction==='zurueck'?'selected':'')+'>Nach Nauheim</option></select></label><div class="days">'+[1,2,3,4,5,6,0].map((d,j)=>'<button data-day="'+d+'" data-index="'+i+'" aria-pressed="'+w.days.includes(d)+'">'+['Mo','Di','Mi','Do','Fr','Sa','So'][j]+'</button>').join('')+'</div><div class="form-grid"><label>Von<input type="time" data-window="'+i+'" data-key="start" value="'+safe(w.start)+'"></label><label>Bis<input type="time" data-window="'+i+'" data-key="end" value="'+safe(w.end)+'"></label></div></div>').join('')+(s.windows.length?'':'<p class="sub">Keine aktiven Zeitfenster.</p>')+'</section>'+
  '<button class="btn primary full" data-action="save">Einstellungen speichern</button>'+
  '<section class="panel"><h2>Dieses iPhone</h2><p class="sub" id="push-status">'+safe(pushState||'Push-Status wird geprüft …')+'</p><div class="actions">'+row('Push erlauben','subscribe','primary')+row('Test senden','test-push')+row('Push entfernen','unsubscribe')+'</div><p class="small">Auf iOS: App zuerst zum Home-Bildschirm hinzufügen und von dort öffnen (iOS 16.4+).</p>'+ (health?'<div class="notice"><strong>Letzte Hintergrundprüfung</strong><p>'+safe(formatDate(health.checkedAt))+' · '+safe(health.sent??0)+' Push-Sendungen</p>'+ (health.errors?.length?'<p>'+safe(health.errors.join(' · '))+'</p>':'')+'</div>':'<p class="small">Noch keine Hintergrundprüfung dokumentiert.</p>')+'</section>'+
  '<section class="panel"><h2>Darstellung & Zugriff</h2><label for="theme">Farbschema</label><select id="theme"><option value="auto" '+(store.get('theme','auto')==='auto'?'selected':'')+'>System</option><option value="light" '+(store.get('theme')==='light'?'selected':'')+'>Hell</option><option value="dark" '+(store.get('theme')==='dark'?'selected':'')+'>Dunkel</option></select><div class="actions">'+row('Alle Push-Anmeldungen löschen','clear-push','danger')+row('Abmelden','logout')+'</div><p class="small">App-Code bleibt lokal auf deinem Gerät. Push-Abmeldung separat ausführen.</p></section>';
}
function widgetView(){
  return page('Deine Widgets','Wähle Größe, Inhalt und Richtung auf deinem iPhone.')+'<section class="panel"><div class="widget-samples"><div class="widget-preview"><div class="small muted">KOMPAKT</div><div class="bigtime" style="margin:15px 0">07:18</div><span class="pill warn">+8 Min.</span><p class="small muted">Nach Darmstadt</p></div><div class="widget-preview"><div class="small muted">MELDUNGEN</div><div class="bigtime" style="margin:15px 0">2</div><p>Störungen</p><p class="small muted">1 Ausfall · 1 Hinweis</p></div><div class="widget-preview widget-wide"><div class="small muted">ÜBERSICHT</div><strong>Nauheim → Darmstadt Schloss</strong><div class="row" style="margin-top:12px"><strong>07:18</strong><span class="pill warn">+8 Min.</span></div><div class="row" style="margin:6px 0"><strong>07:40</strong><span class="pill bad">Ausfall</span></div></div></div><p class="small" style="margin-top:10px">Widget-Beispiele mit fiktiven Daten.</p></section>'+
  '<section class="panel"><h2>Widget erstellen</h2><label for="widget-dir">Richtung</label><select id="widget-dir"><option value="hin">Nach Darmstadt</option><option value="zurueck">Nach Nauheim</option><option value="auto">Automatisch nach Zeitfenstern</option></select><label for="widget-type">Inhalt</label><select id="widget-type"><option value="kompakt">Nächste Verbindung</option><option value="fahrten">Verbindungsübersicht</option><option value="meldungen">Meldungen</option></select><label>Widget-Parameter</label><div id="widget-param" class="code">hin|kompakt</div><div class="actions">'+row('Parameter kopieren','copy-param')+'<a class="btn primary" href="/PendelRadar.scriptable.js" download="PendelRadar.scriptable.js">Widget-Skript laden</a></div></section>'+
  '<section class="panel"><h2>Einrichtung</h2><ol class="step-list"><li>Installiere die kostenlose App <a href="https://apps.apple.com/de/app/scriptable/id1405459188" target="_blank" rel="noopener noreferrer">Scriptable</a>.</li><li>Lade das Widget-Skript herunter und kopiere seinen Inhalt als neues Skript mit Namen PendelRadar.</li><li>Starte das Skript einmal in Scriptable. Gib die URL dieser App und deinen persönlichen App-Code ein.</li><li>Füge über den iPhone-Homescreen ein Scriptable-Widget hinzu. Wähle das Skript PendelRadar und trage den Widget-Parameter oben ein.</li><li>Für weitere Widgets wiederhole Schritt 4 mit anderen Parametern.</li></ol><div class="code">'+safe(location.origin)+'</div><div class="actions">'+row('App-Adresse kopieren','copy-url')+'</div><p class="small">Apple bestimmt die tatsächlichen Aktualisierungsintervalle; Widget-Daten können älter sein. Mehrere Widgets teilen sich den geschützten Zugang und Servercache.</p></section>';
}
function render(){
  document.querySelectorAll('.nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false'));
  if(!token&&!demo){setup();return;}
  main.innerHTML=(demo?'<div class="row"><span class="pill warn">Vorschau</span>'+row('Vorschau verlassen','logout')+'</div>':'')+(tab==='fahrten'?routes():tab==='meldungen'?alerts():tab==='widgets'?widgetView():settingsView());
}
function makeDemo(dir){
  const [a,b]=labels(),now=new Date(),date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin'}).format(now);
  const sel=(name,planned,actual=planned,delay=0)=>({name,planned,actual,date,rtDate:date,delay,track:'1',rtTrack:'1',changedTrack:false});
  const make=(i,at,bt,delay,cancel)=>{const from=sel(a,at,delay?'07:18':at,delay),to=sel(b,bt,bt,0);return {id:String(i),from,to,lines:['RB 75','Tram'],changes:1,maxDelay:delay,cancelled:cancel,feasible:!cancel,messages:[],legs:[{from,to,line:'RB 75',walking:false,cancelled:cancel,messages:[]}]}};
  return {direction:dir,updatedAt:now.toISOString(),stale:false,trips:[make(1,'07:10','07:54',8,false),make(2,'07:40','08:20',null,true),make(3,'08:10','08:51',0,false)],messages:[{text:'Beispiel: Bauarbeiten können zu Verzögerungen führen.',type:'disruption'}]};
}
async function loadRoute(show=true){
  if(demo){data[direction]=makeDemo(direction);render();return;}
  if(!token||!canLoad())return;
  const dir=direction, serial=++loadSerial;busy=true;if(show||!data[dir])render();
  try{const current=await api('route?direction='+encodeURIComponent(dir));data[dir]=current;store.set('cache:'+dir,current);if(serial===loadSerial)feedback('');}
  catch(e){const last=data[dir]||store.get('cache:'+dir);if(last&&(last.source==='DB'?dbConfigured&&dbAllowed:last.source==='Transitous'?transitousConfigured&&transitousAllowed:(last.originId===(dir==='hin'?config.stops.origin?.id:config.stops.destination?.id)&&last.destinationId===(dir==='hin'?config.stops.destination?.id:config.stops.origin?.id)))&&Date.now()-Date.parse(last.updatedAt)<86400000)data[dir]={...last,stale:true,error:e.message};if(serial===loadSerial)feedback(e.message,'error');}
  finally{if(serial===loadSerial){busy=false;if(tab==='fahrten'||tab==='meldungen')render();}}
}
async function loadConfig(){
  const result=await api('settings');config=result.settings;health=result.health;pushConfigured=result.pushConfigured;rmvConfigured=result.rmvConfigured;dbConfigured=!!result.dbConfigured;dbAllowed=!!result.dbAllowed;transitousConfigured=!!result.transitousConfigured;transitousAllowed=!!result.transitousAllowed;draft=structuredClone(config);store.set('settings-cache',config);
}
async function preparePush(){
  if(demo){pushState='In der Vorschau sind Push-Mitteilungen deaktiviert.';render();return;}
  if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window)){pushState='Web Push ist hier nicht verfügbar. Öffne die installierte Homescreen-App.';render();return;}
  try{registration=await navigator.serviceWorker.ready;subscription=await registration.pushManager.getSubscription();if(pushConfigured){pushKey=(await api('push/key')).publicKey;}
    pushState=pushConfigured?(subscription?'Dieses Gerät hat ein Push-Abonnement. Teste die Zustellung.':Notification.permission==='denied'?'Mitteilungen sind in den Systemeinstellungen blockiert.':'Dieses Gerät ist noch nicht angemeldet.'):'VAPID-Schlüssel fehlen auf dem Server.';
  }catch(e){pushState=e.message;}
  if(tab==='settings')$('#push-status').textContent=pushState;
}
const bytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),x=>x.charCodeAt(0));
async function subscribe(){
  if(demo)throw Error('In der Vorschau nicht verfügbar.');
  if(!registration||!pushKey||!('Notification'in window))throw Error('Push noch nicht bereit. Öffne die installierte Homescreen-App, prüfe die Server-Einrichtung und warte kurz.');
  const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('Mitteilungen nicht erlaubt.');
  const sub=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(pushKey)});
  await api('push/subscribe','POST',sub.toJSON());subscription=sub;pushState='Dieses Gerät ist angemeldet.';render();feedback('Push aktiviert. Speichere zusätzlich deine Zeitfenster.');
}
async function unsubscribe(){
  if(!subscription)throw Error('Kein Push-Abonnement gefunden.');
  await api('push/unsubscribe','POST',{endpoint:subscription.endpoint});await subscription.unsubscribe();subscription=null;pushState='Dieses Gerät ist abgemeldet.';render();feedback('Push entfernt.');
}
function setTheme(v){store.set('theme',v);if(v==='auto')delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=v;}
async function copy(v){if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(v);feedback('Kopiert.');}else throw Error('Kopieren nicht unterstützt. Bitte den Text manuell markieren.');}
const widgetParam=()=>$('#widget-dir').value+'|'+$('#widget-type').value;
async function saveSettings(){
  if(demo){config=structuredClone(draft);feedback('Vorschau: Einstellungen nur für diese Sitzung übernommen.');render();return;}
  const old=JSON.stringify(config.stops);
  const result=await api('settings','PUT',draft);config=result.settings;draft=structuredClone(config);store.set('settings-cache',config);try{const info=await api('settings');dbAllowed=!!info.dbAllowed;dbConfigured=!!info.dbConfigured;rmvConfigured=!!info.rmvConfigured;transitousConfigured=!!info.transitousConfigured;transitousAllowed=!!info.transitousAllowed;}catch{}
  if(old!==JSON.stringify(config.stops)){data={};store.del('cache:hin');store.del('cache:zurueck');}
  render();feedback('Einstellungen gespeichert.');
}
document.addEventListener('submit',async e=>{
  if(e.target.id!=='login')return;e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;
  token=$('#login-code').value.trim();try{await loadConfig();store.set('token',token);feedback('Verbunden.');tab=canLoad()?'fahrten':'settings';render();if(tab==='settings')preparePush();else loadRoute();}
  catch(err){token='';feedback(err.message,'error');button.disabled=false;}
});
document.addEventListener('change',e=>{
  const t=e.target;if(t.id==='theme')setTheme(t.value);
  if(t.id==='widget-dir'||t.id==='widget-type')$('#widget-param').textContent=widgetParam();
  if(!draft)return;
  if(t.dataset.field)draft[t.dataset.field]=t.type==='checkbox'?t.checked:Number(t.value);
  if(t.dataset.type)draft.types[t.dataset.type]=t.checked;
  if(t.dataset.window!==undefined)draft.windows[Number(t.dataset.window)][t.dataset.key]=t.value;
});
document.addEventListener('click',async e=>{
  const b=e.target.closest('button,a[data-tab]');if(!b)return;
  if(b.dataset.tab){e.preventDefault();if(!token&&!demo){setup();return;}switchTab(b.dataset.tab);return;}
  if(b.dataset.dir){direction=b.dataset.dir;store.set('direction',direction);feedback('');render();loadRoute();return;}
  if(b.dataset.day!==undefined){const w=draft.windows[+b.dataset.index],d=+b.dataset.day;w.days=w.days.includes(d)?w.days.filter(x=>x!==d):[...w.days,d];b.setAttribute('aria-pressed',w.days.includes(d));return;}
  if(b.dataset.remove!==undefined){draft.windows.splice(+b.dataset.remove,1);render();return;}
  if(b.dataset.search){
    const key=b.dataset.search,q=$('#stop-'+key).value.trim(),result=$('#results-'+key);result.textContent='Suche läuft …';b.disabled=true;
    try{if(demo)throw Error('Haltestellensuche ist nur mit RMV-Schlüssel verfügbar.');const {stops}=await api('stops?q='+encodeURIComponent(q));result.innerHTML='';if(!stops.length)result.textContent='Keine Treffer. Versuche eine andere Schreibweise.';
      for(const stop of stops){const btn=document.createElement('button');btn.className='search-result';btn.textContent=stop.name;btn.onclick=()=>{draft.stops[key]=stop;render();};result.append(btn);}}
    catch(err){result.textContent=err.message;}finally{b.disabled=false;}return;
  }
  const action=b.dataset.action;if(!action)return;
  try{
    if(action==='theme'){const cur=store.get('theme','auto');setTheme(cur==='dark'?'light':'dark');if(tab==='settings'&&(token||demo))render();return;}
    if(action==='demo'){demo=true;tab='fahrten';data[direction]=makeDemo(direction);draft=structuredClone(config);render();return;}
    if(action==='refresh'){await loadRoute();return;}
    if(action==='add-window'){if(draft.windows.length>=8)throw Error('Maximal acht Zeitfenster.');draft.windows.push({direction:'hin',days:[1,2,3,4,5],start:'06:00',end:'09:00'});render();return;}
    if(action==='copy-param'){await copy(widgetParam());return;}
    if(action==='copy-url'){await copy(location.origin);return;}
    b.disabled=true;
    if(action==='save')await saveSettings();
    if(action==='subscribe')await subscribe();
    if(action==='unsubscribe')await unsubscribe();
    if(action==='test-push'){if(!subscription)throw Error('Bitte Push zunächst erlauben.');await api('push/test','POST',{endpoint:subscription.endpoint});feedback('Test-Push wurde vom Push-Dienst angenommen. Prüfe deine Mitteilungen.');}
    if(action==='clear-push'&&confirm('Alle Geräte vom Server abmelden?')){await api('push/clear','POST',{});if(subscription)await subscription.unsubscribe();subscription=null;pushState='Alle Geräte wurden serverseitig abgemeldet.';render();feedback('Anmeldungen gelöscht.');}
    if(action==='logout'){token='';demo=false;data={};config=defaults();draft=null;store.del('token');store.del('settings-cache');store.del('cache:hin');store.del('cache:zurueck');feedback('');render();}
  }catch(err){feedback(err.message,'error');}finally{b.disabled=false;}
});
const logo=$('#rmv-logo');logo.addEventListener('load',()=>logo.hidden=false);logo.addEventListener('error',()=>logo.hidden=true);if(logo.complete&&logo.naturalWidth)logo.hidden=false;
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
render();
if(token){loadConfig().then(()=>{if(!canLoad()){tab='settings';render();preparePush();}else {render();loadRoute();}}).catch(e=>{if(e.status===401){token='';store.del('token');render();feedback(e.message,'error');return;}const cached=store.get('settings-cache');if(cached){config=cached;draft=structuredClone(config);for(const d of ['hin','zurueck']){const last=store.get('cache:'+d);if(last&&Date.now()-Date.parse(last.updatedAt)<86400000)data[d]={...last,stale:true,error:'Kein aktueller Serverzugriff.'};}render();feedback('Offline oder Server nicht erreichbar. Gegebenenfalls alte Daten.','warning');}else {token='';render();feedback(e.message,'error');}});}
setInterval(()=>{if(!document.hidden&&token&&!demo&&(tab==='fahrten'||tab==='meldungen'))loadRoute(false)},120000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&token&&!demo&&(tab==='fahrten'||tab==='meldungen'))loadRoute(false)});
