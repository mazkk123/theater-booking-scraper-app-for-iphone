// Updates the listings in plays/, gigs/ and museums/ data.json.
// It opens each page in a browser with no window, presses the page's own Refresh button, and answers
// the page's searches with Claude and web search. The page then cleans and merges the results itself.
import Anthropic from '@anthropic-ai/sdk';
import { chromium } from 'playwright-core';
import { readFile, writeFile, appendFile } from 'node:fs/promises';

const ROOT = new URL('../', import.meta.url);
const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-6';
const MAX_USD = Number(process.env.MAX_USD || 3); // no new search starts once a run has cost this much
const MAX_SEARCHES = 8; // for each question a page asks
const PRICE = { // US dollars per million tokens
  'claude-opus-5-6': { in: 4, out: 20, cached: 0.2 },
  'claude-sonnet-5-6': { in: 2, out: 10, cached: 0.1 },
}[MODEL];
if (!PRICE) throw new Error(`Add prices for ${MODEL} to update.mjs first, so the spending limit works.`);
if (!(MAX_USD > 0)) throw new Error('MAX_USD must be a number above 0.');
if (!process.env.ANTHROPIC_API_KEY) throw new Error('Add a repository secret called ANTHROPIC_API_KEY first.');

const PAGES = [
  { dir: 'plays', prefix: 'frp-', key: 'city-london', list: 'shows' },
  { dir: 'gigs', prefix: 'gig-', key: 'city-london', list: 'shows' },
  { dir: 'museums', prefix: 'mus-', key: 'country-united-kingdom', list: 'items' },
];
const client = new Anthropic();
let spent = 0, searches = 0, queue = Promise.resolve(), fatal = null;
const errors = [];

function cost(u) {
  const n = u.server_tool_use?.web_search_requests ?? 0;
  searches += n;
  return ((u.input_tokens + 1.25 * (u.cache_creation_input_tokens ?? 0)) * PRICE.in
    + (u.cache_read_input_tokens ?? 0) * PRICE.cached + u.output_tokens * PRICE.out) / 1e6 + n * 0.01;
}

async function ask(prompt) {
  if (fatal) return { code: 'x' };
  if (spent >= MAX_USD) { errors.push(`Skipped a search: the $${MAX_USD} limit was reached`); return { code: 'x' }; }
  const messages = [{ role: 'user', content: prompt }];
  let text = '', container;
  try {
    for (let turn = 0; turn < 5; turn++) {
      const r = await client.messages.stream({
        model: MODEL, max_tokens: 32000, output_config: { effort: 'low' }, messages,
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: MAX_SEARCHES }],
        ...(container && { container }),
      }).finalMessage();
      spent += cost(r.usage);
      container = r.container?.id ?? container;
      text += r.content.filter(b => b.type === 'text').map(b => b.text).join('');
      if (r.stop_reason !== 'pause_turn') {
        if (r.stop_reason !== 'end_turn') errors.push(`A search stopped early (${r.stop_reason})`);
        break;
      }
      if (spent >= MAX_USD) { errors.push(`A search was cut short: the $${MAX_USD} limit was reached`); break; }
      messages.push({ role: 'assistant', content: r.content });
    }
    return { text };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) fatal = 'The API key was not accepted. Check the ANTHROPIC_API_KEY secret.';
    else if (e instanceof Anthropic.PermissionDeniedError) fatal = 'The API key is not allowed to do this.';
    else if (e instanceof Anthropic.BadRequestError) fatal = `The API refused the request: ${e.message}`;
    errors.push(fatal || `A search failed: ${e.message}`);
    return text ? { text } : { code: 'x' };
  }
}

const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' });
const today = day.format(new Date()), old = day.format(new Date(Date.now() - 45 * 864e5));
// Leave out what has finished, and undated entries nobody has seen for 45 days.
function tidy(d) {
  if (d.shows) d.shows = d.shows.filter(s => s.dates ? s.dates.some(x => x >= today) : s.to ? s.to >= today : (s.checked || '') >= old);
  for (const k of ['sales', 'offers']) if (d[k]) d[k] = d[k].filter(s => !s.ends || s.ends >= today);
  return d;
}

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });
const first = Math.floor(Date.now() / 864e5) % PAGES.length; // a different page goes first each day
const report = [];
for (const p of [...PAGES.slice(first), ...PAGES.slice(0, first)]) {
  const file = new URL(`${p.dir}/data.json`, ROOT), before = spent;
  try {
    const all = await readFile(file, 'utf8').then(JSON.parse, e => { if (e.code === 'ENOENT') return {}; throw e; });
    const ctx = await browser.newContext({ timezoneId: 'Europe/London', locale: 'en-GB' }), page = await ctx.newPage();
    await page.exposeFunction('__ask', q => (queue = queue.then(() => ask(q)))); // one search at a time
    await page.addInitScript(({ k, v }) => {
      if (v) localStorage.setItem(k, JSON.stringify(v));
      const sample = async q => { const r = await window.__ask(q); if (r.code) throw r; return r; };
      sample.limits = async () => ({ webSearch: {} });
      window.claude = { use: async n => (n === 'sample' ? sample : null) };
    }, { k: p.prefix + p.key, v: all[p.key] });
    await page.goto(new URL(`${p.dir}/index.html`, ROOT).href, { waitUntil: 'domcontentloaded' });
    await page.click('#go:enabled');
    await page.waitForFunction(() => document.getElementById('go').textContent === 'Refresh', null, { timeout: 45 * 60e3, polling: 500 });
    const fresh = await page.evaluate(k => JSON.parse(localStorage.getItem(k)), p.prefix + p.key);
    await ctx.close();
    if (!fresh?.at || fresh.at === all[p.key]?.at) throw new Error('nothing new came back, so the old listings stay');
    if (!tidy(fresh)[p.list]?.length) throw new Error('the new list was empty, so the old listings stay');
    all[p.key] = fresh;
    await writeFile(file, JSON.stringify(all, null, 1) + '\n');
    report.push({ dir: p.dir, ok: true, msg: `${fresh[p.list].length} listings`, usd: spent - before });
  } catch (e) { report.push({ dir: p.dir, ok: false, msg: e.message.split('\n')[0], usd: spent - before }); }
}
await browser.close();

const out = ['## Listings update', '', '| Page | Result | Cost |', '|---|---|---|',
  ...report.map(r => `| ${r.dir} | ${r.ok ? 'Updated' : 'Not updated'}: ${r.msg} | $${r.usd.toFixed(2)} |`), '',
  `**About $${spent.toFixed(2)} in total**, with ${searches} web searches, using ${MODEL}. The Claude Console shows the exact bill.`,
  ...(errors.length ? ['', ...[...new Set(errors)].map(e => '- ' + e)] : [])].join('\n') + '\n';
console.log(out);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, out);
if (!report.some(r => r.ok)) process.exitCode = 1; // GitHub emails the owner when a run fails
