import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useCommand } from '../../navigation/MenuCommands';
import { useAccent, useColors } from '../../theme/ThemeContext';
import { fonts } from '../../theme/typography';
import Pressable from '../HoverPressable';
import Editor from './Editor';
import type { Action, EditorHandle } from './types';
import type { RichNotesHandle } from '../RichNotes';
import { readNote, writeNote, type NoteRun } from '../../data/noteDocument';
import { noteLinks, openSafeLink } from '../../data/noteLinks';
import NoteLinks from './NoteLinks';
import PhotoViewer, { type ViewedPhoto } from './PhotoViewer';
import { useTasks } from '../../data/TaskContext';
import { editorBlurred, editorFocused } from '../../data/keyboard';
import { createApi } from '../../data/api';
import { photoScope } from '../../data/storage';
import { hasRefusedPhoto, loadPhoto, onRefusedPhotosChange, savePhoto } from '../../data/notePhotos';

/** How long a note's text waits for its photos before it can be edited without them. */
const PHOTO_WAIT_MS = 2000;

interface Props {
  taskId: string;
  value: string;
  allowPhotos: boolean;
  onChangeText: (markdown: string) => void;
  onSource: () => void;
  onFocus: () => void;
  onBlur: () => void;
}

const buttons = [
  ['bold', 'Bold'], ['italic', 'Italic'], ['undo', 'Undo'], ['redo', 'Redo'], ['photo', 'Add photos'],
] as const;

export default forwardRef<RichNotesHandle, Props>(function PhotoNotes(
  { taskId, value, onChangeText, allowPhotos, onSource, onFocus, onBlur }, ref
) {
  // The platform owns the live document, selection, IME and undo history.
  // React echoes of local changes must never load a fresh document over them.
  const { state } = useTasks();
  const [scope] = useState(photoScope);
  const [doc, setDoc] = useState(() => readNote(value));
  const [ready, setReady] = useState<{ doc: typeof doc; runs: NoteRun[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [late, setLate] = useState(false);
  const [missing, setMissing] = useState(false);
  const [refused, setRefused] = useState(false);
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [focused, setFocused] = useState(false);
  const writes = useRef(new Map<string, Promise<void>>());
  const revision = useRef(0);
  const needsPhotos = allowPhotos && doc.runs.some(run => run.photoId);

  // Asked for once each while the note is open, so rebuilding the editor below
  // never waits on, or repeats, a request that already had its answer.
  const requests = useRef(new Map<string, Promise<void>>());
  const images = useRef(new Map<string, string | null>());
  const withImages = (): NoteRun[] => doc.runs.map(run => {
    const jpeg = run.photoId && images.current.get(run.photoId);
    return jpeg ? { ...run, jpeg } : run;
  });
  const answered = useMemo(
    () => doc.runs.every(run => !run.photoId || images.current.has(run.photoId)) ? withImages() : null,
    [doc],
  );
  const opened = useRef<typeof ready>(null);
  const openNow = () => {
    if (opened.current?.doc === doc) return;
    opened.current = { doc, runs: withImages() };
    setReady(opened.current);
  };
  useLayoutEffect(() => {
    let active = true;
    setMissing(false);
    setLoading(needsPhotos && !answered);
    if (!needsPhotos) return;
    const api = state.mode === 'server' ? createApi(state.serverUrl, state.token) : undefined;
    const ids = [...new Set(doc.runs.flatMap(run => run.photoId ?? []))];
    for (const id of ids) {
      if (requests.current.has(id)) continue;
      requests.current.set(id, loadPhoto(scope, taskId, id, api).then(
        jpeg => { images.current.set(id, jpeg); },
        () => { images.current.set(id, null); },
      ));
    }
    // The words shouldn't wait for a slow server. After a moment the editor
    // opens without the photos still to come, and they join once it is idle.
    const timer = setTimeout(openNow, PHOTO_WAIT_MS);
    void Promise.all(ids.map(id => requests.current.get(id))).then(() => {
      if (!active) return;
      clearTimeout(timer);
      setLoading(false);
      setMissing(ids.some(id => !images.current.get(id)));
      if (answered) return;
      if (opened.current?.doc !== doc) openNow();
      else if (opened.current.runs.some(run => run.photoId && !run.jpeg && images.current.get(run.photoId))) setLate(true);
    });
    return () => { active = false; clearTimeout(timer); };
  }, [doc, needsPhotos, scope, taskId, state.mode, state.serverUrl, state.token]);
  const initialRuns = needsPhotos ? answered ?? (ready?.doc === doc ? ready.runs : null) : doc.runs;
  useEffect(() => {
    if (!late || focused || saving) return;
    setLate(false);
    setDoc(readNote(current.current));
  }, [late, focused, saving]);

  // A photo the server turned down stays on this device, and says so.
  useEffect(() => {
    let active = true;
    const check = () => void hasRefusedPhoto(scope, taskId, value).then(next => { if (active) setRefused(next); }, () => {});
    check();
    const stop = onRefusedPhotosChange(check);
    return () => { active = false; stop(); };
  }, [scope, taskId, value]);

  const pending = useRef<string[]>([]);
  // If a feature probe changes availability, rebuild from the current draft.
  // The original seed can be many keystrokes behind the native editor.
  const previousAccess = useRef(allowPhotos);
  const current = useRef(value);
  useLayoutEffect(() => {
    if (previousAccess.current !== allowPhotos) {
      previousAccess.current = allowPhotos;
      setDoc(readNote(current.current));
    }
    const match = pending.current.lastIndexOf(value);
    if (match >= 0) {
      pending.current.splice(0, match + 1);
    } else if (current.current !== value) {
      pending.current = [];
      current.current = value;
      revision.current++;
      setSaving(false);
      setDoc(readNote(value));
    }
  }, [value, allowPhotos]);
  const changed = (runs: NoteRun[]) => {
    const version = ++revision.current;
    const commit = (markdown: string) => {
      if (revision.current !== version) return;
      setSaving(false);
      if (markdown === current.current) return;
      current.current = markdown;
      pending.current.push(markdown);
      onChangeText(markdown);
    };
    const wait: Promise<string | null>[] = [];
    for (const { photoId, jpeg } of runs) {
      if (!photoId) continue;
      if (jpeg && !writes.current.has(photoId)) {
        const write = savePhoto(scope, taskId, photoId, jpeg);
        writes.current.set(photoId, write);
        void write.then(() => writes.current.delete(photoId), () => {});
      }
      const write = writes.current.get(photoId);
      if (write) wait.push(write.then(() => null, () => photoId));
    }
    if (!wait.length) return commit(writeNote(doc, runs));
    setSaving(true);
    void Promise.all(wait).then(results => {
      if (version !== revision.current) return;
      const failed = new Set(results.filter(id => id !== null));
      const markdown = writeNote(doc, runs.filter(run => !run.photoId || !failed.has(run.photoId)));
      commit(markdown);
      if (failed.size) {
        for (const id of failed) writes.current.delete(id);
        setError(true);
        setDoc(readNote(markdown));
      }
    });
  };
  const c = useColors();
  const accent = useAccent();
  const editor = useRef<EditorHandle>(null);
  const act = (action: Action) => editor.current?.performAction(action);
  const [viewing, setViewing] = useState<ViewedPhoto | null>(null);
  const openPhoto = async (id: string) => {
    // Otherwise a phone's keyboard stays up over the photo.
    if (Platform.OS !== 'web') act('blur');
    try {
      await writes.current.get(id);
      const api = state.mode === 'server' ? createApi(state.serverUrl, state.token) : undefined;
      setViewing({ id, jpeg: images.current.get(id) ?? await loadPhoto(scope, taskId, id, api) });
    } catch {
      setMissing(true);
    }
  };
  useImperativeHandle(ref, () => ({
    focusAtEnd: () => act('focus'),
  }));
  useEffect(() => {
    if (!focused) return;
    const blur = () => act('blur');
    editorFocused(blur);
    // Android's Back hides the keyboard but leaves the caret, and with it focus.
    const hidden = Platform.OS === 'android' ? Keyboard.addListener('keyboardDidHide', blur) : null;
    return () => { editorBlurred(blur); hidden?.remove(); };
  }, [focused]);
  useCommand('bold', () => act('bold'), focused);
  useCommand('italic', () => act('italic'), focused);

  const notice = error ? 'Couldn’t save the photo. Check available space or try another image.'
    : refused ? 'The server refused a photo, so it’s only on this device. Check the server’s upload limit, then edit the note to try again.'
    : loading && ready?.doc === doc ? 'Loading photos…'
    : missing ? 'Photo unavailable. Reopen the task when connected to try again.'
    : '';

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: c.divider }}>
        <Text style={{ flex: 1, fontFamily: fonts.monoRegular, fontSize: 11.5, letterSpacing: 1, color: c.textSecondary }}>NOTES</Text>
        {buttons.filter(([action]) => allowPhotos || action !== 'photo').map(([action, label]) => (
          <Pressable
            key={action}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => { setError(false); act(action); }}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
              width: 32, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8,
              backgroundColor: pressed || hovered ? c.chipBg : 'transparent',
            })}
          >
            {action === 'photo' ? (
              <Svg width={21} height={21} viewBox="0 0 24 24" fill="none" stroke={accent} strokeWidth={1.7}>
                <Rect x={2.5} y={4} width={19} height={16} rx={3} />
                <Circle cx={8} cy={9} r={1.5} />
                <Path d="M3 17l5-4 3 2 5-5 5 5" />
              </Svg>
            ) : action === 'bold' || action === 'italic' ? (
              <Text style={{ color: c.textPrimary, fontSize: 17, fontStyle: action === 'italic' ? 'italic' : 'normal', fontWeight: action === 'bold' ? '700' : '500' }}>
                {action === 'bold' ? 'B' : 'I'}
              </Text>
            ) : (
              <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={c.textSecondary} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <Path transform={action === 'redo' ? 'translate(24 0) scale(-1 1)' : undefined} d="M9 5 4 10l5 5M4 10h10a6 6 0 0 1 6 6v2" />
              </Svg>
            )}
          </Pressable>
        ))}
        {saving ? <ActivityIndicator color={accent} /> : (
          <Pressable accessibilityRole="button" accessibilityLabel="Edit Markdown source" hitSlop={5}
            onPress={onSource} style={{ paddingLeft: 6, paddingVertical: 8 }}>
            <Text style={{ color: accent, fontSize: 13, fontFamily: fonts.sansMedium }}>Markdown</Text>
          </Pressable>
        )}
      </View>
      {/* Claims its taps, which the task view would otherwise take as a tap outside the note. */}
      {initialRuns ? <View onStartShouldSetResponder={() => Platform.OS !== 'web'}><Editor ref={editor} initialRuns={initialRuns} allowPhotos={allowPhotos} onRunsChange={changed}
        ink={c.textBody} accent={accent}
        onEditorFocus={next => { setFocused(next); if (next) onFocus(); else onBlur(); }}
        onPhotoError={() => setError(true)}
        onOpenPhoto={id => void openPhoto(id)}
        onOpenLink={(origin, word) => {
          const link = doc.origins[origin]?.find(mark => mark.kind === 'link');
          if (!link) return;
          // A bare address is its own text, which may have been edited since.
          const target = noteLinks(link.open ? `${link.open}link${link.close}` : word)[0];
          if (target) openSafeLink(target.url);
        }} /></View> : (
        <Text onPress={openNow} style={{ minHeight: 100, paddingVertical: 10, fontSize: 16, lineHeight: 24, color: c.textBody }}>
          {doc.runs.map((run, i) => run.photoId ? <Text key={i} style={{ color: c.textSecondary }}>[Photo]</Text> : run.text)}
        </Text>
      )}
      <NoteLinks value={value} />
      <PhotoViewer photo={viewing} onClose={() => setViewing(null)} />
      {!!notice && <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.sansRegular, fontSize: 12, color: c.textSecondary }}>
        {notice}
      </Text>}
    </View>
  );
});
