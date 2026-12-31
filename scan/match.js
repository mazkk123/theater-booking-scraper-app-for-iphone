// Turns the words read from a poster into a title, a kind (play, film, museum, gig) and matching listings.
const SMALL=new Set(['the','of','and','a','an','in','for','is','to','at','on']);
const words=s=>String(s).toLowerCase().replace(/&/g,' and ').normalize('NFD').replace(/[\u0300-\u036f'’]/g,'').split(/[^a-z0-9]+/).filter(Boolean);
const big=s=>{const w=words(s),b=w.filter(x=>!SMALL.has(x));return b.length?b:w};
// Lines with their letter height as a share of the picture, best first. Drops what the reader was unsure of.
function linesOf(blocks,h){
 const out=[];
 for(const b of blocks||[])for(const p of b.paragraphs)for(const l of p.lines){
  const w=l.words.filter(x=>x.confidence>=45&&/[\p{L}\p{N}]/u.test(x.text));if(!w.length)continue;
  const hs=w.map(x=>x.bbox.y1-x.bbox.y0).sort((a,b)=>a-b);
  out.push({text:w.map(x=>x.text).join(' '),size:hs[hs.length>>1]/h,conf:w.reduce((s,x)=>s+x.confidence,0)/w.length,y:l.bbox.y0/h,y1:l.bbox.y1/h})}
 return out}
function far(a,b,max){
 if(Math.abs(a.length-b.length)>max)return max+1;let r=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){const n=[i];for(let j=1;j<=b.length;j++)n[j]=Math.min(r[j]+1,n[j-1]+1,r[j-1]+(a[i-1]!==b[j-1]));r=n}
 return r[b.length]}
// How much of a listing's title was seen on the poster, 0 to 1.
function match(lines,items,least=.72){
 const top=Math.max(...lines.map(l=>l.size),0),seen=[];
 for(const l of lines){const w=words(l.text);w.forEach((x,i)=>{seen.push({w:x,size:l.size});if(w[i+1])seen.push({w:x+w[i+1],size:l.size})});if(w.length>2)seen.push({w:w.join(''),size:l.size})}
 const look=t=>{let best=0,size=0;const max=t.length>=8?2:t.length>=5?1:0;for(const s of seen){const d=s.w===t?0:max?far(t,s.w,max):9;if(d>max)continue;const v=1-d*.08;if(v>best||v===best&&s.size>size){best=v;size=s.size}}return{v:best,size}};
 const hits=[];
 for(const item of items){
  const t=big(item.title),total=t.reduce((n,x)=>n+x.length,0),r=t.map(look);let score=r.reduce((n,x,i)=>n+x.v*t[i].length,0)/total;
  if(score<least)continue;
  const size=Math.max(...r.map(x=>x.size));
  // A short title such as "Rush" or "Purpose" is also an ordinary word, so it must be among the biggest print.
  if((t.length===1||total<9)&&size<top*.5)continue;
  if(item.where&&big(item.where).every(x=>look(x).v))score+=.05;
  hits.push({item,score,rank:score+size/(top||1)*.5+total*.004})}
 const s=hits.sort((a,b)=>b.rank-a.rank);return s.filter(h=>h.rank>=s[0].rank-.35).slice(0,4)}
// No title could be read, but the building's name could: what is on there?
function atVenue(lines,items){
 const w=lines.flatMap(l=>words(l.text)),ok=v=>{const b=big(v).filter(x=>!/^(theatre|theater|london|st|royal|national)$/.test(x)&&x.length>3);return b.length&&b.every(x=>w.some(y=>far(x,y,x.length>=7?1:0)<=(x.length>=7?1:0)))&&(b.join('').length>6||w.some(y=>/^(theatre|gallery|museum|hall|arena|stadium)$/.test(y)))};
 return items.filter(i=>i.kind!=='museum'&&i.where&&ok(i.where)).slice(0,6).map(item=>({item,score:.5}))}
// With no listing to go by, the title is usually the biggest print, sometimes over two or three lines.
// The photo is read in more than one way, so take the reading whose big print was clearest.
function guess(passes){
 const val=x=>x.size*Math.min(1,x.conf/85);let best='',top=0;
 for(const lines of passes){
  const l=lines.filter(x=>x.conf>=65&&/[\p{L}\p{N}]{3}/u.test(x.text));if(!l.length)continue;
  const m=l.reduce((a,b)=>val(b)>val(a)?b:a);if(val(m)<=top)continue;top=val(m);
  best=l.filter(x=>x.size>=m.size*.6&&Math.abs(x.y-m.y)<m.size*4).sort((a,b)=>a.y-b.y).slice(0,4).map(x=>x.text).join(' ')}
 if(best.replace(/[^\p{L}]/gu,'').length<4)return'';
 return best.replace(/[|_~*<>{}\[\]"“”]/g,'').replace(/\s+/g,' ').trim().slice(0,120)}
function kindOf(lines){
 const t=' '+lines.map(l=>words(l.text).join(' ')).join(' ')+' ',n=r=>(t.match(r)||[]).length;
 const s={film:n(/ (in|only in) cinemas| cinemas? | imax | dolby | a film by | motion picture | screenplay | film /g),museum:n(/ exhibition | museum | gallery | galleries /g),play:n(/ theatre | a new play | previews | playhouse | west end | box office /g),gig:n(/ tour | live nation | arena | in concert | special guests? | doors /g)};
 const[k,v]=Object.entries(s).sort((a,b)=>b[1]-a[1])[0];return v?k:null}
if(typeof module!=='undefined')module.exports={match,atVenue,guess,kindOf,linesOf,words};
