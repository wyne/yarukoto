import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1400, height: 900 } });

test('sample notes retain formatting and link destinations across task changes', async ({ page }) => {
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  const quick = page.getByPlaceholder(/Add a task/);
  await quick.fill('Formatting trial');
  await quick.press('Enter');
  const row = page.getByText('Formatting trial', { exact: true }).first();
  await row.click();
  const source = page.getByPlaceholder('Add notes with Markdown…');
  const markdown = page.getByRole('button', { name: 'Edit Markdown source' });
  await markdown.click();
  await expect(source).toBeEditable();
  await expect(page.getByRole('button', { name: 'Preview Markdown' })).toHaveCount(0);
  await source.fill('[Plan](https://example.org "keep") and __more__');
  await page.getByRole('button', { name: 'Use formatted editor' }).click();
  const field = page.getByRole('textbox', { name: 'Task notes' });
  await field.locator('[data-link]').click();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('x');
  await expect(field.locator('[data-link]')).toHaveText('Pxlan');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(field.locator('[data-link]')).toHaveText('Plan');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(field.locator('[data-link]')).toHaveText('Pxlan');
  await page.getByText('Close', { exact: true }).click();
  await expect(field).toBeHidden();
  await row.click();
  await expect(field.locator('strong')).toHaveText('more');
  await markdown.click();
  await expect(source).toHaveValue('[Pxlan](https://example.org "keep") and __more__');
});

test('formatted edits and Markdown source share one saved note', async ({ page, request }) => {
  const title = `Formatted ${Date.now()}`;
  const headers = { Authorization: 'Bearer e2e-token' };
  const markdown = [
    '# Plan', 'Keep __these__ *styles* and [this link](https://example.org "title").',
    '![alt](https://example.org/image.png)', '', '```js', '**literal**', '```', '', 'Next',
  ].join('\n');
  const created = await request.post('/api/v1/tasks', { headers, data: { title, notes: markdown } });
  expect(created.ok()).toBe(true);
  const { task } = await created.json();
  await page.goto('/connect');
  await page.getByText('Use an access token', { exact: true }).click();
  await page.getByPlaceholder('Access token').fill('e2e-token');
  await page.getByText('Connect', { exact: true }).click();
  const row = page.getByText(title, { exact: true }).first();
  await row.click();
  const field = page.getByRole('textbox', { name: 'Task notes', exact: true });
  await expect(field.locator('strong')).toHaveText('these');
  await expect(field.locator('em')).toHaveText('styles');
  await expect(field.locator('[data-link]')).toHaveText('this link');
  await expect(field.locator('img')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add photos' })).toBeVisible();
  await field.getByText('Next', { exact: true }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' ');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('step');
  await expect(field.locator('strong').last()).toHaveText('step');
  await page.getByRole('button', { name: 'Edit Markdown source' }).click();
  const source = page.getByPlaceholder('Add notes with Markdown…');
  await expect(source).toHaveValue(markdown + ' **step**');
  const revised = markdown.replace('__these__', '__original__') + ' **step**';
  await source.fill(revised);
  await page.getByRole('button', { name: 'Use formatted editor' }).click();
  await expect(field.locator('strong')).toHaveText(['original', 'step']);
  await page.getByText('Close', { exact: true }).click();
  await expect.poll(async () => {
    const response = await request.get('/api/v1/sync', { headers });
    return (await response.json()).tasks.find((t: { id: string }) => t.id === task.id)?.notes;
  }).toBe(revised);
  await page.reload();
  await row.click();
  await expect(field.locator('strong')).toHaveText(['original', 'step']);
});

test('column shortcuts select in notes and move the card after Escape', async ({ page, request }) => {
  const headers = { Authorization: 'Bearer e2e-token' };
  const now = new Date().toISOString();
  const id = `column-notes-${Date.now()}`;
  const title = `Select text ${id}`;
  const name = `Columns ${id}`;
  const response = await request.post('/api/v1/sync', {
    headers,
    data: {
      lists: [{ id, name, color: '#4A7BF7', folderId: null, order: -1, updatedAt: now }],
      tasks: [{
        id: `${id}-card`, title, listId: id, priority: 'medium', notes: 'Select',
        tags: [], reminders: [], subtasks: [], completed: false, order: 0, createdAt: now, updatedAt: now,
      }],
      viewPrefs: [{
        id: `inbox:list:${id}`, groupBy: 'priority', sortBy: 'manual', layout: 'board', arrangements: {}, updatedAt: now,
      }],
    },
  });
  expect(response.ok()).toBe(true);
  await page.goto('/connect');
  await page.getByText('Use an access token', { exact: true }).click();
  await page.getByPlaceholder('Access token').fill('e2e-token');
  await page.getByText('Connect', { exact: true }).click();
  await page.getByLabel(name, { exact: true }).click();
  await page.getByRole('button', { name: 'Fold Medium' }).waitFor();
  await page.getByPlaceholder(`Add a task to ${name}…`).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator(`input[value="${title}"]`)).toBeFocused();
  await page.keyboard.press('Tab');
  const field = page.getByRole('textbox', { name: 'Task notes' });
  await expect(field).toBeFocused();
  const selection = () => page.evaluate(() => window.getSelection()?.toString());
  for (const [towards, back] of [['Right', 'Left'], ['Left', 'Right']]) {
    for (let i = 0; i < 6; i++) await page.keyboard.press('Arrow' + towards);
    await page.keyboard.press('ControlOrMeta+Shift+Arrow' + back);
    await expect.poll(selection).toBe('Select');
    await expect(field).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(field).not.toBeFocused();
  const priority = async () => {
    const batch = await (await request.get('/api/v1/sync', { headers })).json();
    return batch.tasks.find((t: { id: string }) => t.id === `${id}-card`)?.priority;
  };
  await page.keyboard.press('ControlOrMeta+Shift+ArrowRight');
  await expect.poll(priority).toBe('low');
  await page.keyboard.press('ControlOrMeta+Shift+ArrowLeft');
  await expect.poll(priority).toBe('medium');
});
