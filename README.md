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
