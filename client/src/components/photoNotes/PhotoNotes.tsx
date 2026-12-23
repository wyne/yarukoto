import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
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

interface Props {
  value: string;
  photoPreview: boolean;
  onChangeText: (markdown: string) => void;
  onSource: () => void;
  onFocus: () => void;
  onBlur: () => void;
}

const buttons = [
  ['bold', 'Bold'], ['italic', 'Italic'], ['undo', 'Undo'], ['redo', 'Redo'], ['photo', 'Add photos'],
] as const;

export default forwardRef<RichNotesHandle, Props>(function PhotoNotes(
  { value, onChangeText, photoPreview, onSource, onFocus, onBlur }, ref
) {
  // The platform owns the live document, selection, IME and undo history.
  // React echoes of local changes must never load a fresh document over them.
  const [doc, setDoc] = useState(() => readNote(value));
  const pending = useRef<string[]>([]);
  const current = useRef(value);
  useLayoutEffect(() => {
    const match = pending.current.lastIndexOf(value);
    if (match >= 0) {
      pending.current.splice(0, match + 1);
    } else if (current.current !== value) {
      pending.current = [];
      current.current = value;
      setDoc(readNote(value));
    }
  }, [value]);
  const changed = (runs: NoteRun[]) => {
    if (photoPreview) return;
    const markdown = writeNote(doc, runs);
    if (markdown === current.current) return;
    current.current = markdown;
    pending.current.push(markdown);
    onChangeText(markdown);
  };
  const c = useColors();
  const accent = useAccent();
  const editor = useRef<EditorHandle>(null);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState(false);
  const act = (action: Action) => editor.current?.performAction(action);
  useImperativeHandle(ref, () => ({
    focusAtEnd: () => act('focus'),
    dismissEditor: () => act('blur'),
  }));
  useCommand('bold', () => act('bold'), focused);
  useCommand('italic', () => act('italic'), focused);

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: c.divider }}>
        <Text style={{ flex: 1, fontFamily: fonts.monoRegular, fontSize: 11.5, letterSpacing: 1, color: c.textSecondary }}>NOTES</Text>
        {buttons.filter(([action]) => photoPreview || action !== 'photo').map(([action, label]) => (
          <Pressable
            key={action}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => { setError(false); act(action); }}
            style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
              width: photoPreview ? 38 : 34, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 8,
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
        {!photoPreview && (
          <Pressable accessibilityRole="button" accessibilityLabel="Edit Markdown source" hitSlop={5}
            onPress={onSource} style={{ paddingLeft: 6, paddingVertical: 8 }}>
            <Text style={{ color: accent, fontSize: 13, fontFamily: fonts.sansMedium }}>Markdown</Text>
          </Pressable>
        )}
      </View>
      <Editor ref={editor} initialRuns={doc.runs} allowPhotos={photoPreview} onRunsChange={changed}
        ink={c.textBody} accent={accent}
        onEditorFocus={next => { setFocused(next); if (next) onFocus(); else onBlur(); }}
        onPhotoError={() => setError(true)}
        onOpenLink={origin => {
          const link = doc.origins[origin]?.find(mark => mark.kind === 'link');
          const target = link && noteLinks(`${link.open}link${link.close}`)[0];
          if (target) openSafeLink(target.url);
        }} />
      <NoteLinks value={value} />
      {photoPreview && <Text accessibilityLiveRegion="polite" style={{ fontFamily: fonts.sansRegular, fontSize: 12, color: c.textSecondary }}>
        {error ? 'Couldn’t open a photo. Try another image.' : 'Preview only · Resets when you leave this task.'}
      </Text>}
    </View>
  );
});
