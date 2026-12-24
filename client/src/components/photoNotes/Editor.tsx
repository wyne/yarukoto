import { forwardRef, useEffect, useRef, useState } from 'react';
import { type NativeSyntheticEvent, Platform, type ViewProps } from 'react-native';
import { requireNativeView } from 'expo';
import { useBottomSheetInternal } from '@gorhom/bottom-sheet';
import type { NoteRun } from '../../data/noteDocument';
import type { EditorHandle, EditorProps } from './types';

const NativeEditor = requireNativeView<ViewProps & Omit<EditorProps, 'onEditorFocus' | 'onRunsChange' | 'onOpenLink' | 'onOpenPhoto'> & {
  ref: React.Ref<EditorHandle>;
  onEditorFocus: (e: NativeSyntheticEvent<{ focused: boolean; target: number }>) => void;
  onOpenLink: (e: NativeSyntheticEvent<{ origin: number; word: string }>) => void;
  onOpenPhoto: (e: NativeSyntheticEvent<{ id: string }>) => void;
  onRunsChange: (e: NativeSyntheticEvent<{ runs: NoteRun[] }>) => void;
  onEditorHeight: (e: NativeSyntheticEvent<{ height: number }>) => void;
}>('PhotoNotes');

export default forwardRef<EditorHandle, EditorProps>(function Editor({ onEditorFocus, onRunsChange, onOpenLink, onOpenPhoto, ...props }, ref) {
  const [height, setHeight] = useState(100);
  // On iOS the sheet makes room for the keyboard itself, and would do it twice.
  const internal = useBottomSheetInternal(true);
  const sheet = Platform.OS === 'android' ? internal : null;
  const keyboard = sheet?.animatedKeyboardState;
  const nodes = sheet?.textInputNodesRef;
  const tag = useRef<number | null>(null);

  // Register the Android editor with the sheet just like BottomSheetTextInput.
  useEffect(() => () => {
    const target = tag.current;
    if (target == null) return;
    nodes?.current.delete(target);
    if (keyboard?.get().target === target) keyboard.set(s => ({ ...s, target: undefined }));
  }, [keyboard, nodes]);

  return <NativeEditor
    ref={ref}
    {...props}
    style={{ height: Math.max(100, height) }}
    onOpenLink={e => onOpenLink(e.nativeEvent.origin, e.nativeEvent.word)}
    onOpenPhoto={e => onOpenPhoto(e.nativeEvent.id)}
    onRunsChange={e => onRunsChange(e.nativeEvent.runs)}
    onEditorHeight={e => setHeight(Math.ceil(e.nativeEvent.height))}
    onEditorFocus={e => {
      const focused = e.nativeEvent.focused;
      const target = e.nativeEvent.target;
      if (target != null && keyboard) {
        if (focused) {
          tag.current = target;
          nodes?.current.add(target);
          keyboard.set(s => ({ ...s, target }));
        } else if (keyboard.get().target === target) {
          keyboard.set(s => ({ ...s, target: undefined }));
        }
      }
      onEditorFocus(focused);
    }}
  />;
});
