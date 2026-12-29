import { expect, test, type Page } from '@playwright/test';

// A full first day: setup, login, open shift, learn a product at the till,
// sell it, see it in history, return part of it, close the shift.

async function pin(page: Page, digits: string) {
  for (const d of digits) {
    await page.keyboard.press(d);
    await page.waitForTimeout(110); // a person, not a scanner
  }
}

async function scan(page: Page, code: string) {
  for (const ch of code) await page.keyboard.press(`Digit${ch}`);
  await page.keyboard.press('Enter');
}

/** A new shop: setup, login, a shift open with 50,000 in the drawer. */
async function openShop(page: Page) {
  await page.goto('./');
  await page.getByText('دامەزراندنی سیستەمی نوێ').click();
  await page.locator('input').nth(3).fill('کاک ئازاد');
  await page.getByRole('button', { name: 'دواتر' }).click();
  await pin(page, '4826');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await pin(page, '4826');
  await page.keyboard.press('Enter');
  await expect(page.getByText('کاتی کاری مارکێت')).toBeVisible();
  await page.getByRole('button', { name: 'دواتر' }).click();
  await page.getByRole('button', { name: /ئێستا نا/ }).click();
  await page.locator('input[type=checkbox]').check();
  await page.getByRole('button', { name: 'دەستپێکردنی سیستەمەکە' }).click();

  // Login
  await expect(page.getByText('کاک ئازاد')).toBeVisible();
  await pin(page, '4826');
  await page.keyboard.press('Enter');

  // Shift
  await page.locator('input').first().fill('50000');
  await page.getByRole('button', { name: 'کردنەوەی شەفت' }).click();
  await expect(page.locator('.chip.ok')).toContainText('شەفتی 1');
}

test('first day at MR Market', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openShop(page);

  // Unknown barcode -> new product
  await page.waitForTimeout(400);
  await scan(page, '4006381333931');
  await page.getByRole('button', { name: /زیادکردنی ئەم کاڵایە/ }).click();
  await page.locator('input[data-autofocus]').fill('چیپسی لەیز');
  await page.locator('.dialog input.num').first().fill('1500');
  await page.getByRole('button', { name: /پاشەکەوت/ }).click();
  await expect(page.locator('.cart-line')).toHaveCount(1);
  await page.waitForTimeout(300);
  await scan(page, '4006381333931');
  await scan(page, '4006381333931');
  await expect(page.locator('.total-panel')).toContainText('4,500');

  // Pay with 5,000: change 500
  await page.keyboard.press('F12');
  // A cash button finishes the sale at once.
  await page.getByRole('button', { name: '5,000', exact: true }).click();
  await expect(page.getByText('باقی بۆ کڕیار')).toBeVisible();
  await expect(page.locator('.done-change')).toContainText('500');
  await page.getByRole('button', { name: 'فرۆشتنی نوێ' }).click();

  // History + return one piece
  await page.evaluate(() => (location.hash = '#/history'));
  await page.locator('table.table tbody tr').first().click();
  await page.locator('.dialog-foot .btn.danger').click();
  await page.locator('.qty-stepper button', { hasText: '+' }).click();
  await page.getByRole('button', { name: 'کڕیار پەشیمان بووەوە' }).click();
  await page.locator('.dialog-foot .btn.danger').last().click();
  await page.getByRole('button', { name: /بەڵێ، بیگەڕێنەوە/ }).click();
  await expect(page.getByText(/گەڕاندنەوە تۆمار کرا/)).toBeVisible();
  await page.keyboard.press('Escape');

  // Close the shift with the right amount: 50,000 + 4,500 - 1,500 = 53,000
  await page.evaluate(() => (location.hash = '#/shift'));
  await page.getByRole('button', { name: /داخستنی شەفت/ }).first().click();
  await page.locator('.segmented button', { hasText: 'کۆی گشتی' }).click();
  await page.locator('.dialog input').first().fill('53000');
  await expect(page.locator('.close-summary')).toContainText('ڕێکە');
  await page.locator('.dialog-foot .btn.primary').click();
  await expect(page.getByText(/شەفتی 1 داخرا/)).toBeVisible();

  expect(errors).toEqual([]);
});

test('phone app preview renders', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./m/?demo=1');
  await expect(page.locator('.m-hero')).toContainText('د.ع');
  for (const tab of ['ڕۆژەکان', 'قەرز', 'کۆگا', 'زیاتر']) {
    await page.locator('.m-tabs button', { hasText: tab }).click();
    await expect(page.locator('.m-content')).not.toBeEmpty();
  }
  expect(errors).toEqual([]);
});

/** A scanner sending one key every `gap` ms (Playwright keys, real waits). */
async function slowScan(page: Page, code: string, gap: number) {
  for (const ch of code) {
    await page.keyboard.press(`Digit${ch}`);
    await page.waitForTimeout(gap);
  }
  await page.keyboard.press('Enter');
}

async function addUnknown(page: Page, name: string, price: string) {
  await page.getByRole('button', { name: /زیادکردنی ئەم کاڵایە/ }).click();
  await page.locator('input[data-autofocus]').fill(name);
  await page.locator('.dialog input.num').first().fill(price);
  await page.getByRole('button', { name: /پاشەکەوت/ }).click();
  await expect(page.locator('.overlay')).toHaveCount(0);
  await page.waitForTimeout(300);
}

const qtyOf = (page: Page, name: string) => page.locator('.cart-line', { hasText: name }).locator('.q');

test('every scan is taken', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openShop(page);
  await page.waitForTimeout(400);

  // An unknown code opens "add this product"; scanning another replaces it.
  await scan(page, '5901234123457');
  await expect(page.locator('.recovery-key')).toHaveText('5901234123457');
  await scan(page, '4006381333932');
  await expect(page.locator('.recovery-key')).toHaveText('4006381333932');

  // A code whose check digit does not fit is still a product's code.
  await addUnknown(page, 'شامپۆی ناوخۆ', '3000');
  await expect(qtyOf(page, 'شامپۆی ناوخۆ')).toHaveText('1');
  await scan(page, '4006381333932');
  await expect(qtyOf(page, 'شامپۆی ناوخۆ')).toHaveText('2');

  // A slow scanner (55 ms a key): known code, taken.
  await slowScan(page, '4006381333932', 55);
  await expect(qtyOf(page, 'شامپۆی ناوخۆ')).toHaveText('3');

  // A very slow scanner (90 ms a key): the code lands in the field and Enter
  // still sells it.
  await slowScan(page, '4006381333932', 90);
  await expect(qtyOf(page, 'شامپۆی ناوخۆ')).toHaveText('4');

  // The scanner's Enter arrives late (after the scan already ended): sold once,
  // and the payment window does not open.
  for (const ch of '4006381333932') await page.keyboard.press(`Digit${ch}`);
  await page.waitForTimeout(160);
  await page.keyboard.press('Enter');
  await expect(qtyOf(page, 'شامپۆی ناوخۆ')).toHaveText('5');
  await page.waitForTimeout(300);
  await expect(page.locator('.overlay')).toHaveCount(0);

  // CR+LF: two Enters, still one item and no payment window.
  await scan(page, '4006381333932');
  await page.keyboard.press('Enter');
  await expect(qtyOf(page, 'شامپۆی ناوخۆ')).toHaveText('6');
  await page.waitForTimeout(300);
  await expect(page.locator('.overlay')).toHaveCount(0);

  // Registered as UPC-A, scanned as EAN-13.
  await scan(page, '036000291452');
  await addUnknown(page, 'ئاوی بچووک', '250');
  await scan(page, '0036000291452');
  await expect(qtyOf(page, 'ئاوی بچووک')).toHaveText('2');

  // Nothing left behind in the scan field.
  await expect(page.locator('.scan-box input')).toHaveValue('');
  expect(errors).toEqual([]);
});
