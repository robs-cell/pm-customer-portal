// Customer Portal, Dec 8 2026: Cabinets (read-only view of the shop's Paint Masters cabinets), Painter's Ally
// (hardener picker, timers, jobs by RO) and Classes (training links). The browser side is public/portal-more.js.
// No prices anywhere. Cabinet data is read from the employee app's tables (docs: cabinets, binstate, orders); nothing is written there.

import CATALOG_FALLBACK from './catalog-fallback.js';

// One product list (Dec 8, 2026): Painter's Ally uses the employee app's Paint Tech list, read from the app's page through the
// private APP service binding (the blocks between TK-CATALOG-START and TK-CATALOG-END). If that fails, the bundled copy is used.
let CAT = { at: 0, js: '' };
export function extractCatalog(html) {
  const blocks = [...String(html || '').matchAll(/\/\*TK-CATALOG-START\*\/([\s\S]*?)\/\*TK-CATALOG-END\*\//g)].map((m) => m[1]);
  const js = blocks.join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  return /const TKD=\{/.test(js) && /function tkPick\(/.test(js) && /const tkLines=/.test(js) && !/<\/script/i.test(js) ? js : '';
}
export async function catalogJs(env) {
  if (CAT.js && Date.now() - CAT.at < 10 * 60e3) return CAT.js;
  let js = '';
  try { if (env.APP) { const r = await env.APP.fetch('https://team.refinishmadeeasy.com/'); if (r.ok) js = extractCatalog(await r.text()); } } catch (e) {}
  if (js) { CAT = { at: Date.now(), js }; return js; }
  return CAT.js || CATALOG_FALLBACK;
}

export const MORE_DDL = [
  `CREATE TABLE IF NOT EXISTS cp_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT, ro TEXT, vehicle TEXT, color TEXT, painter TEXT, hours REAL, note TEXT, status TEXT, created TEXT, created_by TEXT, done_at TEXT, log TEXT, run_since TEXT, run_by TEXT)`,
];
export const MORE_ALTERS = [
  // which employee-app shop name holds this portal shop's cabinets (blank = no Cabinets tab)
  'ALTER TABLE cp_shops ADD COLUMN cab_shop TEXT',
];

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const now = () => new Date().toISOString();
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const binKey = (cab, bin) => cab + '__' + String(bin).replace(/#/g, 'n').replace(/[^A-Za-z0-9_\-.~:@+]/g, '_');
const STORE_LOC = { Doraville: [33.898, -84.283], Conyers: [33.667, -84.018], Decatur: [33.775, -84.296], Albany: [31.578, -84.156], Cumming: [34.207, -84.14] };

// ---------- cabinets ----------
async function cabDocs(env) {
  try { return ((await env.DB.prepare("SELECT id, data FROM docs WHERE col = 'cabinets' AND del = 0").all()).results || []).map((r) => { try { return { ...JSON.parse(r.data), id: r.id }; } catch (e) { return null; } }).filter(Boolean); }
  catch (e) { return []; /* employee app tables not there (local test) */ }
}
// Cabinets are opt-in per portal shop: Paint Masters picks the cabinet shop in /admin (shop settings > "Cabinets tab shows").
// No automatic matching, so one department's login never sees another department's cabinets by accident.
function mine(u, cabs) {
  const want = norm(u.cab_shop);
  return want ? cabs.filter((c) => norm(c.shop) === want) : [];
}
export async function hasCabinets(env, u) { return mine(u, await cabDocs(env)).length > 0; }
export async function cabShopNames(env) { return [...new Set((await cabDocs(env)).map((c) => String(c.shop || '').trim()).filter(Boolean))].sort(); }

async function cabinetsFor(env, u) {
  const cabs = mine(u, await cabDocs(env));
  if (!cabs.length) return { ok: true, cabs: [] };
  const state = {};
  for (const c of cabs) {
    const pre = c.id + '__';
    const rows = (await env.DB.prepare("SELECT id, data FROM docs WHERE col = 'binstate' AND del = 0 AND substr(id, 1, ?) = ?").bind(pre.length, pre).all()).results || [];
    for (const r of rows) { try { state[r.id] = JSON.parse(r.data); } catch (e) {} }
  }
  // open cabinet orders (sent, not yet delivered) in the last 21 days
  const onOrder = {}; let lastOrder = 0;
  const shops = new Set(cabs.map((c) => c.shop));
  const orows = (await env.DB.prepare("SELECT data FROM docs WHERE col = 'orders' AND del = 0").all()).results || [];
  for (const r of orows) {
    let o; try { o = JSON.parse(r.data); } catch (e) { continue; }
    if (!o || !shops.has(o.shop) || !(o.sentAt > Date.now() - 21 * 864e5)) continue;
    if (o.sentAt > lastOrder) lastOrder = o.sentAt;
    if (!/^(sent|partial)$/.test(o.status || '')) continue;
    for (const l of o.lines || []) if (l.cab && l.bin) { const k = binKey(l.cab, l.bin); onOrder[k] = (onOrder[k] || 0) + (+l.qty || 0); }
  }
  const out = cabs.sort((a, b) => String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true })).map((c) => {
    let counted = 0;
    const bins = (c.bins || []).map((b) => {
      const k = binKey(c.id, b.bin), st = state[k] || {}, x = { ...b, ...(st.edit || {}) };
      if (st.oh !== undefined && st.oh !== null) { x.oh = st.oh; x.ohAt = st.at; }
      if (st.par !== undefined) x.par = st.par;
      if (st.min !== undefined) x.min = st.min;
      if (x.ohAt > counted) counted = x.ohAt;
      const code = String(x.code || x.pn || '').trim();
      if (!code) return null;
      return { bin: x.bin, code, item: String(x.item || ''), unit: String(x.unit || ''), sec: String(x.section || x.cat || ''), par: x.par ?? null, min: x.min ?? null, oh: x.oh ?? null, on: onOrder[k] || 0 };
    }).filter(Boolean);
    return { code: c.code || '', name: c.name || '', type: c.type || '', counted: counted || 0, bins };
  });
  return { ok: true, shop: cabs[0].shop || '', lastOrder, cabs: out };
}

// ---------- Painter's Ally ----------
async function techOverrides(env) {
  // product changes made in the employee app's Paint Tech (docs col techprod) apply here too
  try { const o = {}; for (const r of (await env.DB.prepare("SELECT id, data FROM docs WHERE col = 'techprod' AND del = 0").all()).results || []) { try { o[r.id] = JSON.parse(r.data); } catch (e) {} } return o; }
  catch (e) { return {}; }
}
const jobOut = (j) => { const log = JSON.parse(j.log || '[]'); return { id: j.id, ro: j.ro, vehicle: j.vehicle || '', color: j.color || '', painter: j.painter || '', hours: j.hours, note: j.note || '', status: j.status, created: j.created, done_at: j.done_at || '', worked: log.reduce((a, l) => a + Math.max(0, new Date(l.e) - new Date(l.s)), 0), run_since: j.run_since || '', run_by: j.run_by || '' }; };
async function jobsFor(env, shop) {
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  return ((await env.DB.prepare("SELECT * FROM cp_jobs WHERE shop_id = ? AND (status = 'open' OR done_at >= ?) ORDER BY status DESC, id DESC LIMIT 300").bind(shop, since).all()).results || []).map(jobOut);
}

// ---------- classes ----------
export const CLASS_DEFAULTS = [
  { title: 'Axalta refinish training', url: 'https://www.axalta.com/us/en_US/products-and-customers/training.html', note: 'Course list and sign-up for Axalta classes, in person and online.' },
  { title: 'Axalta training centers', url: 'https://www.axalta.com/us/en_US/products-and-customers/training/training-centers.html', note: 'Where the in-person classes are held.' },
  { title: 'Spies Hecker training', url: 'https://www.axalta.com/spieshecker_us/en_US/training.html', note: 'Training for Spies Hecker shops.' },
  { title: '3M Collision Repair Academy', url: 'https://www.3m.com/3M/en_US/collision-repair-us/collision-repair-academy/', note: 'Free online courses and hands-on classes from 3M.' },
  { title: '3M automotive course catalog', url: 'https://www.3m.com/3M/en_US/learning-marketplace/automotive-academy/catalog/', note: 'Every 3M automotive course in one list.' },
];
const linesToLinks = (text) => String(text || '').split(/\r?\n/).map((l) => l.split('|').map((x) => x.trim())).filter((p) => p[0] && /^https?:\/\//i.test(p[1] || '')).slice(0, 40).map((p) => ({ title: p[0].slice(0, 80), url: p[1].slice(0, 400), note: (p[2] || '').slice(0, 200) }));
export const linksToLines = (L) => L.map((l) => [l.title, l.url, l.note || ''].join(' | ')).join('\n');
export async function classLinks(env) {
  const r = await env.DB.prepare("SELECT v FROM cp_meta WHERE k = 'classes'").first();
  if (r) { try { const L = JSON.parse(r.v); if (Array.isArray(L) && L.length) return L; } catch (e) {} }
  return CLASS_DEFAULTS;
}
export async function saveClassLinks(env, text) {
  const L = linesToLinks(text);
  if (!String(text || '').trim()) { await env.DB.prepare("DELETE FROM cp_meta WHERE k = 'classes'").run(); return { ok: true, n: CLASS_DEFAULTS.length, reset: true }; }
  if (!L.length) return { error: 'No links found. Use one per line: Title | https://link | short note' };
  await env.DB.prepare("INSERT INTO cp_meta (k, v) VALUES ('classes', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(L)).run();
  return { ok: true, n: L.length };
}

// ---------- customer API ----------
export async function moreApi(req, env, u, url, activity) {
  const p = url.pathname;
  if (p === '/api/cabinets') return J(await cabinetsFor(env, u));
  if (p === '/api/classes') return J({ ok: true, links: await classLinks(env) });
  if (p === '/api/pa') return J({ ok: true, over: await techOverrides(env), loc: STORE_LOC[u.store] || STORE_LOC.Doraville, store: u.store || 'Doraville', jobs: await jobsFor(env, u.shop_id) });
  if (p === '/api/pa/job' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const s = (k, n) => String(b[k] ?? '').trim().slice(0, n);
    const hrs = b.hours === '' || b.hours == null ? null : Math.max(0, Math.min(999, Math.round(+b.hours * 10) / 10 || 0));
    if (b.id) {
      const j = await env.DB.prepare('SELECT * FROM cp_jobs WHERE id = ? AND shop_id = ?').bind(+b.id, u.shop_id).first();
      if (!j) return J({ error: 'That job is gone' }, 404);
      const sets = [], args = [];
      for (const [k, n] of [['ro', 30], ['vehicle', 80], ['color', 40], ['painter', 40], ['note', 400]]) if (b[k] != null) { sets.push(k + ' = ?'); args.push(s(k, n)); }
      if (b.hours !== undefined) { sets.push('hours = ?'); args.push(hrs); }
      if (b.status === 'done' && j.status !== 'done') {
        let log = JSON.parse(j.log || '[]'); if (j.run_since) log.push({ s: j.run_since, e: now(), by: j.run_by || '' });
        sets.push("status = 'done'", 'done_at = ?', 'log = ?', 'run_since = NULL', 'run_by = NULL'); args.push(now(), JSON.stringify(log));
        await activity(env, u.shop_id, s('by', 40) || j.painter || u.login, 'job', 'Job RO ' + j.ro + ' finished');
      }
      if (b.status === 'open' && j.status === 'done') sets.push("status = 'open'", 'done_at = NULL');
      if (sets.length) await env.DB.prepare('UPDATE cp_jobs SET ' + sets.join(', ') + ' WHERE id = ?').bind(...args, j.id).run();
      return J({ ok: true, jobs: await jobsFor(env, u.shop_id) });
    }
    if (!s('ro', 30)) return J({ error: 'Type the RO number' }, 400);
    await env.DB.prepare("INSERT INTO cp_jobs (shop_id, ro, vehicle, color, painter, hours, note, status, created, created_by, log) VALUES (?,?,?,?,?,?,?,'open',?,?,'[]')").bind(u.shop_id, s('ro', 30), s('vehicle', 80), s('color', 40), s('painter', 40), hrs, s('note', 400), now(), u.login).run();
    await activity(env, u.shop_id, s('painter', 40) || u.login, 'job', 'Job added: RO ' + s('ro', 30) + (s('vehicle', 80) ? ' · ' + s('vehicle', 80) : ''));
    return J({ ok: true, jobs: await jobsFor(env, u.shop_id) });
  }
  if (p === '/api/pa/clock' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const j = await env.DB.prepare("SELECT * FROM cp_jobs WHERE id = ? AND shop_id = ? AND status = 'open'").bind(+b.id, u.shop_id).first();
    if (!j) return J({ error: 'That job is gone or finished' }, 404);
    if (b.on && !j.run_since) await env.DB.prepare('UPDATE cp_jobs SET run_since = ?, run_by = ? WHERE id = ?').bind(now(), String(b.by || j.painter || '').slice(0, 40), j.id).run();
    if (!b.on && j.run_since) { const log = JSON.parse(j.log || '[]'); log.push({ s: j.run_since, e: now(), by: j.run_by || '' }); await env.DB.prepare('UPDATE cp_jobs SET run_since = NULL, run_by = NULL, log = ? WHERE id = ?').bind(JSON.stringify(log.slice(-200)), j.id).run(); }
    return J({ ok: true, jobs: await jobsFor(env, u.shop_id) });
  }
  if (p === '/api/pa/job/delete' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    await env.DB.prepare('DELETE FROM cp_jobs WHERE id = ? AND shop_id = ?').bind(+b.id, u.shop_id).run();
    return J({ ok: true, jobs: await jobsFor(env, u.shop_id) });
  }
  return null;
}
