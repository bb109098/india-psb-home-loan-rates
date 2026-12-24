/**
 * Runs in GitHub Actions. Copies the confirmed rates from overpaidemi.com and checks that the site works for AI assistants.
 * It needs no password or key. It never invents a date: the "checked" dates are the site's own.
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
const SITE = process.env.SITE ?? 'https://www.overpaidemi.com', bad = [], say = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) bad.push(what); };
const get = async (path, o = {}) => { for (let n = 0; ; n++) try { return await fetch(SITE + path, { signal: AbortSignal.timeout(20000), ...o }); } catch (e) { if (n > 1) throw e; await new Promise((r) => setTimeout(r, 5000)); } };

const r = await get('/data/home-loan-rates.json'); say(r.ok, 'Rates open'); const data = await r.json(), sure = data.banks.filter((b) => b.status === 'confirmed');
say(sure.length >= 5 || data.repo_rate.being_confirmed, `${sure.length} banks have confirmed rates`);
say(sure.every((b) => b.rate_from >= 4 && b.rate_from <= b.rate_to && b.rate_to <= 20 && b.source && b.checked_on), 'Every rate has a believable range, a source and a date');
say(data.last_automatic_check && Date.now() - Date.parse(data.last_automatic_check) < 50 * 3600e3, `The daily bank check ran in the last two days (${data.last_automatic_check})`);
say((await (await get('/api/health/')).json()).ok === true, 'The site and its database answer');

for (const agent of ['OAI-SearchBot/1.0', 'ChatGPT-User/1.0', 'Claude-User/1.0', 'Claude-SearchBot/1.0', 'PerplexityBot/1.0', 'Googlebot/2.1', 'bingbot/2.0', 'meta-webindexer/1.1']) for (const path of ['/llms.txt', '/compare-home-loans/']) { const x = await get(path, { headers: { 'user-agent': `Mozilla/5.0 (compatible; ${agent}; site self-check)` } }); if (!x.ok) say(false, `${agent} gets ${x.status} at ${path}`); }
say(true, 'AI crawlers were tried');
const q = await (await get('/api/home-loan/?purpose=ready&price=6000000&income=90000&age=35&score=770')).json(); say(q.ok && q.banks.length === 12, 'An assistant can compare all twelve banks');
const rpc = async (method, params) => (await get('/api/mcp/', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
say((await rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'self-check', version: '1' } })).result?.serverInfo?.name === 'overpaidemi', 'The connector says hello'); say((await rpc('tools/list', {})).result?.tools?.length >= 4, 'The connector lists its tools');

if (r.ok && sure.length) {
  mkdirSync('data', { recursive: true });
  const { date: _d, last_automatic_check: at, answers: _a, ...keep } = data; for (const b of keep.banks) delete b.last_read_at;
  writeFileSync('data/home-loan-rates.json', JSON.stringify(keep, null, 2) + '\n');
  const csv = await get('/data/psb-home-loan-rates.csv'); if (csv.ok) writeFileSync('data/psb-home-loan-rates.csv', await csv.text());
  // One line for each change in a rate, so anyone can see the history.
  const log = 'data/history.csv', head = 'seen_on,bank,rate_from,rate_to,in_force_from,source\n', old = existsSync(log) ? readFileSync(log, 'utf8') : head, last = new Map(old.trim().split('\n').slice(1).map((l) => { const c = l.split(','); return [c[1], `${c[2]},${c[3]},${c[4]}`]; }));
  const fresh = sure.filter((b) => last.get(b.name) !== `${b.rate_from},${b.rate_to},${b.in_force_from}`).map((b) => `${data.date},${b.name},${b.rate_from},${b.rate_to},${b.in_force_from},${b.source}\n`);
  writeFileSync(log, old + fresh.join(''));
  writeFileSync('LAST_CHECK.md', `Last bank check on overpaidemi.com: **${at ?? 'not known'}** (UTC)\n\n${sure.length} of ${data.banks.length} banks confirmed. RBI repo rate ${data.repo_rate.percent}%.\n`);
}
if (bad.length) { console.error(`\n${bad.length} to fix. GitHub emails you about this run.`); process.exitCode = 1; } else console.log('\nReady.');
