import { photoIds, photoMarkdown } from '@yarukoto/domain/notePhotos';
import { parser, Strikethrough } from '@lezer/markdown';
import MarkdownIt from 'markdown-it';

const markdown = parser.configure(Strikethrough);
const { linkify } = MarkdownIt();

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
  /** 0 marks text taken out of its heading, which no longer makes its line one. */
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
  const addresses = linkify.match(source) ?? [];

  function append(from: number, to: number, origin: number) {
    if (from >= to) return;
    const run: NoteRun = { text: source.slice(from, to), origin };
    for (const mark of origins[origin]) {
      if (mark.kind === 'heading') run.heading = mark.open.trim().length;
      else run[mark.kind] = true;
    }
    runs.push(run);
  }

  // An address written out in full is a link with nothing hidden around it.
  function appendText(from: number, to: number, origin: number) {
    if (!origins[origin].some(m => m.kind === 'link' || m.kind === 'code')) {
      for (const { index, lastIndex } of addresses) {
        if (index < from || lastIndex > to) continue;
        append(from, index, origin);
        append(index, lastIndex, origins.push([...origins[origin], { kind: 'link', open: '', close: '' }]) - 1);
        from = lastIndex;
      }
    }
    append(from, to, origin);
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
      appendText(cursor, child.from, origin);
      visit(child, origin);
      cursor = child.to;
    }
    appendText(cursor, end, origin);
  }
  visit(tree.topNode, 0);
  const doc = { runs, origins, newline };
  // Fall back to literal source if the parser ever returns overlapping ranges.
  return writeNote(doc, runs) === markdownSource
    ? doc
    : { runs: [{ text: markdownSource }], origins: [[]], newline: '\n' };
}

type Segment = { run: NoteRun; text: string };

// Block markers a heading can sit behind, as in "> ## Title" or "- # Title".
const blockPrefix = /^(?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])))*[ \t]*/;

function cut(segments: Segment[], offset: number): [Segment[], Segment[]] {
  const before: Segment[] = [];
  const after: Segment[] = [];
  for (const { run, text } of segments) {
    const at = Math.max(0, Math.min(text.length, offset));
    if (at > 0) before.push({ run, text: text.slice(0, at) });
    if (at < text.length) after.push({ run, text: text.slice(at) });
    offset -= text.length;
  }
  return [before, after];
}

export function writeNote(doc: NoteDocument, runs: NoteRun[]): string {
  let active: Wrapper[] = [];
  let result = '';
  const starred = new Map<Wrapper, Wrapper>();
  const wrappers = (run: NoteRun) => doc.origins[run.origin ?? 0] ?? [];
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

  function marksFor(run: NoteRun): Wrapper[] {
    const marks = wrappers(run)
      .filter(m => m.open && (m.kind === 'link' || (m.kind !== 'heading' && run[m.kind])))
      .map(m => starred.get(m) ?? m);
    for (const kind of kinds) {
      if (!run[kind] || marks.some(m => m.kind === kind)) continue;
      const previous = active[marks.length];
      marks.push(previous?.kind === kind ? previous : styles[kind]);
    }
    // Delimiters inside inline code are literal, so code goes innermost.
    marks.sort((a, b) => Number(a.kind === 'code') - Number(b.kind === 'code'));
    // Two styled words that now touch share one pair of delimiters. Closing and
    // reopening would write "****", which Markdown reads as text.
    for (let i = 0; i < marks.length && i < active.length; i++) {
      if (marks[i] === active[i]) continue;
      if (marks[i].kind === 'link' || marks[i].kind !== active[i].kind || marks[i].open !== active[i].open) break;
      marks[i] = active[i];
    }
    return marks;
  }

  // Underscores don't mark emphasis against a letter or digit, so a word typed
  // or joined onto __bold__ needs asterisks there instead.
  function starTouchingWords(segments: Segment[]) {
    starred.clear();
    const isWord = (text: string | undefined) => !!text && /[\p{L}\p{N}]/u.test(text);
    segments.forEach(({ run }, i) => {
      for (const mark of wrappers(run)) {
        if (mark.kind === 'heading' || mark.kind === 'link' || mark.open[0] !== '_' || !run[mark.kind]) continue;
        const kind = mark.kind;
        const before = segments[i - 1];
        const after = segments[i + 1];
        if ((before && !before.run[kind] && isWord([...before.text].pop())) ||
          (after && !after.run[kind] && isWord([...after.text][0]))) starred.set(mark, styles[kind]);
      }
    });
  }

  function writeInline(segments: Segment[]) {
    starTouchingWords(segments);
    for (const { run, text } of segments) {
      const marks = marksFor(run);
      let line = text;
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
    transition([]);
  }

  // A heading belongs to its whole line. Text typed at its edge may arrive
  // without the heading's origin, and must not push the "#" into the line.
  function writeLine(segments: Segment[]) {
    const headingOf = ({ run }: Segment) =>
      run.heading === 0 ? undefined : wrappers(run).find(m => m.kind === 'heading');
    const first = segments.findIndex(headingOf);
    if (first < 0) return writeInline(segments);
    const heading = headingOf(segments[first])!;
    const leading = segments.slice(0, first).map(s => s.text).join('');
    const [prefix, rest] = cut(segments, blockPrefix.exec(leading)![0].length);
    let last = rest.length - 1;
    while (!headingOf(rest[last]) && !rest[last].text.trim()) last--;
    writeInline(prefix);
    result += heading.open;
    writeInline(rest.slice(0, last + 1));
    result += heading.close;
    writeInline(rest.slice(last + 1));
  }

  const lines: Segment[][] = [[]];
  for (const run of runs) {
    (run.photoId ? photoMarkdown(run.photoId) : run.text).split('\n').forEach((text, i) => {
      if (i) lines.push([]);
      if (text) lines[lines.length - 1].push({ run, text });
    });
  }
  lines.forEach((line, i) => {
    if (i) result += doc.newline;
    writeLine(line);
  });
  return result;
}
