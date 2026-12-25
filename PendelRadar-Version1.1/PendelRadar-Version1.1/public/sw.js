const CACHE='pendelradar-shell-v3-transitous';
const ASSETS=['/','/style.css','/app.js','/manifest.webmanifest','/icon-192.png','/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const u=new URL(event.request.url);
  if(event.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/api/'))return;
  if(event.request.mode==='navigate'){event.respondWith(fetch(event.request).catch(()=>caches.match('/')));return;}
  if(ASSETS.includes(u.pathname))event.respondWith(fetch(event.request).then(r=>{if(r.ok){const clone=r.clone();caches.open(CACHE).then(c=>c.put(event.request,clone));}return r}).catch(()=>caches.match(event.request)));
});
self.addEventListener('push',event=>{
  let d={};try{d=event.data?.json()||{}}catch{d={body:event.data?.text()||''}}
  event.waitUntil(self.registration.showNotification(d.title||'PendelRadar',{body:d.body||'Neue Verkehrsmeldung. Öffne die App.',icon:'/icon-192.png',badge:'/icon-192.png',data:{url:'/'}}));
});
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{const c=clients.find(x=>new URL(x.url).origin===self.location.origin);if(c){await c.focus();return;}await self.clients.openWindow('/');}));});
