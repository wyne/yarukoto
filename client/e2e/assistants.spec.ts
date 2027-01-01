import { expect, test } from '@playwright/test';

const TOKEN = 'e2e-token';

test('an assistant connected from Settings reaches /mcp until it is signed out', async ({ page, request }) => {
  await page.goto('/connect');
  await page.getByText('Use an access token', { exact: true }).click();
  await page.getByPlaceholder('Access token').fill(TOKEN);
  await page.getByText('Connect', { exact: true }).click();
  await expect(page.getByPlaceholder(/Add a task/)).toBeVisible();
  await page.getByLabel('Server settings').click();
  await page.getByRole('tab', { name: 'Household' }).click();
  await page.getByRole('button', { name: 'Connect an AI assistant…' }).click();
  await page.getByRole('button', { name: 'Create token' }).click();

  await expect(page.getByText(/^hermes mcp add yarukoto --url http.*\/mcp$/)).toBeVisible();
  const token = await page.getByText(/^yk_/).innerText();

  const listTools = () =>
    request.post('/mcp', {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream' },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
  expect((await listTools()).status()).toBe(200);
  await expect(page.getByText('"Hermes Agent" is connected.')).toBeVisible();

  await page.getByRole('tab', { name: 'Household' }).click();
  await page.getByRole('button', { name: 'Hermes Agent' }).click();
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Sign out…' }).click();
  await expect(page.getByRole('button', { name: 'Hermes Agent' })).toHaveCount(0);
  expect((await listTools()).status()).toBe(401);
});
