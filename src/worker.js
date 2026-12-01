// Paint Masters Customer Portal - shops log in, count their own stock room, and send orders.
// Separate from the employee app; it shares the employee app's D1 database (tables start with cp_)
// so the employee side can show customer orders and activity.
import { woXlsx } from './xlsx.js';
import { orderPdf } from './pdf.js';

const AM = 'https://api.agentmail.to/v0', FROM_INBOX = 'pmrequests@agentmail.to';
const STATUSES = ['Sent', 'Received', 'Packed', 'On the van', 'Delivered', 'Canceled'];
const STORE_EMAIL = { Doraville: 'orders@paintmastersga.com' };

const DDL = [
  `CREATE TABLE IF NOT EXISTS cp_meta (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS cp_shops (id TEXT PRIMARY KEY, name TEXT, dept TEXT, store TEXT, store_email TEXT, bill_to TEXT, ship_to TEXT, active INTEGER DEFAULT 1, created TEXT)`,
  `CREATE TABLE IF NOT EXISTS cp_users (id TEXT PRIMARY KEY, shop_id TEXT, login TEXT UNIQUE, name TEXT, salt TEXT, hash TEXT, can_order INTEGER DEFAULT 0, active INTEGER DEFAULT 1, last_login TEXT, created TEXT)`,
  `CREATE TABLE IF NOT EXISTS cp_items (shop_id TEXT, code TEXT, descr TEXT, uom TEXT, bin TEXT, min REAL, max REAL, sort INTEGER, onhand REAL, counted_at TEXT, counted_by TEXT, active INTEGER DEFAULT 1, PRIMARY KEY (shop_id, code))`,
  `CREATE TABLE IF NOT EXISTS cp_counts (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT, at TEXT, by_name TEXT, user_id TEXT, lines TEXT)`,
  `CREATE TABLE IF NOT EXISTS cp_orders (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT, at TEXT, by_name TEXT, user_id TEXT, po TEXT, note TEXT, lines TEXT, status TEXT, status_at TEXT, emailed TEXT)`,
  `CREATE TABLE IF NOT EXISTS cp_activity (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT, at TEXT, who TEXT, kind TEXT, text TEXT)`,
  `CREATE TABLE IF NOT EXISTS cp_fails (login TEXT, at INTEGER)`,
];
let READY = false;
async function ensure(env) {
  if (READY) return;
  await env.DB.batch(DDL.map((q) => env.DB.prepare(q)));
  READY = true;
}

// ---------- small helpers ----------
const now = () => new Date().toISOString();
const J = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });
const H = (html, status = 200, extra = {}) => new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...extra } });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'shop';
const cookie = (req, name) => { const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)')); return m ? decodeURIComponent(m[1]) : ''; };
const toB64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const fmtWhen = (iso) => { try { return new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return iso; } };
const num = (v) => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : null; };

async function secret(env) {
  const r = await env.DB.prepare("SELECT v FROM cp_meta WHERE k='sk'").first();
  if (r) return r.v;
  const v = randHex(32);
  await env.DB.prepare("INSERT OR IGNORE INTO cp_meta (k, v) VALUES ('sk', ?)").bind(v).run();
  return (await env.DB.prepare("SELECT v FROM cp_meta WHERE k='sk'").first()).v;
}
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
}
async function pwHash(pass, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, k, 256));
}
const sameStr = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

async function userFrom(req, env) {
  const c = cookie(req, 'cps'); if (!c) return null;
  const [uid, exp, sig] = c.split('.');
  if (!uid || !exp || !sig || Date.now() > +exp) return null;
  if (!sameStr(sig, await hmac(await secret(env), 'u.' + uid + '.' + exp))) return null;
  const u = await env.DB.prepare('SELECT u.id, u.shop_id, u.login, u.name, u.can_order, s.name shop_name, s.dept, s.store, s.store_email, s.bill_to, s.ship_to, s.active shop_active FROM cp_users u JOIN cp_shops s ON s.id = u.shop_id WHERE u.id = ? AND u.active = 1').bind(uid).first();
  return u && u.shop_active ? u : null;
}
async function isAdmin(req, env) {
  if (!env.ADMIN_PASS) return false;
  const c = cookie(req, 'cpa'); if (!c) return false;
  const [exp, sig] = c.split('.');
  if (!exp || !sig || Date.now() > +exp) return false;
  return sameStr(sig, await hmac(await secret(env), 'admin.' + exp + '.' + (await hmac('pw', env.ADMIN_PASS))));
}
const activity = (env, shop, who, kind, text) => env.DB.prepare('INSERT INTO cp_activity (shop_id, at, who, kind, text) VALUES (?,?,?,?,?)').bind(shop, now(), who || '', kind, text || '').run();

// ---------- data ----------
async function shopItems(env, shop) {
  return (await env.DB.prepare('SELECT code, descr, uom, bin, min, max, sort, onhand, counted_at, counted_by, active FROM cp_items WHERE shop_id = ? ORDER BY COALESCE(bin, \'\'), sort, code').bind(shop).all()).results || [];
}
const shopLabel = (s) => (s.name || '') + (s.dept ? ' - ' + s.dept : '');

async function buildFiles(env, o, shop) {
  const lines = JSON.parse(o.lines || '[]');
  const po = (o.po || '').trim() || 'PORTAL ' + o.id;
  const xlsx = woXlsx(lines.map((l) => ['', String(shop.bill_to || ''), String(shop.ship_to || shop.bill_to || ''), l.code, String(l.uom || 'EA').toUpperCase(), String(l.qty), String(l.descr || '').slice(0, 100), po.slice(0, 30)]));
  const pdf = orderPdf({
    title: 'ORDER', number: 'Order WEB-' + o.id + ' - ' + fmtWhen(o.at),
    info: [['Shop', shopLabel(shop)], ['Ordered by', o.by_name || ''], ['PO number', o.po || '(none)'], ['Bill-to / Ship-to', (shop.bill_to || 'not set') + ' / ' + (shop.ship_to || shop.bill_to || 'not set')], ['Servicing store', shop.store || ''], ['Sent to', shop.store_email || '']],
    rows: lines, note: o.note || '', footer: 'Paint Masters Customer Portal - ' + shopLabel(shop) + ' - WEB-' + o.id,
  });
  const base = slugify(shop.name + ' ' + (shop.dept || '')).replace(/-/g, '_') + '_WEB' + o.id;
  return { xlsx, pdf, xname: base + '_Comcept.xlsx', pname: base + '.pdf', lines, po };
}

async function emailOrder(env, o, shop) {
  if (!shop.store_email) return 'No store email set for this shop';
  if (!env.AGENTMAIL_KEY) return 'Email is not set up yet (AGENTMAIL_KEY)';
  const f = await buildFiles(env, o, shop);
  const subject = 'CUSTOMER PORTAL ORDER WEB-' + o.id + ' - ' + shopLabel(shop) + (o.po ? ' - PO ' + o.po : '');
  const text = 'New order from ' + shopLabel(shop) + ' through the customer portal.\n\nOrder: WEB-' + o.id + '\nOrdered by: ' + (o.by_name || '') + '\nPO: ' + (o.po || '(none)') + '\nWhen: ' + fmtWhen(o.at) + '\n' + (o.note ? 'Note: ' + o.note + '\n' : '') +
    (shop.bill_to ? '' : '\nBill-to account is not set for this shop - fill it in before importing.\n') +
    '\n' + f.lines.map((l) => l.qty + ' x ' + l.code + ' ' + (l.uom || '') + ' - ' + (l.descr || '')).join('\n') + '\n\nAttached: the order PDF and the Comcept work order file (' + f.xname + ').';
  const rowsHtml = f.lines.map((l, i) => '<tr style="background:' + (i % 2 ? '#F6F8FC' : '#fff') + '"><td style="padding:6px 10px;font-weight:700">' + esc(l.code) + '</td><td style="padding:6px 10px">' + esc(l.descr) + '</td><td style="padding:6px 10px">' + esc(l.uom) + '</td><td style="padding:6px 10px;text-align:right;font-weight:700">' + esc(l.qty) + '</td></tr>').join('');
  const html = '<div style="font-family:Arial,sans-serif;color:#111418"><div style="background:#111418;color:#fff;padding:14px 18px;font-size:18px;font-weight:700">Paint Masters - Customer Portal Order WEB-' + o.id + '</div><div style="height:5px;background:linear-gradient(90deg,#1A6FD1,#12733A)"></div>' +
    '<p style="margin:14px 0"><b>' + esc(shopLabel(shop)) + '</b><br>Ordered by ' + esc(o.by_name) + ' - ' + esc(fmtWhen(o.at)) + '<br>PO: ' + esc(o.po || '(none)') + (o.note ? '<br>Note: ' + esc(o.note) : '') + '</p>' +
    (shop.bill_to ? '' : '<p style="color:#8C1D12;font-weight:700">Bill-to account is not set for this shop - fill it in before importing.</p>') +
    '<table style="border-collapse:collapse;border:1px solid #D9E2EE"><tr style="background:#E6EEF9;color:#14509A"><th style="padding:6px 10px;text-align:left">Item code</th><th style="padding:6px 10px;text-align:left">Description</th><th style="padding:6px 10px;text-align:left">UOM</th><th style="padding:6px 10px;text-align:right">Qty</th></tr>' + rowsHtml + '</table>' +
    '<p style="color:#4A5B70;font-size:13px">Attached: the order PDF and the Comcept work order file.</p></div>';
  const r = await fetch((env.AM_BASE || AM) + '/inboxes/' + encodeURIComponent(FROM_INBOX) + '/messages/send', {
    method: 'POST', headers: { authorization: 'Bearer ' + env.AGENTMAIL_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ to: [shop.store_email], subject, text, html, attachments: [
      { filename: f.pname, content_type: 'application/pdf', content: toB64(f.pdf), content_disposition: 'attachment' },
      { filename: f.xname, content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', content: toB64(f.xlsx), content_disposition: 'attachment' },
    ] }),
  });
  if (!r.ok) return 'Email failed: ' + r.status + ' ' + (await r.text()).slice(0, 200);
  return '';
}

// ---------- customer API ----------
async function customerApi(req, env, u, url) {
  const p = url.pathname;
  if (p === '/api/me') {
    const items = await shopItems(env, u.shop_id);
    const orders = (await env.DB.prepare('SELECT id, at, by_name, po, note, lines, status, status_at FROM cp_orders WHERE shop_id = ? ORDER BY id DESC LIMIT 30').bind(u.shop_id).all()).results.map((o) => ({ ...o, lines: JSON.parse(o.lines || '[]') }));
    const counts = (await env.DB.prepare('SELECT id, at, by_name, lines FROM cp_counts WHERE shop_id = ? ORDER BY id DESC LIMIT 15').bind(u.shop_id).all()).results.map((c) => ({ ...c, n: JSON.parse(c.lines || '[]').length, lines: undefined }));
    return J({ ok: true, me: { login: u.login, name: u.name, can_order: !!u.can_order }, shop: { name: u.shop_name, dept: u.dept, store: u.store }, items: items.filter((i) => i.active !== 0), orders, counts, statuses: STATUSES });
  }
  if (p === '/api/count' && req.method === 'POST') {
    const b = await req.json().catch(() => ({}));
    const by = String(b.by || '').trim().slice(0, 60);
    if (!by) return J({ error: 'Type your name in "Counted by"' }, 400);
    const items = Object.fromEntries((await shopItems(env, u.shop_id)).map((i) => [i.code, i]));
    const lines = [];
    for (const l of b.lines || []) { const it = items[l.code]; const q = num(l.qty); if (!it || q == null || q < 0) continue; lines.push({ code: it.code, qty: q, prev: it.onhand }); }
    if (!lines.length) return J({ error: 'Nothing was counted' }, 400);
    const at = now();
    const st = lines.map((l) => env.DB.prepare('UPDATE cp_items SET onhand = ?, counted_at = ?, counted_by = ? WHERE shop_id = ? AND code = ?').bind(l.qty, at, by, u.shop_id, l.code));
    st.push(env.DB.prepare('INSERT INTO cp_counts (shop_id, at, by_name, user_id, lines) VALUES (?,?,?,?,?)').bind(u.shop_id, at, by, u.id, JSON.stringify(lines)));
    st.push(env.DB.prepare('INSERT INTO cp_activity (shop_id, at, who, kind, text) VALUES (?,?,?,?,?)').bind(u.shop_id, at, by, 'count', 'Counted ' + lines.length + ' item' + (lines.length === 1 ? '' : 's')));
    await env.DB.batch(st);
    return J({ ok: true, n: lines.length });
  }
  if (p === '/api/order' && req.method === 'POST') {
    if (!u.can_order) return J({ error: 'This login can look and count, but it cannot place orders.' }, 403);
    const b = await req.json().catch(() => ({}));
    const by = String(b.by || '').trim().slice(0, 60);
    if (!by) return J({ error: 'Type your name in "Ordered by"' }, 400);
    const items = Object.fromEntries((await shopItems(env, u.shop_id)).map((i) => [i.code, i]));
    const merged = {};
    for (const l of b.lines || []) { const it = items[l.code]; const q = num(l.qty); if (!it || !q || q <= 0) continue; merged[it.code] = (merged[it.code] || 0) + Math.round(q * 100) / 100; }
    const lines = Object.entries(merged).map(([code, qty]) => ({ code, qty, descr: items[code].descr || '', uom: items[code].uom || 'EA', bin: items[code].bin || '' }));
    if (!lines.length) return J({ error: 'The order is empty' }, 400);
    const at = now(), po = String(b.po || '').trim().slice(0, 30), note = String(b.note || '').trim().slice(0, 300);
    const r = await env.DB.prepare('INSERT INTO cp_orders (shop_id, at, by_name, user_id, po, note, lines, status, status_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(u.shop_id, at, by, u.id, po, note, JSON.stringify(lines), 'Sent', at).run();
    const id = r.meta.last_row_id;
    const o = { id, at, by_name: by, po, note, lines: JSON.stringify(lines) };
    const shop = { name: u.shop_name, dept: u.dept, store: u.store, store_email: u.store_email, bill_to: u.bill_to, ship_to: u.ship_to };
    let err = '';
    try { err = await emailOrder(env, o, shop); } catch (e) { err = 'Email failed: ' + String(e.message || e); }
    await env.DB.prepare('UPDATE cp_orders SET emailed = ? WHERE id = ?').bind(err ? 'ERROR: ' + err : 'sent ' + now(), id).run();
    await activity(env, u.shop_id, by, 'order', 'Sent order WEB-' + id + ' (' + lines.length + ' line' + (lines.length === 1 ? '' : 's') + ')' + (err ? ' - ' + err : ''));
    return J({ ok: true, id, emailed: !err, emailError: err ? 'Your order was saved. Paint Masters was not emailed automatically (' + err + '), so please call the store.' : '' });
  }
  return null;
}

async function orderFile(env, id, kind, shopLimit) {
  const o = await env.DB.prepare('SELECT * FROM cp_orders WHERE id = ?').bind(id).first();
  if (!o || (shopLimit && o.shop_id !== shopLimit)) return new Response('Not found', { status: 404 });
  const shop = await env.DB.prepare('SELECT * FROM cp_shops WHERE id = ?').bind(o.shop_id).first();
  const f = await buildFiles(env, o, shop || {});
  return kind === 'pdf'
    ? new Response(f.pdf, { headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="' + f.pname + '"' } })
    : new Response(f.xlsx, { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': 'attachment; filename="' + f.xname + '"' } });
}

// ---------- admin API ----------
function parseItems(text) {
  const rows = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => (l.includes('\t') ? l.split('\t') : l.split(',')).map((c) => c.trim().replace(/^"|"$/g, '')));
  if (!rows.length) return [];
  let map = { code: 0, descr: 1, uom: 2, bin: 3, min: 4, max: 5 };
  const h = rows[0].map((c) => c.toLowerCase());
  if (h.some((c) => /^(sku|item|code|item code|part|part number)$/.test(c))) {
    const f = (re) => h.findIndex((c) => re.test(c));
    map = { code: f(/^(sku|item|code|item code|part|part number|item #)$/), descr: f(/desc/), uom: f(/^(uom|unit|um)$/), bin: f(/^(bin|location|loc|shelf)$/), min: f(/^min/), max: f(/^max/) };
    rows.shift();
  }
  const g = (r, k) => (map[k] >= 0 && map[k] < r.length ? r[map[k]] : '');
  return rows.map((r, i) => ({ code: String(g(r, 'code')).toUpperCase().replace(/\s+/g, ' ').trim(), descr: g(r, 'descr'), uom: String(g(r, 'uom') || '').toUpperCase(), bin: g(r, 'bin'), min: num(g(r, 'min')), max: num(g(r, 'max')), sort: i + 1 })).filter((r) => r.code);
}

async function adminApi(req, env, url) {
  const p = url.pathname;
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
  if (p === '/admin/api/state') {
    const shops = (await env.DB.prepare("SELECT s.*, (SELECT COUNT(*) FROM cp_items i WHERE i.shop_id = s.id AND i.active = 1) items, (SELECT COUNT(*) FROM cp_items i WHERE i.shop_id = s.id AND i.active = 1 AND i.onhand IS NOT NULL AND i.min IS NOT NULL AND i.onhand < i.min) low, (SELECT COUNT(*) FROM cp_orders o WHERE o.shop_id = s.id AND o.status NOT IN ('Delivered','Canceled')) open FROM cp_shops s ORDER BY s.name, s.dept").all()).results;
    const act = (await env.DB.prepare('SELECT a.*, s.name shop_name, s.dept FROM cp_activity a LEFT JOIN cp_shops s ON s.id = a.shop_id ORDER BY a.id DESC LIMIT 60').all()).results;
    return J({ ok: true, shops, activity: act, statuses: STATUSES, mailReady: !!env.AGENTMAIL_KEY });
  }
  if (p === '/admin/api/shop' && req.method === 'GET') {
    const id = url.searchParams.get('id');
    const shop = await env.DB.prepare('SELECT * FROM cp_shops WHERE id = ?').bind(id).first();
    if (!shop) return J({ error: 'Shop not found' }, 404);
    const users = (await env.DB.prepare('SELECT id, login, name, can_order, active, last_login FROM cp_users WHERE shop_id = ? ORDER BY login').bind(id).all()).results;
    const items = await shopItems(env, id);
    const orders = (await env.DB.prepare('SELECT * FROM cp_orders WHERE shop_id = ? ORDER BY id DESC LIMIT 50').bind(id).all()).results.map((o) => ({ ...o, lines: JSON.parse(o.lines || '[]') }));
    const act = (await env.DB.prepare('SELECT * FROM cp_activity WHERE shop_id = ? ORDER BY id DESC LIMIT 60').bind(id).all()).results;
    return J({ ok: true, shop, users, items, orders, activity: act });
  }
  if (p === '/admin/api/shop' && req.method === 'POST') {
    const name = String(body.name || '').trim(); if (!name) return J({ error: 'Shop name is required' }, 400);
    const dept = String(body.dept || '').trim(), store = String(body.store || '').trim();
    const email = String(body.store_email || STORE_EMAIL[store] || '').trim();
    const f = [name, dept, store, email, String(body.bill_to || '').trim(), String(body.ship_to || '').trim(), body.active === false ? 0 : 1];
    if (body.id) { await env.DB.prepare('UPDATE cp_shops SET name=?, dept=?, store=?, store_email=?, bill_to=?, ship_to=?, active=? WHERE id=?').bind(...f, body.id).run(); return J({ ok: true, id: body.id }); }
    let id = slugify(name + ' ' + dept); if (await env.DB.prepare('SELECT 1 FROM cp_shops WHERE id = ?').bind(id).first()) id += '-' + randHex(2);
    await env.DB.prepare('INSERT INTO cp_shops (name, dept, store, store_email, bill_to, ship_to, active, id, created) VALUES (?,?,?,?,?,?,?,?,?)').bind(...f, id, now()).run();
    await activity(env, id, 'Paint Masters', 'setup', 'Shop added to the portal');
    return J({ ok: true, id });
  }
  if (p === '/admin/api/user' && req.method === 'POST') {
    const login = String(body.login || '').trim().toLowerCase();
    if (body.id) {
      const sets = [], args = [];
      if (body.name != null) { sets.push('name = ?'); args.push(String(body.name)); }
      if (body.can_order != null) { sets.push('can_order = ?'); args.push(body.can_order ? 1 : 0); }
      if (body.active != null) { sets.push('active = ?'); args.push(body.active ? 1 : 0); }
      if (body.password) { if (String(body.password).length < 6) return J({ error: 'Password needs 6 or more characters' }, 400); const salt = randHex(12); sets.push('salt = ?', 'hash = ?'); args.push(salt, await pwHash(String(body.password), salt)); }
      if (!sets.length) return J({ ok: true });
      await env.DB.prepare('UPDATE cp_users SET ' + sets.join(', ') + ' WHERE id = ?').bind(...args, body.id).run();
      return J({ ok: true });
    }
    if (!/^[a-z0-9._-]{3,40}$/.test(login)) return J({ error: 'Login: 3-40 letters, numbers, dots or dashes' }, 400);
    if (String(body.password || '').length < 6) return J({ error: 'Password needs 6 or more characters' }, 400);
    if (await env.DB.prepare('SELECT 1 FROM cp_users WHERE login = ?').bind(login).first()) return J({ error: 'That login is taken' }, 400);
    const salt = randHex(12), id = randHex(8);
    await env.DB.prepare('INSERT INTO cp_users (id, shop_id, login, name, salt, hash, can_order, active, created) VALUES (?,?,?,?,?,?,?,1,?)').bind(id, body.shop_id, login, String(body.name || '').trim(), salt, await pwHash(String(body.password), salt), body.can_order ? 1 : 0, now()).run();
    await activity(env, body.shop_id, 'Paint Masters', 'setup', 'Login "' + login + '" added' + (body.can_order ? ' (can order)' : ''));
    return J({ ok: true, id });
  }
  if (p === '/admin/api/items' && req.method === 'POST') {
    const rows = parseItems(body.text);
    if (!rows.length) return J({ error: 'No items found in what was pasted' }, 400);
    const st = [];
    if (body.mode === 'replace') st.push(env.DB.prepare('UPDATE cp_items SET active = 0 WHERE shop_id = ?').bind(body.shop_id));
    for (const r of rows) st.push(env.DB.prepare('INSERT INTO cp_items (shop_id, code, descr, uom, bin, min, max, sort, active) VALUES (?,?,?,?,?,?,?,?,1) ON CONFLICT(shop_id, code) DO UPDATE SET descr = excluded.descr, uom = excluded.uom, bin = excluded.bin, min = excluded.min, max = excluded.max, sort = excluded.sort, active = 1').bind(body.shop_id, r.code, r.descr, r.uom || 'EA', r.bin, r.min, r.max, r.sort));
    for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
    await activity(env, body.shop_id, 'Paint Masters', 'setup', 'Stock room list loaded (' + rows.length + ' items)');
    return J({ ok: true, n: rows.length });
  }
  if (p === '/admin/api/item' && req.method === 'POST') {
    const f = body.fields || {}, sets = [], args = [];
    for (const k of ['descr', 'uom', 'bin']) if (f[k] != null) { sets.push(k + ' = ?'); args.push(String(f[k])); }
    for (const k of ['min', 'max']) if (f[k] !== undefined) { sets.push(k + ' = ?'); args.push(num(f[k])); }
    if (f.active != null) { sets.push('active = ?'); args.push(f.active ? 1 : 0); }
    if (sets.length) await env.DB.prepare('UPDATE cp_items SET ' + sets.join(', ') + ' WHERE shop_id = ? AND code = ?').bind(...args, body.shop_id, body.code).run();
    return J({ ok: true });
  }
  if (p === '/admin/api/order-status' && req.method === 'POST') {
    if (!STATUSES.includes(body.status)) return J({ error: 'Unknown status' }, 400);
    const o = await env.DB.prepare('SELECT shop_id FROM cp_orders WHERE id = ?').bind(body.id).first(); if (!o) return J({ error: 'Order not found' }, 404);
    await env.DB.prepare('UPDATE cp_orders SET status = ?, status_at = ? WHERE id = ?').bind(body.status, now(), body.id).run();
    await activity(env, o.shop_id, 'Paint Masters', 'status', 'Order WEB-' + body.id + ': ' + body.status);
    return J({ ok: true });
  }
  if (p === '/admin/api/order-resend' && req.method === 'POST') {
    const o = await env.DB.prepare('SELECT * FROM cp_orders WHERE id = ?').bind(body.id).first(); if (!o) return J({ error: 'Order not found' }, 404);
    const shop = await env.DB.prepare('SELECT * FROM cp_shops WHERE id = ?').bind(o.shop_id).first();
    const err = await emailOrder(env, o, shop);
    await env.DB.prepare('UPDATE cp_orders SET emailed = ? WHERE id = ?').bind(err ? 'ERROR: ' + err : 'sent ' + now(), o.id).run();
    return J(err ? { error: err } : { ok: true });
  }
  return null;
}

// ---------- pages ----------
const HEAD = (title) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><meta name="robots" content="noindex"><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Lato:ital,wght@0,400;0,700;0,900;1,700&display=swap" rel="stylesheet"><style>' + CSS + '</style></head><body>';
const CSS = `
:root{--ink:#111418;--blue:#1A6FD1;--lt:#7DB8FF;--bg:#F3F6FA;--line:#D9E2EE;--mut:#4A5B70;--green:#12733A;--red:#B3261E;--amber:#B7791F}
*{box-sizing:border-box}body{margin:0;font-family:Lato,system-ui,Segoe UI,Arial,sans-serif;background:var(--bg);color:var(--ink);font-size:16px}
header{background:var(--ink);color:#fff;padding:12px 24px;display:flex;align-items:center;gap:16px;flex-wrap:wrap}header img{height:40px}header .sep{width:1px;height:30px;background:#333B45}header h1{margin:0;font-size:22px;font-weight:900}header .sub{color:#9FB2C8;font-size:14px}header .sp{flex:1}header a{color:var(--lt);font-weight:700;text-decoration:none}
.bar{height:9px;background:var(--ink) url(/brand/pm-swoosh-top.png) center/100% 100% no-repeat}
nav.tabs{display:flex;gap:6px;max-width:1200px;margin:18px auto 0;padding:0 20px;flex-wrap:wrap}nav.tabs button{font:900 17px Lato,system-ui,sans-serif;padding:12px 22px;border-radius:12px;border:2px solid var(--ink);background:#fff;color:var(--ink);cursor:pointer}nav.tabs button.on{background:var(--ink);color:#fff}
main{max-width:1200px;margin:0 auto;padding:16px 20px 40px}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px 20px;margin-bottom:16px}
.lbl{font-size:12px;font-weight:900;letter-spacing:1.4px;color:var(--mut);text-transform:uppercase}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:16px}.kpi{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px 18px}.kpi b{display:block;font-size:34px;line-height:1.1}.kpi.low b{color:var(--red)}
table{width:100%;border-collapse:collapse}th{text-align:left;font-size:12px;letter-spacing:1px;text-transform:uppercase;color:#14509A;background:#E6EEF9;padding:9px 10px}td{padding:9px 10px;border-top:1px solid #E6ECF4;vertical-align:middle}tr.bin td{background:#F8FAFD;font-weight:900;color:var(--mut);font-size:13px;letter-spacing:1px}
.r{text-align:right}.code{font-weight:900;white-space:nowrap}.mut{color:var(--mut);font-size:14px}
.chip{display:inline-block;font-size:12px;font-weight:900;padding:3px 10px;border-radius:99px;background:#E6EEF9;color:#14509A;white-space:nowrap}.chip.low{background:#FDECEA;color:#8C1D12}.chip.ok{background:#E3F4E8;color:#0F5A27}.chip.unk{background:#EEF1F5;color:var(--mut)}
input,select,textarea{font:inherit;padding:9px 11px;border:2px solid var(--line);border-radius:10px;background:#fff}input:focus,select:focus,textarea:focus{outline:none;border-color:var(--blue)}
input.q{width:96px;text-align:right;font-weight:900;font-size:20px}
.btn{font:900 17px Lato,system-ui,sans-serif;padding:12px 22px;border-radius:10px;border:0;background:var(--blue);color:#fff;cursor:pointer}.btn.dark{background:var(--ink)}.btn.line{background:#fff;color:var(--ink);border:2px solid var(--ink)}.btn.sm{font-size:14px;padding:7px 12px}.btn:disabled{opacity:.45;cursor:not-allowed}
.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.row .sp{flex:1}
.msg{padding:12px 16px;border-radius:10px;font-weight:700;margin:12px 0}.msg.ok{background:#E3F4E8;color:#0F5A27}.msg.err{background:#FDECEA;color:#8C1D12}.msg.warn{background:#FFF3D6;color:#7A4B00}
.pick{max-height:320px;overflow:auto;border:1px solid var(--line);border-radius:10px}.pick div{display:flex;gap:10px;align-items:center;padding:8px 12px;border-top:1px solid #E6ECF4;cursor:pointer}.pick div:first-child{border-top:0}.pick div:hover{background:#E6EEF9}.pick span{flex:1}
.login{max-width:420px;margin:60px auto;background:#fff;border:1px solid var(--line);border-radius:16px;padding:26px 28px}.login input{width:100%;margin:6px 0 14px}
.status{font-weight:900}.status.Sent{color:var(--blue)}.status.Delivered{color:var(--green)}.status.Canceled{color:var(--red)}
.grid2{display:grid;grid-template-columns:300px minmax(0,1fr);gap:16px}@media(max-width:900px){.grid2{grid-template-columns:1fr}}
.shopbtn{display:block;width:100%;text-align:left;background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-bottom:8px;cursor:pointer;font:inherit}.shopbtn.on{border:2px solid var(--blue);background:#E6EEF9}.shopbtn b{display:block}
.feed div{padding:8px 0;border-top:1px solid #E6ECF4;font-size:14px}.feed div:first-child{border-top:0}
`;
const HEADER = (sub, right) => '<header><img src="/brand/pm-white.png" alt="Paint Masters"><span class="sep"></span><div><h1>Customer Portal</h1><div class="sub">' + sub + '</div></div><span class="sp"></span>' + (right || '') + '</header><div class="bar"></div>';

function loginPage(err) {
  return HEAD('Paint Masters Customer Portal') + HEADER('Stock room and orders') +
    '<form class="login" method="post" action="/login"><h2 style="margin:0 0 4px;font-weight:900">Sign in</h2><p class="mut" style="margin:0 0 16px">Use the login Paint Masters set up for your department.</p>' +
    (err ? '<div class="msg err">' + esc(err) + '</div>' : '') +
    '<label class="lbl" for="l">Login</label><input id="l" name="login" autocomplete="username" autocapitalize="off" required><label class="lbl" for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required><button class="btn" style="width:100%">Sign in</button>' +
    '<p class="mut" style="margin:16px 0 0">Trouble signing in? Call your Paint Masters store.</p></form></body></html>';
}

function appPage(u) {
  return HEAD('Customer Portal - ' + u.shop_name) + HEADER(esc(u.shop_name) + (u.dept ? ' &middot; ' + esc(u.dept) : '') + ' &middot; Serviced by Paint Masters ' + esc(u.store || ''), '<span class="sub">' + esc(u.login) + '</span><a href="/logout">Sign out</a>') +
    '<nav class="tabs"><button data-t="stock">Stock room</button><button data-t="count">Count</button><button data-t="order">Order</button><button data-t="hist">History</button></nav><main id="m">Loading...</main><script>' + APP_JS + '</script></body></html>';
}

const APP_JS = String.raw`
var D=null,TAB='stock',CART={},CNT={},MSG='';
function e(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function ls(k,v){try{if(v===undefined)return localStorage.getItem(k)||'';localStorage.setItem(k,v);}catch(x){return '';}}
function when(iso){if(!iso)return '';var d=new Date(iso);return d.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' '+d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});}
function q(n){return n==null?'':(Math.round(n*100)/100);}
function stat(i){if(i.onhand==null)return '<span class="chip unk">Not counted</span>';if(i.min!=null&&i.onhand<i.min)return '<span class="chip low">Below min</span>';return '<span class="chip ok">OK</span>';}
function need(i){if(i.onhand==null||i.min==null||i.onhand>=i.min)return 0;var top=i.max!=null?i.max:i.min;return Math.max(0,Math.ceil(top-i.onhand));}
function load(){return fetch('/api/me',{cache:'no-store'}).then(function(r){if(r.status===401){location.href='/';return null;}return r.json();}).then(function(j){if(j){D=j;draw();}});}
function post(url,body){return fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}).then(function(r){return r.json();});}
function byBin(list,fn){var h='',last=null;list.forEach(function(i){var b=i.bin||'No bin';if(b!==last){h+='<tr class="bin"><td colspan="9">'+e(b)+'</td></tr>';last=b;}h+=fn(i);});return h;}
function draw(){document.querySelectorAll('nav.tabs button').forEach(function(b){b.className=b.getAttribute('data-t')===TAB?'on':'';});var m=document.getElementById('m');m.innerHTML=({stock:vStock,count:vCount,order:vOrder,hist:vHist})[TAB]();if(TAB==='order')drawPick();}
function vStock(){var it=D.items,low=it.filter(function(i){return need(i)>0;}).length,unc=it.filter(function(i){return i.onhand==null;}).length,last=it.reduce(function(a,i){return i.counted_at&&i.counted_at>a?i.counted_at:a;},'');
  var h='<div class="kpis"><div class="kpi"><span class="lbl">Items</span><b>'+it.length+'</b></div><div class="kpi low"><span class="lbl">Below min</span><b>'+low+'</b></div><div class="kpi"><span class="lbl">Not counted yet</span><b>'+unc+'</b></div><div class="kpi"><span class="lbl">Last count</span><b style="font-size:20px;padding-top:8px">'+(last?when(last):'Never')+'</b></div></div>';
  if(!it.length)return h+'<div class="card">Your stock room list is being set up by Paint Masters.</div>';
  if(low)h+='<div class="msg warn">'+low+' item'+(low>1?'s are':' is')+' below min. <button class="btn sm" onclick="fillLow();TAB=\'order\';draw()">Start an order</button></div>';
  h+='<div class="card" style="padding:0;overflow:auto"><table><tr><th>Item</th><th>Description</th><th class="r">Min</th><th class="r">Max</th><th class="r">On hand</th><th>Status</th><th>Counted</th></tr>'+byBin(it,function(i){return '<tr><td class="code">'+e(i.code)+'</td><td>'+e(i.descr)+' <span class="mut">'+e(i.uom||'')+'</span></td><td class="r">'+q(i.min)+'</td><td class="r">'+q(i.max)+'</td><td class="r"><b>'+q(i.onhand)+'</b></td><td>'+stat(i)+'</td><td class="mut">'+(i.counted_at?when(i.counted_at)+(i.counted_by?' &middot; '+e(i.counted_by):''):'')+'</td></tr>';})+'</table></div>';
  return h;}
function vCount(){var n=Object.keys(CNT).filter(function(k){return CNT[k]!=='';}).length;
  var h='<div class="card"><div class="row"><div><span class="lbl">Counted by</span><br><input id="cby" value="'+e(ls('cpname'))+'" placeholder="Your name" oninput="ls(\'cpname\',this.value)"></div><span class="sp"></span><div class="mut">Count what is on the shelf. Leave a box empty to skip it.</div><button class="btn" id="csave" onclick="saveCount()">Save count ('+n+')</button></div>'+(MSG?MSG:'')+'</div>';
  h+='<div class="card" style="padding:0;overflow:auto"><table><tr><th>Item</th><th>Description</th><th class="r">Last count</th><th class="r">Count now</th></tr>'+byBin(D.items,function(i){return '<tr><td class="code">'+e(i.code)+'</td><td>'+e(i.descr)+' <span class="mut">'+e(i.uom||'')+'</span></td><td class="r mut">'+q(i.onhand)+'</td><td class="r"><input class="q" inputmode="decimal" data-c="'+e(i.code)+'" value="'+e(CNT[i.code]==null?'':CNT[i.code])+'" oninput="CNT[this.getAttribute(\'data-c\')]=this.value.trim();document.getElementById(\'csave\').textContent=\'Save count (\'+Object.keys(CNT).filter(function(k){return CNT[k]!==\'\';}).length+\')\'"></td></tr>';})+'</table></div>';
  MSG='';return h;}
function saveCount(){var by=document.getElementById('cby').value.trim();var lines=Object.keys(CNT).filter(function(k){return CNT[k]!=='';}).map(function(k){return {code:k,qty:CNT[k]};});
  post('/api/count',{by:by,lines:lines}).then(function(j){if(j.error){MSG='<div class="msg err">'+e(j.error)+'</div>';draw();return;}CNT={};return load().then(function(){var low=D.items.filter(function(i){return need(i)>0;}).length;MSG='<div class="msg ok">Saved '+j.n+' item'+(j.n>1?'s':'')+'.'+(low?' '+low+' below min. <button class="btn sm" onclick="fillLow();TAB=\'order\';draw()">Start an order</button>':'')+'</div>';draw();});});}
function fillLow(){D.items.forEach(function(i){var n=need(i);if(n>0)CART[i.code]=Math.max(CART[i.code]||0,n);});}
function vOrder(){var codes=Object.keys(CART),idx={};D.items.forEach(function(i){idx[i.code]=i;});
  var h='';if(!D.me.can_order)h+='<div class="msg warn">This login can count and look, but it cannot send orders. Ask the parts department to send it.</div>';
  h+='<div class="grid2"><div class="card"><span class="lbl">Add items</span><input id="pf" placeholder="Search your list" style="width:100%;margin:8px 0" oninput="drawPick()"><button class="btn line sm" style="width:100%;margin-bottom:8px" onclick="fillLow();draw()">Add everything below min (fill to max)</button><div class="pick" id="pk"></div></div>';
  h+='<div class="card"><span class="lbl">Your order</span>';
  if(!codes.length)h+='<p class="mut">Nothing on the order yet. Tap items on the left to add them.</p>';
  else h+='<table style="margin-top:8px"><tr><th>Item</th><th>Description</th><th class="r">On hand</th><th class="r">Qty</th><th></th></tr>'+codes.map(function(c){var i=idx[c]||{};return '<tr><td class="code">'+e(c)+'</td><td>'+e(i.descr)+' <span class="mut">'+e(i.uom||'')+'</span></td><td class="r mut">'+q(i.onhand)+'</td><td class="r"><input class="q" inputmode="decimal" value="'+e(CART[c])+'" oninput="CART[\''+e(c)+'\']=this.value"></td><td><button class="btn line sm" onclick="delete CART[\''+e(c)+'\'];draw()">Remove</button></td></tr>';}).join('')+'</table>';
  h+='<div class="row" style="margin-top:14px"><div><span class="lbl">Ordered by</span><br><input id="oby" value="'+e(ls('cpname'))+'" placeholder="Your name" oninput="ls(\'cpname\',this.value)"></div><div><span class="lbl">PO number (optional)</span><br><input id="opo" maxlength="30"></div></div><div style="margin-top:10px"><span class="lbl">Note (optional)</span><br><input id="ont" maxlength="300" style="width:100%"></div>';
  h+='<div class="row" style="margin-top:14px"><span class="sp"></span><button class="btn" id="osend" onclick="sendOrder()" '+(!D.me.can_order||!codes.length?'disabled':'')+'>Send order to Paint Masters</button></div>'+(MSG||'')+'</div></div>';MSG='';return h;}
function drawPick(){var el=document.getElementById('pk');if(!el)return;var f=(document.getElementById('pf').value||'').toLowerCase();
  el.innerHTML=D.items.filter(function(i){return !f||(i.code+' '+i.descr+' '+(i.bin||'')).toLowerCase().indexOf(f)>=0;}).map(function(i){return '<div onclick="CART[\''+e(i.code)+'\']=(+CART[\''+e(i.code)+'\']||0)+1;draw()"><span><b>'+e(i.code)+'</b><br><span class="mut">'+e(i.descr)+'</span></span>'+(need(i)>0?'<span class="chip low">Low</span>':'')+'<b>+</b></div>';}).join('')||'<div class="mut">No match</div>';}
function sendOrder(){var b=document.getElementById('osend');b.disabled=true;b.textContent='Sending...';
  var lines=Object.keys(CART).map(function(c){return {code:c,qty:CART[c]};});
  post('/api/order',{by:document.getElementById('oby').value.trim(),po:document.getElementById('opo').value.trim(),note:document.getElementById('ont').value.trim(),lines:lines}).then(function(j){
    if(j.error){MSG='<div class="msg err">'+e(j.error)+'</div>';draw();return;}
    CART={};return load().then(function(){TAB='hist';MSG='<div class="msg '+(j.emailed?'ok':'warn')+'">Order WEB-'+j.id+' was sent'+(j.emailed?' to Paint Masters.':'.')+' '+(j.emailError?e(j.emailError):'')+' <a href="/order/'+j.id+'.pdf" target="_blank">Open the PDF</a></div>';draw();});});}
function vHist(){var h=(MSG||'');MSG='';
  h+='<div class="card" style="padding:0;overflow:auto"><div style="padding:16px 20px 6px"><span class="lbl">Orders</span></div><table><tr><th>Order</th><th>Sent</th><th>By</th><th>PO</th><th class="r">Lines</th><th>Status</th><th></th></tr>'+(D.orders.length?D.orders.map(function(o){return '<tr><td class="code">WEB-'+o.id+'</td><td>'+when(o.at)+'</td><td>'+e(o.by_name)+'</td><td>'+e(o.po||'')+'</td><td class="r">'+o.lines.length+'</td><td><span class="status '+e(o.status).replace(/\s/g,'')+'">'+e(o.status)+'</span> <span class="mut">'+(o.status_at&&o.status!=='Sent'?when(o.status_at):'')+'</span></td><td><a href="/order/'+o.id+'.pdf" target="_blank">PDF</a></td></tr>';}).join(''):'<tr><td colspan="7" class="mut">No orders yet.</td></tr>')+'</table></div>';
  h+='<div class="card"><span class="lbl">Counts</span>'+(D.counts.length?'<table style="margin-top:8px"><tr><th>When</th><th>By</th><th class="r">Items counted</th></tr>'+D.counts.map(function(c){return '<tr><td>'+when(c.at)+'</td><td>'+e(c.by_name)+'</td><td class="r">'+c.n+'</td></tr>';}).join('')+'</table>':'<p class="mut">No counts yet.</p>')+'</div>';return h;}
document.querySelectorAll('nav.tabs button').forEach(function(b){b.onclick=function(){TAB=b.getAttribute('data-t');MSG='';draw();};});
load();
`;

function adminPage(authed, err) {
  if (!authed) return HEAD('Portal admin') + HEADER('Paint Masters admin') + '<form class="login" method="post" action="/admin/login"><h2 style="margin:0 0 12px;font-weight:900">Admin sign in</h2>' + (err ? '<div class="msg err">' + esc(err) + '</div>' : '') + '<label class="lbl" for="p">Admin password</label><input id="p" name="password" type="password" required><button class="btn" style="width:100%">Sign in</button></form></body></html>';
  return HEAD('Portal admin') + HEADER('Paint Masters admin &middot; shops, logins, stock lists, orders', '<a href="/admin/logout">Sign out</a>') + '<main id="m" style="max-width:1400px">Loading...</main><script>' + ADMIN_JS + '</script></body></html>';
}

const ADMIN_JS = String.raw`
var S=null,CUR=null,SD=null,MSG='';
function e(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function when(iso){if(!iso)return '';var d=new Date(iso);return d.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' '+d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});}
function post(u,b){return fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json();});}
function get(u){return fetch(u,{cache:'no-store'}).then(function(r){if(r.status===401){location.reload();}return r.json();});}
function v(id){var x=document.getElementById(id);return x?x.value.trim():'';}
function say(j,ok){MSG=j.error?'<div class="msg err">'+e(j.error)+'</div>':'<div class="msg ok">'+e(ok)+'</div>';}
function load(){return get('/admin/api/state').then(function(j){S=j;if(CUR)return get('/admin/api/shop?id='+encodeURIComponent(CUR)).then(function(k){SD=k.ok?k:null;draw();});SD=null;draw();});}
function draw(){var m=document.getElementById('m');var h='';
  if(!S.mailReady)h+='<div class="msg warn">Order emails are off until the AGENTMAIL_KEY secret is added in Cloudflare. Orders are still saved here.</div>';
  h+='<div class="grid2"><div><div class="card"><span class="lbl">Shops</span><div style="margin-top:10px">'+S.shops.map(function(s){return '<button class="shopbtn'+(s.id===CUR?' on':'')+'" onclick="CUR=\''+e(s.id)+'\';load()"><b>'+e(s.name)+(s.dept?' &middot; '+e(s.dept):'')+'</b><span class="mut">'+e(s.store||'')+' &middot; '+s.items+' items'+(s.low?' &middot; '+s.low+' low':'')+(s.open?' &middot; '+s.open+' open order'+(s.open>1?'s':''):'')+(s.active?'':' &middot; OFF')+'</span></button>';}).join('')+'<button class="shopbtn'+(CUR==='new'?' on':'')+'" onclick="CUR=\'new\';SD=null;draw()"><b>+ Add a shop</b></button></div></div>';
  h+='<div class="card feed"><span class="lbl">Activity, all shops</span>'+S.activity.slice(0,25).map(function(a){return '<div><b>'+e(a.shop_name||'')+(a.dept?' &middot; '+e(a.dept):'')+'</b><br>'+e(a.text)+'<br><span class="mut">'+when(a.at)+(a.who?' &middot; '+e(a.who):'')+'</span></div>';}).join('')+'</div></div><div>'+MSG;MSG='';
  if(CUR==='new')h+=shopForm({});else if(SD)h+=shopView();else h+='<div class="card mut">Pick a shop on the left, or add one.</div>';
  m.innerHTML=h+'</div></div>';}
function shopForm(s){var st=['Doraville','Conyers','Decatur','Albany'];return '<div class="card"><span class="lbl">'+(s.id?'Shop settings':'Add a shop')+'</span><div class="row" style="margin-top:10px"><div><span class="lbl">Shop name</span><br><input id="sn" value="'+e(s.name)+'" placeholder="Jim Ellis"></div><div><span class="lbl">Department</span><br><input id="sd" value="'+e(s.dept)+'" placeholder="Parts"></div><div><span class="lbl">Servicing store</span><br><select id="ss">'+st.map(function(x){return '<option'+(x===(s.store||'Doraville')?' selected':'')+'>'+x+'</option>';}).join('')+'</select></div></div><div class="row" style="margin-top:10px"><div><span class="lbl">Orders go to (store email)</span><br><input id="se" size="30" value="'+e(s.store_email)+'" placeholder="orders@paintmastersga.com"></div><div><span class="lbl">Comcept bill-to #</span><br><input id="sb" value="'+e(s.bill_to)+'"></div><div><span class="lbl">Comcept ship-to #</span><br><input id="sh" value="'+e(s.ship_to)+'" placeholder="same as bill-to"></div>'+(s.id?'<label><input type="checkbox" id="sa" '+(s.active?'checked':'')+'> Active</label>':'')+'<span class="sp"></span><button class="btn" onclick="saveShop(\''+e(s.id||'')+'\')">Save</button></div></div>';}
function saveShop(id){post('/admin/api/shop',{id:id||undefined,name:v('sn'),dept:v('sd'),store:v('ss'),store_email:v('se'),bill_to:v('sb'),ship_to:v('sh'),active:id?document.getElementById('sa').checked:true}).then(function(j){say(j,'Saved');if(j.id)CUR=j.id;load();});}
function shopView(){var s=SD.shop,h=shopForm(s);
  h+='<div class="card"><span class="lbl">Logins</span><table style="margin-top:8px"><tr><th>Login</th><th>Name</th><th>Can order</th><th>Active</th><th>Last sign-in</th><th>New password</th></tr>'+SD.users.map(function(u){return '<tr><td class="code">'+e(u.login)+'</td><td>'+e(u.name)+'</td><td><input type="checkbox" '+(u.can_order?'checked':'')+' onchange="post(\'/admin/api/user\',{id:\''+u.id+'\',can_order:this.checked}).then(load)"></td><td><input type="checkbox" '+(u.active?'checked':'')+' onchange="post(\'/admin/api/user\',{id:\''+u.id+'\',active:this.checked}).then(load)"></td><td class="mut">'+when(u.last_login)+'</td><td><input id="pw-'+u.id+'" type="text" size="12" placeholder="new password"> <button class="btn sm dark" onclick="post(\'/admin/api/user\',{id:\''+u.id+'\',password:v(\'pw-'+u.id+'\')}).then(function(j){say(j,\'Password changed\');load();})">Set</button></td></tr>';}).join('')+'</table>';
  h+='<div class="row" style="margin-top:12px"><input id="nl" placeholder="login, e.g. jimellis-parts"><input id="nn" placeholder="Department / name"><input id="np" placeholder="password (6+)"><label><input type="checkbox" id="no"> Can order</label><button class="btn sm" onclick="post(\'/admin/api/user\',{shop_id:\''+e(s.id)+'\',login:v(\'nl\'),name:v(\'nn\'),password:v(\'np\'),can_order:document.getElementById(\'no\').checked}).then(function(j){say(j,\'Login added\');load();})">Add login</button></div></div>';
  h+='<div class="card"><span class="lbl">Stock room list ('+SD.items.filter(function(i){return i.active;}).length+' items)</span><p class="mut">Paste from Excel: Item code, Description, UOM, Bin, Min, Max (a header row is fine).</p><textarea id="it" rows="5" style="width:100%" placeholder="3M 06345&#9;Hookit disc 6in&#9;BX&#9;A1&#9;2&#9;4"></textarea><div class="row" style="margin-top:8px"><button class="btn sm" onclick="post(\'/admin/api/items\',{shop_id:\''+e(s.id)+'\',mode:\'merge\',text:document.getElementById(\'it\').value}).then(function(j){say(j,\'Loaded \'+j.n+\' items\');load();})">Add / update these</button><button class="btn sm line" onclick="if(confirmReplace())post(\'/admin/api/items\',{shop_id:\''+e(s.id)+'\',mode:\'replace\',text:document.getElementById(\'it\').value}).then(function(j){say(j,\'List replaced (\'+j.n+\' items)\');load();})">Replace the whole list</button></div>';
  h+='<table style="margin-top:12px"><tr><th>Item</th><th>Description</th><th>UOM</th><th>Bin</th><th class="r">Min</th><th class="r">Max</th><th class="r">On hand</th><th>On list</th></tr>'+SD.items.map(function(i){var f=function(k,w){return '<input size="'+w+'" value="'+e(i[k]==null?'':i[k])+'" onchange="setItem(\''+e(i.code)+'\',\''+k+'\',this.value)">';};return '<tr'+(i.active?'':' style="opacity:.45"')+'><td class="code">'+e(i.code)+'</td><td>'+e(i.descr)+'</td><td>'+f('uom',4)+'</td><td>'+f('bin',5)+'</td><td class="r">'+f('min',3)+'</td><td class="r">'+f('max',3)+'</td><td class="r"><b>'+(i.onhand==null?'':i.onhand)+'</b></td><td><input type="checkbox" '+(i.active?'checked':'')+' onchange="setItem(\''+e(i.code)+'\',\'active\',this.checked)"></td></tr>';}).join('')+'</table></div>';
  h+='<div class="card"><span class="lbl">Orders</span><table style="margin-top:8px"><tr><th>Order</th><th>Sent</th><th>By</th><th>PO</th><th class="r">Lines</th><th>Status</th><th>Email</th><th>Files</th></tr>'+SD.orders.map(function(o){return '<tr><td class="code">WEB-'+o.id+'</td><td>'+when(o.at)+'</td><td>'+e(o.by_name)+'</td><td>'+e(o.po)+'</td><td class="r">'+o.lines.length+'</td><td><select onchange="post(\'/admin/api/order-status\',{id:'+o.id+',status:this.value}).then(load)">'+S.statuses.map(function(x){return '<option'+(x===o.status?' selected':'')+'>'+x+'</option>';}).join('')+'</select></td><td class="mut">'+(String(o.emailed||'').indexOf('ERROR')===0?'<span style="color:#8C1D12">'+e(o.emailed)+'</span>':'Sent')+' <button class="btn sm line" onclick="post(\'/admin/api/order-resend\',{id:'+o.id+'}).then(function(j){say(j,\'Email sent again\');load();})">Resend</button></td><td><a href="/order/'+o.id+'.pdf" target="_blank">PDF</a> &middot; <a href="/order/'+o.id+'.xlsx">Excel</a></td></tr>';}).join('')+'</table>'+(SD.orders.length?'':'<p class="mut">No orders yet.</p>')+'</div>';
  h+='<div class="card feed"><span class="lbl">Activity</span>'+SD.activity.map(function(a){return '<div>'+e(a.text)+'<br><span class="mut">'+when(a.at)+(a.who?' &middot; '+e(a.who):'')+'</span></div>';}).join('')+'</div>';
  return h;}
function confirmReplace(){return window.confirm?confirm('Replace the whole list? Items not in the paste are taken off the list (their counts are kept).'):true;}
function setItem(code,k,val){var f={};f[k]=val;post('/admin/api/item',{shop_id:CUR,code:code,fields:f}).then(load);}
load();
`;

// ---------- router ----------
export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    if (p.startsWith('/brand/')) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('', { status: 404 });
    await ensure(env);
    const secure = url.protocol === 'https:' ? '; Secure' : '';

    // admin
    if (p === '/admin/login' && req.method === 'POST') {
      const f = await req.formData();
      if (!env.ADMIN_PASS) return H(adminPage(false, 'Add the ADMIN_PASS secret in Cloudflare first.'), 401);
      if (!sameStr(String(f.get('password') || ''), env.ADMIN_PASS)) return H(adminPage(false, 'Wrong password'), 401);
      const exp = Date.now() + 12 * 3600e3, sig = await hmac(await secret(env), 'admin.' + exp + '.' + (await hmac('pw', env.ADMIN_PASS)));
      return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': 'cpa=' + exp + '.' + sig + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200' + secure } });
    }
    if (p === '/admin/logout') return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': 'cpa=; Path=/; Max-Age=0' } });
    if (p === '/admin') return H(adminPage(await isAdmin(req, env)));
    if (p.startsWith('/admin/api/')) {
      if (!(await isAdmin(req, env))) return J({ error: 'Sign in as admin' }, 401);
      try { return (await adminApi(req, env, url)) || J({ error: 'Not found' }, 404); } catch (e) { return J({ error: String(e.message || e) }, 500); }
    }

    // employee-side feed (for the employee app later): key in the STAFF_KEY secret
    if (p === '/api/staff/feed') {
      const k = req.headers.get('x-staff-key') || '';
      if (!env.STAFF_KEY || !sameStr(k, env.STAFF_KEY)) return J({ error: 'Not allowed' }, 401);
      const orders = (await env.DB.prepare('SELECT o.id, o.at, o.by_name, o.po, o.status, o.status_at, o.lines, s.name shop, s.dept, s.store FROM cp_orders o JOIN cp_shops s ON s.id = o.shop_id ORDER BY o.id DESC LIMIT 50').all()).results.map((o) => ({ ...o, lines: JSON.parse(o.lines || '[]') }));
      const act = (await env.DB.prepare('SELECT a.at, a.who, a.kind, a.text, s.name shop, s.dept, s.store FROM cp_activity a LEFT JOIN cp_shops s ON s.id = a.shop_id ORDER BY a.id DESC LIMIT 100').all()).results;
      return J({ ok: true, orders, activity: act });
    }

    // customer
    if (p === '/login' && req.method === 'POST') {
      const f = await req.formData();
      const login = String(f.get('login') || '').trim().toLowerCase(), pass = String(f.get('password') || '');
      const since = Date.now() - 15 * 60e3;
      const fails = await env.DB.prepare('SELECT COUNT(*) n FROM cp_fails WHERE login = ? AND at > ?').bind(login, since).first();
      if (fails && fails.n >= 8) return H(loginPage('Too many tries. Wait 15 minutes or call your Paint Masters store.'), 429);
      const u = await env.DB.prepare('SELECT u.*, s.active shop_active FROM cp_users u JOIN cp_shops s ON s.id = u.shop_id WHERE u.login = ?').bind(login).first();
      if (!u || !u.active || !u.shop_active || !sameStr(await pwHash(pass, u.salt), u.hash)) {
        await env.DB.prepare('INSERT INTO cp_fails (login, at) VALUES (?, ?)').bind(login, Date.now()).run();
        return H(loginPage('That login or password is not right.'), 401);
      }
      await env.DB.batch([env.DB.prepare('DELETE FROM cp_fails WHERE login = ? OR at < ?').bind(login, since), env.DB.prepare('UPDATE cp_users SET last_login = ? WHERE id = ?').bind(now(), u.id)]);
      await activity(env, u.shop_id, u.login, 'login', 'Signed in');
      const exp = Date.now() + 30 * 86400e3, sig = await hmac(await secret(env), 'u.' + u.id + '.' + exp);
      return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': 'cps=' + u.id + '.' + exp + '.' + sig + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' + secure } });
    }
    if (p === '/logout') return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': 'cps=; Path=/; Max-Age=0' } });

    const m = p.match(/^\/order\/(\d+)\.(pdf|xlsx)$/);
    if (m) {
      if (await isAdmin(req, env)) return orderFile(env, +m[1], m[2], null);
      const u = await userFrom(req, env); if (!u) return new Response('Sign in first', { status: 401 });
      return orderFile(env, +m[1], m[2], u.shop_id);
    }
    const u = await userFrom(req, env);
    if (p.startsWith('/api/')) {
      if (!u) return J({ error: 'Sign in first' }, 401);
      try { return (await customerApi(req, env, u, url)) || J({ error: 'Not found' }, 404); } catch (e) { return J({ error: String(e.message || e) }, 500); }
    }
    if (p === '/') return H(u ? appPage(u) : loginPage(''));
    return new Response('Not found', { status: 404 });
  },
};
