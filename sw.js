// Keeps the site working with no connection. Pages and listings come from the network when it answers and from
// the saved copy when it does not, so the daily update needs no change here. Pictures, fonts and the poster
// reader never change, so a saved copy is used first.
const SITE='front-row-v1',BIG='front-row-files',ROOT=new URL('./',self.location).href;
const PAGES=['','plays/','gigs/','museums/','scan/'],DATA=['plays','gigs','museums'].map(p=>p+'/data.json');
const SHELL=[...PAGES,'offline.js','plays/media.js','gigs/media.js','museums/media.js','scan/match.js','scan/ocr/tesseract.min.js','plays/img/icon.png','manifest.webmanifest'];
const gh=self.location.hostname.match(/^([\w-]+)\.github\.io$/),RAW=gh?`https://raw.githubusercontent.com/${gh[1]}/${self.location.pathname.split('/')[1]}/main/`:null;

async function fonts(cache){
 for(const p of PAGES)try{
  const html=await(await cache.match(ROOT+p)).text(),css=html.match(/https:\/\/fonts\.googleapis\.com\/css2[^"]+/)?.[0].replace(/&amp;/g,'&');if(!css)continue;
  const big=await caches.open(BIG);if(await big.match(css))continue;const r=await fetch(css,{mode:'cors'});if(!r.ok)continue;const t=await r.clone().text();
  await Promise.all([...t.matchAll(/\/\* latin \*\/[^}]*url\((https:[^)]+)\)/g)].map(async m=>{if(!await big.match(m[1])){const f=await fetch(m[1],{mode:'cors'});if(f.ok)await big.put(m[1],f)}}));
  await big.put(css,r)}catch{}}
// The newest listings for every page, so opening one page also saves the others.
const sync=async()=>{const c=await caches.open(SITE);await Promise.all(DATA.map(async d=>{for(const base of[RAW,ROOT])if(base)try{const r=await fetch(base+d,{cache:'no-cache'});if(r.ok){await c.put(ROOT+d,r);return}}catch{}}))};

self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(SITE);await c.addAll(SHELL.map(u=>new Request(ROOT+u,{cache:'no-cache'})));await sync();await self.skipWaiting()})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('front-row-')&&k!==SITE&&k!==BIG)await caches.delete(k);await self.clients.claim()})()));
self.addEventListener('message',e=>{if(e.data==='sync')e.waitUntil(Promise.all([sync(),caches.open(SITE).then(fonts)]))});

const keep=async(name,key,r)=>{if(r.ok&&!r.redirected&&r.status===200)await(await caches.open(name)).put(key,r)};
let slow=0; // after one request stalls, the next ones go to the saved copy quickly
function newest(e,key,wait){
 if(Date.now()<slow)wait=400;
 const net=fetch(e.request).then(r=>{e.waitUntil(keep(SITE,key,r.clone()).catch(()=>{}));return r});
 e.waitUntil(net.catch(()=>{}));
 return(async()=>{
  const r=await Promise.race([net.catch(()=>null),new Promise(k=>setTimeout(()=>{k('late')},wait))]);if(r==='late')slow=Date.now()+30000;else if(r&&r.status<500)return r;
  const s=await caches.match(key);if(!s)return r&&r!=='late'?r:net;
  const h=new Headers(s.headers);h.set('x-saved','1');return new Response(s.body,{status:200,headers:h})})()}
const saved=async(e,key)=>{const s=await caches.match(key);if(s)return s;const r=await fetch(key,{mode:'cors'}).catch(()=>fetch(e.request));e.waitUntil(keep(BIG,key,r.clone()).catch(()=>{}));return r};

self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;const u=e.request.url.split(/[?#]/)[0];
 if(RAW&&u.startsWith(RAW)&&DATA.includes(u.slice(RAW.length)))return e.respondWith(newest(e,ROOT+u.slice(RAW.length),6000));
 if(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u))return e.respondWith(saved(e,e.request.url));
 if(!u.startsWith(ROOT))return;let p=u.slice(ROOT.length);
 if(/\/(img|ocr)\//.test(p))return e.respondWith(saved(e,u));
 if(DATA.includes(p))return e.respondWith(newest(e,u,6000));
 p=p.replace(/index\.html$/,'');if(p&&!/[./]$|\.\w+$/.test(p))p+='/';
 if(SHELL.includes(p))e.respondWith(newest(e,ROOT+p,4000))});
