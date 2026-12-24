import { captureTab, notesFor, oneLine } from './capture.js';
import { addTask, forgetConnection, getConnection } from './server.js';

/** Long enough to read "Added to Inbox", short enough not to wait for. */
const DONE_MS = 900;

const $ = (id) => document.getElementById(id);
const form = $('add');
const title = $('title');
const save = $('save');

function show(id) {
  form.hidden = id !== 'add';
  $('connect').hidden = id !== 'connect';
}

function askToConnect(text) {
  if (text) $('connect-text').textContent = text;
  show('connect');
  $('open-options').focus();
}

/** The right-click that opened this, if one did; otherwise the page in front. */
async function whatToAdd() {
  const { pending } = await chrome.storage.session.get('pending');
  if (pending) {
    await chrome.storage.session.remove('pending');
    return pending;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return captureTab(tab);
}

function describe({ url, quote }) {
  let host = '';
  try {
    host = new URL(url).host;
  } catch {
    // Nothing to name.
  }
  return [host, oneLine(quote) && `“${oneLine(quote)}”`].filter(Boolean).join(' · ');
}

const [capture, connection] = await Promise.all([whatToAdd(), getConnection()]);
let busy = false;

$('open-options').addEventListener('click', async () => {
  await chrome.runtime.openOptionsPage();
  window.close();
});
$('cancel').addEventListener('click', () => window.close());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.isComposing) window.close();
});
title.addEventListener('keydown', (e) => {
  // Enter that accepts an input method's suggestion isn't meant for the form.
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  form.requestSubmit();
});
title.addEventListener('input', () => {
  save.disabled = busy || !title.value.trim();
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = oneLine(title.value);
  if (busy || !text) return;
  busy = true;
  save.disabled = true;
  title.readOnly = true;
  $('error').hidden = true;
  try {
    await addTask(connection, { title: text, notes: notesFor(capture) });
    show(null);
    $('done').textContent = 'Added to Inbox';
    setTimeout(() => window.close(), DONE_MS);
  } catch (err) {
    if (err.signedOut) {
      await forgetConnection();
      askToConnect(`${err.message} Connect it again to keep adding tasks.`);
      return;
    }
    busy = false;
    save.disabled = false;
    save.textContent = 'Try again';
    title.readOnly = false;
    title.focus();
    $('error').textContent = err.message;
    $('error').hidden = false;
  }
});

if (connection) {
  title.value = capture.title;
  $('source').textContent = describe(capture);
  save.disabled = !capture.title;
  show('add');
  title.focus();
  title.select();
} else {
  askToConnect();
}
