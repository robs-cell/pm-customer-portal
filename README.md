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
