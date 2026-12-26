# Billfold: billing, stock and invoices

A billing system for small companies. Scan or type items, take payment, and print or download the invoice. Each company that signs up has its own separate records.

## What it does

- **Sell:** USB barcode scanner, camera, or search. Discounts, shipping, one-off items, bills on hold, part payment and credit.
- **Stock:** products with barcodes, low-stock warnings, stock history, CSV import and export, barcode label printing.
- **Invoices:** PDF on A4, A5, Letter, or 80/58 mm receipt rolls. Record later payments, or void an invoice and restock it.
- **Customers:** contact details, invoices and balances owed.
- **Reports:** sales, gross profit, tax, best sellers, payments by method.
- **Settings:** logo, colour, currency (LKR by default), tax name and rate, invoice numbering, paper, terms, payment methods, units, cashier permissions.
- **People:** owners can do everything. Cashiers sell, take payments and manage customers.

## Run it on your computer

Needs Node.js 22.12 or newer.

```
npm install
npm run dev
```

Open http://localhost:5173 and choose **Set up a new company**. Records are kept in `data/`, using a built-in Postgres, so there is no database to install.

`npm test` runs the tests. Set `TEST_DATABASE_URL` to run them against a Postgres server; use an empty database.

## Put it online

The app is one Node.js service plus a Postgres database.

**Render:** push this repository to GitHub, then in Render choose **New > Blueprint** and select it. `render.yaml` sets up both parts. The free database is only for trying it out, because Render deletes it after a limited time. Pick a paid plan before keeping real records.

**Your own server:** with Docker installed:

```
DB_PASSWORD=choose-a-long-password docker compose up -d --build
```

It listens on port 4000. Put it behind an HTTPS proxy such as Caddy and set `TRUST_PROXY=1`. Phones only allow the camera scanner over HTTPS.

**Anywhere else:** run `npm ci --include=dev && npm run build`, then `npm start` with these variables:

| Variable | Meaning |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Postgres address. Required in production unless `DATA_DIR` is set |
| `DATA_DIR` | Folder for the built-in database, only on a disk that is never wiped |
| `PORT` | Defaults to 4000 |
| `TRUST_PROXY` | Number of proxies in front of the app, usually `1` when hosted |
| `ALLOW_SIGNUP` | `false` stops new companies signing up. Set it after creating yours if the system is only for you |

Back up the Postgres database regularly, using your host's backups or `pg_dump`.

## Good to know

- To reset a forgotten owner password: `node server/reset-password.js <email> <new password>`. Owners can reset cashier passwords in Settings.
- Changing the currency does not convert prices. Old invoices keep their currency, and reports cover the current currency only.
- CSV import matches products by barcode, then SKU. Matches are updated and the rest are added. Export first to get the right columns.

## Code layout

- `shared/totals.js`: invoice maths, used by both the browser and the server
- `server/`: API, database and permissions
- `src/`: React screens, with PDF generation in `src/lib/pdf.js`
- `tests/`: maths, permissions and billing tests
