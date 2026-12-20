import { expect, test } from '@playwright/test';

test('cranes scroll with the expanded sidebar and leave the server footer in place', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1200, height: 540 });
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  const scene = page.getByTestId('sidebar-cranes');
  const footer = page.getByLabel('Server settings');
  await expect(footer).toBeVisible();
  await expect(scene).toBeAttached();
  await expect(scene).not.toBeInViewport();
  const fixed = await footer.boundingBox();
  await scene.scrollIntoViewIfNeeded();
  await expect(scene).toBeInViewport({ ratio: 0.99 });
  expect(await footer.boundingBox()).toEqual(fixed);
  await page.getByLabel('Collapse sidebar').click();
  await expect(scene).toHaveCount(0);
  await page.getByLabel('Expand sidebar').click();
  await page.setViewportSize({ width: 1200, height: 1600 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(scene).toBeInViewport();
  await expect.poll(async () => {
    const box = await scene.boundingBox();
    return Math.abs(box!.y + box!.height - (await footer.boundingBox())!.y);
  }).toBeLessThan(2);
});
