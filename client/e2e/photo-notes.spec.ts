import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

test.use({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });

test('sample notes keep photos inside the editable text across task changes', async ({ page }) => {
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  const quick = page.getByPlaceholder(/Add a task/);
  await quick.fill('Photo trial');
  await quick.press('Enter');
  await page.getByText('Photo trial', { exact: true }).first().click();
  const field = page.getByRole('textbox', { name: 'Task notes', exact: true });
  await field.click();
  await page.keyboard.type('BeforeAfter');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  const image = field.locator('img[src^="blob:"]');
  const files = [path.resolve('assets/washi/ink-sample.jpg'), path.resolve('assets/washi/iris-sample.jpg')];
  const choose = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add photos' }).click();
  await (await choose).setFiles(files);
  await expect(image).toHaveCount(2);
  await expect(image.first()).toHaveAttribute('alt', 'ink-sample.jpg');
  await expect.poll(() => image.first().evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  expect(await image.first().evaluate(el => el.closest('.photo')!.previousSibling?.textContent)).toBe('Before');
  expect(await image.last().evaluate(el => el.closest('.photo')!.nextSibling?.textContent)).toBe('After');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(image).toHaveCount(0);
  await expect(field).toHaveText('BeforeAfter');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(image).toHaveCount(2);

  await image.last().dragTo(field, { targetPosition: { x: 1, y: 14 } });
  await expect(image).toHaveCount(2);
  await expect(image.first()).toHaveAttribute('alt', 'iris-sample.jpg');
  await expect(field).toHaveText('BeforeAfter');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(image.first()).toHaveAttribute('alt', 'ink-sample.jpg');

  const transfer = await page.evaluateHandle(async () => {
    const dt = new DataTransfer();
    const photo = document.querySelector<HTMLImageElement>('img[src^="blob:"]')!;
    const jpg = await (await fetch(photo.src)).blob();
    dt.items.add(new File([jpg], 'clipboard.jpg', { type: 'image/jpeg' }));
    return dt;
  });
  await field.evaluate((el, data) => el.dispatchEvent(new ClipboardEvent('paste', {
    clipboardData: data, bubbles: true, cancelable: true,
  })), transfer);
  await expect(image).toHaveCount(3);
  const rect = (await field.boundingBox())!;
  await field.dispatchEvent('dragover', { dataTransfer: transfer, clientX: rect.x + 2, clientY: rect.y + 18 });
  const ink = await field.evaluate(el => getComputedStyle(el).color);
  await expect(page.locator('.prosemirror-dropcursor-inline')).toHaveCSS('background-color', ink);
  await field.dispatchEvent('drop', { dataTransfer: transfer, clientX: rect.x + 2, clientY: rect.y + 18 });
  await expect(image).toHaveCount(4);
  await expect(image.first()).toHaveAttribute('alt', 'clipboard.jpg');
  await expect(field).toHaveText('BeforeAfter');
  await page.getByText('Close', { exact: true }).click();
  await expect(field).toBeHidden();
  await page.getByText('Photo trial', { exact: true }).first().click();
  await expect(field).toHaveText('BeforeAfter');
  await expect(image).toHaveCount(4);
});

test('offline photos survive reload, sync to a second device and follow removal', async ({ page, browser, request }) => {
  test.setTimeout(60000);
  const headers = { Authorization: 'Bearer e2e-token' };
  const title = `Offline note ${Date.now()}`;
  const created = await request.post('/api/v1/tasks', { headers, data: { title, notes: '__Before__' } });
  const { task } = await created.json();
  async function open(device: typeof page) {
    await device.goto('/connect');
    await device.getByText('Use an access token', { exact: true }).click();
    await device.getByPlaceholder('Access token').fill('e2e-token');
    await device.getByText('Connect', { exact: true }).click();
    await device.getByText(title, { exact: true }).first().click();
  }
  const serverNote = async () => {
    const batch = await (await request.get('/api/v1/sync', { headers })).json();
    return batch.tasks.find((t: { id: string }) => t.id === task.id).notes;
  };
  await open(page);
  let attempts = 0;
  await page.route('**/api/v1/note-photos*', route => { attempts++; return route.abort(); });
  const field = page.getByRole('textbox', { name: 'Task notes' });
  await field.click();
  await page.keyboard.press('End');
  const choose = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add photos' }).click();
  await (await choose).setFiles(path.resolve('assets/washi/ink-sample.jpg'));
  await expect(field.locator('img[src^="blob:"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Edit Markdown source' }).click();
  const source = page.getByPlaceholder('Add notes with Markdown…');
  await expect(source).toHaveValue(/!\[Photo\]\(yarukoto-photo:[a-f0-9-]{36}\)/);
  const markdown = await source.inputValue();
  expect(markdown).toContain('__Before__');
  expect(markdown.length).toBeLessThan(100);
  await page.getByText('Close', { exact: true }).click();
  await expect.poll(() => attempts, { timeout: 15000 }).toBeGreaterThan(0);
  expect(await serverNote()).toBe('__Before__');
  await page.reload();
  await page.getByText(title, { exact: true }).first().click();
  await expect(field.locator('img[src^="blob:"]')).toHaveCount(1);
  await page.unroute('**/api/v1/note-photos*');
  await page.getByText('Close', { exact: true }).click();
  await expect.poll(serverNote, { timeout: 20000 }).toBe(markdown);
  const other = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  try {
    await open(other);
    const otherField = other.getByRole('textbox', { name: 'Task notes' });
    await expect(otherField.locator('strong')).toHaveText('Before');
    await expect.poll(() => otherField.locator('img[src^="blob:"]').evaluateAll(imgs =>
      (imgs[0] as HTMLImageElement)?.naturalWidth ?? 0)).toBeGreaterThan(0);
    await other.getByRole('button', { name: 'Edit Markdown source' }).click();
    await other.getByPlaceholder('Add notes with Markdown…').fill('__Before__');
    await other.getByText('Close', { exact: true }).click();
    await expect.poll(serverNote).toBe('__Before__');
    const id = markdown.split('yarukoto-photo:')[1].slice(0, 36);
    expect((await request.get('/api/v1/note-photos', { headers, params: { taskId: task.id, id } })).status()).toBe(404);
  } finally {
    await other.close();
  }
});

test('a server without note photos keeps text editing and hides photo insertion', async ({ page }) => {
  await page.route('**/api/v1/health', async route => {
    const response = await route.fetch();
    const health = await response.json();
    await route.fulfill({ response, json: { ...health, features: health.features.filter((f: string) => f !== 'notePhotos') } });
  });
  await page.goto('/connect');
  await page.getByText('Use an access token', { exact: true }).click();
  await page.getByPlaceholder('Access token').fill('e2e-token');
  await page.getByText('Connect', { exact: true }).click();
  const quick = page.getByPlaceholder(/Add a task/);
  await quick.fill('Older server note');
  await quick.press('Enter');
  await page.getByText('Older server note', { exact: true }).first().click();
  const field = page.getByRole('textbox', { name: 'Task notes' });
  await field.click();
  await page.keyboard.type('Plain text');
  await expect(page.getByRole('button', { name: 'Add photos' })).toHaveCount(0);
  await expect(field).toHaveText('Plain text');
});

test('copied cells paste as text, and one unreadable image does not cost the others', async ({ page }) => {
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  const quick = page.getByPlaceholder(/Add a task/);
  await quick.fill('Paste trial');
  await quick.press('Enter');
  await page.getByText('Paste trial', { exact: true }).first().click();
  const field = page.getByRole('textbox', { name: 'Task notes', exact: true });
  const image = field.locator('img[src^="blob:"]');
  await field.focus();
  await field.evaluate(el => {
    const data = new DataTransfer();
    data.setData('text/plain', 'Apples 3');
    data.setData('text/html', '<table><tr><td>Apples</td><td>3</td></tr></table>');
    data.items.add(new File(['x'], 'cells.png', { type: 'image/png' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(field).toHaveText('Apples 3');
  await expect(image).toHaveCount(0);
  const photo = fs.readFileSync(path.resolve('assets/washi/ink-sample.jpg'));
  const choose = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add photos' }).click();
  await (await choose).setFiles([
    { name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('not an image') },
    { name: 'good.jpg', mimeType: 'image/jpeg', buffer: photo },
  ]);
  await expect(image).toHaveCount(1);
  await expect(image).toHaveAttribute('alt', 'good.jpg');
  await expect(page.getByText(/Couldn’t save the photo/)).toBeVisible();
});

test('a slow photo leaves the note editable, and a refused one still lets its text sync', async ({ page, request }) => {
  test.setTimeout(60000);
  const headers = { Authorization: 'Bearer e2e-token' };
  const title = `Slow photo ${Date.now()}`;
  const id = randomUUID();
  const marker = `![Photo](yarukoto-photo:${id})`;
  const jpeg = fs.readFileSync(path.resolve('assets/washi/ink-sample.jpg')).toString('base64');
  const { task } = await (await request.post('/api/v1/tasks', { headers, data: { title, notes: '' } })).json();
  await request.post('/api/v1/note-photos', { headers, data: { taskId: task.id, id, jpeg } });
  // The API returns only some fields, so send the synced row back whole.
  const { tasks } = await (await request.get('/api/v1/sync', { headers })).json();
  const row = tasks.find((t: { id: string }) => t.id === task.id);
  await request.post('/api/v1/sync', { headers, data: {
    tasks: [{ ...row, notes: `Shopping ${marker}`, updatedAt: new Date().toISOString() }], lists: [], folders: [], viewPrefs: [],
  } });
  const serverNote = async () => {
    const batch = await (await request.get('/api/v1/sync', { headers })).json();
    return batch.tasks.find((t: { id: string }) => t.id === task.id).notes as string;
  };
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/v1/note-photos*', async route => {
    if (route.request().method() === 'POST') return route.fulfill({ status: 413, body: 'Request Entity Too Large' });
    await held;
    return route.continue();
  });
  await page.goto('/connect');
  await page.getByText('Use an access token', { exact: true }).click();
  await page.getByPlaceholder('Access token').fill('e2e-token');
  await page.getByText('Connect', { exact: true }).click();
  await page.getByText(title, { exact: true }).first().click();
  await expect(page.getByText(/^Shopping/)).toBeVisible();
  const field = page.getByRole('textbox', { name: 'Task notes' });
  await expect(field).toContainText('Shopping');
  await expect(page.getByText('Loading photos…')).toBeVisible();
  await field.focus();
  await page.keyboard.press('Control+Home');
  await page.keyboard.type('Weekly ');
  release();
  await expect(page.getByText('Loading photos…')).toBeHidden();
  await expect(field).toContainText('Weekly Shopping');
  await field.blur();
  const image = field.locator('img[src^="blob:"]');
  await expect(image).toHaveCount(1);
  await expect(field).toHaveText('Weekly Shopping ');
  await expect.poll(serverNote, { timeout: 20000 }).toBe(`Weekly Shopping ${marker}`);

  const choose = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add photos' }).click();
  await (await choose).setFiles(path.resolve('assets/washi/iris-sample.jpg'));
  await expect(image).toHaveCount(2);
  await page.getByText('Close', { exact: true }).click();
  await expect.poll(async () => (await serverNote()).split('yarukoto-photo:').length, { timeout: 20000 }).toBe(3);
  await page.getByText(title, { exact: true }).first().click();
  await expect(page.getByText(/The server refused a photo/)).toBeVisible();
  await expect(image).toHaveCount(2);
});

test('a narrow photo gets its own line, and opens large with its details and a download', async ({ page }) => {
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  const quick = page.getByPlaceholder(/Add a task/);
  await quick.fill('Viewer trial');
  await quick.press('Enter');
  await page.getByText('Viewer trial', { exact: true }).first().click();
  const field = page.getByRole('textbox', { name: 'Task notes', exact: true });
  await field.click();
  await page.keyboard.type('BeforeAfter');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowLeft');
  const narrow = Buffer.from(await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 60;
    canvas.height = 90;
    canvas.getContext('2d')!.fillRect(0, 0, 60, 90);
    return canvas.toDataURL('image/png').split(',')[1];
  }), 'base64');
  const choose = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add photos' }).click();
  await (await choose).setFiles({ name: 'narrow.png', mimeType: 'image/png', buffer: narrow });
  const image = field.locator('img[src^="blob:"]');
  await expect(image).toHaveCount(1);
  const layout = () => field.evaluate(el => {
    const box = (text: string) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        if (walker.currentNode.textContent !== text) continue;
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        return range.getBoundingClientRect();
      }
      throw new Error(`No ${text}`);
    };
    const photo = el.querySelector('.photo img')!.getBoundingClientRect();
    return { above: photo.top - box('Before').bottom, below: box('After').top - photo.bottom, left: box('After').left - photo.left };
  });
  const joined = await layout();
  expect(joined.above).toBeGreaterThanOrEqual(0);
  expect(joined.below).toBeGreaterThanOrEqual(0);
  expect(joined.left).toBeCloseTo(0, 0);
  // Line breaks written around the photo add no blank lines.
  const height = (await field.boundingBox())!.height;
  await page.getByRole('button', { name: 'Edit Markdown source' }).click();
  const source = page.getByPlaceholder('Add notes with Markdown…');
  await source.fill((await source.inputValue()).replace('Before', 'Before\n').replace('After', '\nAfter'));
  await page.getByRole('button', { name: 'Use formatted editor' }).click();
  await expect(image).toHaveCount(1);
  expect(await layout()).toEqual(joined);
  expect((await field.boundingBox())!.height).toBeCloseTo(height, 0);

  await image.click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByText(/^JPEG · 60 × 90 · 1 KB$/)).toBeVisible();
  expect((await viewer.getByLabel('Photo', { exact: true }).boundingBox())!.height).toBeCloseTo(180, 0);
  const download = page.waitForEvent('download');
  await viewer.getByRole('button', { name: 'Download photo' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^photo-[a-f0-9]{8}\.jpg$/);
  expect(fs.readFileSync(await file.path()).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  await page.keyboard.press('Escape');
  await expect(viewer).toHaveCount(0);
  await expect(field).toBeVisible();
  await image.click();
  await viewer.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(viewer).toHaveCount(0);
  await expect(image).toHaveCount(1);
});
