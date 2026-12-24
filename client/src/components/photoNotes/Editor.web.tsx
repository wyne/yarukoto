import { forwardRef, useLayoutEffect, useImperativeHandle, useRef } from 'react';
import { baseKeymap, toggleMark } from 'prosemirror-commands';
import { dropCursor } from 'prosemirror-dropcursor';
import { closeHistory, history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Schema, Slice, type Mark, type Node } from 'prosemirror-model';
import { EditorState, Selection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { uuid } from '../../data/ids';
import type { NoteRun } from '../../data/noteDocument';
import type { EditorHandle, EditorProps } from './types';

// Origins only mean something to the note they were read from. The clipboard
// carries this id with them, so text pasted into another note can't pick up
// whichever link happens to have the same number there.
let sessions = 0;
const page = Math.random().toString(36).slice(2);

// An image takes one position in a text selection. Only this session's local
// files are eligible for insertion, including when moving a photo by dragging it.
function createEditor(
  host: HTMLElement,
  initialRuns: NoteRun[],
  allowPhotos: boolean,
  onChange: (runs: NoteRun[]) => void,
  onError: () => void,
  onOpenLink: (origin: number, word: string) => void,
  onOpenPhoto: (id: string) => void,
) {
  const session = `${page}-${++sessions}`;
  const urls = new Map<string, string>();
  const pending = new Map<string, string>();
  function photo(id: string, jpeg: string, alt: string) {
    const data = Uint8Array.from(atob(jpeg), c => c.charCodeAt(0));
    const src = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
    urls.set(src, id);
    return schema.nodes.photo.create({ id, src, alt });
  }
  const schema = new Schema({
    nodes: {
      doc: { content: 'paragraph+' },
      paragraph: { content: 'inline*', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
      text: { group: 'inline' },
      photo: {
        group: 'inline', inline: true, draggable: true,
        attrs: { id: {}, src: {}, alt: {} },
        parseDOM: [{ tag: 'img[src]', getAttrs: el => {
          const { src, alt } = el as HTMLImageElement;
          return urls.has(src) ? { id: urls.get(src), src, alt } : false;
        } }],
        // The span takes a whole line and leaves the caret a place beside the photo.
        toDOM: node => ['span', { class: 'photo' }, ['img', { src: node.attrs.src, alt: node.attrs.alt }]],
      },
    },
    marks: {
      origin: {
        attrs: { id: {}, heading: { default: 0 }, link: { default: false } },
        inclusive: false,
        parseDOM: [{ tag: 'span[data-origin]', getAttrs: el => {
          const { note, origin, heading, link } = el.dataset;
          return note === session && { id: Number(origin), heading: Number(heading ?? 0), link: link === 'true' };
        } }],
        toDOM: ({ attrs }) => ['span', {
          'data-note': session, 'data-origin': attrs.id,
          'data-heading': attrs.heading || null, 'data-link': attrs.link || null,
        }, 0],
      },
      strike: { parseDOM: [{ tag: 's' }, { tag: 'del' }], toDOM: () => ['s', 0] },
      code: { parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] },
      bold: { parseDOM: [{ tag: 'strong' }, { tag: 'b' }], toDOM: () => ['strong', 0] },
      italic: { parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: () => ['em', 0] },
    },
  });
  const importing = new Set<{ from: number; to: number }>();
  function insert(files: FileList, pos?: number) {
    if (!allowPhotos || !files.length) return false;
    const images = Array.from(files).filter(f => /^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(f.type));
    if (images.length !== files.length || images.length > 10) onError();
    // Decode and re-encode locally so the stored image has a predictable
    // size, orientation and format, without GPS or other original metadata.
    // Map the original drop/selection through typing while the photos decode.
    const anchor = { from: pos ?? view.state.selection.from, to: pos ?? view.state.selection.to };
    importing.add(anchor);
    async function add() {
      const nodes: Node[] = [];
      for (const file of images.slice(0, 10)) {
        // One unreadable image shouldn't cost the others picked with it.
        const bitmap = await createImageBitmap(file).catch(() => null);
        if (view.isDestroyed) return;
        if (!bitmap) {
          onError();
          continue;
        }
        try {
          const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(bitmap.width * scale));
          canvas.height = Math.max(1, Math.round(bitmap.height * scale));
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle = 'white';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          const jpeg = canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
          if (view.isDestroyed) return;
          const id = uuid();
          pending.set(id, jpeg);
          nodes.push(photo(id, jpeg, file.name || 'Photo'));
        } finally {
          bitmap.close();
        }
      }
      if (!nodes.length || view.isDestroyed) return;
      const tr = closeHistory(view.state.tr);
      tr.setSelection(TextSelection.between(tr.doc.resolve(anchor.from), tr.doc.resolve(anchor.to)));
      tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0));
      view.dispatch(tr.scrollIntoView());
      view.dispatch(closeHistory(view.state.tr));
      view.focus();
    }
    void add().catch(onError).finally(() => importing.delete(anchor));
    return true;
  }

  // A word cut out of a heading and pasted into a line of text shouldn't turn
  // that line into a heading, though a whole heading pasted by itself stays one.
  function pasted(copied: Slice, view: EditorView): Slice {
    const first = copied.content.firstChild;
    if (!first?.isTextblock) return copied;
    // Text copied with select-all still joins the line it lands in.
    const slice = new Slice(copied.content, 1, 1);
    const { $from, $to } = view.state.selection;
    const joins = !!view.dragging || $from.parentOffset > 0 ||
      (slice.content.childCount === 1 && $to.parentOffset < $to.parent.content.size);
    if (!joins) return slice;
    const inline: Node[] = [];
    first.forEach(node => {
      const origin = schema.marks.origin.isInSet(node.marks);
      inline.push(origin
        ? node.mark(schema.marks.origin.create({ ...origin.attrs, heading: 0 }).addToSet(node.marks))
        : node);
    });
    return new Slice(slice.content.replaceChild(0, first.copy(Fragment.fromArray(inline))), 1, 1);
  }

  let wasFocused = false;
  let touch = false;
  let tapped = false;
  const linkAt = (e: MouseEvent) => (e.target as HTMLElement).closest<HTMLElement>('[data-link]');
  const photoAt = (e: MouseEvent) => urls.get((e.target as HTMLImageElement).src);
  function openPhotoAt(e: MouseEvent) {
    const id = photoAt(e);
    if (id) onOpenPhoto(id);
    return !!id;
  }
  function openLinkAt(v: EditorView, e: MouseEvent) {
    const link = linkAt(e);
    const at = v.posAtCoords({ left: e.clientX, top: e.clientY });
    if (!link || !at) return false;
    const { parent, parentOffset } = v.state.doc.resolve(at.pos);
    const line = parent.textBetween(0, parent.content.size, undefined, ' ');
    const word = /\S*$/.exec(line.slice(0, parentOffset))![0] + /^\S*/.exec(line.slice(parentOffset))![0];
    onOpenLink(Number(link.dataset.origin), word);
    return true;
  }

  const lines: Node[][] = [[]];
  const styles = ['bold', 'italic', 'strike', 'code'] as const;
  for (const run of initialRuns) {
    if (run.photoId && run.jpeg) {
      lines[lines.length - 1].push(photo(run.photoId, run.jpeg, 'Photo'));
      continue;
    }
    const marks = styles.filter(key => run[key]).map(key => schema.marks[key].create());
    if (run.origin) marks.push(schema.marks.origin.create({
      id: run.origin, heading: run.heading, link: run.link,
    }));
    run.text.split('\n').forEach((text, i) => {
      if (i) lines.push([]);
      if (text) lines[lines.length - 1].push(schema.text(text, marks));
    });
  }
  const view: EditorView = new EditorView(host, {
    dispatchTransaction(tr) {
      for (const anchor of importing) {
        anchor.from = tr.mapping.map(anchor.from);
        anchor.to = tr.mapping.map(anchor.to);
      }
      view.updateState(view.state.apply(tr));
      if (!tr.docChanged) return;
      const runs: NoteRun[] = [];
      view.state.doc.forEach((paragraph, _, i) => {
        if (i) runs.push({ text: '\n' });
        paragraph.forEach(node => {
          if (node.type === schema.nodes.photo) {
            const photoId: string = node.attrs.id;
            runs.push({ text: '', photoId, jpeg: pending.get(photoId) });
            pending.delete(photoId);
            return;
          }
          if (!node.isText) return;
          const run: NoteRun = { text: node.text! };
          const origin = schema.marks.origin.isInSet(node.marks)?.attrs;
          if (origin) {
            run.origin = origin.id;
            run.heading = origin.heading;
          }
          for (const key of styles) if (schema.marks[key].isInSet(node.marks)) run[key] = true;
          runs.push(run);
        });
      });
      onChange(runs);
    },
    state: EditorState.create({
      doc: schema.nodes.doc.create(null, lines.map(line => schema.nodes.paragraph.create(null, line))),
      plugins: [
        history(), dropCursor({ color: 'currentColor', width: 2 }),
        keymap({ 'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo }),
        keymap(baseKeymap),
      ],
    }),
    attributes: state => ({
      role: 'textbox',
      'aria-label': 'Task notes',
      'aria-multiline': 'true',
      'data-empty': String(state.doc.childCount === 1 && !state.doc.firstChild!.content.size),
    }),
    // A paragraph here is one line of the note, so blank lines are content.
    clipboardTextSerializer: slice => slice.content.textBetween(0, slice.content.size, '\n'),
    clipboardTextParser: (text, $context) => {
      const rows = text.split(/\r\n?|\n/);
      const marks = $context.marks().filter((mark: Mark) => rows.length === 1 || mark.type !== schema.marks.origin);
      return new Slice(Fragment.fromArray(rows.map(row =>
        schema.nodes.paragraph.create(null, row ? schema.text(row, marks) : null))), 1, 1);
    },
    // Another app's HTML has structure a note can't show. Its plain text keeps
    // the blank lines, and is what the native editors paste too.
    handlePaste: (v, e) => {
      const html = e.clipboardData?.getData('text/html');
      const text = e.clipboardData?.getData('text/plain');
      if (!html || !text || html.includes('data-pm-slice')) return false;
      return v.pasteText(text);
    },
    transformPasted: pasted,
    // A click on a photo opens it, and a press that moves drags it.
    // With a mouse, the first click in a note places the caret, and from then on
    // a click on a link opens it.
    handleClick: (v, _pos, e) => {
      if (!e.shiftKey && e.button === 0 && openPhotoAt(e)) return true;
      const opens = e.metaKey || e.ctrlKey || (wasFocused && !touch);
      if (!opens || e.shiftKey) return false;
      return openLinkAt(v, e);
    },
    handleDOMEvents: {
      pointerdown: (_, e) => { touch = e.pointerType === 'touch'; return false; },
      // By touch a note is mostly read, so a tap opens a link until editing starts.
      mousedown: (v, e) => {
        wasFocused = v.hasFocus();
        tapped = touch && (!!photoAt(e) || (!wasFocused && !!linkAt(e)));
        if (tapped) e.preventDefault();
        return tapped;
      },
      click: (v, e) => {
        if (!tapped) return false;
        tapped = false;
        return openPhotoAt(e) || openLinkAt(v, e);
      },
      paste: (_, e) => {
        if (!allowPhotos || !e.clipboardData?.files.length) return false;
        // Spreadsheets and documents add a picture of the text they copy. A
        // copied image has no text of its own beside its HTML.
        if (e.clipboardData.getData('text/html') && e.clipboardData.getData('text/plain').trim()) return false;
        e.preventDefault();
        return insert(e.clipboardData.files);
      },
      drop: (v, e) => {
        if (v.dragging || !e.dataTransfer?.files.length) return false;
        e.preventDefault();
        if (!allowPhotos) return true;
        const at = v.posAtCoords({ left: e.clientX, top: e.clientY });
        return insert(e.dataTransfer.files, at?.pos ?? v.state.doc.content.size - 1);
      },
    },
  });
  return {
    view, insert,
    destroy() {
      view.destroy();
      // Undo may resurrect any image until the editor closes.
      urls.forEach((_, url) => URL.revokeObjectURL(url));
    },
  };
}

export default forwardRef<EditorHandle, EditorProps>(function Editor(
  { initialRuns, allowPhotos, onRunsChange, ink, accent, onEditorFocus, onPhotoError, onOpenLink, onOpenPhoto }, ref
) {
  const host = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const editor = useRef<ReturnType<typeof createEditor> | null>(null);
  const change = useRef(onRunsChange);
  change.current = onRunsChange;
  const error = useRef(onPhotoError);
  error.current = onPhotoError;
  const openLink = useRef(onOpenLink);
  openLink.current = onOpenLink;
  const openPhoto = useRef(onOpenPhoto);
  openPhoto.current = onOpenPhoto;
  useLayoutEffect(() => {
    const session = createEditor(host.current!, initialRuns, allowPhotos, runs => change.current(runs), () => error.current(), (id, word) => openLink.current(id, word), id => openPhoto.current(id));
    editor.current = session;
    return () => { session.destroy(); editor.current = null; };
  }, [initialRuns, allowPhotos]);
  useImperativeHandle(ref, () => ({
    performAction(action) {
      const view = editor.current?.view;
      if (!view) return;
      if (action === 'photo') return picker.current?.click();
      if (action === 'blur') return view.dom.blur();
      view.focus();
      if (action === 'focus') {
        view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)).scrollIntoView());
        return;
      }
      const command = action === 'undo' ? undo : action === 'redo' ? redo : toggleMark(view.state.schema.marks[action]);
      command(view.state, view.dispatch);
    },
  }));
  return (
    <div style={{ color: ink }} onFocus={() => onEditorFocus(true)} onBlur={() => onEditorFocus(false)}>
      <style>{`
        .photo-notes .ProseMirror {
          position: relative; min-height: 100px; padding: 10px 0; cursor: text;
          outline: none; white-space: pre-wrap; overflow-wrap: anywhere;
          font: 16px/1.5 system-ui, sans-serif; caret-color: ${accent};
          font-variant-ligatures: none; -webkit-user-select: text; user-select: text;
        }
        .photo-notes p { margin: 0; }
        .photo-notes [data-empty=true]::before {
          content: 'Add notes…'; position: absolute; opacity: 0.55; pointer-events: none;
        }
        .photo-notes [data-link] { text-decoration: underline; color: ${accent}; }
        .photo-notes .ProseMirror-focused [data-link] { cursor: pointer; }
        .photo-notes p:has([data-heading]) { font-size: 1.1em; font-weight: 600; }
        .photo-notes p:has([data-heading="1"]) { font-size: 1.5em; }
        .photo-notes p:has([data-heading="2"]) { font-size: 1.25em; }
        .photo-notes .photo {
          display: inline-block; width: 100%; padding: 8px 0; box-sizing: border-box; vertical-align: bottom;
        }
        .photo-notes .photo img {
          display: block; max-width: 100%; max-height: 320px; border-radius: 8px; cursor: zoom-in;
        }
        .photo-notes img.ProseMirror-separator { display: inline !important; width: 0; height: 0; }
        .photo-notes .ProseMirror-selectednode img { outline: 2px solid ${accent}; outline-offset: 2px; }
      `}</style>
      {/* ProseMirror mounts the drop cursor in the nearest positioned ancestor.
          Keep it here so currentColor resolves to the note's themed text color. */}
      <div ref={host} className="photo-notes" style={{ position: 'relative' }} onErrorCapture={onPhotoError} />
      {allowPhotos && <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp"
        hidden multiple onChange={e => {
          if (e.target.files) editor.current?.insert(e.target.files);
          e.target.value = '';
        }} />}
    </div>
  );
});
