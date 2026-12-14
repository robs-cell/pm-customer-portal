// Customer Portal: test customer + test mode (Dec 14, 2026). Rob wants salesmen to learn and demo the portal on a
// pretend shop before they roll it out to real customers.
//
// Rob's choices:
//  - One test shop ("Paint Masters Test Shop", id pm-test-shop) with every part turned on: stock room / count / order,
//    Materials by RO, Billables, Deliveries, Backorders, Cabinets (sample data for the last three).
//  - One shared demo login, added by Rob in /admin like any other login.
//  - Test mode: anything "sent" from the test shop (orders, problem reports, salesman requests) is emailed ONLY to the
//    person testing (the email typed in the yellow test bar, kept in that browser), subject starts "TEST". No store email,
//    no task in the employee app, never on the delivery board, and the test shop stays out of the employee app's feed.
//  - Anyone signed in to the test shop can press "Reset test shop" to put the sample data back.
import { ATHENS_ITEMS } from './athens.js';
import { BILL_3M } from './bill-prices.js';

export const DEMO_ID = 'pm-test-shop';
export const DEMO_NAME = 'Paint Masters Test Shop';
export const DEMO_ALTERS = ['ALTER TABLE cp_shops ADD COLUMN demo INTEGER DEFAULT 0'];

const r2 = (n) => Math.round((+n || 0) * 100) / 100;
const iso = (daysAgo, h = 10) => { const d = new Date(Date.now() - daysAgo * 864e5); d.setUTCHours(h + 5, 15, 0, 0); return d.toISOString(); };
const P3 = (() => { const m = {}; for (const [part, name, uom, list] of BILL_3M) m[part] = { name, uom, list }; return m; })();

export function testEmail(req) {
  const v = String(req.headers.get('x-test-email') || '').trim().toLowerCase();
  return /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/.test(v) && v.length <= 120 ? v : '';
}

// stock room: [code, description, uom, bin, min, max, on hand]
const STOCK = [
  ['3M 26338', 'Performance Green Masking Tape 233+, 36 mm', 'RO', 'A1', 12, 24, 9],
  ['3M 26334', 'Performance Green Masking Tape 233+, 18 mm', 'RO', 'A1', 12, 24, 14],
  ['3M 06654', 'Yellow Masking Tape 388N, 36 mm', 'RO', 'A1', 6, 12, 8],
  ['3M 06345', 'Perforated Trim Masking Tape, 5 mm', 'RO', 'A2', 2, 4, 1],
  ['3M 06728', 'Overspray Protective Sheeting, 16 ft x 350 ft', 'RO', 'A2', 1, 2, 1],
  ['3M 16301', 'PPS Lid & Liner Kit, Standard, 125 micron', 'KT', 'B1', 2, 4, 3],
  ['3M 26312', 'PPS Series 2.0 Kit, Midi', 'KT', 'B1', 1, 3, 0],
  ['3M 08115', 'Panel Bonding Adhesive, 200 mL', 'EA', 'C1', 2, 4, 2],
  ['3M 08193', 'Static Mixing Nozzle, 200 mL (bag of 6)', 'BG', 'C1', 2, 4, 1],
  ['3M 08308', 'Heavy-Bodied Seam Sealer, 200 mL', 'EA', 'C2', 2, 4, 3],
  ['3M 08852', 'Cavity Wax Plus, 18 oz', 'CA', 'C2', 2, 4, 2],
  ['3M 05917', 'Weld-Thru Coating II, 12.75 oz', 'CA', 'C2', 2, 4, 1],
  ['3M 08984', 'General Purpose Adhesive Cleaner, 1 qt', 'CA', 'C3', 2, 6, 4],
  ['3M 01073', 'Hookit Gold Disc Dust Free 6 in, P400 (100)', 'CT', 'D1', 1, 3, 2],
  ['3M 01075', 'Hookit Gold Disc Dust Free 6 in, P320 (100)', 'CT', 'D1', 1, 3, 1],
  ['3M 01078', 'Hookit Gold Disc Dust Free 6 in, P220 (100)', 'CT', 'D1', 1, 3, 3],
  ['3M 01083', 'Hookit Gold Disc Dust Free 6 in, P80 (75)', 'CT', 'D2', 1, 2, 0],
  ['3M 07447', 'Scotch-Brite Hand Pad, Maroon (20)', 'CT', 'D2', 1, 3, 2],
  ['3M 07448', 'Scotch-Brite Hand Pad, Gray (20)', 'CT', 'D2', 1, 3, 1],
  ['3M 39016', 'Microfiber Detail Cloth', 'EA', 'E1', 6, 12, 10],
  ['3M 07182', 'Half Facepiece Respirator Packout, Medium', 'EA', 'E1', 2, 4, 2],
  ['3M 08511', 'Particulate Respirator N95 (box)', 'BX', 'E2', 2, 4, 1],
  ['KIM 33352', 'WypAll Oil & Grease wipers (box of 180)', 'BX', 'E2', 2, 4, 3],
  ['MIC SG375M', 'Safety Grip gloves, Medium (box)', 'BX', 'E3', 2, 4, 2],
];

async function seed(env, id) {
  const at = new Date().toISOString(), st = [];
  const add = (sql, ...a) => st.push(env.DB.prepare(sql).bind(...a));
  const seen = new Set();
  STOCK.forEach(([code, descr, uom, bin, min, max, oh], i) => {
    if (seen.has(code)) return; seen.add(code);
    add('INSERT OR REPLACE INTO cp_items (shop_id, code, descr, uom, bin, min, max, sort, onhand, counted_at, counted_by, active) VALUES (?,?,?,?,?,?,?,?,?,?,?,1)', id, code, descr, uom, bin, min, max, i + 1, oh, iso(1, 8), 'Sample Parts Person');
  });
  add('INSERT INTO cp_counts (shop_id, at, by_name, user_id, lines) VALUES (?,?,?,?,?)', id, iso(1, 8), 'Sample Parts Person', 'demo', JSON.stringify([...seen].map((c) => ({ code: c, qty: STOCK.find((s) => s[0] === c)[6] }))));
  const ol = (rows) => JSON.stringify(rows.map(([code, qty]) => { const s = STOCK.find((x) => x[0] === code); return { code, qty, descr: s[1], uom: s[2], bin: s[3] }; }));
  add('INSERT INTO cp_orders (shop_id, at, by_name, user_id, po, note, lines, status, status_at, emailed) VALUES (?,?,?,?,?,?,?,?,?,?)', id, iso(6, 9), 'Sample Parts Person', 'demo', 'TEST-101', '', ol([['3M 26338', 12], ['3M 08115', 2], ['3M 01073', 1]]), 'Delivered', iso(5, 13), 'test data');
  add('INSERT INTO cp_orders (shop_id, at, by_name, user_id, po, note, lines, status, status_at, emailed) VALUES (?,?,?,?,?,?,?,?,?,?)', id, iso(0, 8), 'Sample Parts Person', 'demo', 'TEST-102', 'Rush on the nozzles', ol([['3M 08193', 3], ['3M 26312', 2]]), 'On the van', iso(0, 10), 'test data');
  // Materials by RO: the Athens starter list (list prices), three sample techs, two sample ROs
  ATHENS_ITEMS.slice(0, 40).forEach(([brand, part, descr, price], i) => {
    const code = (brand + ' ' + part).toUpperCase();
    add('INSERT OR REPLACE INTO cp_ro_items (shop_id, code, brand, part, descr, price, sort, active, updated, updated_by) VALUES (?,?,?,?,?,?,?,1,?,?)', id, code, brand, String(part), descr, price, i + 1, at, 'Paint Masters');
  });
  ['Sample Tech A', 'Sample Tech B', 'Sample Painter'].forEach((n, i) => add('INSERT OR REPLACE INTO cp_techs (id, shop_id, name, active, created) VALUES (?,?,?,1,?)', id + '-t' + (i + 1), id, n, at));
  const roLines = (rows) => { const L = rows.map(([k, q]) => { const it = ATHENS_ITEMS[k]; return { code: (it[0] + ' ' + it[1]).toUpperCase(), descr: it[2], price: it[3], qty: q, ext: r2(it[3] * q) }; }); return [JSON.stringify(L), r2(L.reduce((a, l) => a + l.ext, 0))]; };
  const [l1, t1] = roLines([[0, 1], [2, 0.5], [5, 1]]), [l2, t2] = roLines([[1, 1], [3, 1]]);
  add('INSERT INTO cp_ros (shop_id, ro, tech, ro_date, at, user_id, lines, total, voided) VALUES (?,?,?,?,?,?,?,?,NULL)', id, 'T-5001', 'Sample Tech A', iso(3).slice(0, 10), iso(3), 'demo', l1, t1);
  add('INSERT INTO cp_ros (shop_id, ro, tech, ro_date, at, user_id, lines, total, voided) VALUES (?,?,?,?,?,?,?,?,NULL)', id, 'T-5002', 'Sample Painter', iso(1).slice(0, 10), iso(1), 'demo', l2, t2);
  // Billables: one paid job and one waiting on the insurer (list price, no markup)
  const bl = (rows) => rows.map(([p, q, reason]) => ({ code: '3M ' + p, part: p, descr: '3M ' + P3[p].name, uom: P3[p].uom, price: P3[p].list, qty: q, reason }));
  const job = (ro, veh, owner, ins, types, lines, status, daysAgo, paidAll) => {
    const sub = r2(lines.reduce((a, l) => a + r2(l.qty * l.price), 0));
    add("INSERT INTO cp_bill_jobs (shop_id, ro, vehicle, owner, vin, insurer, claim, adjuster, types, lines, tax_pct, markup_pct, subtotal, total, status, paid, ins_note, created, created_by, updated, invoiced_at, status_at) VALUES (?,?,?,?,?,?,?,?,?,?,0,0,?,?,?,?,'',?,?,?,?,?)",
      id, ro, veh, owner, '', ins, 'TEST-CLAIM', 'adjuster@example.com', JSON.stringify(types), JSON.stringify(lines), sub, sub, status, paidAll ? sub : 0, iso(daysAgo), 'demo', iso(daysAgo), iso(daysAgo), iso(daysAgo));
  };
  job('T-4001', '2021 Honda CR-V', 'Sample Customer', 'Sample Insurance', ['Rocker / pillar sectioning'], bl([['05917', 1, 'Corrosion protection at the weld flanges'], ['08458', 1, 'Restore the pillar foam per the OEM procedure'], ['08852', 1, 'Restore corrosion protection inside the rocker'], ['08851', 1, 'Reach inside the closed sections']]), 'Paid', 9, true);
  job('T-4002', '2023 Toyota Camry', 'Sample Customer', 'Sample Insurance', ['Quarter panel replacement'], bl([['08115', 2, 'Bond the quarter panel flanges per the OEM procedure'], ['08193', 1, 'Needed to dispense the 2-part adhesive'], ['08308', 1, 'Restore the factory seam sealer'], ['08202', 1, 'Match the factory seam bead']]), 'Sent', 2, false);
  add('INSERT INTO cp_activity (shop_id, at, who, kind, text) VALUES (?,?,?,?,?)', id, at, 'Paint Masters', 'setup', 'Test shop filled with sample data');
  for (let i = 0; i < st.length; i += 50) await env.DB.batch(st.slice(i, i + 50));
}

const WIPE = ['cp_items', 'cp_counts', 'cp_orders', 'cp_ro_items', 'cp_techs', 'cp_ros', 'cp_bill_photos', 'cp_bill_jobs', 'cp_requests', 'cp_jobs', 'cp_activity'];
export async function resetDemo(env, id) {
  const s = await env.DB.prepare('SELECT demo FROM cp_shops WHERE id = ?').bind(id).first();
  if (!s || !s.demo) return { error: 'Only the test shop can be reset.' };
  await env.DB.batch(WIPE.map((t) => env.DB.prepare('DELETE FROM ' + t + ' WHERE shop_id = ?').bind(id)));
  await seed(env, id);
  return { ok: true };
}
// /admin "Set up the test customer": makes the shop (every part on) and fills it. Logins are added in /admin as usual.
export async function setupDemo(env) {
  const at = new Date().toISOString();
  await env.DB.prepare("INSERT OR IGNORE INTO cp_shops (id, name, dept, store, store_email, bill_to, ship_to, active, created, demo) VALUES (?,?,?,?,?,?,?,1,?,1)").bind(DEMO_ID, DEMO_NAME, '', 'Doraville', '', '', '', at).run();
  await env.DB.prepare("UPDATE cp_shops SET demo = 1, active = 1, stock_enabled = 1, ro_enabled = 1, show_prices = 1, bill_enabled = 1, cab_shop = 'Test cabinets', bill_head = ?, bill_tax = 0, bill_markup = 0 WHERE id = ?").bind('100 Sample Street\nDoraville, GA 30340\n(770) 555-0100', DEMO_ID).run();
  const r = await resetDemo(env, DEMO_ID);
  return r.error ? r : { ok: true, id: DEMO_ID };
}

// ---------- sample rows for the tabs that read live Paint Masters data ----------
export async function demoDeliveries(env, u) {
  const pos = (await env.DB.prepare('SELECT id, at, by_name, po, status, status_at FROM cp_orders WHERE shop_id = ? ORDER BY id DESC LIMIT 20').bind(u.shop_id).all()).results || [];
  const map = { Sent: 'Ordered', Received: 'Ordered', Packed: 'Packed', 'On the van': 'Arriving soon', Delivered: 'Delivered' };
  const out = pos.filter((o) => o.status !== 'Canceled').map((o) => ({ src: 'portal', title: 'Your order WEB-' + o.id, sub: 'Sent by ' + (o.by_name || '') + (o.po ? ' · PO ' + o.po : ''), order: '', invoice: '', status: map[o.status] || 'Ordered', ordered_at: o.at, delivered_at: o.status === 'Delivered' ? o.status_at : '', photos: [], received_by: o.status === 'Delivered' ? 'Sample Parts Person' : '' }));
  out.push({ src: 'board', title: 'Order 90001', sub: 'Sample order from the store counter', order: '90001', invoice: '', status: 'Being pulled', ordered_at: iso(0, 9), delivered_at: '', photos: [], received_by: '' });
  out.push({ src: 'cabinet', title: 'Cabinet order', sub: '14 items · placed by Paint Masters', order: '90002', invoice: '700001', status: 'Delivered', ordered_at: iso(3, 8), delivered_at: iso(3, 14), photos: [], received_by: 'Sample Body Tech' });
  out.sort((a, b) => String(b.delivered_at || b.ordered_at).localeCompare(String(a.delivered_at || a.ordered_at)));
  return { ok: true, days: 30, note: '', orders: out };
}
export function demoBackorders() {
  return { ok: true, as_of: new Date().toISOString(), stale: false, note: '', lines: [
    { code: '3M 26312', qty: 2, flagged: iso(4).slice(0, 10), days: 4, wo: '90003', transfer: false, customer: DEMO_NAME },
    { code: 'SH WT321 1L', qty: 1, flagged: iso(2).slice(0, 10), days: 2, wo: '90004', transfer: false, customer: DEMO_NAME },
  ] };
}
export function demoCabinets() {
  const b = (bin, code, item, unit, sec, par, min, oh, on) => ({ bin, code, item, unit, sec, par, min, oh, on });
  return { ok: true, shop: 'Test cabinets', lastOrder: Date.now() - 3 * 864e5, cabs: [
    { code: 'T-1', name: 'Allied cabinet', type: 'Allied', counted: Date.now() - 864e5, bins: [
      b('1-1', '3M 26338', 'Green masking tape 36 mm', 'RO', 'Tape', 24, 12, 9, 12), b('1-2', '3M 26334', 'Green masking tape 18 mm', 'RO', 'Tape', 24, 12, 14, 0),
      b('2-1', '3M 01073', 'Gold disc P400', 'CT', 'Abrasives', 3, 1, 2, 0), b('2-2', '3M 01075', 'Gold disc P320', 'CT', 'Abrasives', 3, 1, 1, 1),
      b('3-1', '3M 08115', 'Panel bonding adhesive', 'EA', 'Adhesives', 4, 2, 2, 0), b('3-2', '3M 08193', 'Mixing nozzles', 'BG', 'Adhesives', 4, 2, 1, 3),
    ] },
    { code: 'T-2', name: 'Mix room', type: 'Paint', counted: Date.now() - 864e5, bins: [
      b('1-1', 'SH WT321 1L', 'Hi-TEC 480 White', '1L', 'Toners', 2, 1, 1, 1), b('1-2', 'SH WT323 1L', 'Hi-TEC 480 Special Black', '1L', 'Toners', 2, 1, 2, 0),
      b('2-1', 'SH 8820 5L', 'HS Speed Clear Coat', '5L', 'Clears', 2, 1, 1, 0), b('2-2', 'SH 3252 1L', 'Hardener Slow', 'L', 'Hardeners', 3, 1, 2, 0),
    ] },
  ] };
}
