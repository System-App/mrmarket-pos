import { expect, test } from '@playwright/test';

// A scan into a focused field: the scanner's keys are held back, so the field
// (and the screen around it) changes at most twice per scan instead of once per
// digit. Fast typing by a person still lands in the field, in order.
test('scanner keys stay out of the field, typing does not', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.getByText('دامەزراندنی سیستەمی نوێ').click();
  const field = page.locator('input[type=text], input:not([type])').first();
  await field.fill('');
  await field.focus();
  await field.evaluate((el) => {
    (window as unknown as { inputs: number }).inputs = 0;
    el.addEventListener('input', () => (window as unknown as { inputs: number }).inputs++);
  });
  const inputs = () => page.evaluate(() => (window as unknown as { inputs: number }).inputs);

  // 40 scans in a row, as fast as a scanner sends them.
  for (let i = 0; i < 40; i++) {
    for (const d of '6261001002002') await page.keyboard.press(`Digit${d}`);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(300);
  await expect(field).toHaveValue('');
  expect(await inputs()).toBeLessThanOrEqual(80);

  // Typed by a person, fast and in Kurdish: every letter arrives, in order.
  await field.pressSequentially('نانی سەمون');
  await expect(field).toHaveValue('نانی سەمون');
  await page.keyboard.press('Space');
  await page.keyboard.type('abc');
  await expect(field).toHaveValue('نانی سەمون abc');

  // A scan in the middle of typed text leaves the text as it was.
  for (const d of '6261001002002') await page.keyboard.press(`Digit${d}`);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await expect(field).toHaveValue('نانی سەمون abc');
  expect(errors).toEqual([]);
});
