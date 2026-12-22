import { expect, test } from '@playwright/test';

test('paper belongs to each list and the layout applies across lists on this device', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 800 });
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  const header = page.getByTestId('list-paper-header');
  const cover = page.getByTestId('list-paper-cover');
  const engineering = page.getByLabel('Engineering', { exact: true });
  await engineering.click();
  await expect(header).toBeVisible();
  await page.getByLabel('Washi paper: River').click();
  await page.getByLabel('Use Jade paper').click();
  await expect(page.getByLabel('Use Jade paper')).toBeChecked();
  await expect(page.getByLabel('Washi paper: Jade')).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await page.getByLabel('Home', { exact: true }).click();
  await expect(page.getByLabel('Washi paper: Pine')).toBeVisible();
  await engineering.click();
  await expect(page.getByLabel('Washi paper: Jade')).toBeVisible();

  await page.getByLabel('Server settings').click();
  await page.getByRole('radio', { name: 'Notebook cover' }).click();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(cover).toBeVisible();
  await expect(header).toHaveCount(0);
  await page.getByLabel('Washi paper: Jade').click();
  await page.getByLabel('Use Plum paper').click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByLabel('Washi paper: Plum')).toBeVisible();

  await page.getByLabel('Home', { exact: true }).click();
  await expect(page.getByLabel('Washi paper: Pine')).toBeVisible();
  await expect(page).toHaveURL(/l-home/);
  await page.reload();
  await expect(cover).toBeVisible();
  await page.setViewportSize({ width: 360, height: 680 });
  await page.getByLabel('Washi paper: Pine').click();
  await expect(page.getByLabel('Use Ink paper')).toBeInViewport();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(page.getByPlaceholder(/Add a task/)).toBeVisible();
});

test('creating and changing a paper syncs the list colour', async ({ page, request }) => {
  const token = 'e2e-token';
  const name = `Sketchbook ${Date.now()}`;
  await page.goto('/connect');
  await page.getByText('Use an access token', { exact: true }).click();
  await page.getByPlaceholder('Access token').fill(token);
  await page.getByText('Connect', { exact: true }).click();
  await page.getByText('New list', { exact: true }).click();
  await page.getByPlaceholder('List name').fill(name);
  await page.getByLabel('Use Ginkgo paper').click();
  await page.getByText('Create', { exact: true }).click();
  await page.getByLabel(name, { exact: true }).click();

  const storedColor = async () => {
    const response = await request.get('/api/v1/sync', { headers: { Authorization: `Bearer ${token}` } });
    expect(response.ok()).toBe(true);
    return (await response.json()).lists.find((list: { name: string }) => list.name === name)?.color;
  };
  await expect.poll(storedColor).toBe('#DB8A00');
  await page.getByLabel('Washi paper: Ginkgo').click();
  await page.getByLabel('Use Iris paper').click();
  await expect.poll(storedColor).toBe('#8A5FD6');
});
