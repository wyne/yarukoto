import { expect, test, type Page } from '@playwright/test';

test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });

const openPlan = async (page: Page) => {
  await page.clock.install({ time: new Date('2026-12-16T12:00:00-05:00') });
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByText('Plan', { exact: true }).click();
};

const dragHandle = async (page: Page, name: string, dy: number) => {
  const box = (await page.getByRole('button', { name }).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 8 });
  await page.mouse.up();
};

test('the handle under the calendar opens and closes the month by drag or click', async ({ page }) => {
  await openPlan(page);
  const showMonth = page.getByRole('button', { name: 'Show month' });
  const showWeek = page.getByRole('button', { name: 'Show week' });

  await dragHandle(page, 'Show month', 170);
  await expect(showWeek).toBeVisible();
  await expect(page.getByText('December 2026', { exact: true })).toBeVisible();
  await dragHandle(page, 'Show week', -170);
  await expect(showMonth).toBeVisible();
  await expect(page.getByText('Dec 13 – 19', { exact: true })).toBeVisible();

  await showMonth.click();
  await expect(showWeek).toBeVisible();
  await showWeek.click();
  await expect(showMonth).toBeVisible();
});

test('the month closes onto the current week after looking at another month', async ({ page }) => {
  await openPlan(page);
  await page.getByRole('button', { name: 'Show month' }).click();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('January 2027', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Previous', exact: true }).click();
  await expect(page.getByText('December 2026', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Show week' }).click();
  await expect(page.getByText('Dec 13 – 19', { exact: true })).toBeVisible();
});
