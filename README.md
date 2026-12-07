# MR Market POS

سیستەمی فرۆشتنی MR Market — بۆ لاپتۆپی مارکێت (ویندۆز + Chrome + سکانەری بارکۆد) و ڕاپۆرتی مۆبایلی بەڕێوەبەر.

- سیستەمەکە: https://system-app.github.io/mrmarket-pos/
- دامەزراندن لەسەر لاپتۆپ: https://system-app.github.io/mrmarket-pos/setup/
- ئەپی مۆبایلی بەڕێوەبەر: https://system-app.github.io/mrmarket-pos/m/

## What it is

An offline-first point-of-sale PWA in Kurdish (Sorani, right-to-left) for one
neighbourhood market. All data lives on the laptop (IndexedDB); the internet is
only needed for updates and for the manager's phone reports.

- Sales by barcode scanner (any keyboard-type scanner, any keyboard layout),
  quick buttons for items without barcodes, packs/cartons, weighed items,
  held carts, price check, returns.
- Cash and customer credit with limits, aging and statements (image / PDF).
- Shifts with blind cash counting, Z report, cash-difference history.
- Users with per-cashier permissions; anything not allowed is approved on the
  spot with a manager PIN; everything important goes to an audit log.
- Dashboard and reports with Excel / image / PDF export, shopping list,
  dead stock, expiry alerts.
- Automatic verified backups to folders (D: drive, flash drives), restore on a
  new laptop, recovery key for a forgotten manager PIN.
- Optional Firebase sync: the laptop writes summaries and a full emergency
  copy; the manager's phone (iPhone/Android PWA) only reads.

## Development

```bash
npm ci
npm run dev          # http://localhost:5173/mrmarket-pos/
npm test             # unit tests (Vitest, fake IndexedDB)
npm run build        # type check + production build
npx playwright test  # end-to-end tests against the build
```

Every push to `main` runs the tests and deploys `dist/` to GitHub Pages
(`.github/workflows/deploy.yml`).

No secrets are stored in this repository. The Firebase web settings are entered
in the app (Settings → Mobile) and kept on the laptop; access is controlled by
Firestore rules (`firebase/firestore.rules`) limited to two accounts.

Font: [Vazirmatn](https://github.com/rastikerdar/vazirmatn) (SIL Open Font License, see `public/fonts/Vazirmatn-OFL.txt`).
