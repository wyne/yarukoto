import { expect, test } from '@playwright/test';

test.use({ timezoneId: 'UTC', locale: 'en-US' });

test('the last daily check-in folds one crane and the collection follows corrections', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Thursday. Stretch is done, water is at five of eight, and Gym can wait.
  await page.clock.setFixedTime(new Date('2026-12-17T12:00:00Z'));
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  await page.getByText('Habits', { exact: true }).first().click();

  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const today = (name: string) => page.getByRole('checkbox', { name: name + ', today', exact: true });
  const collection = button('View monthly crane collection');
  const thursday = button('Thursday, December 17, 2026');
  await expect(collection).toBeVisible();
  await today('Read 20 pages').click();
  await today('Water the plants').click();
  await today('Drink water').click();
  await today('Drink water').click();
  await expect(page.getByText('3 of 4 complete')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('checkbox', { name: 'Drink water', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/partial-fold.png' });

  await page.getByRole('checkbox', { name: 'Drink water', exact: true }).click();
  await expect(button('Back to Habits')).toBeVisible();
  await expect(page.getByText('All 4 habits complete')).toBeVisible();
  await expect(page.getByTestId('perfect-day')).toHaveCSS('opacity', '1');
  await expect(button('View collection')).toHaveCount(0);
  await expect(button('Replay fold')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /paper sounds/ })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/perfect-day.png' });
  await button('Dip the crane in the water').click();
  await page.mouse.move(190, 250);
  await page.mouse.down();
  await page.mouse.move(190, 410, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByTestId('perfect-day')).toHaveCount(0);
  await collection.click();
  await expect(thursday).toHaveCount(1);
  await page.screenshot({ path: 'test-results/collection.png' });
  const tuesday = button('Tuesday, December 15, 2026');
  await tuesday.click();
  await expect(page.getByText(/^Tuesday, December 15$/i)).toBeVisible();
  await thursday.click();
  await button('Previous month').click();
  await expect(page.getByText('November 2026')).toBeVisible();
  await button('Next month').click();
  await expect(thursday).toHaveCount(1);
  await button('View day').click();
  await expect(button('Back to collection')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(thursday).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(collection).toBeVisible();
  await page.getByRole('checkbox', { name: 'Drink water', exact: true }).click();
  await expect(page.getByText('3 of 4 complete')).toBeVisible();
  await collection.click();
  await expect(button('Previous month')).toBeVisible();
  await expect(thursday).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a detail check-in can finish the day with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.clock.setFixedTime(new Date('2026-12-17T12:00:00Z'));
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  await page.getByText('Habits', { exact: true }).first().click();
  await page.getByRole('checkbox', { name: 'Read 20 pages, today' }).click();
  await page.getByRole('checkbox', { name: 'Water the plants, today' }).click();
  await page.getByText('Drink water', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Thu, Dec 17', exact: true }).click();
  const reward = page.getByTestId('perfect-day');
  await expect(reward).toBeVisible();
  await expect(reward).toHaveCSS('opacity', '1', { timeout: 700 });
  await expect(page.getByText('All 4 habits complete')).toBeVisible();
  await page.setViewportSize({ width: 375, height: 667 });
  await page.screenshot({ path: 'test-results/reduced-motion.png' });
  await page.getByRole('button', { name: 'Back to Habits' }).click();
  await page.getByRole('button', { name: 'View monthly crane collection' }).click();
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByText('November 2026')).toBeVisible();
  await expect(page.getByRole('button', { name: 'View day' })).toBeVisible();
  await page.screenshot({ path: 'test-results/previous-month.png' });
});
