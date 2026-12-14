// Paint Masters Customer Portal - shops log in, count their own stock room, and send orders.
// Separate from the employee app; it shares the employee app's D1 database (tables start with cp_)
// so the employee side can show customer orders and activity.
import { woXlsx } from './xlsx.js';
import { orderPdf } from './pdf.js';
import { ATHENS_ITEMS } from './athens.js';
import { HELP_DDL, HELP_ALTERS, helpApi, requestPhoto, adminRequests, checklistNames, salesPeople, welcomePage } from './help.js';
import { BILL_DDL, BILL_ALTERS, billApi, billFile, adminBill, billTypes, saveBillTypes, typesToText, savePrices, priceInfo } from './billables.js';
import { DEMO_ALTERS, testEmail, resetDemo, setupDemo, demoDeliveries, demoBackorders, demoCabinets, DEMO_NAME } from './demo.js';
import { MORE_DDL, MORE_ALTERS, catalogJs, moreApi, hasCabinets, cabShopNames, classLinks, saveClassLinks, linksToLines } from './more.js';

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
  // Materials by RO (Dec 2, 2026): techs record what they used on each repair order
  `CREATE TABLE IF NOT EXISTS cp_techs (id TEXT PRIMARY KEY, shop_id TEXT, name TEXT, active INTEGER DEFAULT 1, created TEXT)`,
  `CREATE TABLE IF NOT EXISTS cp_ro_items (shop_id TEXT, code TEXT, brand TEXT, part TEXT, descr TEXT, price REAL, sort INTEGER, active INTEGER DEFAULT 1, updated TEXT, updated_by TEXT, PRIMARY KEY (shop_id, code))`,
  `CREATE TABLE IF NOT EXISTS cp_ros (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT, ro TEXT, tech TEXT, ro_date TEXT, at TEXT, user_id TEXT, lines TEXT, total REAL, voided TEXT)`,
];
// columns added after the first release; each ALTER fails harmlessly once the column exists
const ALTERS = [
  'ALTER TABLE cp_shops ADD COLUMN ro_enabled INTEGER DEFAULT 0',
  'ALTER TABLE cp_shops ADD COLUMN show_prices INTEGER DEFAULT 0',
  'ALTER TABLE cp_shops ADD COLUMN stock_enabled INTEGER DEFAULT 1',
  'ALTER TABLE cp_shops ADD COLUMN logo TEXT',
  'ALTER TABLE cp_users ADD COLUMN is_manager INTEGER DEFAULT 0',
  // Deliveries tab (Dec 8, 2026): Comcept accounts to match on the Delivery Board, and the board WO a portal order became
  'ALTER TABLE cp_shops ADD COLUMN accounts TEXT',
  'ALTER TABLE cp_orders ADD COLUMN board_order TEXT',
];
let READY = false;
async function ensure(env) {
  if (READY) return;
  await env.DB.batch(DDL.concat(MORE_DDL, HELP_DDL, BILL_DDL).map((q) => env.DB.prepare(q)));
  for (const q of ALTERS.concat(MORE_ALTERS, HELP_ALTERS, BILL_ALTERS, DEMO_ALTERS)) { try { await env.DB.prepare(q).run(); } catch (e) { /* column already there */ } }
  await seedAthens(env);
  READY = true;
}
const roCode = (brand, part) => (String(brand || '').trim() + ' ' + String(part || '').trim()).toUpperCase().replace(/\s+/g, ' ').trim();
const r2 = (n) => Math.round((+n || 0) * 100) / 100;
const todayET = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
// Athens Collision is set up once with its starter list (Rob, Dec 2, 2026); logins are added in /admin.
async function seedAthens(env) {
  if (await env.DB.prepare("SELECT v FROM cp_meta WHERE k = 'seed_athens_v1'").first()) return;
  const id = 'athens-collision', at = now();
  const st = [env.DB.prepare('INSERT OR IGNORE INTO cp_shops (id, name, dept, store, store_email, bill_to, ship_to, active, created, ro_enabled, show_prices, stock_enabled, logo) VALUES (?,?,?,?,?,?,?,1,?,1,1,0,?)').bind(id, 'Athens Collision', '', 'Doraville', 'orders@paintmastersga.com', '', '', at, '/brand/shops/athens-collision.png')];
  ATHENS_ITEMS.forEach(([brand, part, descr, price], i) => st.push(env.DB.prepare('INSERT OR IGNORE INTO cp_ro_items (shop_id, code, brand, part, descr, price, sort, active, updated, updated_by) VALUES (?,?,?,?,?,?,?,1,?,?)').bind(id, roCode(brand, part), brand, String(part), descr, price, i + 1, at, 'Paint Masters')));
  st.push(env.DB.prepare('INSERT OR IGNORE INTO cp_activity (shop_id, at, who, kind, text) VALUES (?,?,?,?,?)').bind(id, at, 'Paint Masters', 'setup', 'Shop set up for Materials by RO (' + ATHENS_ITEMS.length + ' items)'));
  for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
  await env.DB.prepare("INSERT OR IGNORE INTO cp_meta (k, v) VALUES ('seed_athens_v1', ?)").bind(at).run();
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

// View as this shop (Dec 8, 2026): Paint Masters admins and the shop's salesman open the portal as a shop from the employee app.
// The link is signed with this portal's key and lasts 2 hours. The view is read-only: every change is refused.
async function viewFrom(req, env) {
  const c = cookie(req, 'cpv'); if (!c) return null;
  const [shop, exp, who, sig] = c.split('|');
  if (!shop || !exp || !sig || Date.now() > +exp) return null;
  if (!sameStr(sig, await hmac(await secret(env), 'view.' + shop + '.' + exp + '.' + who))) return null;
  const s = await env.DB.prepare('SELECT * FROM cp_shops WHERE id = ? AND active = 1').bind(shop).first();
  if (!s) return null;
  return { id: 'staff-view', view_only: true, viewer: who || 'Paint Masters', shop_id: s.id, login: 'Paint Masters view', name: who || 'Paint Masters', can_order: 0, is_manager: 0, shop_name: s.name, dept: s.dept, store: s.store, store_email: s.store_email, bill_to: s.bill_to, ship_to: s.ship_to, accounts: s.accounts, shop_active: 1, ro_enabled: s.ro_enabled, show_prices: s.show_prices, stock_enabled: s.stock_enabled, logo: s.logo, cab_shop: s.cab_shop, bo_names: s.bo_names, salesman: s.salesman, bill_enabled: s.bill_enabled, bill_head: s.bill_head, bill_tax: s.bill_tax, bill_markup: s.bill_markup, demo: s.demo };
}
async function userFrom(req, env) {
  const v = await viewFrom(req, env); if (v) return v;
  const c = cookie(req, 'cps'); if (!c) return null;
  const [uid, exp, sig] = c.split('.');
  if (!uid || !exp || !sig || Date.now() > +exp) return null;
  if (!sameStr(sig, await hmac(await secret(env), 'u.' + uid + '.' + exp))) return null;
  const u = await env.DB.prepare('SELECT u.id, u.shop_id, u.login, u.name, u.can_order, u.is_manager, s.name shop_name, s.dept, s.store, s.store_email, s.bill_to, s.ship_to, s.accounts, s.active shop_active, s.ro_enabled, s.show_prices, s.stock_enabled, s.logo, s.cab_shop, s.bo_names, s.salesman, s.bill_enabled, s.bill_head, s.bill_tax, s.bill_markup, s.demo FROM cp_users u JOIN cp_shops s ON s.id = u.shop_id WHERE u.id = ? AND u.active = 1').bind(uid).first();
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

async function emailOrder(env, o, shop, test) {
  if (test !== undefined) { if (!test) return 'no test email'; shop = { ...shop, store_email: test }; }
  if (!shop.store_email) return 'No store email set for this shop';
  if (!env.AGENTMAIL_KEY) return 'Email is not set up yet (AGENTMAIL_KEY)';
  const f = await buildFiles(env, o, shop);
  const subject = (test ? 'TEST - ' : '') + 'CUSTOMER PORTAL ORDER WEB-' + o.id + ' - ' + shopLabel(shop) + (o.po ? ' - PO ' + o.po : '');
  const text = (test ? 'TEST ORDER from the Paint Masters Test Shop. Nothing was sent to a store.\n\n' : '') + 'New order from ' + shopLabel(shop) + ' through the customer portal.\n\nOrder: WEB-' + o.id + '\nOrdered by: ' + (o.by_name || '') + '\nPO: ' + (o.po || '(none)') + '\nWhen: ' + fmtWhen(o.at) + '\n' + (o.note ? 'Note: ' + o.note + '\n' : '') +
    (shop.bill_to ? '' : '\nBill-to account is not set for this shop - fill it in before importing.\n') +
    '\n' + f.lines.map((l) => l.qty + ' x ' + l.code + ' ' + (l.uom || '') + ' - ' + (l.descr || '')).join('\n') + '\n\nAttached: the order PDF and the Comcept work order file (' + f.xname + ').';
  const rowsHtml = f.lines.map((l, i) => '<tr style="background:' + (i % 2 ? '#F6F8FC' : '#fff') + '"><td style="padding:6px 10px;font-weight:700">' + esc(l.code) + '</td><td style="padding:6px 10px">' + esc(l.descr) + '</td><td style="padding:6px 10px">' + esc(l.uom) + '</td><td style="padding:6px 10px;text-align:right;font-weight:700">' + esc(l.qty) + '</td></tr>').join('');
  const html = '<div style="font-family:Arial,sans-serif;color:#111418"><div style="background:#111418;color:#fff;padding:14px 18px;font-size:18px;font-weight:700">Paint Masters - Customer Portal Order WEB-' + o.id + '</div><div style="height:5px;background:linear-gradient(90deg,#1A6FD1,#12733A)"></div>' +
    (test ? '<p style="background:#F2A900;color:#111418;font-weight:700;padding:8px 12px">TEST ORDER from the Paint Masters Test Shop. Nothing was sent to a store.</p>' : '') + '<p style="margin:14px 0"><b>' + esc(shopLabel(shop)) + '</b><br>Ordered by ' + esc(o.by_name) + ' - ' + esc(fmtWhen(o.at)) + '<br>PO: ' + esc(o.po || '(none)') + (o.note ? '<br>Note: ' + esc(o.note) : '') + '</p>' +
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


// ---------- deliveries (Dec 8, 2026) ----------
// Every order for the shop's Comcept account(s), from three places: the Delivery Board (through the BOARD service
// binding), cabinet orders placed in the employee app (shared database, docs col 'orders'), and the shop's own portal
// orders. Customer-facing statuses only; no prices, no driver names. Finished deliveries stay for 30 days.
const DAYS = 30;
const acctBase = (a) => String(a || '').trim().replace(/-[A-Z0-9]{1,3}$/i, '').replace(/[^0-9a-z]/gi, '');
function shopAccounts(s) {
  const list = String(s.accounts || '').split(/[,\s;]+/).concat([s.bill_to, s.ship_to]).map((x) => String(x || '').trim()).filter(Boolean);
  return [...new Set(list)].filter((a) => acctBase(a).length >= 3);
}
const PORTAL_STATUS = { 'Ordered': 'Received', 'Being pulled': 'Received', 'Packed': 'Packed', 'On the van': 'On the van', 'Arriving soon': 'On the van', 'On the way': 'On the van', 'Delivered': 'Delivered' };
const FROM_PORTAL = { Sent: 'Ordered', Received: 'Ordered', Packed: 'Packed', 'On the van': 'On the van', Delivered: 'Delivered', Canceled: 'Canceled' };

async function deliveriesFor(env, shop, shopId) {
  const accts = shopAccounts(shop), bases = accts.map(acctBase);
  const from = Date.now() - DAYS * 864e5;
  let board = [], boardNote = '';
  if (!accts.length) boardNote = 'noacct';
  else if (!env.BOARD) boardNote = 'nolink';
  else { try { const r = await env.BOARD.deliveries(accts, DAYS); board = (r && r.orders) || []; } catch (e) { boardNote = 'down'; } }
  const byOrder = Object.fromEntries(board.map((b) => [b.order, b]));
  const byInvoice = {}; for (const b of board) if (b.invoice) byInvoice[b.invoice] = b;
  const used = new Set();
  const out = [];
  // portal orders
  const pos = (await env.DB.prepare("SELECT id, at, by_name, po, lines, status, status_at, board_order FROM cp_orders WHERE shop_id = ? AND at >= ? ORDER BY id").bind(shopId, new Date(from).toISOString()).all()).results || [];
  for (const o of pos) if (o.board_order && byOrder[o.board_order]) used.add(o.board_order);
  for (const o of pos) {
    const lines = JSON.parse(o.lines || '[]');
    let b = o.board_order ? byOrder[o.board_order] : null;
    if (!b && !o.board_order && o.status !== 'Canceled' && bases.length) {
      // first board order for the shop's main account, written after this portal order, within 3 days, same number of lines
      const t0 = new Date(o.at).getTime() - 10 * 60e3, t1 = new Date(o.at).getTime() + 3 * 864e5;
      b = board.filter((x) => !used.has(x.order) && acctBase(x.account) === bases[0] && x.lines === lines.length && x.ordered_at && new Date(x.ordered_at).getTime() >= t0 && new Date(x.ordered_at).getTime() <= t1)
        .sort((x, y) => String(x.ordered_at).localeCompare(String(y.ordered_at)))[0] || null;
      if (b) await env.DB.prepare('UPDATE cp_orders SET board_order = ? WHERE id = ?').bind(b.order, o.id).run();
    }
    if (b) {
      used.add(b.order);
      const want = PORTAL_STATUS[b.status];
      if (want && o.status !== 'Canceled' && o.status !== want) { await env.DB.prepare('UPDATE cp_orders SET status = ?, status_at = ? WHERE id = ?').bind(want, now(), o.id).run(); await activity(env, shopId, 'Delivery Board', 'status', 'Order WEB-' + o.id + ': ' + want); }
      out.push({ ...b, src: 'portal', title: 'Your order WEB-' + o.id, sub: 'Sent by ' + (o.by_name || '') + (o.po ? ' · PO ' + o.po : ''), ordered_at: o.at });
    } else {
      out.push({ src: 'portal', title: 'Your order WEB-' + o.id, sub: 'Sent by ' + (o.by_name || '') + (o.po ? ' · PO ' + o.po : ''), order: '', invoice: '', status: FROM_PORTAL[o.status] || 'Ordered', ordered_at: o.at, delivered_at: o.status === 'Delivered' ? o.status_at : '', photos: [], received_by: '' });
    }
  }
  // cabinet orders placed in the employee app
  try {
    const rows = (await env.DB.prepare("SELECT data FROM docs WHERE col = 'orders' AND del = 0").all()).results || [];
    for (const r of rows) {
      let o; try { o = JSON.parse(r.data); } catch (e) { continue; }
      if (!o || !o.account || !bases.includes(acctBase(o.account)) || !(o.sentAt >= from) || !/^(sent|partial|shipped)$/.test(o.status || '')) continue;
      const hits = (o.invoices || []).map((i) => byInvoice[String(i)]).filter((b) => b && !used.has(b.order));
      const n = (o.lines || []).length;
      if (hits.length) { for (const b of hits) { used.add(b.order); out.push({ ...b, src: 'cabinet', title: 'Cabinet order', sub: n + ' item' + (n === 1 ? '' : 's') + ' · placed by Paint Masters' }); } }
      else out.push({ src: 'cabinet', title: 'Cabinet order', sub: n + ' item' + (n === 1 ? '' : 's') + ' · placed by Paint Masters', order: '', invoice: (o.invoices || [])[0] || '', status: o.status === 'sent' ? 'Ordered' : 'Being pulled', ordered_at: new Date(o.sentAt).toISOString(), delivered_at: '', photos: [], received_by: '' });
    }
  } catch (e) { /* employee app tables not there (local test) */ }
  // everything else on the Delivery Board for this account
  for (const b of board) if (!used.has(b.order)) out.push({ ...b, src: 'board', title: 'Order ' + b.order, sub: '' });
  const multi = new Set(board.map((b) => b.customer)).size > 1;
  for (const x of out) { if (x.customer && multi) x.sub = (x.sub ? x.sub + ' · ' : '') + x.customer; delete x.account; delete x.lines; }
  out.sort((a, b) => String(b.delivered_at || b.ordered_at).localeCompare(String(a.delivered_at || a.ordered_at)));
  return { ok: true, days: DAYS, note: boardNote, orders: out.filter((x) => x.status !== 'Canceled') };
}

// ---------- customer API ----------
async function customerApi(req, env, u, url) {
  const p = url.pathname;
  if (u.demo) {
    u.test_email = testEmail(req);
    if (p === '/api/deliveries') return J(await demoDeliveries(env, u));
    if (p === '/api/cabinets') return J(demoCabinets());
    if (p === '/api/backorders') return J(demoBackorders());
    if (p === '/api/demo/reset' && req.method === 'POST') { if (u.view_only) return J({ error: 'View only' }, 403); return J(await resetDemo(env, u.shop_id)); }
  }
  if (p === '/api/deliveries') return J(await deliveriesFor(env, u, u.shop_id));
  if (p === '/api/cabinets' || p === '/api/classes' || p.startsWith('/api/pa')) return moreApi(req, env, u, url, activity);
  if (p === '/api/bill' || p.startsWith('/api/bill/')) return billApi(req, env, u, url, activity);
  if (p === '/api/backorders' || p === '/api/requests' || p === '/api/request') return helpApi(req, env, u, url, activity);
  const ph = p.match(/^\/api\/delivery-photo\/(\d+)$/);
  if (ph) {
    if (!env.BOARD) return new Response('Not found', { status: 404 });
    let data = null; try { data = await env.BOARD.photo(+ph[1], shopAccounts(u)); } catch (e) {}
    const m = /^data:(image\/\w+);base64,(.*)$/.exec(data || '');
    if (!m) return new Response('Not found', { status: 404 });
    return new Response(Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)), { headers: { 'content-type': m[1], 'cache-control': 'private, max-age=86400' } });
  }
  if (p === '/api/me') {
    const items = await shopItems(env, u.shop_id);
    const orders = (await env.DB.prepare('SELECT id, at, by_name, po, note, lines, status, status_at FROM cp_orders WHERE shop_id = ? ORDER BY id DESC LIMIT 30').bind(u.shop_id).all()).results.map((o) => ({ ...o, lines: JSON.parse(o.lines || '[]') }));
    const counts = (await env.DB.prepare('SELECT id, at, by_name, lines FROM cp_counts WHERE shop_id = ? ORDER BY id DESC LIMIT 15').bind(u.shop_id).all()).results.map((c) => ({ ...c, n: JSON.parse(c.lines || '[]').length, lines: undefined }));
    const out = { ok: true, me: { login: u.login, name: u.name, can_order: !!u.can_order, is_manager: !!u.is_manager }, shop: { name: u.shop_name, dept: u.dept, store: u.store, ro: !!u.ro_enabled, prices: !!u.show_prices, stock: u.stock_enabled !== 0, logo: u.logo || '' }, items: items.filter((i) => i.active !== 0), orders, counts, statuses: STATUSES };
    if (u.ro_enabled) {
      out.roItems = (await env.DB.prepare('SELECT code, brand, part, descr, price, active FROM cp_ro_items WHERE shop_id = ? ORDER BY sort, code').bind(u.shop_id).all()).results.map((i) => (u.show_prices ? i : { ...i, price: undefined }));
      out.techs = (await env.DB.prepare('SELECT id, name, active FROM cp_techs WHERE shop_id = ? ORDER BY active DESC, name').bind(u.shop_id).all()).results;
    }
    return J(out);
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
    try { err = await emailOrder(env, o, shop, u.demo ? u.test_email : undefined); } catch (e) { err = 'Email failed: ' + String(e.message || e); }
    if (u.demo) {
      await env.DB.prepare('UPDATE cp_orders SET emailed = ? WHERE id = ?').bind(err ? 'TEST, not emailed: ' + err : 'TEST, emailed to ' + u.test_email, id).run();
      await activity(env, u.shop_id, by, 'order', 'TEST order WEB-' + id + ' (' + lines.length + ' line' + (lines.length === 1 ? '' : 's') + ')');
      return J({ ok: true, id, emailed: !err, emailError: err === 'no test email' ? 'Test order saved. Type your email in the yellow test bar to get a copy of the test email next time.' : (err ? 'Test order saved, but the test email failed (' + err + ').' : '') });
    }
    await env.DB.prepare('UPDATE cp_orders SET emailed = ? WHERE id = ?').bind(err ? 'ERROR: ' + err : 'sent ' + now(), id).run();
    await activity(env, u.shop_id, by, 'order', 'Sent order WEB-' + id + ' (' + lines.length + ' line' + (lines.length === 1 ? '' : 's') + ')' + (err ? ' - ' + err : ''));
    return J({ ok: true, id, emailed: !err, emailError: err ? 'Your order was saved. Paint Masters was not emailed automatically (' + err + '), so please call the store.' : '' });
  }
  // ---- Materials by RO ----
  if (p.startsWith('/api/ro') || p === '/api/tech') {
    if (!u.ro_enabled) return J({ error: 'Materials by RO is not turned on for this shop.' }, 403);
    const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const mgr = () => (u.is_manager ? null : J({ error: 'Only the manager login can change this.' }, 403));
    if (p === '/api/ro' && req.method === 'POST') {
      const ro = String(b.ro || '').trim().slice(0, 30);
      if (!ro) return J({ error: 'Type the RO number' }, 400);
      const tech = await env.DB.prepare('SELECT name FROM cp_techs WHERE id = ? AND shop_id = ? AND active = 1').bind(String(b.tech_id || ''), u.shop_id).first();
      if (!tech) return J({ error: 'Pick your name from the Tech list' }, 400);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? String(b.date) : todayET();
      const items = Object.fromEntries((await env.DB.prepare('SELECT code, brand, part, descr, price FROM cp_ro_items WHERE shop_id = ? AND active = 1').bind(u.shop_id).all()).results.map((i) => [i.code, i]));
      const merged = {};
      for (const l of b.lines || []) { const it = items[l.code]; const q = num(l.qty); if (!it || q == null || q <= 0 || q > 9999) continue; merged[it.code] = r2((merged[it.code] || 0) + q); }
      const lines = Object.entries(merged).map(([code, qty]) => { const it = items[code]; const price = it.price == null ? null : +it.price; return { code, brand: it.brand, part: it.part, descr: it.descr, qty, price, ext: price == null ? null : r2(qty * price) }; });
      if (!lines.length) return J({ error: 'Nothing was entered. Type how much was used next to each item.' }, 400);
      const total = r2(lines.reduce((a, l) => a + (l.ext || 0), 0));
      const prior = (await env.DB.prepare('SELECT COUNT(*) n FROM cp_ros WHERE shop_id = ? AND ro = ? AND voided IS NULL').bind(u.shop_id, ro).first()).n || 0;
      const at = now();
      const r = await env.DB.prepare('INSERT INTO cp_ros (shop_id, ro, tech, ro_date, at, user_id, lines, total) VALUES (?,?,?,?,?,?,?,?)').bind(u.shop_id, ro, tech.name, date, at, u.id, JSON.stringify(lines), total).run();
      await activity(env, u.shop_id, tech.name, 'ro', 'RO ' + ro + ': ' + lines.length + ' item' + (lines.length === 1 ? '' : 's') + ' used, $' + total.toFixed(2) + ' at list');
      return J({ ok: true, id: r.meta.last_row_id, prior, n: lines.length, total: u.show_prices ? total : undefined });
    }
    if (p === '/api/ros') {
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 30);
      const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month') || '') ? url.searchParams.get('month') : todayET().slice(0, 7);
      const rows = q
        ? (await env.DB.prepare('SELECT * FROM cp_ros WHERE shop_id = ? AND ro LIKE ? ORDER BY ro_date DESC, id DESC LIMIT 200').bind(u.shop_id, '%' + q + '%').all()).results
        : (await env.DB.prepare('SELECT * FROM cp_ros WHERE shop_id = ? AND ro_date LIKE ? ORDER BY ro_date DESC, id DESC LIMIT 1000').bind(u.shop_id, month + '%').all()).results;
      const strip = (l) => (u.show_prices ? l : { ...l, price: undefined, ext: undefined });
      return J({ ok: true, month, q, rows: rows.map((r) => ({ id: r.id, ro: r.ro, tech: r.tech, ro_date: r.ro_date, at: r.at, voided: r.voided || '', total: u.show_prices ? r.total : undefined, lines: JSON.parse(r.lines || '[]').map(strip) })) });
    }
    if (p === '/api/ro/void' && req.method === 'POST') {
      const no = mgr(); if (no) return no;
      const r = await env.DB.prepare('SELECT ro FROM cp_ros WHERE id = ? AND shop_id = ?').bind(+b.id, u.shop_id).first(); if (!r) return J({ error: 'Not found' }, 404);
      await env.DB.prepare('UPDATE cp_ros SET voided = ? WHERE id = ?').bind(now() + ' by ' + u.login, +b.id).run();
      await activity(env, u.shop_id, u.login, 'ro', 'RO ' + r.ro + ' entry #' + b.id + ' voided');
      return J({ ok: true });
    }
    if (p === '/api/tech' && req.method === 'POST') {
      const no = mgr(); if (no) return no;
      const name = String(b.name || '').trim().slice(0, 40);
      if (b.id) {
        const sets = [], args = [];
        if (b.name != null) { if (!name) return J({ error: 'Name cannot be empty' }, 400); sets.push('name = ?'); args.push(name); }
        if (b.active != null) { sets.push('active = ?'); args.push(b.active ? 1 : 0); }
        if (sets.length) await env.DB.prepare('UPDATE cp_techs SET ' + sets.join(', ') + ' WHERE id = ? AND shop_id = ?').bind(...args, b.id, u.shop_id).run();
        return J({ ok: true });
      }
      if (!name) return J({ error: 'Type the tech\'s name' }, 400);
      const id = randHex(6);
      await env.DB.prepare('INSERT INTO cp_techs (id, shop_id, name, active, created) VALUES (?,?,?,1,?)').bind(id, u.shop_id, name, now()).run();
      await activity(env, u.shop_id, u.login, 'setup', 'Tech added: ' + name);
      return J({ ok: true, id });
    }
    if (p === '/api/roitem' && req.method === 'POST') {
      const no = mgr(); if (no) return no;
      const price = b.price === undefined ? undefined : num(b.price);
      if (price != null && (price < 0 || price > 100000)) return J({ error: 'Check the price' }, 400);
      if (b.code) {
        const sets = [], args = [];
        if (b.brand != null) { sets.push('brand = ?'); args.push(String(b.brand).trim().slice(0, 20)); }
        if (b.descr != null) { sets.push('descr = ?'); args.push(String(b.descr).trim().slice(0, 120)); }
        if (price !== undefined && u.show_prices) { sets.push('price = ?'); args.push(price); }
        if (b.active != null) { sets.push('active = ?'); args.push(b.active ? 1 : 0); }
        if (sets.length) await env.DB.prepare('UPDATE cp_ro_items SET ' + sets.join(', ') + ', updated = ?, updated_by = ? WHERE shop_id = ? AND code = ?').bind(...args, now(), u.login, u.shop_id, b.code).run();
        return J({ ok: true });
      }
      const brand = String(b.brand || '').trim().slice(0, 20), part = String(b.part || '').trim().slice(0, 30), descr = String(b.descr || '').trim().slice(0, 120);
      if (!part || !descr) return J({ error: 'Part number and description are needed' }, 400);
      const code = roCode(brand, part);
      if (await env.DB.prepare('SELECT 1 FROM cp_ro_items WHERE shop_id = ? AND code = ?').bind(u.shop_id, code).first()) return J({ error: 'That part is already on the list (it may be turned off - check "On list").' }, 400);
      const sort = ((await env.DB.prepare('SELECT MAX(sort) m FROM cp_ro_items WHERE shop_id = ?').bind(u.shop_id).first()).m || 0) + 1;
      await env.DB.prepare('INSERT INTO cp_ro_items (shop_id, code, brand, part, descr, price, sort, active, updated, updated_by) VALUES (?,?,?,?,?,?,?,1,?,?)').bind(u.shop_id, code, brand, part, descr, u.show_prices ? price : null, sort, now(), u.login).run();
      await activity(env, u.shop_id, u.login, 'setup', 'Item added: ' + code + ' ' + descr);
      return J({ ok: true, code });
    }
  }
  return null;
}

async function roFile(env, id, shopLimit) {
  const r = await env.DB.prepare('SELECT * FROM cp_ros WHERE id = ?').bind(id).first();
  if (!r || (shopLimit && r.shop_id !== shopLimit)) return new Response('Not found', { status: 404 });
  const shop = (await env.DB.prepare('SELECT * FROM cp_shops WHERE id = ?').bind(r.shop_id).first()) || {};
  return H(roPage(r, shop));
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
  if (p === '/admin/api/demo/setup' && req.method === 'POST') { const r = await setupDemo(env); return J(r, r.error ? 400 : 200); }
  if (p === '/admin/api/demo/reset' && req.method === 'POST') { const r = await resetDemo(env, String(body.shop_id || '')); return J(r, r.error ? 400 : 200); }
  if (p === '/admin/api/state') {
    const shops = (await env.DB.prepare("SELECT s.*, (SELECT COUNT(*) FROM cp_items i WHERE i.shop_id = s.id AND i.active = 1) items, (SELECT COUNT(*) FROM cp_items i WHERE i.shop_id = s.id AND i.active = 1 AND i.onhand IS NOT NULL AND i.min IS NOT NULL AND i.onhand < i.min) low, (SELECT COUNT(*) FROM cp_orders o WHERE o.shop_id = s.id AND o.status NOT IN ('Delivered','Canceled')) open FROM cp_shops s ORDER BY s.name, s.dept").all()).results;
    const act = (await env.DB.prepare('SELECT a.*, s.name shop_name, s.dept FROM cp_activity a LEFT JOIN cp_shops s ON s.id = a.shop_id ORDER BY a.id DESC LIMIT 60').all()).results;
    return J({ ok: true, shops, activity: act, statuses: STATUSES, mailReady: !!env.AGENTMAIL_KEY, cabShops: await cabShopNames(env), salesPeople: await salesPeople(env), classes: linksToLines(await classLinks(env)), billTypes: typesToText(await billTypes(env)), billPrices: await priceInfo(env) });
  }
  if (p === '/admin/api/shop' && req.method === 'GET') {
    const id = url.searchParams.get('id');
    const shop = await env.DB.prepare('SELECT * FROM cp_shops WHERE id = ?').bind(id).first();
    if (!shop) return J({ error: 'Shop not found' }, 404);
    const users = (await env.DB.prepare('SELECT id, login, name, can_order, is_manager, active, last_login FROM cp_users WHERE shop_id = ? ORDER BY login').bind(id).all()).results;
    const items = await shopItems(env, id);
    const orders = (await env.DB.prepare('SELECT * FROM cp_orders WHERE shop_id = ? ORDER BY id DESC LIMIT 50').bind(id).all()).results.map((o) => ({ ...o, lines: JSON.parse(o.lines || '[]') }));
    const act = (await env.DB.prepare('SELECT * FROM cp_activity WHERE shop_id = ? ORDER BY id DESC LIMIT 60').bind(id).all()).results;
    const roItems = (await env.DB.prepare('SELECT code, brand, part, descr, price, active, updated, updated_by FROM cp_ro_items WHERE shop_id = ? ORDER BY sort, code').bind(id).all()).results;
    const techs = (await env.DB.prepare('SELECT id, name, active FROM cp_techs WHERE shop_id = ? ORDER BY active DESC, name').bind(id).all()).results;
    const ros = (await env.DB.prepare('SELECT id, ro, tech, ro_date, at, total, voided, lines FROM cp_ros WHERE shop_id = ? ORDER BY id DESC LIMIT 300').bind(id).all()).results.map((r) => ({ ...r, lines: JSON.parse(r.lines || '[]') }));
    const requests = await adminRequests(env, id); const boNames = await checklistNames(env);
    return J({ ok: true, bill: await adminBill(env, id), requests, boNames, shop, users, items, orders, activity: act, roItems, techs, ros });
  }
  if (p === '/admin/api/shop' && req.method === 'POST') {
    const name = String(body.name || '').trim(); if (!name) return J({ error: 'Shop name is required' }, 400);
    const dept = String(body.dept || '').trim(), store = String(body.store || '').trim();
    const email = String(body.store_email || STORE_EMAIL[store] || '').trim();
    const f = [name, dept, store, email, String(body.bill_to || '').trim(), String(body.ship_to || '').trim(), body.active === false ? 0 : 1, body.ro_enabled ? 1 : 0, body.show_prices ? 1 : 0, body.stock_enabled === false ? 0 : 1, String(body.logo || '').trim().slice(0, 200), String(body.accounts || '').trim().slice(0, 300), String(body.cab_shop || '').trim().slice(0, 120), String(body.bo_names || '').trim().slice(0, 400), String(body.salesman || '').trim().slice(0, 60), body.bill_enabled ? 1 : 0];
    if (body.id) { await env.DB.prepare('UPDATE cp_shops SET name=?, dept=?, store=?, store_email=?, bill_to=?, ship_to=?, active=?, ro_enabled=?, show_prices=?, stock_enabled=?, logo=?, accounts=?, cab_shop=?, bo_names=?, salesman=?, bill_enabled=? WHERE id=?').bind(...f, body.id).run(); return J({ ok: true, id: body.id }); }
    let id = slugify(name + ' ' + dept); if (await env.DB.prepare('SELECT 1 FROM cp_shops WHERE id = ?').bind(id).first()) id += '-' + randHex(2);
    await env.DB.prepare('INSERT INTO cp_shops (name, dept, store, store_email, bill_to, ship_to, active, ro_enabled, show_prices, stock_enabled, logo, accounts, cab_shop, bo_names, salesman, bill_enabled, id, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...f, id, now()).run();
    await activity(env, id, 'Paint Masters', 'setup', 'Shop added to the portal');
    return J({ ok: true, id });
  }
  if (p === '/admin/api/user' && req.method === 'POST') {
    const login = String(body.login || '').trim().toLowerCase();
    if (body.id) {
      const sets = [], args = [];
      if (body.name != null) { sets.push('name = ?'); args.push(String(body.name)); }
      if (body.can_order != null) { sets.push('can_order = ?'); args.push(body.can_order ? 1 : 0); }
      if (body.is_manager != null) { sets.push('is_manager = ?'); args.push(body.is_manager ? 1 : 0); }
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
    await env.DB.prepare('INSERT INTO cp_users (id, shop_id, login, name, salt, hash, can_order, is_manager, active, created) VALUES (?,?,?,?,?,?,?,?,1,?)').bind(id, body.shop_id, login, String(body.name || '').trim(), salt, await pwHash(String(body.password), salt), body.can_order ? 1 : 0, body.is_manager ? 1 : 0, now()).run();
    await activity(env, body.shop_id, 'Paint Masters', 'setup', 'Login "' + login + '" added' + (body.can_order ? ' (can order)' : '') + (body.is_manager ? ' (manager)' : ''));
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
  if (p === '/admin/api/roitems' && req.method === 'POST') {
    const rows = String(body.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => (l.includes('\t') ? l.split('\t') : l.split(',')).map((c) => c.trim().replace(/^"|"$/g, '')));
    if (rows.length && /brand|part/i.test(rows[0].join(' ')) && num(rows[0][3]) == null) rows.shift();
    const good = rows.filter((r) => r[1] && r[2]);
    if (!good.length) return J({ error: 'Paste rows as: Brand, Part number, Description, List price' }, 400);
    let sort = ((await env.DB.prepare('SELECT MAX(sort) m FROM cp_ro_items WHERE shop_id = ?').bind(body.shop_id).first()).m || 0);
    const st = good.map((r) => env.DB.prepare('INSERT INTO cp_ro_items (shop_id, code, brand, part, descr, price, sort, active, updated, updated_by) VALUES (?,?,?,?,?,?,?,1,?,?) ON CONFLICT(shop_id, code) DO UPDATE SET brand = excluded.brand, descr = excluded.descr, price = excluded.price, active = 1, updated = excluded.updated, updated_by = excluded.updated_by').bind(body.shop_id, roCode(r[0], r[1]), r[0], r[1], r[2], num(r[3]), ++sort, now(), 'Paint Masters'));
    for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
    await activity(env, body.shop_id, 'Paint Masters', 'setup', 'RO item list updated (' + good.length + ' items)');
    return J({ ok: true, n: good.length });
  }
  if (p === '/admin/api/roitem' && req.method === 'POST') {
    const f = body.fields || {}, sets = [], args = [];
    for (const k of ['brand', 'descr']) if (f[k] != null) { sets.push(k + ' = ?'); args.push(String(f[k])); }
    if (f.price !== undefined) { sets.push('price = ?'); args.push(num(f.price)); }
    if (f.active != null) { sets.push('active = ?'); args.push(f.active ? 1 : 0); }
    if (sets.length) await env.DB.prepare('UPDATE cp_ro_items SET ' + sets.join(', ') + ", updated = ?, updated_by = 'Paint Masters' WHERE shop_id = ? AND code = ?").bind(...args, now(), body.shop_id, body.code).run();
    return J({ ok: true });
  }
  if (p === '/admin/api/tech' && req.method === 'POST') {
    const name = String(body.name || '').trim().slice(0, 40);
    if (body.id) { await env.DB.prepare('UPDATE cp_techs SET active = ? WHERE id = ? AND shop_id = ?').bind(body.active ? 1 : 0, body.id, body.shop_id).run(); return J({ ok: true }); }
    if (!name) return J({ error: 'Type a name' }, 400);
    await env.DB.prepare('INSERT INTO cp_techs (id, shop_id, name, active, created) VALUES (?,?,?,1,?)').bind(randHex(6), body.shop_id, name, now()).run();
    await activity(env, body.shop_id, 'Paint Masters', 'setup', 'Tech added: ' + name);
    return J({ ok: true });
  }
  if (p === '/admin/api/bill-types' && req.method === 'POST') { const r = await saveBillTypes(env, body.text); return J(r, r.error ? 400 : 200); }
  if (p === '/admin/api/bill-prices' && req.method === 'POST') { const r = await savePrices(env, body.text); return J(r, r.error ? 400 : 200); }
  if (p === '/admin/api/classes' && req.method === 'POST') { const r = await saveClassLinks(env, body.text); return J(r, r.error ? 400 : 200); }
  if (p === '/admin/api/order-link' && req.method === 'POST') {
    const wo = String(body.board_order || '').trim().replace(/[^0-9A-Za-z-]/g, '').slice(0, 20);
    await env.DB.prepare('UPDATE cp_orders SET board_order = ? WHERE id = ?').bind(wo || null, body.id).run();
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
.dv.soon{border:2px solid var(--green);background:#F3FBF5}.dvst{font-weight:900;font-size:16px;padding:6px 14px;border-radius:99px;background:#E6EEF9;color:#14509A}.dv.soon .dvst{background:var(--green);color:#fff}
.steps{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-top:14px}.st{display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;font-size:13px;color:var(--mut);position:relative}.st i{font-style:normal;width:30px;height:30px;border-radius:99px;background:#E6ECF4;display:flex;align-items:center;justify-content:center;font-weight:900;color:var(--mut)}.st.dn i{background:var(--blue);color:#fff}.st.cu i{background:var(--ink);color:#fff}.st.cu span{color:var(--ink);font-weight:900}.dv.soon .st.cu i{background:var(--green)}
.dvrow{display:flex;gap:14px;align-items:center;padding:12px 18px;border-top:1px solid #E6ECF4}.dvrow:first-child{border-top:0}.thumbs{display:flex;gap:6px}.thumbs img{width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--line)}
@media(max-width:600px){.st span{font-size:11px}.dvrow{flex-wrap:wrap}}
.prob{font-size:14px;font-weight:700;color:#8C1D12}.hseg{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 12px}.hseg button{font:900 15px Lato,system-ui,sans-serif;padding:9px 16px;border-radius:99px;border:2px solid var(--ink);background:#fff;color:var(--ink);cursor:pointer}.hseg button.on{background:var(--ink);color:#fff}textarea.big{width:100%;min-height:110px}
.rq{padding:12px 0;border-top:1px solid #E6ECF4}.rq:first-child{border-top:0}.rqs{font-weight:900;font-size:13px;padding:4px 12px;border-radius:99px;background:#E6EEF9;color:#14509A;white-space:nowrap}.rqs.h{background:#FFF3D6;color:#7A4B00}.rqs.d{background:#E3F4E8;color:#0F5A27}.rqn{margin-top:6px;padding:8px 12px;border-left:4px solid var(--blue);background:#F8FAFD;font-size:15px}
.feed div{padding:8px 0;border-top:1px solid #E6ECF4;font-size:14px}.feed div:first-child{border-top:0}
header .cologo{background:#fff;border-radius:10px;padding:6px 12px;display:flex;align-items:center}header .cologo img{height:34px;display:block}
tr.used td{background:#EAF3FF}tr.used td.code{color:#14509A}
.qcell{white-space:nowrap}.qb{font:900 16px Lato,system-ui,sans-serif;min-width:38px;height:40px;border-radius:9px;border:2px solid var(--line);background:#fff;color:var(--ink);cursor:pointer;vertical-align:middle}.qb:hover{border-color:var(--blue)}
.robar{position:sticky;bottom:10px;z-index:5;background:var(--ink);color:#fff;border-radius:14px;padding:12px 18px;display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin-top:14px;box-shadow:0 8px 24px rgba(17,20,24,.25)}.robar b{font-size:22px}.robar .sp{flex:1}
.rohead input#rono{font-size:22px;font-weight:900;width:190px}
tr.void td{color:#8A96A6;text-decoration:line-through}
@media(max-width:700px){.qb{min-width:34px;height:38px}input.q{width:72px}}
.seg{display:flex;gap:0;border:2px solid var(--ink);border-radius:12px;overflow:hidden}.seg button{font:900 15px Lato,system-ui,sans-serif;padding:9px 16px;border:0;background:#fff;color:var(--ink);cursor:pointer}.seg button.on{background:var(--ink);color:#fff}
.pacard .big,.job .big{font-size:30px;font-weight:900;line-height:1.15}.pacard{border-left:8px solid var(--blue)}select{max-width:100%}.row>div{max-width:100%;min-width:0}.palines{margin:12px 0 8px;padding-left:20px;line-height:1.6}.job.run{border:2px solid var(--green);background:#F3FBF5}.job .big.over{color:var(--red)}
.tmgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}.tmr{background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 18px;display:flex;flex-direction:column;gap:8px;align-items:flex-start}.tmr b{font-size:44px;line-height:1;font-variant-numeric:tabular-nums}.tmr.done{background:#FDECEA;border:2px solid var(--red)}.tmr.done b{color:var(--red)}
.clsgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}a.cls{display:flex;flex-direction:column;gap:6px;text-decoration:none;color:var(--ink);margin:0}a.cls:hover{border-color:var(--blue)}a.cls b{font-size:18px}a.cls .go{color:var(--blue);font-weight:900;margin-top:auto}
`;
const HEADER = (sub, right, logo) => '<header><img src="/brand/pm-white.png" alt="Paint Masters">' + (logo ? '<span class="cologo"><img src="' + esc(logo) + '" alt=""></span>' : '') + '<span class="sep"></span><div><h1>Customer Portal</h1><div class="sub">' + sub + '</div></div><span class="sp"></span>' + (right || '') + '</header><div class="bar"></div>';

// printable RO sheet (co-branded); list prices only when the shop has prices turned on
function roPage(r, shop) {
  const lines = JSON.parse(r.lines || '[]'), prices = !!shop.show_prices;
  const money = (n) => (n == null ? '' : '$' + (+n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','));
  const rows = lines.map((l, i) => '<tr' + (i % 2 ? ' class="alt"' : '') + '><td>' + esc(l.brand) + '</td><td class="code">' + esc(l.part) + '</td><td>' + esc(l.descr) + '</td><td class="r">' + esc(l.qty) + '</td>' + (prices ? '<td class="r">' + money(l.price) + '</td><td class="r">' + money(l.ext) + '</td>' : '') + '</tr>').join('');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RO ' + esc(r.ro) + ' - ' + esc(shop.name || '') + '</title><link href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700;900&display=swap" rel="stylesheet"><style>' +
    'body{font-family:Lato,Arial,sans-serif;color:#111418;margin:0;background:#fff}.pg{max-width:820px;margin:0 auto;padding:24px}.top{display:flex;align-items:center;gap:18px;border-bottom:4px solid #111418;padding-bottom:14px}.top img.pm{height:46px}.top img.co{height:52px}.top .sp{flex:1}.top h1{margin:0;font-size:22px;font-weight:900;text-align:right}.top .sub{color:#4A5B70;font-size:13px;text-align:right}' +
    '.info{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:18px 0}.info div{border:1px solid #D9E2EE;border-radius:10px;padding:10px 14px}.info span{display:block;font-size:11px;font-weight:900;letter-spacing:1.3px;color:#4A5B70;text-transform:uppercase}.info b{font-size:20px}' +
    'table{width:100%;border-collapse:collapse;font-size:14px}th{background:#111418;color:#fff;text-align:left;padding:8px 10px;font-size:12px;letter-spacing:1px;text-transform:uppercase}td{padding:8px 10px;border-bottom:1px solid #E6ECF4}tr.alt td{background:#F6F8FC}.r{text-align:right}.code{font-weight:900}.tot td{border-top:3px solid #111418;font-weight:900;font-size:17px;background:#fff}' +
    '.foot{margin-top:22px;color:#4A5B70;font-size:12px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}.void{background:#FDECEA;color:#8C1D12;font-weight:900;padding:10px 14px;border-radius:10px;margin-top:12px}.btn{font:900 16px Lato,sans-serif;padding:10px 18px;border-radius:10px;border:0;background:#1A6FD1;color:#fff;cursor:pointer}@media print{.np{display:none}.pg{padding:0}}' +
    '</style></head><body><div class="pg"><div class="np" style="text-align:right;margin-bottom:12px"><button class="btn" onclick="window.print()">Print / Save as PDF</button></div>' +
    '<div class="top"><img class="pm" src="/brand/pm-logo.png" alt="Paint Masters">' + (shop.logo ? '<img class="co" src="' + esc(shop.logo) + '" alt="' + esc(shop.name) + '">' : '') + '<span class="sp"></span><div><h1>Materials Used</h1><div class="sub">' + esc(shop.name || '') + ' &middot; serviced by Paint Masters ' + esc(shop.store || '') + '</div></div></div>' +
    (r.voided ? '<div class="void">This entry was voided (' + esc(r.voided) + ').</div>' : '') +
    '<div class="info"><div><span>RO number</span><b>' + esc(r.ro) + '</b></div><div><span>Tech</span><b>' + esc(r.tech) + '</b></div><div><span>Date</span><b>' + esc(r.ro_date) + '</b></div></div>' +
    '<table><tr><th>Brand</th><th>Part</th><th>Description</th><th class="r">Qty</th>' + (prices ? '<th class="r">List</th><th class="r">Amount</th>' : '') + '</tr>' + rows +
    (prices ? '<tr class="tot"><td colspan="5">Total at list price</td><td class="r">' + money(r.total) + '</td></tr>' : '') + '</table>' +
    '<div class="foot"><span>Entry #' + r.id + ' &middot; saved ' + esc(fmtWhen(r.at)) + '</span><span>Paint Masters &middot; Refinish Made Easy</span></div></div></body></html>';
}

function loginPage(err) {
  return HEAD('Paint Masters Customer Portal') + HEADER('Stock room and orders') +
    '<form class="login" method="post" action="/login"><h2 style="margin:0 0 4px;font-weight:900">Sign in</h2><p class="mut" style="margin:0 0 16px">Use the login Paint Masters set up for your department.</p>' +
    (err ? '<div class="msg err">' + esc(err) + '</div>' : '') +
    '<label class="lbl" for="l">Login</label><input id="l" name="login" autocomplete="username" autocapitalize="off" required><label class="lbl" for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required><button class="btn" style="width:100%">Sign in</button>' +
    '<p class="mut" style="margin:16px 0 0">Trouble signing in? Call your Paint Masters store.</p></form></body></html>';
}

const DEMO_BAR = '<div id="demobar" style="background:#F2A900;color:#111418;padding:10px 24px;display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;justify-content:center;font-size:15px"><b style="font-weight:900">TEST MODE</b><span>This is the Paint Masters Test Shop. Nothing here is real, and nothing goes to a store.</span>' +
  '<label style="display:flex;gap:8px;align-items:center">Test emails go to <input id="tmail" type="email" placeholder="your email" style="padding:6px 10px;border-radius:8px;border:1px solid #111418;font-size:15px;width:230px" onchange="ls(\'cptestmail\',this.value.trim())"></label>' +
  '<button class="btn sm" style="background:#111418" onclick="demoReset()">Reset test shop</button></div>';
function appPage(u) {
  const stock = u.stock_enabled !== 0, ro = !!u.ro_enabled;
  const tabs = (ro ? '<button data-t="ro">RO materials</button><button data-t="rohist">RO history</button>' + (u.is_manager ? '<button data-t="setup">Techs &amp; items</button>' : '') : '') +
    (stock ? '<button data-t="stock">Stock room</button><button data-t="count">Count</button><button data-t="order">Order</button><button data-t="hist">History</button>' : '') + '<button data-t="deliv">Deliveries</button>' +
    (u.has_cabs ? '<button data-t="cab">Cabinets</button>' : '') + (u.bill_enabled ? '<button data-t="bill">Billables</button>' : '') + '<button data-t="bo">Backorders</button><button data-t="pa">Painter&#39;s Ally</button><button data-t="cls">Classes</button><button data-t="help">Help</button>';
  return HEAD('Customer Portal - ' + u.shop_name) + HEADER(esc(u.shop_name) + (u.dept ? ' &middot; ' + esc(u.dept) : '') + ' &middot; Serviced by Paint Masters ' + esc(u.store || ''), '<span class="sub">' + esc(u.login) + (u.is_manager ? ' (manager)' : '') + '</span><a href="/logout">Sign out</a>', u.logo || '') +
    (u.view_only ? '<div style="background:#F2A900;color:#111418;font-weight:900;padding:10px 24px;text-align:center">Paint Masters view of ' + esc(u.shop_name) + (u.dept ? ' ' + esc(u.dept) : '') + ' &middot; view only, nothing you tap is saved &middot; <a href="/logout" style="color:#111418">Close this view</a></div>' : '') + (u.demo && !u.view_only ? DEMO_BAR : '') + '<nav class="tabs">' + tabs + '</nav><main id="m">Loading...</main><script src="/pa-catalog.js"></script><script src="/cabpic.js?v=20261211a"></script><script src="/portal-more.js?v=20261211a"></script><script src="/portal-help.js?v=20261208a"></script><script src="/portal-bill.js?v=20261214b"></script><script>var DEMO=' + (u.demo ? 1 : 0) + ',FIRST_TAB=' + JSON.stringify(ro ? 'ro' : stock ? 'stock' : 'deliv') + ';' + APP_JS + '</script></body></html>';
}

const APP_JS = String.raw`
var D=null,TAB=(typeof FIRST_TAB!=='undefined'?FIRST_TAB:'stock'),CART={},CNT={},MSG='';
function e(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function ls(k,v){try{if(v===undefined)return localStorage.getItem(k)||'';localStorage.setItem(k,v);}catch(x){return '';}}
function when(iso){if(!iso)return '';var d=new Date(iso);return d.toLocaleDateString('en-US',{month:'short',day:'numeric'})+' '+d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});}
function q(n){return n==null?'':(Math.round(n*100)/100);}
function stat(i){if(i.onhand==null)return '<span class="chip unk">Not counted</span>';if(i.min!=null&&i.onhand<i.min)return '<span class="chip low">Below min</span>';return '<span class="chip ok">OK</span>';}
function need(i){if(i.onhand==null||i.min==null||i.onhand>=i.min)return 0;var top=i.max!=null?i.max:i.min;return Math.max(0,Math.ceil(top-i.onhand));}
function load(){return fetch('/api/me',{cache:'no-store'}).then(function(r){if(r.status===401){location.href='/';return null;}return r.json();}).then(function(j){if(j){D=j;draw();}});}
function post(url,body){var hd={'content-type':'application/json'};if(window.DEMO&&ls('cptestmail'))hd['x-test-email']=ls('cptestmail');return fetch(url,{method:'POST',headers:hd,body:JSON.stringify(body)}).then(function(r){return r.json();});}
function demoReset(){if(window.confirm&&!confirm('Put the test shop back to its sample data? Everything done in the test shop is cleared.'))return;post('/api/demo/reset',{}).then(function(j){if(j.error){alert(j.error);return;}location.reload();});}
if(window.DEMO){var tm=document.getElementById('tmail');if(tm)tm.value=ls('cptestmail');}
function byBin(list,fn){var h='',last=null;list.forEach(function(i){var b=i.bin||'No bin';if(b!==last){h+='<tr class="bin"><td colspan="9">'+e(b)+'</td></tr>';last=b;}h+=fn(i);});return h;}
function draw(){if(!D)return;document.querySelectorAll('nav.tabs button').forEach(function(b){b.className=b.getAttribute('data-t')===TAB?'on':'';});var m=document.getElementById('m');m.innerHTML=({stock:vStock,count:vCount,order:vOrder,hist:vHist,ro:vRO,rohist:vROHist,setup:vSetup,deliv:vDeliv,cab:vCabs,pa:vPA,cls:vClasses,bo:vBO,help:vHelp,bill:vBill})[TAB]();if(TAB==='order')drawPick();if(TAB==='ro')drawROrows();if(window.moreAfter)moreAfter(TAB);}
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
// ---- Materials by RO ----
var RO={ro:'',tech:'',date:'',q:{},f:''},RH={month:'',q:'',tech:'',data:null,busy:false};
function money(n){return n==null||n===''?'':'$'+(+n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,',');}
function today(){var d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);}
function qn(v){var n=parseFloat(String(v==null?'':v).replace(/[^0-9.]/g,''));return isFinite(n)&&n>0?Math.round(n*100)/100:0;}
function roItems(){return (D.roItems||[]).filter(function(i){return i.active!==0;});}
function roIdx(){var x={};(D.roItems||[]).forEach(function(i){x[i.code]=i;});return x;}
function vRO(){var P=D.shop.prices,techs=(D.techs||[]).filter(function(t){return t.active;});
  if(!RO.date)RO.date=today();
  var h=(MSG||'');MSG='';
  h+='<div class="card rohead"><div class="row"><div><span class="lbl">RO number</span><br><input id="rono" maxlength="30" value="'+e(RO.ro)+'" placeholder="RO #" oninput="RO.ro=this.value"></div>';
  h+='<div><span class="lbl">Tech</span><br><select id="rotech" style="font-size:18px;font-weight:700" onchange="RO.tech=this.value"><option value="">Pick your name</option>'+techs.map(function(t){return '<option value="'+e(t.id)+'"'+(t.id===RO.tech?' selected':'')+'>'+e(t.name)+'</option>';}).join('')+'</select></div>';
  h+='<div><span class="lbl">Date</span><br><input type="date" id="rodate" value="'+e(RO.date)+'" onchange="RO.date=this.value"></div><span class="sp"></span>';
  h+='<div><span class="lbl">Find an item</span><br><input id="rof" placeholder="Part # or name" value="'+e(RO.f)+'" oninput="RO.f=this.value;drawROrows()" style="width:220px"></div></div>';
  if(!techs.length)h+='<div class="msg warn">No techs are set up yet. '+(D.me.is_manager?'Add them under Techs &amp; items.':'Ask your manager to add the techs.')+'</div>';
  h+='</div><div class="card" style="padding:0;overflow:auto"><table><thead><tr><th>Brand</th><th>Part</th><th>Description</th>'+(P?'<th class="r">List</th>':'')+'<th class="r">Qty used</th>'+(P?'<th class="r">Amount</th>':'')+'</tr></thead><tbody id="rorows"></tbody></table></div><div class="robar" id="robar"></div>';
  return h;}
function roRow(i){var P=D.shop.prices,q=RO.q[i.code]||'',n=qn(q);
  return '<tr data-c="'+e(i.code)+'"'+(n?' class="used"':'')+'><td>'+e(i.brand)+'</td><td class="code">'+e(i.part)+'</td><td>'+e(i.descr)+'</td>'+(P?'<td class="r mut">'+money(i.price)+'</td>':'')+
  '<td class="r qcell"><button class="qb" onclick="bump(this,-1)" aria-label="less">&minus;</button> <input class="q" inputmode="decimal" value="'+e(q)+'" oninput="setQ(this)"> <button class="qb" onclick="bump(this,1)" aria-label="one more">+1</button> <button class="qb" onclick="bump(this,0.5)" aria-label="half more">+&frac12;</button></td>'+(P?'<td class="r ext"><b>'+(n&&i.price!=null?money(n*i.price):'')+'</b></td>':'')+'</tr>';}
function drawROrows(){var el=document.getElementById('rorows');if(!el)return;var f=(RO.f||'').toLowerCase();
  var list=roItems().filter(function(i){return !f||(i.brand+' '+i.part+' '+i.descr).toLowerCase().indexOf(f)>=0||qn(RO.q[i.code]);});
  el.innerHTML=list.map(roRow).join('')||'<tr><td colspan="6" class="mut">No item matches "'+e(RO.f)+'". '+(D.me.is_manager?'Add it under Techs &amp; items.':'Ask your manager to add it.')+'</td></tr>';drawROBar();}
function roUsed(){var idx=roIdx();return Object.keys(RO.q).filter(function(c){return qn(RO.q[c])&&idx[c];}).map(function(c){var i=idx[c],n=qn(RO.q[c]);return {code:c,qty:n,ext:i.price==null?0:n*i.price};});}
function drawROBar(){var b=document.getElementById('robar');if(!b)return;var u=roUsed(),t=u.reduce(function(a,l){return a+l.ext;},0);
  b.innerHTML='<div><span class="lbl" style="color:#9FB2C8">On this RO</span><br><b>'+u.length+' item'+(u.length===1?'':'s')+'</b></div>'+(D.shop.prices?'<div><span class="lbl" style="color:#9FB2C8">Total at list</span><br><b>'+money(t)+'</b></div>':'')+'<span class="sp"></span><button class="btn line sm" style="background:transparent;color:#fff;border-color:#fff" onclick="if(roUsed().length===0||!window.confirm||confirm(\'Clear this RO?\')){RO.q={};RO.ro=\'\';RO.tech=\'\';draw();}">Clear</button><button class="btn" id="rosave" onclick="saveRO()">Save RO</button>';}
function rowOf(el){return el.closest('tr');}
function updRow(tr){var c=tr.getAttribute('data-c'),i=roIdx()[c],n=qn(RO.q[c]);tr.className=n?'used':'';var x=tr.querySelector('.ext');if(x)x.innerHTML='<b>'+(n&&i&&i.price!=null?money(n*i.price):'')+'</b>';drawROBar();}
function setQ(el){var tr=rowOf(el);RO.q[tr.getAttribute('data-c')]=el.value.trim();updRow(tr);}
function bump(el,d){var tr=rowOf(el),c=tr.getAttribute('data-c'),v=Math.round(((qn(RO.q[c])||0)+d)*100)/100;if(v<0)v=0;RO.q[c]=v?String(v):'';tr.querySelector('input.q').value=RO.q[c];updRow(tr);}
function saveRO(){var b=document.getElementById('rosave');RO.ro=(document.getElementById('rono').value||'').trim();RO.tech=document.getElementById('rotech').value;RO.date=document.getElementById('rodate').value||today();
  if(!RO.ro){alertMsg('Type the RO number first.');return;}if(!RO.tech){alertMsg('Pick your name from the Tech list.');return;}var lines=roUsed();if(!lines.length){alertMsg('Nothing entered yet. Type how much was used next to each item.');return;}
  b.disabled=true;b.textContent='Saving...';
  post('/api/ro',{ro:RO.ro,tech_id:RO.tech,date:RO.date,lines:lines.map(function(l){return {code:l.code,qty:l.qty};})}).then(function(j){
    if(j.error){alertMsg(j.error);return;}
    var tn=((D.techs||[]).filter(function(t){return t.id===RO.tech;})[0]||{}).name||'';
    MSG='<div class="msg ok">Saved RO '+e(RO.ro)+' for '+e(tn)+': '+j.n+' item'+(j.n===1?'':'s')+(j.total!=null?', '+money(j.total)+' at list':'')+'. <a href="/ro/'+j.id+'" target="_blank">Print it</a>'+(j.prior?' &middot; This RO now has '+(j.prior+1)+' entries.':'')+'</div>';
    RO={ro:'',tech:'',date:RO.date,q:{},f:''};RH.data=null;draw();window.scrollTo(0,0);});}
function alertMsg(t){MSG='<div class="msg err">'+e(t)+'</div>';var keep=RO;draw();RO=keep;window.scrollTo(0,0);}
function vROHist(){var P=D.shop.prices;if(!RH.month)RH.month=today().slice(0,7);
  var h=(MSG||'');MSG='';
  h+='<div class="card"><div class="row"><div><span class="lbl">Month</span><br><input type="month" id="rhm" value="'+e(RH.month)+'" onchange="RH.month=this.value;RH.q=\'\';RH.data=null;draw()"></div><div><span class="lbl">Find an RO</span><br><input id="rhq" value="'+e(RH.q)+'" placeholder="RO #" onkeydown="if(event.key===\'Enter\'){RH.q=this.value.trim();RH.data=null;draw();}"></div><button class="btn sm" onclick="RH.q=document.getElementById(\'rhq\').value.trim();RH.data=null;draw()">Search</button>'+(RH.q?'<button class="btn line sm" onclick="RH.q=\'\';RH.data=null;draw()">Show the month</button>':'')+'<span class="sp"></span>';
  var techs={};(D.techs||[]).forEach(function(t){techs[t.name]=1;});
  h+='<div><span class="lbl">Tech</span><br><select onchange="RH.tech=this.value;draw()"><option value="">All techs</option>'+Object.keys(techs).sort().map(function(n){return '<option'+(n===RH.tech?' selected':'')+'>'+e(n)+'</option>';}).join('')+'</select></div></div></div>';
  if(!RH.data){if(!RH.busy){RH.busy=true;fetch('/api/ros?month='+encodeURIComponent(RH.month)+'&q='+encodeURIComponent(RH.q),{cache:'no-store'}).then(function(r){return r.json();}).then(function(j){RH.busy=false;RH.data=j;if(TAB==='rohist')draw();});}return h+'<div class="card mut">Loading...</div>';}
  var rows=(RH.data.rows||[]).filter(function(r){return !RH.tech||r.tech===RH.tech;}),live=rows.filter(function(r){return !r.voided;});
  var tot=live.reduce(function(a,r){return a+(r.total||0);},0),ros={};live.forEach(function(r){ros[r.ro]=1;});
  h+='<div class="kpis"><div class="kpi"><span class="lbl">'+(RH.q?'Entries found':'Entries this month')+'</span><b>'+live.length+'</b></div><div class="kpi"><span class="lbl">ROs</span><b>'+Object.keys(ros).length+'</b></div>'+(P?'<div class="kpi"><span class="lbl">Total at list</span><b>'+money(tot)+'</b></div>':'')+'</div>';
  if(!RH.q&&!RH.tech&&live.length){var bt={};live.forEach(function(r){var x=bt[r.tech]||(bt[r.tech]={n:0,t:0});x.n++;x.t+=r.total||0;});
    h+='<div class="card"><span class="lbl">By tech</span><table style="margin-top:8px"><tr><th>Tech</th><th class="r">Entries</th>'+(P?'<th class="r">Total at list</th>':'')+'</tr>'+Object.keys(bt).sort().map(function(n){return '<tr><td><b>'+e(n)+'</b></td><td class="r">'+bt[n].n+'</td>'+(P?'<td class="r">'+money(bt[n].t)+'</td>':'')+'</tr>';}).join('')+'</table></div>';}
  h+='<div class="card" style="padding:0;overflow:auto"><table><tr><th>Date</th><th>RO</th><th>Tech</th><th class="r">Items</th>'+(P?'<th class="r">Total</th>':'')+'<th></th></tr>'+(rows.length?rows.map(function(r){return '<tr'+(r.voided?' class="void"':'')+'><td>'+e(r.ro_date)+'</td><td class="code">'+e(r.ro)+'</td><td>'+e(r.tech)+'</td><td class="r">'+r.lines.length+'</td>'+(P?'<td class="r">'+money(r.total)+'</td>':'')+'<td style="white-space:nowrap"><a href="/ro/'+r.id+'" target="_blank">Open / print</a>'+(D.me.is_manager&&!r.voided?' &middot; <a href="#" onclick="voidRO('+r.id+');return false">Void</a>':'')+(r.voided?' <span class="mut">voided</span>':'')+'</td></tr>';}).join(''):'<tr><td colspan="6" class="mut">'+(RH.q?'No RO matches "'+e(RH.q)+'".':'Nothing saved this month yet.')+'</td></tr>')+'</table></div>';
  if(live.length){var it={};live.forEach(function(r){r.lines.forEach(function(l){var x=it[l.code]||(it[l.code]={l:l,q:0,t:0});x.q+=+l.qty||0;x.t+=l.ext||0;});});
    var top=Object.keys(it).map(function(k){return it[k];}).sort(function(a,b){return P?b.t-a.t:b.q-a.q;}).slice(0,15);
    h+='<div class="card"><span class="lbl">Most used'+(RH.q?'':' this month')+'</span><table style="margin-top:8px"><tr><th>Brand</th><th>Part</th><th>Description</th><th class="r">Qty</th>'+(P?'<th class="r">Total at list</th>':'')+'</tr>'+top.map(function(x){return '<tr><td>'+e(x.l.brand)+'</td><td class="code">'+e(x.l.part)+'</td><td>'+e(x.l.descr)+'</td><td class="r">'+(Math.round(x.q*100)/100)+'</td>'+(P?'<td class="r">'+money(x.t)+'</td>':'')+'</tr>';}).join('')+'</table></div>';}
  return h;}
function voidRO(id){if(window.confirm&&!confirm('Void this entry? It stays in history, crossed out, and drops out of the totals.'))return;post('/api/ro/void',{id:id}).then(function(j){MSG=j.error?'<div class="msg err">'+e(j.error)+'</div>':'<div class="msg ok">Entry voided.</div>';RH.data=null;draw();});}
function vSetup(){var P=D.shop.prices,h=(MSG||'');MSG='';
  h+='<div class="card"><span class="lbl">Techs</span><p class="mut" style="margin:6px 0 10px">These names show in the Tech list on RO materials. Turn a tech off when they leave; their past ROs stay.</p><table><tr><th>Name</th><th>Active</th></tr>'+(D.techs||[]).map(function(t){return '<tr><td><input value="'+e(t.name)+'" onchange="techSave(\''+e(t.id)+'\',{name:this.value})"></td><td><input type="checkbox" '+(t.active?'checked':'')+' onchange="techSave(\''+e(t.id)+'\',{active:this.checked})"></td></tr>';}).join('')+'</table><div class="row" style="margin-top:10px"><input id="tnew" placeholder="New tech name"><button class="btn sm" onclick="techSave(null,{name:document.getElementById(\'tnew\').value})">Add tech</button></div></div>';
  h+='<div class="card"><span class="lbl">Items ('+roItems().length+' on the list)</span><p class="mut" style="margin:6px 0 10px">Changes save as soon as you leave a box. Untick "On list" to hide an item from the techs.</p>';
  h+='<div class="row" style="margin-bottom:12px"><input id="ib" placeholder="Brand" size="7"><input id="ip" placeholder="Part #" size="10"><input id="id" placeholder="Description" size="34">'+(P?'<input id="ipr" placeholder="List price" size="9" inputmode="decimal">':'')+'<button class="btn sm" onclick="itemAdd()">Add item</button></div>';
  h+='<div style="overflow:auto"><table><tr><th>Brand</th><th>Part</th><th>Description</th>'+(P?'<th class="r">List price</th>':'')+'<th>On list</th></tr>'+(D.roItems||[]).map(function(i){var c=e(i.code);return '<tr'+(i.active===0?' style="opacity:.5"':'')+'><td><input size="6" value="'+e(i.brand)+'" onchange="itemSave(\''+c+'\',{brand:this.value})"></td><td class="code">'+e(i.part)+'</td><td><input size="40" value="'+e(i.descr)+'" onchange="itemSave(\''+c+'\',{descr:this.value})"></td>'+(P?'<td class="r"><input size="8" inputmode="decimal" style="text-align:right" value="'+(i.price==null?'':(+i.price).toFixed(2))+'" onchange="itemSave(\''+c+'\',{price:this.value})"></td>':'')+'<td><input type="checkbox" '+(i.active!==0?'checked':'')+' onchange="itemSave(\''+c+'\',{active:this.checked},true)"></td></tr>';}).join('')+'</table></div></div>';
  return h;}
function techSave(id,f){var b={};for(var k in f)b[k]=f[k];if(id)b.id=id;post('/api/tech',b).then(function(j){if(j.error){MSG='<div class="msg err">'+e(j.error)+'</div>';draw();return;}if(!id||f.active!=null)return load();var t=(D.techs||[]).filter(function(x){return x.id===id;})[0];if(t&&f.name!=null)t.name=f.name;});}
function itemSave(code,f,redraw){var b={code:code};for(var k in f)b[k]=f[k];post('/api/roitem',b).then(function(j){if(j.error){MSG='<div class="msg err">'+e(j.error)+'</div>';return load();}if(redraw)return load();var i=roIdx()[code];if(i){for(var k in f)i[k]=k==='price'?qn(f[k])||null:f[k];}});}
function itemAdd(){var g=function(x){var el=document.getElementById(x);return el?el.value.trim():'';};post('/api/roitem',{brand:g('ib'),part:g('ip'),descr:g('id'),price:g('ipr')}).then(function(j){MSG=j.error?'<div class="msg err">'+e(j.error)+'</div>':'<div class="msg ok">Added '+e(j.code)+'.</div>';load();});}
var DV={data:null,at:0,busy:false};
var STEPS=['Ordered','Being pulled','Packed','On the van','Delivered'];
function dvLoad(){if(DV.busy)return;DV.busy=true;fetch('/api/deliveries',{cache:'no-store'}).then(function(r){if(r.status===401){location.href='/';return null;}return r.json();}).then(function(j){DV.busy=false;if(j){DV.data=j;DV.at=Date.now();if(TAB==='deliv')draw();}}).catch(function(){DV.busy=false;});}
setInterval(function(){if(TAB==='deliv'&&!document.hidden)dvLoad();},60000);
function dvStep(st){var i=st==='Arriving soon'||st==='On the way'?3:STEPS.indexOf(st);return i<0?0:i;}
function dvWhen(iso){if(!iso)return '';var d=new Date(iso),t=new Date();var same=d.toDateString()===t.toDateString();return (same?'Today':d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}))+' '+d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});}
function dvRef(o){return [o.order&&o.src!=='board'?'WO '+e(o.order):'',o.invoice?'Invoice '+e(o.invoice):''].filter(Boolean).join(' &middot; ');}
function vDeliv(){if(!DV.data){dvLoad();return '<div class="card mut">Loading your deliveries...</div>';}
  var L=DV.data.orders||[],open=L.filter(function(o){return o.status!=='Delivered';}),done=L.filter(function(o){return o.status==='Delivered';});
  var h='';
  if(DV.data.note==='noacct')h+='<div class="msg warn">Paint Masters has not linked your Comcept account to this login yet, so only orders sent from here show. Call your Paint Masters store.</div>';
  else if(DV.data.note)h+='<div class="msg warn">Live delivery status is not available right now. Try again in a few minutes.</div>';
  h+='<div class="row" style="margin:4px 0 12px"><h2 style="margin:0;font-weight:900">On the way to you</h2><span class="sp"></span><span class="mut">Updated '+new Date(DV.at).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})+'</span><button class="btn sm line" onclick="DV.data=null;draw()">Refresh</button></div>';
  if(!open.length)h+='<div class="card mut">Nothing open right now.</div>';
  open.forEach(function(o){var k=dvStep(o.status),soon=o.status==='Arriving soon';
    h+='<div class="card dv'+(soon?' soon':'')+'"><div class="row"><div><b style="font-size:19px">'+e(o.title)+'</b>'+(o.hot?' <span class="chip low">Rush</span>':'')+'<div class="mut">'+[dvRef(o),e(o.sub||''),o.ordered_at?'Ordered '+dvWhen(o.ordered_at):''].filter(Boolean).join(' &middot; ')+'</div></div><span class="sp"></span><span class="dvst">'+e(o.status)+'</span></div>';
    h+='<div class="steps">'+STEPS.map(function(s,i){var lab=(i===3&&(soon||o.status==='On the way'))?(soon?'Arriving soon':'On the way'):s;return '<div class="st'+(i<k?' dn':'')+(i===k?' cu':'')+'"><i>'+(i<k?'&#10003;':(i+1))+'</i><span>'+lab+'</span></div>';}).join('')+'</div>';
    if(soon)h+='<div class="msg ok" style="margin:10px 0 0">'+(o.first_stop?'The van just left Paint Masters and you are the first stop.':'The driver just finished the stop before yours. Your delivery is next.')+'</div>';
    h+='</div>';});
  h+='<h2 style="margin:22px 0 12px;font-weight:900">Delivered, last '+(DV.data.days||30)+' days</h2>';
  if(!done.length)h+='<div class="card mut">No deliveries in the last '+(DV.data.days||30)+' days.</div>';
  else h+='<div class="card" style="padding:0">'+done.map(function(o){return '<div class="dvrow"><div style="flex:1;min-width:0"><b>'+e(o.title)+'</b> <span class="mut">'+dvRef(o)+'</span><div class="mut">Delivered '+dvWhen(o.delivered_at)+(o.received_by?' &middot; received by '+e(o.received_by):'')+(o.sub?' &middot; '+e(o.sub):'')+'</div>'+(o.not_delivered?'<div style="color:#8C1D12;font-weight:700;font-size:14px">Note: '+e(o.not_delivered)+'</div>':'')+'<div><a href="#" class="prob" onclick="return hpProblem(\''+e(String(o.title).replace(/'/g,''))+(o.invoice?' / Invoice '+e(o.invoice):'')+'\')">Report a problem</a></div></div><div class="thumbs">'+(o.photos||[]).map(function(id){return '<a href="/api/delivery-photo/'+id+'" target="_blank"><img loading="lazy" src="/api/delivery-photo/'+id+'" alt="Delivery photo"></a>';}).join('')+'</div></div>';}).join('')+'</div>';
  return h;}
document.querySelectorAll('nav.tabs button').forEach(function(b){b.onclick=function(){TAB=b.getAttribute('data-t');MSG='';if(TAB==='rohist')RH.data=null;if(TAB==='deliv'&&DV.data&&Date.now()-DV.at>30000)dvLoad();draw();};});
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
  h+='<div class="grid2"><div><div class="card"><span class="lbl">Shops</span><div style="margin-top:10px">'+S.shops.map(function(s){return '<button class="shopbtn'+(s.id===CUR?' on':'')+'" onclick="CUR=\''+e(s.id)+'\';load()"><b>'+e(s.name)+(s.dept?' &middot; '+e(s.dept):'')+'</b><span class="mut">'+e(s.store||'')+' &middot; '+s.items+' items'+(s.low?' &middot; '+s.low+' low':'')+(s.open?' &middot; '+s.open+' open order'+(s.open>1?'s':''):'')+(s.active?'':' &middot; OFF')+(s.demo?' &middot; <b style="color:#8A5A00">TEST</b>':'')+'</span></button>';}).join('')+'<button class="shopbtn'+(CUR==='new'?' on':'')+'" onclick="CUR=\'new\';SD=null;draw()"><b>+ Add a shop</b></button>'+(S.shops.some(function(s){return s.demo;})?'':'<button class="shopbtn" onclick="post(\'/admin/api/demo/setup\',{}).then(function(j){say(j,\'Test customer set up. Add a login for the salesmen below.\');if(j.id)CUR=j.id;load();})"><b>+ Set up the test customer</b><span class="mut">A pretend shop in test mode for salesmen to practice on</span></button>')+'</div></div>';
  h+='<div class="card feed"><span class="lbl">Activity, all shops</span>'+S.activity.slice(0,25).map(function(a){return '<div><b>'+e(a.shop_name||'')+(a.dept?' &middot; '+e(a.dept):'')+'</b><br>'+e(a.text)+'<br><span class="mut">'+when(a.at)+(a.who?' &middot; '+e(a.who):'')+'</span></div>';}).join('')+'</div><div class="card"><span class="lbl">Classes tab links, all shops</span><p class="mut" style="margin:6px 0">One per line: Title | https://link | short note. Save it empty to go back to the starter list.</p><textarea id="clt" rows="7" style="width:100%;font-size:13px">'+e(S.classes||'')+'</textarea><button class="btn sm" style="margin-top:8px" onclick="post(\'/admin/api/classes\',{text:document.getElementById(\'clt\').value}).then(function(j){say(j,\'Class links saved\');load();})">Save links</button></div>'+billAdmin()+'</div><div>'+MSG;MSG='';
  if(CUR==='new')h+=shopForm({});else if(SD)h+=shopView();else h+='<div class="card mut">Pick a shop on the left, or add one.</div>';
  m.innerHTML=h+'</div></div>';}
function billAdmin(){var bp=S.billPrices||{};return '<div class="card"><span class="lbl">Billables repair types, all shops</span><p class="mut" style="margin:6px 0">Billables is off for every shop until you tick Billables in that shop\'s settings. Start a repair type with # and its name. Then one product per line: code | qty | reason on the invoice. Add | off for a product that starts unticked. Save it empty to go back to the starter list.</p><textarea id="blty" rows="10" style="width:100%;font-size:13px">'+e(S.billTypes||'')+'</textarea><button class="btn sm" style="margin-top:8px" onclick="post(\'/admin/api/bill-types\',{text:document.getElementById(\'blty\').value}).then(function(j){say(j,\'Repair types saved\');load();})">Save repair types</button><p class="mut" style="margin:14px 0 6px"><b>List prices:</b> '+(bp.base||0)+' items from the '+e(bp.src||'3M list')+', plus '+(bp.extra||0)+' you added. To add or fix prices, paste from Excel: Item code, Description, UOM, List price.</p><textarea id="blpr" rows="3" style="width:100%;font-size:13px" placeholder="AX 12345&#9;Description&#9;EA&#9;45.10"></textarea><button class="btn sm line" style="margin-top:8px" onclick="post(\'/admin/api/bill-prices\',{text:document.getElementById(\'blpr\').value}).then(function(j){say(j,\'Loaded \'+j.n+\' list prices\');load();})">Add list prices</button></div>';}
function shopForm(s){var st=['Doraville','Conyers','Decatur','Albany'];return '<div class="card"><span class="lbl">'+(s.id?'Shop settings':'Add a shop')+'</span><div class="row" style="margin-top:10px"><div><span class="lbl">Shop name</span><br><input id="sn" value="'+e(s.name)+'" placeholder="Jim Ellis"></div><div><span class="lbl">Department</span><br><input id="sd" value="'+e(s.dept)+'" placeholder="Parts"></div><div><span class="lbl">Servicing store</span><br><select id="ss">'+st.map(function(x){return '<option'+(x===(s.store||'Doraville')?' selected':'')+'>'+x+'</option>';}).join('')+'</select></div></div><div class="row" style="margin-top:10px"><div><span class="lbl">Orders go to (store email)</span><br><input id="se" size="30" value="'+e(s.store_email)+'" placeholder="orders@paintmastersga.com"></div><div><span class="lbl">Comcept bill-to #</span><br><input id="sb" value="'+e(s.bill_to)+'"></div><div><span class="lbl">Comcept ship-to #</span><br><input id="sh" value="'+e(s.ship_to)+'" placeholder="same as bill-to"></div><div><span class="lbl">More accounts for Deliveries</span><br><input id="sac" size="22" value="'+e(s.accounts||'')+'" placeholder="other Comcept #s, commas"></div>'+(s.id?'<label><input type="checkbox" id="sa" '+(s.active?'checked':'')+'> Active</label>':'')+'</div><div class="row" style="margin-top:10px"><label><input type="checkbox" id="sst" '+(s.stock_enabled!==0?'checked':'')+'> Stock room &amp; orders</label><label><input type="checkbox" id="sro" '+(s.ro_enabled?'checked':'')+'> Materials by RO</label><label><input type="checkbox" id="spr" '+(s.show_prices?'checked':'')+'> Show list prices to the shop</label><label title="Insurer invoices for materials not on the estimate. Off until you turn it on here."><input type="checkbox" id="sbl" '+(s.bill_enabled?'checked':'')+'> Billables</label><div><span class="lbl">Shop logo (path)</span><br><input id="slg" size="34" value="'+e(s.logo||'')+'" placeholder="/brand/shops/name.png"></div><div><span class="lbl">Cabinets tab shows</span><br><select id="scb"><option value="">Off (no Cabinets tab)</option>'+(S.cabShops||[]).map(function(x){return '<option'+(x===(s.cab_shop||'')?' selected':'')+'>'+e(x)+'</option>';}).join('')+'</select></div></div><div class="row" style="margin-top:10px"><div><span class="lbl">Backorder names (how this shop is written on the Backorder Checklist)</span><br><input id="sbo" size="46" list="bonames" value="'+e(s.bo_names||'')+'" placeholder="'+e(s.name||'Shop name')+' (commas between names; end with * to match the start)"><datalist id="bonames">'+((SD&&SD.boNames&&SD.boNames.names)||[]).map(function(x){return '<option value="'+e(x)+'">';}).join('')+'</datalist></div><div><span class="lbl">Salesman (Ask my salesman goes to)</span><br><select id="ssm"><option value="">'+(s.cab_shop?'From the cabinets':'None: goes to the store')+'</option>'+(S.salesPeople||[]).map(function(x){return '<option value="'+e(x.id)+'"'+(x.id===(s.salesman||'')?' selected':'')+'>'+e(x.name)+(x.hasEmail?'':' (no email)')+'</option>';}).join('')+'</select></div><span class="sp"></span><button class="btn" onclick="saveShop(\''+e(s.id||'')+'\')">Save</button></div></div>';}
function saveShop(id){post('/admin/api/shop',{id:id||undefined,name:v('sn'),dept:v('sd'),store:v('ss'),store_email:v('se'),bill_to:v('sb'),ship_to:v('sh'),active:id?document.getElementById('sa').checked:true,stock_enabled:document.getElementById('sst').checked,ro_enabled:document.getElementById('sro').checked,show_prices:document.getElementById('spr').checked,logo:v('slg'),accounts:v('sac'),cab_shop:v('scb'),bo_names:v('sbo'),salesman:v('ssm'),bill_enabled:document.getElementById('sbl').checked}).then(function(j){say(j,'Saved');if(j.id)CUR=j.id;load();});}
function shopView(){var s=SD.shop,h=(s.demo?'<div class="card" style="border:2px solid #F2A900"><span class="lbl">Test customer (test mode)</span><p class="mut" style="margin:6px 0">Everything is turned on with sample data. Orders, problem reports and salesman requests from this shop are emailed only to the email the person types in the yellow test bar, marked TEST. Nothing goes to a store, no task is made in the employee app, and this shop stays out of the employee app feed. Add one shared login below (tick Can order and Manager) and give it to the salesmen.</p><button class="btn sm line" onclick="if(!window.confirm||confirm(\'Put the test shop back to its sample data?\'))post(\'/admin/api/demo/reset\',{shop_id:\''+e(s.id)+'\'}).then(function(j){say(j,\'Test shop reset\');load();})">Reset test shop</button></div>':'')+shopForm(s);
  h+='<div class="card"><span class="lbl">Logins</span><table style="margin-top:8px"><tr><th>Login</th><th>Name</th><th>Can order</th><th>Manager</th><th>Active</th><th>Last sign-in</th><th>New password</th><th>Welcome sheet</th></tr>'+SD.users.map(function(u){return '<tr><td class="code">'+e(u.login)+'</td><td>'+e(u.name)+'</td><td><input type="checkbox" '+(u.can_order?'checked':'')+' onchange="post(\'/admin/api/user\',{id:\''+u.id+'\',can_order:this.checked}).then(load)"></td><td><input type="checkbox" '+(u.is_manager?'checked':'')+' onchange="post(\'/admin/api/user\',{id:\''+u.id+'\',is_manager:this.checked}).then(load)"></td><td><input type="checkbox" '+(u.active?'checked':'')+' onchange="post(\'/admin/api/user\',{id:\''+u.id+'\',active:this.checked}).then(load)"></td><td class="mut">'+when(u.last_login)+'</td><td><input id="pw-'+u.id+'" type="text" size="12" placeholder="new password"> <button class="btn sm dark" onclick="post(\'/admin/api/user\',{id:\''+u.id+'\',password:v(\'pw-'+u.id+'\')}).then(function(j){say(j,\'Password changed\');load();})">Set</button></td><td><a href="/admin/welcome?user='+u.id+'" target="_blank">Print</a></td></tr>';}).join('')+'</table>';
  h+='<div class="row" style="margin-top:12px"><input id="nl" placeholder="login, e.g. jimellis-parts"><input id="nn" placeholder="Department / name"><input id="np" placeholder="password (6+)"><label><input type="checkbox" id="no"> Can order</label><label><input type="checkbox" id="nm"> Manager</label><button class="btn sm" onclick="post(\'/admin/api/user\',{shop_id:\''+e(s.id)+'\',login:v(\'nl\'),name:v(\'nn\'),password:v(\'np\'),can_order:document.getElementById(\'no\').checked,is_manager:document.getElementById(\'nm\').checked}).then(function(j){say(j,\'Login added\');load();})">Add login</button></div></div>';
  if(s.ro_enabled)h+=roCard(s);
  if(s.bill_enabled||(SD.bill||[]).length)h+=billCard(s);
  h+='<div class="card"><span class="lbl">Stock room list ('+SD.items.filter(function(i){return i.active;}).length+' items)</span><p class="mut">Paste from Excel: Item code, Description, UOM, Bin, Min, Max (a header row is fine).</p><textarea id="it" rows="5" style="width:100%" placeholder="3M 06345&#9;Hookit disc 6in&#9;BX&#9;A1&#9;2&#9;4"></textarea><div class="row" style="margin-top:8px"><button class="btn sm" onclick="post(\'/admin/api/items\',{shop_id:\''+e(s.id)+'\',mode:\'merge\',text:document.getElementById(\'it\').value}).then(function(j){say(j,\'Loaded \'+j.n+\' items\');load();})">Add / update these</button><button class="btn sm line" onclick="if(confirmReplace())post(\'/admin/api/items\',{shop_id:\''+e(s.id)+'\',mode:\'replace\',text:document.getElementById(\'it\').value}).then(function(j){say(j,\'List replaced (\'+j.n+\' items)\');load();})">Replace the whole list</button></div>';
  h+='<table style="margin-top:12px"><tr><th>Item</th><th>Description</th><th>UOM</th><th>Bin</th><th class="r">Min</th><th class="r">Max</th><th class="r">On hand</th><th>On list</th></tr>'+SD.items.map(function(i){var f=function(k,w){return '<input size="'+w+'" value="'+e(i[k]==null?'':i[k])+'" onchange="setItem(\''+e(i.code)+'\',\''+k+'\',this.value)">';};return '<tr'+(i.active?'':' style="opacity:.45"')+'><td class="code">'+e(i.code)+'</td><td>'+e(i.descr)+'</td><td>'+f('uom',4)+'</td><td>'+f('bin',5)+'</td><td class="r">'+f('min',3)+'</td><td class="r">'+f('max',3)+'</td><td class="r"><b>'+(i.onhand==null?'':i.onhand)+'</b></td><td><input type="checkbox" '+(i.active?'checked':'')+' onchange="setItem(\''+e(i.code)+'\',\'active\',this.checked)"></td></tr>';}).join('')+'</table></div>';
  h+='<div class="card"><span class="lbl">Orders</span><table style="margin-top:8px"><tr><th>Order</th><th>Sent</th><th>By</th><th>PO</th><th class="r">Lines</th><th>Status</th><th>Board WO</th><th>Email</th><th>Files</th></tr>'+SD.orders.map(function(o){return '<tr><td class="code">WEB-'+o.id+'</td><td>'+when(o.at)+'</td><td>'+e(o.by_name)+'</td><td>'+e(o.po)+'</td><td class="r">'+o.lines.length+'</td><td><select onchange="post(\'/admin/api/order-status\',{id:'+o.id+',status:this.value}).then(load)">'+S.statuses.map(function(x){return '<option'+(x===o.status?' selected':'')+'>'+x+'</option>';}).join('')+'</select></td><td><input size="8" value="'+e(o.board_order||'')+'" placeholder="auto" title="The Delivery Board work order this became. Filled in by itself when it can be matched; type to fix it." onchange="post(\'/admin/api/order-link\',{id:'+o.id+',board_order:this.value}).then(function(j){say(j,\'Saved\');load();})"></td><td class="mut">'+(String(o.emailed||'').indexOf('ERROR')===0?'<span style="color:#8C1D12">'+e(o.emailed)+'</span>':'Sent')+' <button class="btn sm line" onclick="post(\'/admin/api/order-resend\',{id:'+o.id+'}).then(function(j){say(j,\'Email sent again\');load();})">Resend</button></td><td><a href="/order/'+o.id+'.pdf" target="_blank">PDF</a> &middot; <a href="/order/'+o.id+'.xlsx">Excel</a></td></tr>';}).join('')+'</table>'+(SD.orders.length?'':'<p class="mut">No orders yet.</p>')+'</div>';
  var RQ=SD.requests||[],bn=SD.boNames||{};
  h+='<div class="card"><span class="lbl">Problems and salesman requests</span>'+(RQ.length?'<table style="margin-top:8px"><tr><th>When</th><th>Kind</th><th>From</th><th>What</th><th>Went to</th><th>Status</th></tr>'+RQ.map(function(r){return '<tr><td>'+when(r.at)+'</td><td>'+(r.kind==='problem'?'<span class="chip low">Problem</span>':'<span class="chip">Request</span>')+'<br><span class="mut">'+e(r.topic)+'</span></td><td>'+e(r.by_name)+'</td><td>'+e(r.text)+(r.order_ref?'<br><span class="mut">'+e(r.order_ref)+'</span>':'')+(r.has_photo?' <span class="mut">(photo)</span>':'')+'</td><td>'+e(r.sent_to||'')+(String(r.emailed||'').indexOf('ERROR')===0?'<br><span style="color:#8C1D12">'+e(r.emailed)+'</span>':'')+'</td><td><b>'+e(r.status)+'</b>'+(r.note?'<br><span class="mut">'+e(r.note)+'</span>':'')+'</td></tr>';}).join('')+'</table><p class="mut">Work these in Tasks in the Paint Masters app. The shop sees the status and the latest comment.</p>':'<p class="mut">None yet.</p>')+(bn.note?'<p class="msg warn">Backorders: the portal could not read the Backorder Checklist ('+e(bn.note)+').</p>':'<p class="mut">Backorder Checklist read: '+(bn.as_of?when(bn.as_of):'not yet')+' &middot; '+((bn.names||[]).length)+' customer names on it.</p>')+'</div>';
  h+='<div class="card feed"><span class="lbl">Activity</span>'+SD.activity.map(function(a){return '<div>'+e(a.text)+'<br><span class="mut">'+when(a.at)+(a.who?' &middot; '+e(a.who):'')+'</span></div>';}).join('')+'</div>';
  return h;}
function money(n){return n==null||n===''?'':'$'+(+n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g,',');}
function billCard(s){var B=SD.bill||[],inv=B.filter(function(j){return j.status!=='Draft';}),billed=inv.reduce(function(a,j){return a+(j.total||0);},0),paid=inv.reduce(function(a,j){return a+(j.paid||0);},0);
  return '<div class="card"><span class="lbl">Billables'+(s.bill_enabled?'':' (turned off)')+'</span><p class="mut" style="margin:6px 0">'+inv.length+' invoice'+(inv.length===1?'':'s')+' &middot; billed '+money(billed)+' &middot; paid '+money(paid)+' &middot; shop markup over list: <b>'+(+s.bill_markup||0)+'%</b>'+((+s.bill_markup||0)?'':' (list price)')+'. The shop makes these for its insurers; nothing here is billed by Paint Masters.</p>'+(B.length?'<table><tr><th>Invoice</th><th>RO #</th><th>Vehicle</th><th>Insurer</th><th class="r">Billed</th><th class="r">Paid</th><th>Status</th><th></th></tr>'+B.map(function(j){return '<tr><td class="code">'+e(j.number)+'</td><td>'+e(j.ro)+'</td><td>'+e(j.vehicle)+'</td><td>'+e(j.insurer)+'</td><td class="r">'+(j.status==='Draft'?'':money(j.total))+(j.markup_pct?' <span class="mut">(+'+j.markup_pct+'%)</span>':'')+'</td><td class="r">'+(j.paid?money(j.paid):'')+'</td><td>'+e(j.status==='Partial'?'Short-paid':j.status)+'</td><td>'+(j.status==='Draft'?'':'<a href="/bill/'+j.id+'.pdf" target="_blank">PDF</a>')+'</td></tr>';}).join('')+'</table>':'<p class="mut">No jobs yet.</p>')+'</div>';}
function roCard(s){var mon=new Date().toISOString().slice(0,7),live=SD.ros.filter(function(r){return !r.voided;}),mo=live.filter(function(r){return String(r.ro_date).slice(0,7)===mon;});
  var tot=mo.reduce(function(a,r){return a+(r.total||0);},0),it={};mo.forEach(function(r){r.lines.forEach(function(l){var x=it[l.code]||(it[l.code]={l:l,q:0,t:0});x.q+=+l.qty||0;x.t+=l.ext||0;});});
  var h='<div class="card"><span class="lbl">Materials by RO &middot; this month: '+mo.length+' entries, '+money(tot)+' at list</span>';
  h+='<div class="row" style="margin-top:10px"><span class="mut">Techs: '+(SD.techs.filter(function(t){return t.active;}).map(function(t){return e(t.name);}).join(', ')||'none yet (their manager adds them)')+'</span><span class="sp"></span><input id="tn" placeholder="Add a tech"><button class="btn sm line" onclick="post(\'/admin/api/tech\',{shop_id:\''+e(s.id)+'\',name:v(\'tn\')}).then(function(j){say(j,\'Tech added\');load();})">Add tech</button></div>';
  h+='<table style="margin-top:12px"><tr><th>Date</th><th>RO</th><th>Tech</th><th class="r">Items</th><th class="r">Total</th><th></th></tr>'+(SD.ros.slice(0,25).map(function(r){return '<tr'+(r.voided?' style="opacity:.45;text-decoration:line-through"':'')+'><td>'+e(r.ro_date)+'</td><td class="code">'+e(r.ro)+'</td><td>'+e(r.tech)+'</td><td class="r">'+r.lines.length+'</td><td class="r">'+money(r.total)+'</td><td><a href="/ro/'+r.id+'" target="_blank">Open</a></td></tr>';}).join('')||'<tr><td colspan="6" class="mut">No ROs saved yet.</td></tr>')+'</table>';
  var top=Object.keys(it).map(function(k){return it[k];}).sort(function(a,b){return b.t-a.t;}).slice(0,12);
  if(top.length)h+='<p class="lbl" style="margin-top:16px">Usage this month</p><table><tr><th>Item</th><th>Description</th><th class="r">Qty</th><th class="r">At list</th></tr>'+top.map(function(x){return '<tr><td class="code">'+e(x.l.brand+' '+x.l.part)+'</td><td>'+e(x.l.descr)+'</td><td class="r">'+(Math.round(x.q*100)/100)+'</td><td class="r">'+money(x.t)+'</td></tr>';}).join('')+'</table>';
  h+='<p class="lbl" style="margin-top:16px">RO item list ('+SD.roItems.filter(function(i){return i.active;}).length+' on the list)</p><p class="mut">Paste from Excel: Brand, Part number, Description, List price. Existing parts are updated.</p><textarea id="rit" rows="4" style="width:100%" placeholder="3M&#9;4240&#9;Semi-rigid plastic repair&#9;131.64"></textarea><div class="row" style="margin-top:8px"><button class="btn sm" onclick="post(\'/admin/api/roitems\',{shop_id:\''+e(s.id)+'\',text:document.getElementById(\'rit\').value}).then(function(j){say(j,\'Loaded \'+j.n+\' items\');load();})">Add / update these</button></div>';
  h+='<div style="max-height:420px;overflow:auto;margin-top:10px"><table><tr><th>Brand</th><th>Part</th><th>Description</th><th class="r">List</th><th>On list</th><th>Last change</th></tr>'+SD.roItems.map(function(i){var c=e(i.code);var f=function(k,w){return '<input size="'+w+'" value="'+e(i[k]==null?'':i[k])+'" onchange="roSet(\''+c+'\',\''+k+'\',this.value)">';};return '<tr'+(i.active?'':' style="opacity:.45"')+'><td>'+f('brand',5)+'</td><td class="code">'+e(i.part)+'</td><td>'+f('descr',36)+'</td><td class="r">'+f('price',7)+'</td><td><input type="checkbox" '+(i.active?'checked':'')+' onchange="roSet(\''+c+'\',\'active\',this.checked)"></td><td class="mut">'+e(i.updated_by||'')+'</td></tr>';}).join('')+'</table></div></div>';
  return h;}
function roSet(code,k,val){var f={};f[k]=val;post('/admin/api/roitem',{shop_id:CUR,code:code,fields:f}).then(load);}
function confirmReplace(){return window.confirm?confirm('Replace the whole list? Items not in the paste are taken off the list (their counts are kept).'):true;}
function setItem(code,k,val){var f={};f[k]=val;post('/admin/api/item',{shop_id:CUR,code:code,fields:f}).then(load);}
load();
`;

// ---------- router ----------
export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    if (p.startsWith('/brand/')) return env.ASSETS ? env.ASSETS.fetch(req) : new Response('', { status: 404 });
    if (p === '/pa-catalog.js') return new Response(await catalogJs(env), { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'private, max-age=300' } });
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
    if (p === '/admin/welcome') {
      if (!(await isAdmin(req, env))) return new Response(null, { status: 303, headers: { location: '/admin' } });
      const wu = await env.DB.prepare('SELECT id, shop_id, login, name, can_order FROM cp_users WHERE id = ?').bind(url.searchParams.get('user') || '').first();
      const ws = wu && await env.DB.prepare('SELECT * FROM cp_shops WHERE id = ?').bind(wu.shop_id).first();
      return ws ? H(welcomePage(ws, wu, HEAD)) : new Response('Not found', { status: 404 });
    }
    if (p.startsWith('/rp/')) return requestPhoto(env, p.slice(4));
    if (p.startsWith('/admin/api/')) {
      if (!(await isAdmin(req, env))) return J({ error: 'Sign in as admin' }, 401);
      try { return (await adminApi(req, env, url)) || J({ error: 'Not found' }, 404); } catch (e) { return J({ error: String(e.message || e) }, 500); }
    }

    // employee-side feed (for the employee app later): key in the STAFF_KEY secret
    if (p === '/api/staff/feed') {
      const k = req.headers.get('x-staff-key') || '';
      if (!env.STAFF_KEY || !sameStr(k, env.STAFF_KEY)) return J({ error: 'Not allowed' }, 401);
      const orders = (await env.DB.prepare('SELECT o.id, o.at, o.by_name, o.po, o.status, o.status_at, o.lines, s.name shop, s.dept, s.store FROM cp_orders o JOIN cp_shops s ON s.id = o.shop_id WHERE IFNULL(s.demo, 0) = 0 ORDER BY o.id DESC LIMIT 50').all()).results.map((o) => ({ ...o, lines: JSON.parse(o.lines || '[]') }));
      const act = (await env.DB.prepare('SELECT a.at, a.who, a.kind, a.text, s.name shop, s.dept, s.store FROM cp_activity a LEFT JOIN cp_shops s ON s.id = a.shop_id WHERE IFNULL(s.demo, 0) = 0 ORDER BY a.id DESC LIMIT 100').all()).results;
      const ros = (await env.DB.prepare('SELECT r.id, r.ro, r.tech, r.ro_date, r.at, r.total, r.lines, s.name shop, s.dept, s.store FROM cp_ros r JOIN cp_shops s ON s.id = r.shop_id WHERE r.voided IS NULL AND IFNULL(s.demo, 0) = 0 ORDER BY r.id DESC LIMIT 100').all()).results.map((r) => ({ ...r, lines: JSON.parse(r.lines || '[]') }));
      return J({ ok: true, orders, activity: act, ros });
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
    if (p === '/view') {
      const sh = url.searchParams.get('s') || '', exp = url.searchParams.get('e') || '', who = (url.searchParams.get('w') || '').replace(/[|;,]/g, ''), sig = url.searchParams.get('g') || '';
      if (!sh || !(+exp > Date.now()) || !sameStr(sig, await hmac(await secret(env), 'view.' + sh + '.' + exp + '.' + who))) return H(loginPage('That view link has expired. Open it again from the Paint Masters app.'), 403);
      await activity(env, sh, who || 'Paint Masters', 'staff', 'Paint Masters opened the shop view');
      return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': 'cpv=' + encodeURIComponent([sh, exp, who, sig].join('|')) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=7200' + secure } });
    }
    if (p === '/logout') { const h = new Headers({ location: '/' }); h.append('set-cookie', 'cps=; Path=/; Max-Age=0'); h.append('set-cookie', 'cpv=; Path=/; Max-Age=0'); return new Response(null, { status: 303, headers: h }); }

    const mr = p.match(/^\/ro\/(\d+)$/);
    if (mr) {
      if (await isAdmin(req, env)) return roFile(env, +mr[1], null);
      const u = await userFrom(req, env); if (!u) return new Response('Sign in first', { status: 401 });
      return roFile(env, +mr[1], u.shop_id);
    }
    const m = p.match(/^\/order\/(\d+)\.(pdf|xlsx)$/);
    if (m) {
      if (await isAdmin(req, env)) return orderFile(env, +m[1], m[2], null);
      const u = await userFrom(req, env); if (!u) return new Response('Sign in first', { status: 401 });
      return orderFile(env, +m[1], m[2], u.shop_id);
    }
    const mb = p.match(/^\/bill\/(\d+)\.pdf$/);
    if (mb) {
      if (await isAdmin(req, env)) return billFile(env, +mb[1], null);
      const bu = await userFrom(req, env); if (!bu || !bu.bill_enabled) return new Response('Sign in first', { status: 401 });
      return billFile(env, +mb[1], bu.shop_id);
    }
    const u = await userFrom(req, env);
    if (p.startsWith('/api/')) {
      if (!u) return J({ error: 'Sign in first' }, 401);
      if (u.view_only && req.method !== 'GET') return J({ error: 'View only. You are looking at this shop as Paint Masters, so nothing can be changed here.' }, 403);
      try { return (await customerApi(req, env, u, url)) || J({ error: 'Not found' }, 404); } catch (e) { return J({ error: String(e.message || e) }, 500); }
    }
    if (p === '/') { if (u) u.has_cabs = u.demo ? true : await hasCabinets(env, u).catch(() => false); return H(u ? appPage(u) : loginPage('')); }
    return new Response('Not found', { status: 404 });
  },
};
