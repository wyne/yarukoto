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

test('formatted notes keep Markdown through heading edits and the clipboard, and open links', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  const quick = page.getByPlaceholder(/Add a task/);
  await quick.fill('Clipboard trial');
  await quick.press('Enter');
  await page.getByText('Clipboard trial', { exact: true }).first().click();
  const source = page.getByPlaceholder('Add notes with Markdown…');
  const field = page.getByRole('textbox', { name: 'Task notes' });
  // The editor hears about a caret move from the browser a moment after the key,
  // so let it catch up before the next one.
  const keys = async (...names: string[]) => {
    for (const name of names) {
      await page.keyboard.press(name);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
  };
  /** Runs an edit from the start of the note, and returns the Markdown it leaves. */
  const edit = async (markdown: string, action: () => Promise<unknown>) => {
    await page.getByRole('button', { name: 'Edit Markdown source' }).click();
    await source.fill(markdown);
    await page.getByRole('button', { name: 'Use formatted editor' }).click();
    await field.focus();
    await keys('ControlOrMeta+a', 'ArrowLeft');
    await action();
    await page.getByRole('button', { name: 'Edit Markdown source' }).click();
    const result = await source.inputValue();
    await page.getByRole('button', { name: 'Use formatted editor' }).click();
    return result;
  };
  const copied = () => page.evaluate(() => navigator.clipboard.readText());

  expect(await edit('# Plan\nbody', () => page.keyboard.type('My '))).toBe('# My Plan\nbody');
  expect(await edit('# A **b** c', async () => {
    await keys('ArrowRight', 'ArrowRight');
    await page.keyboard.type('X');
  })).toBe('# A X**b** c');

  const note = '# Plan\n[Go](https://example.org "keep")\n\nend';
  expect(await edit(note, async () => {
    await keys('ControlOrMeta+a', 'ControlOrMeta+x');
    await expect.poll(copied).toBe('Plan\nGo\n\nend');
    await keys('ControlOrMeta+v');
  })).toBe(note);
  // The same numbers mean other links in another note, so only the text carries over.
  expect(await edit('[Other](https://example.com)', () => keys('ControlOrMeta+v')))
    .toBe('Plan\nGo\n\nend[Other](https://example.com)');

  expect(await edit('# Plan\nbody', async () => {
    for (let i = 0; i < 4; i++) await keys('Shift+ArrowRight');
    await keys('ControlOrMeta+c', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ControlOrMeta+v');
  })).toBe('# Plan\nbPlanody');

  await page.evaluate(() => navigator.clipboard.writeText('one\n\ntwo\nthree\n\n- a'));
  expect(await edit('', () => keys('ControlOrMeta+v'))).toBe('one\n\ntwo\nthree\n\n- a');
  await page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
    'text/html': new Blob(['<p>one</p><p>two</p>'], { type: 'text/html' }),
    'text/plain': new Blob(['one\n\ntwo'], { type: 'text/plain' }),
  })]));
  expect(await edit('', () => keys('ControlOrMeta+v'))).toBe('one\n\ntwo');

  await context.route('https://example.org/**', route => route.fulfill({ body: 'opened' }));
  await edit('[Go](https://example.org/go "keep") now', async () => undefined);
  const chip = context.waitForEvent('page');
  await page.getByRole('link', { name: 'Open Go' }).click();
  await expect.poll(async () => (await chip).url()).toBe('https://example.org/go');
  const click = context.waitForEvent('page');
  await field.locator('[data-link]').click({ modifiers: ['ControlOrMeta'] });
  await expect.poll(async () => (await click).url()).toBe('https://example.org/go');
});

test('a click opens a link once the note is focused, and a tap opens it before', async ({ page, browser }) => {
  const open = async (device: typeof page) => {
    await device.context().route('https://example.org/**', route => route.fulfill({ body: 'opened' }));
    await device.goto('/connect');
    await device.getByText('Explore with sample data').click();
    const quick = device.getByPlaceholder(/Add a task/);
    await quick.fill('Link trial');
    await quick.press('Enter');
    await device.getByText('Link trial', { exact: true }).first().click();
    await device.getByRole('button', { name: 'Edit Markdown source' }).click();
    await device.getByPlaceholder('Add notes with Markdown…').fill('Read https://example.org/bare, then [this](https://example.org/named).');
    await device.getByRole('button', { name: 'Use formatted editor' }).click();
    return device.getByRole('textbox', { name: 'Task notes' });
  };
  const field = await open(page);
  const link = field.locator('[data-link]');
  await expect(link).toHaveText(['https://example.org/bare', 'this']);
  await link.first().click();
  await expect(field).toBeFocused();
  expect(page.context().pages()).toHaveLength(1);
  for (const [index, path] of ['bare', 'named'].entries()) {
    const opened = page.context().waitForEvent('page');
    await link.nth(index).click();
    await expect.poll(async () => (await opened).url()).toBe(`https://example.org/${path}`);
    await (await opened).close();
  }
  // What opens is the address as it now reads, not as it was loaded.
  // The editor hears about a caret move from the browser a moment after the key,
  // and can put the caret back if a key follows a click too closely.
  const press = async (key: string) => {
    await page.keyboard.press(key);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  await expect(async () => {
    await press('ControlOrMeta+Home');
    expect(await page.evaluate(() => [getSelection()!.anchorNode?.textContent, getSelection()!.anchorOffset])).toEqual(['Read ', 0]);
  }).toPass();
  for (let i = 0; i < 'Read https://example.org/bare'.length; i++) await press('ArrowRight');
  await page.keyboard.type('foot');
  await expect(field).toContainText('https://example.org/barefoot,');
  const edited = page.context().waitForEvent('page');
  await link.first().click();
  await expect.poll(async () => (await edited).url()).toBe('https://example.org/barefoot');

  const phone = await browser.newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 1400, height: 900 }, hasTouch: true });
  try {
    const other = await phone.newPage();
    const notes = await open(other);
    const opened = phone.waitForEvent('page');
    await notes.locator('[data-link]').last().tap();
    await expect.poll(async () => (await opened).url()).toBe('https://example.org/named');
    await expect(notes).not.toBeFocused();
    await notes.focus();
    await notes.locator('[data-link]').last().tap();
    await other.waitForTimeout(300);
    expect(phone.pages()).toHaveLength(2);
  } finally {
    await phone.close();
  }
});
