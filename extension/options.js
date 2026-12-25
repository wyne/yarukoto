import { claim, forgetConnection, getConnection, parseCode, signOut } from './server.js';

const $ = (id) => document.getElementById(id);
const message = $('message');

async function render() {
  const connection = await getConnection();
  $('connect').hidden = !!connection;
  $('connected').hidden = !connection;
  if (!connection) {
    $('code').focus();
    return;
  }
  const { host } = new URL(connection.serverUrl);
  $('who').textContent = connection.name ? `Adding to ${connection.name}'s Inbox on ${host}.` : `Adding to your Inbox on ${host}.`;
  const [action] = (await chrome.commands.getAll()).filter((c) => c.name === '_execute_action');
  // Left unassigned when something else in the browser already has the keys.
  $('with-shortcut').hidden = !action?.shortcut;
  $('shortcut').textContent = action?.shortcut ?? '';
}

$('connect').addEventListener('submit', async (e) => {
  e.preventDefault();
  message.textContent = '';
  const code = parseCode($('code').value);
  if (!code) {
    message.textContent = "That isn't a connection code. Copy it from Settings → Household in Yarukoto.";
    return;
  }
  $('go').disabled = true;
  try {
    // First, while the click still counts as one, and before the code is spent.
    const allowed = await chrome.permissions.request({ origins: [code.origin] });
    if (!allowed) {
      message.textContent = "The extension needs your browser's permission to reach your server. The code still works, so try again.";
      return;
    }
    await claim(code);
    $('code').value = '';
  } catch (err) {
    message.textContent = err.message;
  } finally {
    $('go').disabled = false;
  }
  await render();
});

$('disconnect').addEventListener('click', async () => {
  const connection = await getConnection();
  $('disconnect').disabled = true;
  message.textContent = '';
  try {
    await signOut(connection);
  } catch (err) {
    // Already signed out is what was wanted.
    if (!err.signedOut) {
      message.textContent = "Disconnected here, but your server couldn't be told. Sign this browser out under Devices in Yarukoto.";
    }
  }
  await forgetConnection();
  await chrome.permissions.remove({ origins: [connection.origin] }).catch(() => {});
  $('disconnect').disabled = false;
  await render();
});

// The popup forgets a connection the server has ended.
chrome.storage.onChanged.addListener((changes) => {
  if (changes.connection) render();
});

await render();
