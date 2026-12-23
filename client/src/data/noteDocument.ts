import { photoIds, photoMarkdown } from '@yarukoto/domain/notePhotos';
import { parser, Strikethrough } from '@lezer/markdown';

const markdown = parser.configure(Strikethrough);

type Style = 'bold' | 'italic' | 'strike' | 'code';
type Wrapper = {
  kind: Style | 'heading' | 'link';
  open: string;
  close: string;
};

// UTF-16 text and style runs are shared by TextKit, Android spans and ProseMirror.
// origin indexes the original Markdown wrappers. A change to the link label,
// for example, must leave its URL, optional title and escaping alone.
export interface NoteRun {
  text: string;
  photoId?: string;
  jpeg?: string;
  origin?: number;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  heading?: number;
  link?: boolean;
}

export interface NoteDocument {
  runs: NoteRun[];
  origins: Wrapper[][];
  newline: string;
}

const styles: Record<Style, Wrapper> = {
  bold: { kind: 'bold', open: '**', close: '**' },
  italic: { kind: 'italic', open: '*', close: '*' },
  strike: { kind: 'strike', open: '~~', close: '~~' },
  code: { kind: 'code', open: '`', close: '`' },
};
const kinds = Object.keys(styles) as Style[];

export function readNote(markdownSource: string): NoteDocument {
  const newline = markdownSource.includes('\r\n') ? '\r\n' : '\n';
  const source = markdownSource.replace(/\r\n/g, '\n');
  const runs: NoteRun[] = [];
  const origins: Wrapper[][] = [[]];
  const tree = markdown.parse(source);

  function append(from: number, to: number, origin: number) {
    if (from >= to) return;
    const run: NoteRun = { text: source.slice(from, to), origin };
    for (const mark of origins[origin]) {
      if (mark.kind === 'heading') run.heading = mark.open.trim().length;
      else run[mark.kind] = true;
    }
    runs.push(run);
  }

  // Only hide punctuation we can reproduce exactly. Unsupported constructs
  // remain editable as written, including images (never load a remote URL).
  function visit(node: typeof tree.topNode, origin: number) {
    const { name, from, to, firstChild, lastChild } = node;
    let start = from;
    let end = to;
    let kind: Wrapper['kind'] | undefined;
    if (name === 'Image') {
      const raw = source.slice(from, to);
      const [photoId] = photoIds(raw);
      if (photoId && raw === photoMarkdown(photoId)) {
        append(from, to, origin);
        runs[runs.length - 1].photoId = photoId;
        return;
      }
    }
    if (name === 'Image' || name === 'FencedCode' || name === 'CodeBlock' || name === 'HTMLBlock') {
      append(from, to, origin);
      return;
    }
    if (firstChild && lastChild) {
      if (name === 'StrongEmphasis') kind = 'bold';
      if (name === 'Emphasis') kind = 'italic';
      if (name === 'Strikethrough') kind = 'strike';
      if (name === 'InlineCode') kind = 'code';
      if (kind) {
        start = firstChild.to;
        end = lastChild.from;
      } else if (name === 'Link' && node.getChild('URL')) {
        kind = 'link';
        start = firstChild.to;
        end = node.getChildren('LinkMark')[1]?.from ?? start;
      } else if (name.startsWith('ATXHeading')) {
        kind = 'heading';
        start = firstChild.to;
        while (start < to && /[ \t]/.test(source[start])) start++;
        if (lastChild.from > firstChild.from && lastChild.name === 'HeaderMark') {
          end = lastChild.from;
          while (end > start && /[ \t]/.test(source[end - 1])) end--;
        }
      }
    }
    if (kind) {
      if (start >= end || source.slice(from, to).includes('\n')) {
        append(from, to, origin);
        return;
      }
      const wrapper = { kind, open: source.slice(from, start), close: source.slice(end, to) };
      origin = origins.push([...origins[origin], wrapper]) - 1;
    }
    let cursor = start;
    for (let child = firstChild; child; child = child.nextSibling) {
      if (child.from < cursor || child.to > end) continue;
      append(cursor, child.from, origin);
      visit(child, origin);
      cursor = child.to;
    }
    append(cursor, end, origin);
  }
  visit(tree.topNode, 0);
  const doc = { runs, origins, newline };
  // Fall back to literal source if the parser ever returns overlapping ranges.
  return writeNote(doc, runs) === markdownSource
    ? doc
    : { runs: [{ text: markdownSource }], origins: [[]], newline: '\n' };
}

export function writeNote(doc: NoteDocument, runs: NoteRun[]): string {
  let active: Wrapper[] = [];
  let result = '';
  const emphasis = (m: Wrapper) => m.kind === 'bold' || m.kind === 'italic' || m.kind === 'strike';
  function transition(next: Wrapper[]) {
    let same = 0;
    while (same < active.length && active[same] === next[same]) same++;
    for (let i = active.length - 1; i >= same; i--) {
      const mark = active[i];
      // Native selections often include the space following a word. Markdown
      // requires the closing emphasis delimiter to touch the word itself.
      const end = emphasis(mark) ? result.trimEnd().length : result.length;
      result = result.slice(0, end) + mark.close + result.slice(end);
    }
    for (let i = same; i < next.length; i++) result += next[i].open;
    active = next;
  }
  for (const run of runs) {
    const text = run.photoId ? photoMarkdown(run.photoId) : run.text;
    if (!text) continue;
    const original = doc.origins[run.origin ?? 0] ?? [];
    const marks = original.filter(m => m.kind === 'heading' || m.kind === 'link' || run[m.kind]);
    for (const kind of kinds) {
      if (!run[kind] || marks.some(m => m.kind === kind)) continue;
      const previous = active[marks.length];
      marks.push(previous?.kind === kind ? previous : styles[kind]);
    }
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) {
        transition([]);
        result += doc.newline;
      }
      let line = lines[i];
      if (!line) continue;
      const opening = marks.findIndex((m, index) => emphasis(m) && active[index] !== m);
      if (opening >= 0 && /^\s/.test(line)) {
        transition(marks.slice(0, opening));
        const trimmed = line.trimStart();
        result += line.slice(0, line.length - trimmed.length);
        if (!trimmed) continue;
        line = trimmed;
      }
      transition(marks);
      result += line;
    }
  }
  transition([]);
  return result;
}
