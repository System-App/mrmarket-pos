# MR Market — design plan (v2, December 2026)

The app belongs to one neighbourhood market in Erbil. Its logo is a glossy
3D storefront: a navy sign with an orange rim, a scalloped orange-and-white
awning, warm-lit shelves, cardboard boxes stamped MR, two green plants, all
standing on a navy platform with an orange lip. The interface borrows from
that storefront instead of from a generic admin template.

## Who it is for

- **Cashier**, standing at a touchscreen laptop, scanning fast, glancing at
  the screen from half a metre away. Needs: the total and the change readable
  at a glance, big targets, instant feedback, nothing to read twice.
- **Manager**, checking the day and fixing stock, debts and settings. Needs:
  what needs attention today first, then the numbers.

## Colour (named after the logo)

| Name           | Hex       | Job                                                  |
|----------------|-----------|------------------------------------------------------|
| Sign navy      | `#00246C` | nav rail, the total sign, headings on light          |
| Royal blue     | `#0033A6` | links, selected state, secondary action (credit)     |
| Awning orange  | `#FD7E03` | brand accent, rims, highlights                       |
| Pay orange     | `#EE7000` | the pay button fill (white bold text passes 3:1)     |
| Shop floor     | `#EDF1F8` | page background, cool and quiet                      |
| Ink            | `#0E1A3C` | text                                                 |
| Cardboard      | `#E3A857` | stock, boxes, held carts                             |
| Leaf green     | `#1B8136` | success, change to give back                         |

Status colours stay reserved: green (ok), amber (warning), red (problem); each
always comes with an icon and words.

## Type

- **Vazirmatn** — every piece of running UI text. Proven Kurdish legibility.
- **Noto Kufi Arabic** — headings and sign labels (screen titles, dialog
  titles, section heads). Kufi is the lettering of shop signs; it carries the
  storefront idea into words.
- **Baloo 2** — the big money figures (cart total, amount due, change, the
  day's sales) and the letters of the MR mark. Round, heavy, friendly — the
  same voice as the "MR Market" lettering on the logo — and readable from a
  distance. For money it is loaded for digits only.

Scale (px): 12.5 hint · 14 small · 16 body · 18 lead · 22 h3 · 28 h2 · 36 h1
· money hero 64–76. Body line-height 1.55; headings 1.25.

## Shape and depth

- The logo's chunky bevels become a **lip**: primary buttons, keypad keys and
  quick tiles have a darker bottom edge that compresses when pressed. On a
  touchscreen this is the feedback the finger is waiting for.
- Cards are flat: hairline border, no drop shadow. Only things that float
  (dialogs, menus, toasts) cast a shadow.
- Radius follows hierarchy: sign and dialogs 22, cards 16, buttons 14,
  keys 12, chips round.

## The one bold thing

**The total is the shop sign.** On the sale screen the total sits on a navy
sign with an orange rim, and the striped awning hangs from its lower edge,
exactly as on the logo. The figure is set in Baloo at 64–76 px. Everything
else on the screen stays quiet so that sign reads first.

The awning appears in only three other places: the first-run card, the
sale-finished slip, and the phone app's "today" sign.

## Sale screen layout (RTL)

```
┌──────┬──────────────────────────────────────┬──────────────────────────┐
│ rail │ [ scan / search ............. ] [⌖][🏷][👤] │ ╔═ sign ═══════════════╗ │
│  MR  │                                      │ ║ کۆی گشتی     3 کاڵا   ║ │
│ nav  │  ▌▣ product   1,500 × 3   [– 3 +] 4,500 │ ║        4,500 د.ع      ║ │
│      │   ▣ product   750 × 1     [– 1 +]   750 │ ╚═══════════════════════╝ │
│      │                                      │  ◠◠◠◠ awning ◠◠◠◠◠◠◠◠◠   │
│      │        (empty: logo + "ready")       │ [   پارەدان  F12   ][قەرز]│
│      │                                      │  chips: هەموو · پۆلەکان  │
│      │                                      │  ▢ ▢ ▢  quick tiles       │
│      │ hold · held · open price · discount · clear │  ▢ ▢ ▢                 │
└──────┴──────────────────────────────────────┴──────────────────────────┘
```

Text aligns to the start (right). Money aligns to the end of its column.

## Speed at the till

- A cash button in the payment dialog (an exact-amount button, or a note such
  as 10,000) finishes the sale in one tap and shows the change on the slip;
  typing an amount and pressing Enter does the same.
- Keypad keys never take the focus, so Enter always reaches the amount field.
- The newest cart row carries an orange marker: `+`, `−` and Delete act on it.

## Motion

Only motion that answers the person:
- a new cart row slides in and its orange marker fades over ~1 s;
- quantities and the total "tick" when they change;
- pressed buttons sink into their lip;
- a finished sale draws its check mark, and a thin bar shows when the
  summary will close by itself.
No ambient animation. `prefers-reduced-motion` turns all of it off.

## Review against generic defaults (what changed and why)

- Dropped the gradient wash and the decorative orange ring behind the total:
  decoration, not information. The sign rim and awning replace them and come
  from the logo.
- Dropped the row of identical white KPI cards on the dashboard: they become
  one strip with dividers, and "what needs attention today" moves to the top.
- Dropped middle-dot meta strings ("date · time"): date and time get their
  own lines or labels.
- Dropped the 1-2-3 numbers on cart rows: the cart is not a sequence anyone
  reads by number. A product badge in its category colour replaces them.
- Kept Vazirmatn for text rather than swapping to something unusual: the
  cashier's reading speed matters more than novelty; personality comes from
  Kufi headings and Baloo figures instead.
