import { expect, Page, test } from '@playwright/test';

test.use({ timezoneId: 'UTC', locale: 'en-US' });

/** Today's seven sample tasks, finished from the keyboard a minute apart, ending at 6:42 PM. */
async function finishToday(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-17T18:30:00Z'));
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  await page.getByLabel('Agenda', { exact: true }).click();
  await expect(page.getByText('Pay rent', { exact: true })).toBeVisible();
  await page.getByPlaceholder('Add a task to Today').click();
  await page.keyboard.press('Escape');
  for (let i = 0; i < 7; i++) {
    await expect(page.getByText('Today is sealed.')).toHaveCount(0);
    await page.clock.setFixedTime(new Date(Date.UTC(2026, 11, 17, 18, 36 + i)));
    await page.keyboard.press('g');
    await page.keyboard.press('g');
    await page.keyboard.press('ControlOrMeta+Enter');
  }
}

test('finishing the last task on the Agenda seals the day', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await finishToday(page);

  const sealed = page.getByText('Today is sealed.');
  const seal = page.getByLabel(/^Today is sealed\. 8 of 8 · finished 6:42 PM/);
  await expect(seal).toBeVisible();
  // The words come last, once the stamp has landed.
  const words = sealed.locator('..');
  await expect(words).not.toHaveCSS('opacity', '1');
  await page.waitForTimeout(900);
  await page.screenshot({ path: 'test-results/seal-stamping.png' });
  await expect(words).toHaveCSS('opacity', '1', { timeout: 5000 });
  await page.screenshot({ path: 'test-results/seal-done.png' });
  await expect(page.getByLabel('Thursday, today, sealed')).toBeVisible();

  // A task coming back unseals today.
  await page.getByText('Undo', { exact: true }).click();
  await expect(sealed).toHaveCount(0);
  await expect(page.getByLabel('Thursday, today, sealed')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('under Reduce Motion the seal is already stamped', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await finishToday(page);
  await expect(page.getByText('Today is sealed.').locator('..')).toHaveCSS('opacity', '1', { timeout: 100 });
});
