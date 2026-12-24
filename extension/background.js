import { captureClick } from './capture.js';

/** How long the popup gets to pick up a right-click before a window opens instead. */
const POPUP_GRACE_MS = 1000;

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'add',
      title: 'Add to Yarukoto',
      contexts: ['page', 'selection', 'link'],
    });
  });
  if (reason === 'install') chrome.runtime.openOptionsPage();
});

/**
 * A right-click hands its capture to the popup through session storage, since
 * a popup opened from code can't be passed anything. Whether the popup opened
 * is judged by whether it took the capture: not every Chromium browser opens
 * one on request, and some say they did.
 */
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const pending = { ...(await captureClick(info, tab)), id: crypto.randomUUID() };
  await chrome.storage.session.set({ pending });
  try {
    await chrome.action.openPopup({ windowId: tab.windowId });
    await new Promise((resolve) => setTimeout(resolve, POPUP_GRACE_MS));
  } catch {
    // Handled below, along with a popup that never appeared.
  }
  const left = (await chrome.storage.session.get('pending')).pending;
  if (left?.id === pending.id) {
    await chrome.windows.create({ url: 'popup.html', type: 'popup', width: 380, height: 300 });
  }
});
