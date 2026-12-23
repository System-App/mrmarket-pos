import { expect, test } from '@playwright/test';

// On the shop's touchscreen the Windows keyboard must come up only when a
// person taps a text field, never when the system moves the focus itself.
test.use({ hasTouch: true });

test('touch keyboard only for a tapped field', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await page.getByText('دامەزراندنی سیستەمی نوێ').tap();

  const field = page.locator('input[type=text], input:not([type])').first();
  await expect(field).toBeVisible();
  const mode = () => field.evaluate((el) => el.getAttribute('inputmode'));

  // Focus moved by the system: keyboard stays closed.
  await field.evaluate((el: HTMLInputElement) => el.focus());
  expect(await mode()).toBe('none');

  // The person taps the field: keyboard allowed.
  await field.tap();
  expect(await mode()).toBeNull();
  await field.pressSequentially('MR');
  await expect(field).toHaveValue(/MR$/);

  // Focus leaves and comes back by itself: closed again.
  await page.locator('h1, h2').first().tap();
  expect(await mode()).toBe('none');
  await field.evaluate((el: HTMLInputElement) => el.focus());
  expect(await mode()).toBe('none');

  // A field with its own keyboard layout gets it back when tapped.
  const own = await page.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'kb-own';
    input.setAttribute('inputmode', 'decimal');
    document.body.prepend(input);
    input.focus();
    return input.getAttribute('inputmode');
  });
  expect(own).toBe('none');
  await page.locator('#kb-own').tap();
  expect(await page.locator('#kb-own').getAttribute('inputmode')).toBe('decimal');

  // A mouse click does not count as a tap (a mouse never brings the keyboard).
  await page.locator('h1, h2').first().click();
  expect(await page.locator('#kb-own').getAttribute('inputmode')).toBe('none');
  await page.locator('#kb-own').click();
  expect(await page.locator('#kb-own').getAttribute('inputmode')).toBe('none');

  expect(errors).toEqual([]);
});
