import { Linking } from 'react-native';
import { MarkdownIt } from 'react-native-markdown-renderer';

export const markdownParser = MarkdownIt({ html: false, linkify: true, typographer: true });

export interface NoteLink {
  label: string;
  url: string;
}

const isSafe = (url: string) => /^(https?:|mailto:)/i.test(url);

/** The links a note's preview would show, once per address, in the order written. */
export function noteLinks(markdown: string): NoteLink[] {
  const links = new Map<string, NoteLink>();
  for (const block of markdownParser.parse(markdown, {})) {
    let open: NoteLink | null = null;
    for (const token of block.children ?? []) {
      if (token.type === 'link_open') open = { label: '', url: token.attrGet('href') ?? '' };
      else if (token.type === 'link_close') {
        if (open && isSafe(open.url) && !links.has(open.url)) {
          links.set(open.url, { ...open, label: open.label.trim() || open.url });
        }
        open = null;
      } else if (open) open.label += token.content;
    }
  }
  return [...links.values()];
}

export function openSafeLink(url: string): boolean {
  if (!isSafe(url)) return false;
  void Linking.openURL(url).catch(() => undefined);
  return true;
}
