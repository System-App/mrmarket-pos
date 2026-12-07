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

## Design

The look is built from the MR Market logo: the total on the sale screen is the
shop sign (navy with an orange rim) with the striped awning under it, buttons
stand on a "lip" and sink when pressed, and the colours are named after the
logo. The plan and the reasons behind it are in `design/DESIGN.md`.

`node scripts/design-shots.mjs [width] [height] [scenes…]` (with `npm run dev`
running) builds a demo market and photographs every main screen for review;
`THEME=dark` does the same in the dark theme.

## Fonts

All SIL Open Font License 1.1; the licences are in `public/fonts/`.

- [Vazirmatn](https://github.com/rastikerdar/vazirmatn) for all running text.
- [Noto Kufi Arabic](https://github.com/notofonts/arabic) for headings.
- [Baloo 2](https://github.com/EkType/Baloo2) for the big money figures and the MR mark.
