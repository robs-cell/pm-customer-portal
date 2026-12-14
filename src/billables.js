// Customer Portal: Billables (Dec 10, 2026). A shop bills the insurer for materials that are not on the estimate
// (2-part adhesives, seam sealers, cavity wax and so on). Browser side: public/portal-bill.js. Invoice PDF: src/billpdf.js.
//
// Rob's rules:
//  - OFF for every shop. Only the Paint Masters admin turns it on, per shop (admin: shop settings > "Billables").
//  - List price on every item, always. Net/customer pricing is never stored or shown here.
//  - A shop can add its own lines, but only items Paint Masters sells (the list-price table, checked against the Comcept item list).
//  - Tax is the shop's call: each shop sets its own rate (0 by default).
//  - Free vs paid plan: not decided, nothing is charged or limited.
import { BILL_3M, BILL_SRC } from './bill-prices.js';
import { billPdf } from './billpdf.js';

export const BILL_DDL = [
  `CREATE TABLE IF NOT EXISTS cp_bill_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT, ro TEXT, vehicle TEXT, vin TEXT, insurer TEXT, claim TEXT, adjuster TEXT, types TEXT, lines TEXT, tax_pct REAL, subtotal REAL, total REAL, status TEXT, paid REAL, ins_note TEXT, created TEXT, created_by TEXT, updated TEXT, invoiced_at TEXT, status_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS cp_bill_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, job_id INTEGER, shop_id TEXT, label TEXT, data TEXT, at TEXT)`,
  // extra or corrected list prices added by Paint Masters in /admin (the 3M list ships with the portal)
  `CREATE TABLE IF NOT EXISTS cp_bill_prices (code TEXT PRIMARY KEY, descr TEXT, uom TEXT, list REAL, active INTEGER DEFAULT 1, updated TEXT)`,
];
export const BILL_ALTERS = [
  'ALTER TABLE cp_shops ADD COLUMN bill_enabled INTEGER DEFAULT 0',
  'ALTER TABLE cp_shops ADD COLUMN bill_head TEXT',
  'ALTER TABLE cp_shops ADD COLUMN bill_tax REAL',
  'ALTER TABLE cp_bill_jobs ADD COLUMN owner TEXT',
  'ALTER TABLE cp_shops ADD COLUMN bill_markup REAL',
  'ALTER TABLE cp_bill_jobs ADD COLUMN markup_pct REAL',
];

const J = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const now = () => new Date().toISOString();
const r2 = (n) => Math.round((+n || 0) * 100) / 100;
const normCode = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, ' ');
const MARKUP_MAX = 100;
// shop markup over list: 0 = list price. Unit price billed = list x (1 + markup%), rounded to the cent.
export const unitAt = (list, pct) => r2((+list || 0) * (1 + (+pct || 0) / 100));
const STATUSES = ['Draft', 'Sent', 'Paid', 'Partial', 'Denied'];
const PHOTO_MAX = 8;

// ---------- repair types (the same list for every shop; editable in /admin) ----------
// First set confirmed by Rob on Dec 10, 2026. The products under each one are a starting guess for shops to correct.
export const TYPE_DEFAULTS = [
  { name: 'Quarter panel replacement', items: [
    { code: '3M 08115', qty: 2, reason: 'Bond the quarter panel flanges per the OEM procedure' },
    { code: '3M 08193', qty: 1, reason: 'Needed to dispense the 2-part adhesive' },
    { code: '3M 05917', qty: 1, reason: 'Corrosion protection at the weld flanges' },
    { code: '3M 08308', qty: 1, reason: 'Restore the factory seam sealer' },
    { code: '3M 08202', qty: 1, reason: 'Match the factory seam bead' },
    { code: '3M 08852', qty: 1, reason: 'Restore corrosion protection inside the panel' },
    { code: '3M 08851', qty: 1, reason: 'Reach inside the closed sections' },
    { code: '3M 04274', qty: 1, reason: 'Restore the anti-flutter / NVH material', off: true } ] },
  { name: 'Roof panel replacement', items: [
    { code: '3M 08115', qty: 2, reason: 'Bond the roof panel per the OEM procedure' },
    { code: '3M 08193', qty: 1, reason: 'Needed to dispense the 2-part adhesive' },
    { code: '3M 04274', qty: 1, reason: 'Restore the anti-flutter / NVH material at the roof bows' },
    { code: '3M 08308', qty: 1, reason: 'Restore the factory seam sealer' },
    { code: '3M 08202', qty: 1, reason: 'Match the factory seam bead' } ] },
  { name: 'Door skin replacement', items: [
    { code: '3M 08115', qty: 1, reason: 'Bond the door skin hem per the OEM procedure' },
    { code: '3M 08193', qty: 1, reason: 'Needed to dispense the 2-part adhesive' },
    { code: '3M 08526', qty: 1, reason: 'Restore the factory hem seam sealer' },
    { code: '3M 04274', qty: 1, reason: 'Restore the anti-flutter material at the intrusion beam' } ] },
  { name: 'Rocker / pillar sectioning', items: [
    { code: '3M 05917', qty: 1, reason: 'Corrosion protection at the weld flanges' },
    { code: '3M 08458', qty: 1, reason: 'Restore the pillar foam per the OEM procedure' },
    { code: '3M 08852', qty: 1, reason: 'Restore corrosion protection inside the rocker' },
    { code: '3M 08851', qty: 1, reason: 'Reach inside the closed sections' },
    { code: '3M 08949', qty: 1, reason: 'Restore the rocker chip protection' } ] },
  { name: 'Frame rail sectioning', items: [
    { code: '3M 05917', qty: 1, reason: 'Corrosion protection at the weld flanges' },
    { code: '3M 08852', qty: 1, reason: 'Restore corrosion protection inside the rail' },
    { code: '3M 08851', qty: 1, reason: 'Reach inside the closed sections' } ] },
  { name: 'Truck bedside replacement', items: [
    { code: '3M 08115', qty: 2, reason: 'Bond the bedside per the OEM procedure' },
    { code: '3M 08193', qty: 1, reason: 'Needed to dispense the 2-part adhesive' },
    { code: '3M 08308', qty: 1, reason: 'Restore the factory seam sealer' },
    { code: '3M 08840', qty: 1, reason: 'Restore the sound deadening', off: true } ] },
];
// admin text format: "# Repair type" starts a type; then one product per line: code | qty | reason | off
export const typesToText = (T) => T.map((t) => '# ' + t.name + '\n' + t.items.map((i) => [i.code, i.qty, i.reason || ''].concat(i.off ? ['off'] : []).join(' | ')).join('\n')).join('\n\n');
export function textToTypes(text) {
  const T = []; let cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const l = raw.trim(); if (!l) continue;
    if (l[0] === '#') { cur = { name: l.replace(/^#+\s*/, '').slice(0, 60), items: [] }; if (cur.name) T.push(cur); else cur = null; continue; }
    if (!cur) continue;
    const p = l.split('|').map((x) => x.trim()); const code = normCode(p[0]); if (!code) continue;
    cur.items.push({ code, qty: Math.max(0.01, Math.min(999, r2(parseFloat(p[1]) || 1))), reason: (p[2] || '').slice(0, 140), ...(/^off$/i.test(p[3] || '') ? { off: true } : {}) });
  }
  return T.filter((t) => t.items.length).slice(0, 40);
}
export async function billTypes(env) {
  const r = await env.DB.prepare("SELECT v FROM cp_meta WHERE k = 'bill_types'").first();
  if (r) { try { const T = JSON.parse(r.v); if (Array.isArray(T) && T.length) return T; } catch (e) {} }
  return TYPE_DEFAULTS;
}
export async function saveBillTypes(env, text) {
  if (!String(text || '').trim()) { await env.DB.prepare("DELETE FROM cp_meta WHERE k = 'bill_types'").run(); return { ok: true, n: TYPE_DEFAULTS.length, reset: true }; }
  const T = textToTypes(text);
  if (!T.length) return { error: 'No repair types found. Start each one with a line like "# Quarter panel replacement", then one product per line: 3M 08115 | 2 | reason' };
  const P = await priceMap(env), bad = [];
  for (const t of T) for (const i of t.items) if (!P.get(i.code)) bad.push(i.code);
  if (bad.length) return { error: 'No list price on file for: ' + [...new Set(bad)].slice(0, 12).join(', ') + '. Fix the code or add its list price first.' };
  await env.DB.prepare("INSERT INTO cp_meta (k, v) VALUES ('bill_types', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(JSON.stringify(T)).run();
  return { ok: true, n: T.length };
}

// ---------- list prices ----------
let BASE = null;
function base() {
  if (!BASE) { BASE = new Map(); for (const [part, name, uom, list] of BILL_3M) BASE.set('3M ' + part, { code: '3M ' + part, part, descr: name, uom, price: list }); }
  return BASE;
}
async function priceMap(env) {
  const extra = (await env.DB.prepare('SELECT code, descr, uom, list, active FROM cp_bill_prices').all()).results || [];
  if (!extra.length) return base();
  const M = new Map(base());
  for (const x of extra) { if (!x.active) M.delete(x.code); else if (x.list > 0) M.set(x.code, { code: x.code, part: x.code.replace(/^\S+\s+/, ''), descr: x.descr || (M.get(x.code) || {}).descr || x.code, uom: x.uom || (M.get(x.code) || {}).uom || 'EA', price: r2(x.list) }); }
  return M;
}
// admin paste: Code, Description, UOM, List (tabs or commas; a header row is fine)
export async function savePrices(env, text) {
  const rows = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const p = (raw.includes('\t') ? raw.split('\t') : raw.split(',')).map((x) => x.trim().replace(/^"|"$/g, ''));
    const code = normCode(p[0]), list = parseFloat(String(p[p.length - 1] || '').replace(/[^0-9.]/g, ''));
    if (!code || !/\s/.test(code) || !(list > 0) || p.length < 3) continue;
    rows.push([code.slice(0, 40), (p.length > 3 ? p[1] : p[1] || '').slice(0, 120), (p.length > 3 ? p[2] : '').slice(0, 6).toUpperCase() || 'EA', r2(list)]);
  }
  if (!rows.length) return { error: 'Nothing to load. Paste rows as: Item code, Description, UOM, List price. The code needs its brand in front, like "3M 08115".' };
  const t = now();
  for (let i = 0; i < rows.length; i += 50) await env.DB.batch(rows.slice(i, i + 50).map((r) => env.DB.prepare('INSERT INTO cp_bill_prices (code, descr, uom, list, active, updated) VALUES (?,?,?,?,1,?) ON CONFLICT(code) DO UPDATE SET descr = excluded.descr, uom = excluded.uom, list = excluded.list, active = 1, updated = excluded.updated').bind(...r, t)));
  return { ok: true, n: rows.length };
}
export async function priceInfo(env) {
  const r = await env.DB.prepare('SELECT COUNT(*) n FROM cp_bill_prices WHERE active = 1').first().catch(() => null);
  return { base: BILL_3M.length, src: BILL_SRC, extra: (r && r.n) || 0 };
}
// "Only what we sell": when the employee app's Comcept item list is loaded for a brand, a code must be on it.
async function inCatalog(env, codes) {
  if (!codes.length) return new Set();
  try {
    const brands = [...new Set(codes.map((c) => c.split(' ')[0]))], known = new Set();
    for (const b of brands) { const r = await env.DB.prepare('SELECT 1 x FROM items WHERE code LIKE ? LIMIT 1').bind(b + ' %').first(); if (r) known.add(b); }
    const ok = new Set(codes.filter((c) => !known.has(c.split(' ')[0])));
    const chk = codes.filter((c) => known.has(c.split(' ')[0]));
    for (let i = 0; i < chk.length; i += 80) { const part = chk.slice(i, i + 80); for (const r of (await env.DB.prepare('SELECT code FROM items WHERE code IN (' + part.map(() => '?').join(',') + ')').bind(...part).all()).results || []) ok.add(r.code); }
    return ok;
  } catch (e) { return new Set(codes); /* item list not there (local test): the list-price table alone decides */ }
}
async function findItems(env, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length || words.join('').length < 2) return [];
  const hits = [];
  for (const p of (await priceMap(env)).values()) {
    const hay = (p.code + ' ' + p.descr).toLowerCase();
    if (words.every((w) => hay.includes(w))) { hits.push(p); if (hits.length >= 120) break; }
  }
  const ok = await inCatalog(env, hits.map((h) => h.code));
  const part = words[0];
  return hits.filter((h) => ok.has(h.code)).sort((a, b) => (b.part.toLowerCase().startsWith(part) ? 1 : 0) - (a.part.toLowerCase().startsWith(part) ? 1 : 0) || a.code.localeCompare(b.code)).slice(0, 30);
}

// ---------- jobs ----------
const invNo = (id) => 'B-' + String(id).padStart(4, '0');
const jobOut = (j) => ({ id: j.id, number: invNo(j.id), ro: j.ro || '', vehicle: j.vehicle || '', owner: j.owner || '', vin: j.vin || '', insurer: j.insurer || '', claim: j.claim || '', adjuster: j.adjuster || '', types: JSON.parse(j.types || '[]'), lines: JSON.parse(j.lines || '[]'), tax_pct: j.tax_pct || 0, markup_pct: j.markup_pct || 0, subtotal: j.subtotal || 0, total: j.total || 0, status: j.status || 'Draft', paid: j.paid || 0, ins_note: j.ins_note || '', created: j.created, created_by: j.created_by || '', invoiced_at: j.invoiced_at || '', status_at: j.status_at || '', photos: j.photos || 0 });
async function jobsFor(env, shop, limit) {
  const since = new Date(Date.now() - 365 * 864e5).toISOString();
  return ((await env.DB.prepare("SELECT j.*, (SELECT COUNT(*) FROM cp_bill_photos p WHERE p.job_id = j.id) photos FROM cp_bill_jobs j WHERE j.shop_id = ? AND (j.status IN ('Draft','Sent','Partial') OR j.created >= ?) ORDER BY j.id DESC LIMIT ?").bind(shop, since, limit || 300).all()).results || []).map(jobOut);
}
const photosOf = async (env, jobId) => ((await env.DB.prepare('SELECT id, label, at FROM cp_bill_photos WHERE job_id = ? ORDER BY id').bind(jobId).all()).results || []);
async function state(env, u) {
  const types = await billTypes(env), P = await priceMap(env);
  // send each template product with its list price, so the browser never needs the whole price list
  const prod = {};
  for (const t of types) for (const i of t.items) { const p = P.get(i.code); if (p) prod[i.code] = { descr: p.descr, uom: p.uom, price: p.price, part: p.part }; }
  return { ok: true, types: types.map((t) => ({ name: t.name, items: t.items.filter((i) => prod[i.code]) })), prod, jobs: await jobsFor(env, u.shop_id), shop: { name: u.shop_name, head: u.bill_head || '', tax: u.bill_tax || 0, markup: u.bill_markup || 0, store: u.store || '' }, statuses: STATUSES, photoMax: PHOTO_MAX, src: BILL_SRC };
}

export async function billApi(req, env, u, url, activity) {
  if (!u.bill_enabled) return J({ error: 'Billables is not turned on for this shop. Ask Paint Masters.' }, 403);
  const p = url.pathname;
  if (p === '/api/bill') return J(await state(env, u));
  if (p === '/api/bill/find') return J({ ok: true, items: await findItems(env, url.searchParams.get('q')) });
  const pm = p.match(/^\/api\/bill\/photo\/(\d+)$/);
  if (pm && req.method === 'GET') {
    const r = await env.DB.prepare('SELECT data FROM cp_bill_photos WHERE id = ? AND shop_id = ?').bind(+pm[1], u.shop_id).first();
    const d = /^data:(image\/jpeg);base64,(.+)$/.exec((r && r.data) || ''); if (!d) return new Response('Not found', { status: 404 });
    return new Response(Uint8Array.from(atob(d[2]), (c) => c.charCodeAt(0)), { headers: { 'content-type': d[1], 'cache-control': 'private, max-age=86400' } });
  }
  if (p === '/api/bill/job' && req.method === 'GET') {
    const j = await env.DB.prepare('SELECT * FROM cp_bill_jobs WHERE id = ? AND shop_id = ?').bind(+url.searchParams.get('id'), u.shop_id).first();
    if (!j) return J({ error: 'That job is gone' }, 404);
    return J({ ok: true, job: jobOut(j), photos: await photosOf(env, j.id) });
  }
  if (req.method !== 'POST') return null;
  const b = await req.json().catch(() => ({}));
  const s = (k, n) => String(b[k] ?? '').trim().slice(0, n);

  if (p === '/api/bill/settings') {
    const tax = Math.max(0, Math.min(15, Math.round((parseFloat(b.tax) || 0) * 1000) / 1000));
    const mk = Math.max(0, Math.min(MARKUP_MAX, Math.round((parseFloat(b.markup) || 0) * 100) / 100));
    await env.DB.prepare('UPDATE cp_shops SET bill_head = ?, bill_tax = ?, bill_markup = ? WHERE id = ?').bind(String(b.head || '').split(/\r?\n/).map((l) => l.trim().slice(0, 80)).filter(Boolean).slice(0, 4).join('\n'), tax, mk, u.shop_id).run();
    await activity(env, u.shop_id, u.login, 'bill', 'Billables settings changed: tax ' + tax + '%, markup over list ' + mk + '%');
    return J({ ok: true });
  }
  if (p === '/api/bill/job') {
    const ro = s('ro', 30); if (!ro) return J({ error: 'Type the RO number' }, 400);
    let j = null;
    if (b.id) { j = await env.DB.prepare('SELECT * FROM cp_bill_jobs WHERE id = ? AND shop_id = ?').bind(+b.id, u.shop_id).first(); if (!j) return J({ error: 'That job is gone' }, 404); }
    const P = await priceMap(env), typeNames = new Set((await billTypes(env)).map((t) => t.name));
    const types = (Array.isArray(b.types) ? b.types : []).map(String).filter((t) => typeNames.has(t)).slice(0, 12);
    // a line already on a sent invoice keeps the price it was billed at
    const old = {}; if (j && j.invoiced_at) for (const l of JSON.parse(j.lines || '[]')) old[l.code] = l;
    const lines = [], seen = new Set(), unknown = [];
    for (const l of (Array.isArray(b.lines) ? b.lines : []).slice(0, 80)) {
      const code = normCode(l.code), q = r2(parseFloat(l.qty)); if (!code || seen.has(code) || !(q > 0)) continue;
      const pr = P.get(code), o = old[code];
      if (!pr && !o) { unknown.push(code); continue; }
      seen.add(code);
      lines.push({ code, part: (pr || o).part || code.replace(/^\S+\s+/, ''), descr: (pr || o).descr, uom: (pr || o).uom || 'EA', price: o ? o.price : pr.price, qty: Math.min(999, q), reason: String(l.reason || '').trim().slice(0, 140), ...(l.custom ? { custom: 1 } : {}) });
    }
    if (unknown.length) return J({ error: 'Not in the Paint Masters catalog: ' + unknown.slice(0, 6).join(', ') + '. Take it off the job, or ask your salesman to add it.' }, 400);
    // custom lines must be things Paint Masters sells
    const cust = lines.filter((l) => l.custom && !old[l.code]).map((l) => l.code);
    if (cust.length) { const ok = await inCatalog(env, cust); const bad = cust.filter((c) => !ok.has(c)); if (bad.length) return J({ error: 'Paint Masters does not sell: ' + bad.slice(0, 6).join(', ') + '. Only items in the Paint Masters catalog can go on an invoice.' }, 400); }
    const taxPct = b.tax_pct === undefined || b.tax_pct === '' ? (j ? j.tax_pct || 0 : u.bill_tax || 0) : Math.max(0, Math.min(15, parseFloat(b.tax_pct) || 0));
    const markup = b.markup_pct === undefined || b.markup_pct === '' ? (j ? j.markup_pct || 0 : u.bill_markup || 0) : Math.max(0, Math.min(MARKUP_MAX, Math.round((parseFloat(b.markup_pct) || 0) * 100) / 100));
    const subtotal = r2(lines.reduce((a, l) => a + r2(l.qty * unitAt(l.price, markup)), 0)), total = r2(subtotal + r2(subtotal * taxPct / 100));
    const finish = !!b.finish;
    if (finish && !lines.length) return J({ error: 'Tick at least one material before you make the invoice.' }, 400);
    const f = [ro, s('vehicle', 80), s('owner', 60), s('vin', 20).toUpperCase(), s('insurer', 80), s('claim', 40), s('adjuster', 120), JSON.stringify(types), JSON.stringify(lines), taxPct, markup, subtotal, total];
    const t = now(); let id;
    if (j) {
      id = j.id;
      const sent = finish && j.status === 'Draft';
      await env.DB.prepare('UPDATE cp_bill_jobs SET ro=?, vehicle=?, owner=?, vin=?, insurer=?, claim=?, adjuster=?, types=?, lines=?, tax_pct=?, markup_pct=?, subtotal=?, total=?, updated=?' + (sent ? ", status='Sent', invoiced_at=?, status_at=?" : '') + ' WHERE id = ?').bind(...f, t, ...(sent ? [t, t] : []), id).run();
      if (sent) await activity(env, u.shop_id, s('by', 40) || u.login, 'bill', 'Billables invoice ' + invNo(id) + ' made: RO ' + ro + ', $' + total.toFixed(2));
    } else {
      const ins = await env.DB.prepare("INSERT INTO cp_bill_jobs (ro, vehicle, owner, vin, insurer, claim, adjuster, types, lines, tax_pct, markup_pct, subtotal, total, shop_id, status, paid, created, created_by, updated, invoiced_at, status_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?)").bind(...f, u.shop_id, finish ? 'Sent' : 'Draft', t, s('by', 40) || u.login, t, finish ? t : null, t).run();
      id = ins.meta.last_row_id;
      await activity(env, u.shop_id, s('by', 40) || u.login, 'bill', finish ? 'Billables invoice ' + invNo(id) + ' made: RO ' + ro + ', $' + total.toFixed(2) : 'Billables job started: RO ' + ro);
    }
    const nj = await env.DB.prepare('SELECT * FROM cp_bill_jobs WHERE id = ?').bind(id).first();
    return J({ ok: true, job: jobOut(nj), photos: await photosOf(env, id), jobs: await jobsFor(env, u.shop_id) });
  }
  if (p === '/api/bill/status') {
    const j = await env.DB.prepare('SELECT * FROM cp_bill_jobs WHERE id = ? AND shop_id = ?').bind(+b.id, u.shop_id).first();
    if (!j) return J({ error: 'That job is gone' }, 404);
    if (j.status === 'Draft') return J({ error: 'Make the invoice first.' }, 400);
    const st = STATUSES.includes(b.status) && b.status !== 'Draft' ? b.status : j.status;
    let paid = r2(parseFloat(String(b.paid ?? '').replace(/[^0-9.]/g, '')));
    if (st === 'Paid' && !(paid > 0)) paid = j.total; if (st === 'Sent' || st === 'Denied') paid = 0;
    if (st === 'Partial' && !(paid > 0)) return J({ error: 'Type how much the insurer paid.' }, 400);
    await env.DB.prepare('UPDATE cp_bill_jobs SET status = ?, paid = ?, ins_note = ?, status_at = ?, updated = ? WHERE id = ?').bind(st, paid, s('note', 200), now(), now(), j.id).run();
    if (st !== j.status) await activity(env, u.shop_id, u.login, 'bill', 'Billables ' + invNo(j.id) + ' (RO ' + j.ro + ') marked ' + st + (paid ? ', $' + paid.toFixed(2) + ' paid' : ''));
    return J({ ok: true, jobs: await jobsFor(env, u.shop_id) });
  }
  if (p === '/api/bill/job/delete') {
    const j = await env.DB.prepare('SELECT id, status FROM cp_bill_jobs WHERE id = ? AND shop_id = ?').bind(+b.id, u.shop_id).first();
    if (!j) return J({ error: 'That job is gone' }, 404);
    if (j.status !== 'Draft') return J({ error: 'This one already has an invoice, so it stays on the list. Mark it Denied if it was not paid.' }, 400);
    await env.DB.batch([env.DB.prepare('DELETE FROM cp_bill_photos WHERE job_id = ?').bind(j.id), env.DB.prepare('DELETE FROM cp_bill_jobs WHERE id = ?').bind(j.id)]);
    return J({ ok: true, jobs: await jobsFor(env, u.shop_id) });
  }
  if (p === '/api/bill/photo') {
    const j = await env.DB.prepare('SELECT id FROM cp_bill_jobs WHERE id = ? AND shop_id = ?').bind(+b.id, u.shop_id).first();
    if (!j) return J({ error: 'Save the job first' }, 404);
    const photo = String(b.photo || '');
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > 900000) return J({ error: 'That photo could not be used. Try another one.' }, 400);
    const n = await env.DB.prepare('SELECT COUNT(*) n FROM cp_bill_photos WHERE job_id = ?').bind(j.id).first();
    if (n.n >= PHOTO_MAX) return J({ error: 'A job holds up to ' + PHOTO_MAX + ' photos. Remove one first.' }, 400);
    await env.DB.prepare('INSERT INTO cp_bill_photos (job_id, shop_id, label, data, at) VALUES (?,?,?,?,?)').bind(j.id, u.shop_id, s('label', 50) || 'Photo', photo, now()).run();
    return J({ ok: true, photos: await photosOf(env, j.id) });
  }
  if (p === '/api/bill/photo/delete') {
    await env.DB.prepare('DELETE FROM cp_bill_photos WHERE id = ? AND shop_id = ?').bind(+b.photo_id, u.shop_id).run();
    return J({ ok: true, photos: await photosOf(env, +b.id || 0) });
  }
  return null;
}

// ---------- invoice PDF: /bill/<id>.pdf (the shop's own login, or the Paint Masters admin) ----------
export async function billFile(env, id, shopLimit) {
  const j = await env.DB.prepare('SELECT * FROM cp_bill_jobs WHERE id = ?').bind(id).first();
  if (!j || (shopLimit && j.shop_id !== shopLimit)) return new Response('Not found', { status: 404 });
  const shop = await env.DB.prepare('SELECT name, dept, bill_head, bill_enabled FROM cp_shops WHERE id = ?').bind(j.shop_id).first();
  if (!shop || (shopLimit && !shop.bill_enabled)) return new Response('Not found', { status: 404 });
  const o = jobOut(j);
  const photos = ((await env.DB.prepare('SELECT label, data FROM cp_bill_photos WHERE job_id = ? ORDER BY id').bind(id).all()).results || []).map((p) => { const d = /^data:image\/jpeg;base64,(.+)$/.exec(p.data || ''); return d ? { label: p.label, bytes: Uint8Array.from(atob(d[1]), (c) => c.charCodeAt(0)) } : null; }).filter(Boolean);
  const pdf = billPdf({
    shop: shop.name, head: String(shop.bill_head || '').split('\n').filter(Boolean), number: o.number,
    date: new Date(o.invoiced_at || o.created).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: '2-digit', day: '2-digit', year: 'numeric' }),
    insurer: o.insurer, claim: o.claim, adjuster: o.adjuster, vehicle: o.vehicle, owner: o.owner, ro: o.ro, vin: o.vin, repair: o.types.join(', '),
    rows: o.lines.map((l) => { const u = unitAt(l.price, o.markup_pct); return { part: l.code, name: l.descr, reason: l.reason, qty: l.qty, uom: l.uom, price: u, amount: r2(l.qty * u) }; }),
    marked: o.markup_pct > 0, priceHead: o.markup_pct > 0 ? 'Price' : 'List Price',
    subtotal: o.subtotal, taxPct: o.tax_pct, tax: r2(o.total - o.subtotal), total: o.total, photos,
  });
  return new Response(pdf, { headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="Materials Invoice ' + o.number + ' RO ' + String(o.ro).replace(/[^A-Za-z0-9\-]/g, '') + '.pdf"', 'cache-control': 'no-store' } });
}

// ---------- admin ----------
export async function adminBill(env, shopId) {
  const jobs = ((await env.DB.prepare('SELECT id, ro, vehicle, insurer, total, paid, status, created, invoiced_at, markup_pct FROM cp_bill_jobs WHERE shop_id = ? ORDER BY id DESC LIMIT 60').bind(shopId).all()).results || []).map((j) => ({ ...j, number: invNo(j.id) }));
  return jobs;
}
