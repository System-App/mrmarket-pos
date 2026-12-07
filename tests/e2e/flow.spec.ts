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

test('first day at MR Market', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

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
  await page.getByRole('button', { name: '5,000', exact: true }).click();
  await page.getByRole('button', { name: /تەواوکردنی فرۆشتن/ }).click();
  await expect(page.getByText('باقی بۆ کڕیار')).toBeVisible();
  await expect(page.locator('.done-change, .sale-done')).toContainText('500');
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
