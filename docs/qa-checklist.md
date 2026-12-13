# Light POS QA Checklist

Use development/test data only. Do not run `npm run seed:reset` against a live database. The reset command requires the explicit `RESET_DEVELOPMENT_DATA` confirmation and creates a backup when the file already exists.

## Development accounts

- Cashier: `cashier.harbor`
- Manager: `manager.harbor`
- Tenant admin: `admin.harbor`
- Superadmin: `superadmin`
- Password: use `POS_SEED_PASSWORD`; local development defaults to `light-pos-demo` only when the environment variable is unset.

## Prerequisites

The existing Harbor seed includes active menus, available tables, completed paid orders across multiple dates and hours, a monthly target, and published SOP templates.

## Product improvement checks

- Revenue (`manager.harbor` or `admin.harbor`): at 100% zoom, open Revenue at the named 390 px, 768 px, and 1440 px viewports, switch between Last 7 days and Last 30 days, and verify the chart stays inside its card without page-wide horizontal overflow. Confirm every day retains an accessible revenue value.
- Order actions (`cashier.harbor`): open New order with an empty cart and verify Hold and Review & pay explain their prerequisites. Add an item, choose any required table, then hold or complete checkout normally.
- Session QR (`manager.harbor`): open Remote Orders and verify Create session QR explains that a table is required. Select an available table, create the QR, and close the test session afterward.
- Dashboard (`admin.harbor`): verify Newest sale shows relative age plus the full Asia/Jakarta timestamp labeled WIB. Temporarily use a test fixture without a target to verify the Targets & schedule link; do not alter live tenant data.
- Insights (`admin.harbor`): use an isolated test fixture with no completed paid orders and verify the empty state links to New order. Restore seeded data and verify populated charts return.
- SOP (`manager.harbor`, then `admin.harbor`): with an isolated fixture containing no active SOP, verify managers see publishing guidance without an admin link and admins see Manage SOP templates.

## Verification

Run `npm test`, `npm run test:backend`, `npm run test:e2e:public`, `npm run typecheck`, `npm run lint`, and `npm run build` from the repository root.
