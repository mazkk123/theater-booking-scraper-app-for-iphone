// Offline support shared by every page: starts sw.js, says when there is no connection, and on the home page
// offers to save the pictures and the poster reader too.
(()=>{
 const ROOT=new URL('./',document.currentScript.src).href;
 if(!('serviceWorker'in navigator)||!/^http/.test(location.protocol)||window.claude)return;
 navigator.serviceWorker.register(ROOT+'sw.js').then(()=>navigator.serviceWorker.ready).then(r=>{if(navigator.onLine)r.active?.postMessage('sync')}).catch(()=>{});

 const css=document.createElement('style');
 css.textContent='#off,#offT{font:600 15px/1.4 Figtree,system-ui,sans-serif;background:#2b1600;color:#fff}#off{padding:calc(10px + env(safe-area-inset-top,0px)) 16px 10px;text-align:center}#offT{position:fixed;left:16px;right:16px;bottom:calc(84px + env(safe-area-inset-bottom,0px));max-width:480px;margin:auto;padding:14px 16px;border-radius:12px;z-index:9;box-shadow:0 4px 20px #0006}';
 document.head.append(css);
 const bar=document.createElement('div');bar.id='off';bar.setAttribute('role','status');document.body.prepend(bar);
 const show=()=>{bar.hidden=navigator.onLine;bar.style.display=navigator.onLine?'none':'';bar.textContent=navigator.onLine?'':'You’re offline. These are your last saved listings.'};
 addEventListener('online',()=>{show();navigator.serviceWorker.controller?.postMessage('sync')});addEventListener('offline',show);show();

 // A picture that was never saved leaves its coloured background rather than a broken-image mark.
 const hide=i=>{i.style.visibility='hidden'};document.addEventListener('error',e=>{if(e.target.tagName==='IMG')hide(e.target)},true);for(const i of document.images)if(i.complete&&!i.naturalWidth)hide(i);

 // Booking sites cannot open offline, so explain instead of showing the browser's error page.
 let t=0;document.addEventListener('click',e=>{const a=e.target.closest('a[href]');if(!a||navigator.onLine||a.href.startsWith(ROOT)||!/^http/.test(a.href))return;
  e.preventDefault();document.getElementById('offT')?.remove();const m=document.createElement('div');m.id='offT';m.setAttribute('role','alert');
  m.textContent='That site needs a connection.'+(document.querySelector('[data-star]')?' Tap the heart to shortlist this, then book when you’re back online.':' Try again when you’re back online.');
  (a.closest('dialog')||document.body).append(m);clearTimeout(t);t=setTimeout(()=>m.remove(),6000)},true);

 const b=document.getElementById('saveB'),out=document.getElementById('saveT');if(!b||!window.caches)return;
 const BIG='front-row-files',READER=['tesseract.min.js','worker.min.js','tesseract-core-simd-lstm.wasm.js','eng.traineddata.gz'].map(f=>ROOT+'scan/ocr/'+f);
 const missing=async()=>{const c=await caches.open(BIG),l=[...READER];
  for(const p of['plays','gigs','museums']){const s=await(await fetch(`${ROOT}${p}/media.js`)).text();l.push(ROOT+p+'/img/icon.png',...[...s.matchAll(/"f": ?"([^"]+)"/g)].map(m=>`${ROOT}${p}/img/${m[1]}.jpg`))}
  const have=new Set((await c.keys()).map(r=>r.url));return[...new Set(l)].filter(u=>!have.has(new URL(u).href))};
 const done=()=>{b.hidden=true;out.textContent='Everything is saved for offline use on this device.'};
 const box=b.parentElement;missing().then(l=>{box.hidden=false;if(!l.length)done()}).catch(()=>{});
 b.onclick=async()=>{
  if(!navigator.onLine){out.textContent='Connect to the internet first, then save.';return}
  b.disabled=true;navigator.storage?.persist?.().catch(()=>{});let bad=0,n=0;
  try{const l=await missing(),c=await caches.open(BIG),q=[...l];out.textContent='Saving…';
   await Promise.all(Array.from({length:4},async()=>{for(let u;u=q.shift();){try{const r=await fetch(u);if(!r.ok)throw 0;await c.put(u,r)}catch{bad++}out.textContent=`Saving… ${Math.round(++n/l.length*100)}%`}}));
  }catch{bad++}
  b.disabled=false;if(bad)out.textContent='Some files could not be saved. Tap to try the rest again.';else done()};
})();
