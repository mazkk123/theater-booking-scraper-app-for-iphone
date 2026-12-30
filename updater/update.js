// Helps Claude update the listings. See DAILY.md for the steps.
//   node updater/update.js questions   writes what to search for to /tmp/front-row/{plays,gigs,museums}.txt
//   node updater/update.js save        merges the answers in /tmp/front-row/*.jsonl into each page's data.json
// It opens each page in a browser with no window and presses the page's own Refresh button, so the
// page itself checks, cleans and merges everything that came from the web.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..'), OUT = '/tmp/front-row', mode = process.argv[2];
const PAGES = [
  { dir: 'plays', prefix: 'frp-', key: 'city-london', list: 'shows' },
  { dir: 'gigs', prefix: 'gig-', key: 'city-london', list: 'shows' },
  { dir: 'museums', prefix: 'mus-', key: 'country-united-kingdom', list: 'items' },
];
const read = f => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' });
const today = day.format(new Date()), old = day.format(new Date(Date.now() - 45 * 864e5));

// Leave out what has finished, and undated entries nobody has seen for 45 days.
function tidy(d) {
  if (d.shows) d.shows = d.shows.filter(s => s.dates ? s.dates.some(x => x >= today) : s.to ? s.to >= today : (s.checked || '') >= old);
  for (const k of ['sales', 'offers']) if (d[k]) d[k] = d[k].filter(s => !s.ends || s.ends >= today);
  return d;
}

async function run(browser, p) {
  const file = path.join(ROOT, p.dir, 'data.json'), all = JSON.parse(read(file) || '{}');
  const answers = mode === 'save' ? read(`${OUT}/${p.dir}.jsonl`).trim() : '';
  if (mode === 'save') {
    if (!answers) return `${p.dir}: no answers, old listings stay`;
    const bad = answers.split('\n').findIndex(l => { try { JSON.parse(l); } catch { return l.trim(); } });
    if (bad >= 0) throw new Error(`line ${bad + 1} of ${OUT}/${p.dir}.jsonl is not valid JSON`);
  }
  const ctx = await browser.newContext({ timezoneId: 'Europe/London', locale: 'en-GB' }), page = await ctx.newPage();
  const asked = [];
  await page.exposeFunction('__ask', q => (asked.push(q), asked.length === 1 ? answers : ''));
  await page.addInitScript(({ k, v }) => {
    if (v) localStorage.setItem(k, JSON.stringify(v));
    const sample = async q => ({ text: await window.__ask(q) });
    sample.limits = async () => ({ webSearch: {} });
    window.claude = { use: async n => (n === 'sample' ? sample : null) };
  }, { k: p.prefix + p.key, v: all[p.key] });
  await page.goto('file://' + path.join(ROOT, p.dir, 'index.html'), { waitUntil: 'domcontentloaded' });
  await page.click('#go:enabled');
  await page.waitForFunction(() => document.getElementById('go').textContent === 'Refresh');
  const fresh = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), p.prefix + p.key);
  await ctx.close();
  if (mode === 'questions') {
    const parts = asked.map(q => q.split('\n\nOutput ONLY JSON lines'));
    fs.mkdirSync(OUT, { recursive: true });
    fs.rmSync(`${OUT}/${p.dir}.jsonl`, { force: true });
    fs.writeFileSync(`${OUT}/${p.dir}.txt`, parts.map((x, i) => `${i + 1}. ${x[0]}`).join('\n\n') + '\n\nOutput ONLY JSON lines' + parts[0][1] + '\n');
    return `${OUT}/${p.dir}.txt`;
  }
  const was = new Map((all[p.key]?.[p.list] || []).map(x => [x.title + (x.venue || ''), 1]));
  if (!fresh?.at || fresh.at === all[p.key]?.at || !tidy(fresh)[p.list]?.length) throw new Error('nothing usable in the answers, old listings stay');
  all[p.key] = fresh;
  fs.writeFileSync(file, JSON.stringify(all, null, 1) + '\n');
  const l = fresh[p.list];
  return `${p.dir}: ${l.length} listings, ${l.filter(x => x.checked === today).length} checked today, ${was.size ? l.filter(x => !was.has(x.title + (x.venue || ''))).length + ' new' : 'first save'}`;
}

(async () => {
  if (!['questions', 'save'].includes(mode)) throw new Error('Use: node updater/update.js questions | save');
  const browser = await chromium.launch();
  for (const p of PAGES) try { console.log(await run(browser, p)); } catch (e) { console.log(`${p.dir}: FAILED, ${e.message.split('\n')[0]}`); process.exitCode = 1; }
  await browser.close();
})();
