import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BrowserContext, chromium, expect, Page, test as base, Worker } from '@playwright/test';

const TOKEN = 'e2e-token';
const SOURCE = path.resolve(__dirname, '../../extension');

/**
 * A browser with the extension installed. The copy it loads already holds the
 * permission for the test server, because the browser's own prompt for one
 * can't be answered from a test.
 */
const test = base.extend<{ context: BrowserContext; worker: Worker }>({
  context: async ({ baseURL }, use) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yarukoto-extension-'));
    const extension = path.join(dir, 'extension');
    fs.cpSync(SOURCE, extension, { recursive: true });
    const manifestPath = path.join(extension, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.host_permissions = ['http://127.0.0.1/*'];
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    const context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
      channel: 'chromium',
      baseURL,
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    await use(context);
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  },
  worker: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    // Installing opens the extension's page, in whichever blank tab is in front.
    // Let it land before a test opens a tab, or it takes that one over.
    const options = extensionPage(worker, 'options.html');
    await expect.poll(() => context.pages().some((page) => page.url() === options)).toBe(true);
    await use(worker);
  },
});

const extensionPage = (worker: Worker, name: string) => new URL(name, worker.url()).href;

async function openDevices(page: Page): Promise<void> {
  await page.goto('/connect');
  await page.getByText('Use an access token', { exact: true }).click();
  await page.getByPlaceholder('Access token').fill(TOKEN);
  await page.getByText('Connect', { exact: true }).click();
  await expect(page.getByPlaceholder(/Add a task/)).toBeVisible();
  await page.getByLabel('Server settings').click();
  await page.getByRole('tab', { name: 'Household' }).click();
}

/**
 * Captures the page at `url` and hands it to the popup the way a right-click
 * does. The popup opens in a tab: one over the toolbar is out of a test's reach.
 */
async function openPopup(context: BrowserContext, worker: Worker, options: Page, url: string): Promise<Page> {
  await options.evaluate(async (pageUrl) => {
    const { chrome } = globalThis as any;
    const { captureTab } = await import(chrome.runtime.getURL('capture.js'));
    const tab = (await chrome.tabs.query({})).find((t: { url?: string }) => t.url === pageUrl);
    await chrome.storage.session.set({ pending: await captureTab(tab) });
  }, url);
  const opened = context.waitForEvent('page');
  await worker.evaluate(() => (globalThis as any).chrome.tabs.create({ url: 'popup.html' }));
  return opened;
}

test('a code from Settings connects the extension, which files pages in the Inbox', async ({ context, worker, request }) => {
  const app = await context.newPage();
  await openDevices(app);
  await app.getByRole('button', { name: 'Connect browser extension' }).click();
  const code = await app.getByLabel('Connection code').innerText();

  const options = await context.newPage();
  await options.goto(extensionPage(worker, 'options.html'));
  await options.getByLabel('Connection code').fill('not a code');
  await options.getByRole('button', { name: 'Connect' }).click();
  await expect(options.getByRole('alert')).toContainText("isn't a connection code");
  await options.getByLabel('Connection code').fill(code);
  await options.getByRole('button', { name: 'Connect' }).click();
  await expect(options.getByRole('heading', { name: 'Connected' })).toBeVisible();
  await expect(app.getByText('The browser extension is connected.')).toBeVisible();

  // A page with a messy title and a selection.
  const article = await context.newPage();
  await article.goto('/api/v1/health?page=article');
  await article.evaluate(() => {
    document.title = 'An  article !high';
    document.body.innerHTML = '<p>First line</p><p>Second line</p>';
    getSelection()!.selectAllChildren(document.body);
  });
  const popup = await openPopup(context, worker, options, article.url());
  const title = popup.getByLabel('Add to Inbox');
  await expect(title).toHaveValue('An article !high');
  await expect(title).toBeFocused();
  const name = `Read this !high ${Date.now()}`;
  // Typing replaces the page's title, which starts out selected.
  await popup.keyboard.type(name);
  const closed = popup.waitForEvent('close');
  await popup.keyboard.press('Enter');
  await closed;

  const headers = { Authorization: `Bearer ${TOKEN}` };
  const { tasks } = await (await request.get('/api/v1/tasks?listId=inbox', { headers })).json();
  const task = tasks.find((t: { title: string }) => t.title === name);
  expect(task.priority).toBe('none');
  expect(task.notes).toBe(`${article.url()}\n\n> First line\n>\n> Second line`);

  // Signed out from the app, the extension says so and asks to be connected again.
  const { devices } = await (await request.get('/api/v1/household', { headers })).json();
  const device = devices.find((d: { name: string }) => d.name === 'Browser extension');
  await request.delete(`/api/v1/devices/${device.id}`, { headers });
  const after = await openPopup(context, worker, options, article.url());
  await after.getByRole('button', { name: 'Add' }).click();
  await expect(after.getByText(/signed out of Yarukoto/)).toBeVisible();
  await expect(options.getByRole('heading', { name: 'Connect to Yarukoto' })).toBeVisible();
});
