# Paint Masters Customer Portal

Shops sign in (one login per department), count their own stock room, and send orders.
Each order emails the servicing store a PDF and a Comcept work-order Excel file.

- Customer site: `/`
- Admin (shops, logins, stock lists, order status): `/admin`
- Employee-side feed for the employee app: `GET /api/staff/feed` with header `x-staff-key`

Secrets in Cloudflare (Settings > Variables and secrets): `ADMIN_PASS`, `AGENTMAIL_KEY`, `STAFF_KEY`.
Uses the employee app's D1 database; all portal tables start with `cp_`.

## Materials by RO (Dec 2, 2026)

A per-shop feature (admin: shop settings > "Materials by RO") for collision shops whose techs record
what they used on each repair order. First shop: Athens Collision (serviced by Doraville), set up
automatically with its 90-item list and logo (`public/brand/shops/athens-collision.png`).

- Shared desktop login: tech picks their name, types the RO #, enters quantities (partials allowed),
  saves, and prints a co-branded "Materials Used" sheet (`/ro/<id>`).
- RO history: any login at the shop, by month, RO #, or tech, with totals and most-used items.
- Manager login (admin: login > "Manager"): adds/turns off techs, adds items, edits descriptions/prices.
- "Show list prices to the shop" is per shop; other shops stay price-free.
- "Stock room & orders" can be turned off per shop (Athens: off for now).
- Paint Masters sees every RO in the admin page and in `/api/staff/feed` (`ros`).

## Cabinets, Painter's Ally, Classes (Dec 8, 2026)

Three more customer tabs. Server side is `src/more.js`; the browser side is `public/portal-more.js`.

- **Cabinets** (read-only): the shop's Paint Masters cabinets from the employee app (spot, part #, item, par,
  last count, on order). Off until Paint Masters picks the cabinet shop in admin: shop settings > "Cabinets tab shows".
  No prices, notes or flags are shown.
- **Painter's Ally** (every login): hardener pick by booth temperature and humidity (same product list as the
  employee app's Paint Tech, including product edits made there), "Use today's weather" for the servicing
  store's city, timers kept on that computer, and jobs by RO with a paint-hours clock (table `cp_jobs`).
- **Classes** (every login): training links. Edit them in admin: "Classes tab links, all shops".

## Billables (Dec 10, 2026)

A shop bills its insurer for materials that are not on the estimate (2-part adhesives, seam sealer, cavity wax...).
Server: `src/billables.js`, invoice PDF: `src/billpdf.js`, browser: `public/portal-bill.js`, 3M list prices: `src/bill-prices.js`.

- **Off for every shop.** Only the Paint Masters admin turns it on: admin > shop settings > "Billables". Shops with it off have no tab and the API refuses them.
- Flow: job (RO, vehicle, VIN, insurer, claim, adjuster) > repair types > materials (suggested per repair type, tick and set qty) > photos > invoice PDF on the shop's own heading > track Waiting / Paid / Short-paid / Denied.
- **List price always.** The 3M list (April 2026, 2,471 core items) ships in the code; more list prices are pasted in admin ("Add list prices", table `cp_bill_prices`). No net or customer pricing is stored.
- Custom lines: only items with a list price on file, and, when the employee app's Comcept item list (`items`) has that brand loaded, only codes on it.
- Repair types are the same for every shop and edited in admin ("Billables repair types, all shops").
- Tax: each shop sets its own rate under "Invoice heading & tax" (0 by default).
- Not built: emailing the insurer from Paint Masters (the shop sends the PDF itself), free vs paid plan.
- Tables: `cp_bill_jobs`, `cp_bill_photos`, `cp_bill_prices`; shop columns `bill_enabled`, `bill_head`, `bill_tax`; job column `owner` (customer name, Dec 14). Invoice file: `/bill/<id>.pdf`.
- Dec 14, 2026: invoice PDF laid out like the Paint Masters customer invoice (shop name top left, MATERIALS INVOICE top right, Bill To / Customer-Vehicle, ruled header row with Supplier: Paint Masters, ruled item table grouped Adhesives / Seam sealers / Corrosion protection / Foams and NVH, totals bottom right, "1 of N"). No logos: modeled on DJ's paint invoice, where Paint Masters shows only as Supplier.
- Dec 14, 2026: shop markup over list (Rob). Shop setting "Markup over list %" (cp_shops.bill_markup, 0 = list, cap 100) under Invoice heading, tax & markup; per-job override on the invoice step (cp_bill_jobs.markup_pct, saved with the job, so later shop changes don't touch sent invoices). Line price stays the list price; billed unit = list x (1 + markup), rounded to the cent. PDF column says "List Price" and the note says manufacturer list only at 0%; above 0 it says "Price" and the list wording is dropped. Admin shows each shop's markup and +% on its jobs.

## Test customer + test mode (Dec 14, 2026)

For salesmen to practice and demo before rolling the portal out. `src/demo.js`.
- /admin > "+ Set up the test customer" makes **Paint Masters Test Shop** (id `pm-test-shop`, `cp_shops.demo = 1`) with every part on and sample data: 24 stock room items (7 below min), 2 past orders, 40 RO items + 3 techs + 2 ROs, 2 Billables jobs, sample Deliveries / Backorders / Cabinets.
- Rob adds one shared login in /admin (Can order + Manager) for the salesmen.
- Test mode: yellow TEST MODE bar on every page with "Test emails go to" (kept in that browser, sent as `x-test-email`). Orders, problem reports and salesman requests email ONLY that address, subject starts "TEST -". No store email, no employee-app task, no delivery-board link, and the shop is left out of `/api/staff/feed`.
- "Reset test shop" (bar, and /admin) wipes the shop's data and reseeds. Only works on a demo shop.
