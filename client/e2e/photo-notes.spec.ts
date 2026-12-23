import { test, expect } from '@playwright/test';
import path from 'node:path';

test.skip(process.env.EXPO_PUBLIC_NOTES_PROTOTYPE !== '1', 'Requires the opt-in sample editor build');
test.use({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });

test('sample notes keep photos inside the editable text and discard them on task change', async ({ page }) => {
  await page.goto('/connect');
  await page.getByText('Explore with sample data').click();
  const quick = page.getByPlaceholder(/Add a task/);
  await quick.fill('Photo trial');
  await quick.press('Enter');
  await page.getByText('Photo trial', { exact: true }).first().click();
  const field = page.getByRole('textbox', { name: 'Photo notes', exact: true });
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
  expect(await image.first().evaluate(el => el.previousSibling?.textContent)).toBe('Before');
  expect(await image.last().evaluate(el => el.nextSibling?.textContent)).toBe('After');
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
  await expect(field).toHaveText('');
  await expect(image).toHaveCount(0);
});
