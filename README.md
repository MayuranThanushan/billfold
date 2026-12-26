# Billfold

The till, stockroom and invoice book for a small shop. Scan or tap products, take payment, and print the invoice.

![The Sell screen, with products on the left and the bill on the right](docs/images/sell.png)

## What it does

- **Sell** with a USB scanner, a phone camera, or by tapping products. Discounts, one-off items, bills on hold, change, and credit.
- **Stock** with low-stock warnings, a history of every change, CSV import and export, and barcode labels.
- **Invoices** as PDFs on A4, A5, Letter, or 80 and 58 mm receipt rolls. Take later payments, returns and refunds.
- **Customers** and what they owe.
- **Reports** on sales, profit, tax, best sellers and payments.
- **Your own setup:** currency, tax, logo, colour, invoice numbers, payment methods and cashier permissions.

Each company that signs up has its own separate records.

<img src="docs/images/phone.png" alt="Selling, reviewing the bill and taking payment on a phone" width="720">

## Run it on your computer

You need Node.js 22.12 or newer.

```
npm install
npm run dev
```

Open http://localhost:5173 and choose **Set up a new company**. Records are kept in `data/` by a built-in Postgres, so there is no database to install.

## Guides

- [Using Billfold](docs/user-guide.md)
- [Putting it online](docs/hosting.md)
- [UI case study for Behance](docs/behance/README.md)

## Working on the code

| Folder | What is in it |
| --- | --- |
| `shared/totals.js` | Invoice and refund maths, used by the browser and the server |
| `server/` | API, permissions and database. Add database changes to the end of `migrations.js` |
| `src/` | React screens. PDFs are in `src/lib/pdf.js`, the look is in `src/styles.css` |
| `tests/` | Tests for maths, permissions, billing and returns |

`npm test` runs the tests. To run them on a Postgres server, set `TEST_DATABASE_URL` to an empty database.
