# Paint Masters Customer Portal

Shops sign in (one login per department), count their own stock room, and send orders.
Each order emails the servicing store a PDF and a Comcept work-order Excel file.

- Customer site: `/`
- Admin (shops, logins, stock lists, order status): `/admin`
- Employee-side feed for the employee app: `GET /api/staff/feed` with header `x-staff-key`

Secrets in Cloudflare (Settings > Variables and secrets): `ADMIN_PASS`, `AGENTMAIL_KEY`, `STAFF_KEY`.
Uses the employee app's D1 database; all portal tables start with `cp_`.
