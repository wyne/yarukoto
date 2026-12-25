/**
 * What gets captured from a page, and how it becomes a task. Nothing here
 * touches the network; see `server.js` for that.
 */

/** Enough for a long passage without turning a whole selected page into a note. */
const MAX_QUOTE = 5000;

const isWeb = (url) => /^https?:\/\//i.test(url ?? '');

/** A title is one line, whatever the page put in it. */
export const oneLine = (text) => (text ?? '').replace(/\s+/g, ' ').trim();

/** The page's address, with any selected text quoted under it. */
export function notesFor({ url, quote }) {
  const parts = [];
  if (isWeb(url)) parts.push(url);
  let text = (quote ?? '').trim();
  if (text.length > MAX_QUOTE) text = `${text.slice(0, MAX_QUOTE).trimEnd()}…`;
  if (text) {
    parts.push(
      text
        .split(/\r?\n/)
        .map((line) => `> ${line.trim()}`.trimEnd())
        .join('\n')
    );
  }
  return parts.join('\n\n');
}

/** Runs in the page. Self-contained, because only its source is sent there. */
function readPage(linkUrl) {
  const link = linkUrl ? [...document.links].find((a) => a.href === linkUrl && a.textContent.trim()) : null;
  return { selection: String(getSelection() ?? ''), linkText: link?.textContent ?? '' };
}

/** Pages an extension may not read, such as the browser's own, read as empty. */
async function askPage(tab, linkUrl = '') {
  try {
    const [answer] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: readPage,
      args: [linkUrl],
    });
    return answer?.result ?? { selection: '', linkText: '' };
  } catch {
    return { selection: '', linkText: '' };
  }
}

/** The page in front: its title, address and any selected text. */
export async function captureTab(tab) {
  if (!tab) return { title: '', url: '', quote: '' };
  const { selection } = await askPage(tab);
  return { title: oneLine(tab.title), url: tab.url ?? '', quote: selection };
}

/** What was right-clicked: a link on its own, or else the page and its selection. */
export async function captureClick(info, tab) {
  if (info.linkUrl && !info.selectionText) {
    const { linkText } = await askPage(tab, info.linkUrl);
    return { title: oneLine(linkText) || info.linkUrl, url: info.linkUrl, quote: '' };
  }
  const page = await captureTab(tab);
  // A selection inside a frame is only in the click, with its line breaks flattened.
  return { ...page, url: page.url || info.pageUrl || '', quote: page.quote || info.selectionText || '' };
}
