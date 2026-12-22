import { expect, test } from '@playwright/test';

test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });

test('swiping Plan columns moves one day at a time across a month boundary', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-31T12:00:00-05:00'));
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByText('Plan', { exact: true }).click();
  await page.getByLabel('Calendar view').click();
  await page.getByText('3 days', { exact: true }).click();

  const session = await page.context().newCDPSession(page);
  const swipe = async (dx: number, dy = 0) => {
    const x = dx < 0 ? 310 : 80;
    const y = 550;
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let i = 1; i <= 6; i++) {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: x + dx * i / 6, y: y + dy * i / 6 }],
      });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };

  const thursday = page.getByText('THU', { exact: true });
  const sunday = page.getByText('SUN', { exact: true });
  await expect(thursday).toBeVisible();
  await swipe(-230);
  await expect(sunday).toBeVisible();
  await expect(thursday).toHaveCount(0);
  await swipe(230);
  await expect(thursday).toBeVisible();
  await expect(sunday).toHaveCount(0);
});
