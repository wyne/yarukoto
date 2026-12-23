import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useAccent } from '../theme/ThemeContext';
import { makeStyles } from '../theme/styles';
import { useCommand } from '../navigation/MenuCommands';
import { fonts } from '../theme/typography';
import {
  TextEdit,
  TextSelection,
  insertLink,
  toggleBold,
  toggleBulletList,
  toggleCodeBlock,
  toggleHeading,
  toggleInlineCode,
  toggleItalic,
  toggleNumberedList,
  toggleQuote,
  toggleStrikethrough,
} from '../data/markdown';
import Pressable from './HoverPressable';
import PhotoNotes from './photoNotes/PhotoNotes';
import NativeOwnedTextInput from './NativeOwnedTextInput';

/**
 * A textarea on the web holds the height it opens at and scrolls inside it, so
 * the notes field showed about four lines however long the note was — unlike
 * native, where a multiline field with scrolling off grows with its text.
 * `field-sizing: content` hands the sizing to the browser, which grows and
 * shrinks the box with the text (Chromium, so the Windows app too). Where it
 * isn't supported the field's measured content height is fed back in instead,
 * which grows the box but can't shrink it while the editor stays open.
 */
const WEB_FIELD_SIZING =
  Platform.OS === 'web' && typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content');
const NOTES_MIN_HEIGHT = 96;

export interface RichNotesHandle {
  focusAtEnd: () => void;
  dismissEditor?: () => void;
}

interface Props {
  taskId: string;
  value: string;
  onChangeText: (value: string) => void;
  onFlush: () => void;
  sheet?: boolean;
  inputAccessoryViewID?: string;
  allowPhotos: boolean;
  onFocus: () => void;
  onBlur: () => void;
}

interface ToolbarItem {
  label: string;
  accessibilityLabel: string;
  action: (text: string, selection: TextSelection) => TextEdit;
  textStyle?: object;
}

const RichNotes = forwardRef<RichNotesHandle, Props>(function RichNotes(props, ref) {
  const [source, setSource] = useState(false);
  const switchMode = () => {
    props.onFlush();
    props.onBlur();
    setSource(!source);
  };
  return source ? (
    <MarkdownNotes {...props} ref={ref} onFormatted={switchMode} />
  ) : (
    <PhotoNotes
      ref={ref}
      value={props.value}
      taskId={props.taskId}
      allowPhotos={props.allowPhotos}
      onChangeText={props.onChangeText}
      onSource={switchMode}
      onFocus={props.onFocus}
      onBlur={() => { props.onBlur(); props.onFlush(); }}
    />
  );
});

const MarkdownNotes = forwardRef<RichNotesHandle, Props & { onFormatted: () => void }>(function MarkdownNotes(
  { taskId, value, onChangeText, onFlush, sheet, inputAccessoryViewID, onFocus, onBlur, onFormatted },
  forwardedRef
) {
  const accent = useAccent();
  const styles = useStyles();
  const inputRef = useRef<TextInput>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const selectionRef = useRef<TextSelection>({ start: value.length, end: value.length });
  const [focused, setFocused] = useState(false);
  const [measuredHeight, setMeasuredHeight] = useState(NOTES_MIN_HEIGHT);
  const growsByMeasure = Platform.OS === 'web' && !WEB_FIELD_SIZING;

  const focusEditor = () => {
    selectionRef.current = { start: valueRef.current.length, end: valueRef.current.length };
    const selection = selectionRef.current;
    inputRef.current?.focus();
    requestAnimationFrame(() => placeCaret(selection));
  };

  useImperativeHandle(forwardedRef, () => ({ focusAtEnd: focusEditor }));

  // `setSelection` is a native command, which the new architecture honours;
  // a `selection` sent through setNativeProps can be dropped there.
  const placeCaret = ({ start, end }: TextSelection) => {
    const input = inputRef.current;
    if (!input) return;
    if (typeof input.setSelection === 'function') input.setSelection(start, end);
    else input.setNativeProps({ selection: { start, end } });
  };

  /**
   * Where a toolbar edit wants the caret: between the markers of an empty pair,
   * or around the text it just wrapped. Writing the new text into the field
   * moves the caret to the end, and that write can land on either side of the
   * next frame, so the caret is placed in both spots and cleared after.
   */
  const pendingCaretRef = useRef<TextSelection | null>(null);
  const applyEdit = (formatter: ToolbarItem['action']) => {
    const edit = formatter(valueRef.current, selectionRef.current);
    valueRef.current = edit.text;
    selectionRef.current = edit.selection;
    pendingCaretRef.current = edit.selection;
    onChangeText(edit.text);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      placeCaret(edit.selection);
      requestAnimationFrame(() => {
        if (pendingCaretRef.current === edit.selection) pendingCaretRef.current = null;
      });
    });
  };
  const onExternalText = () => {
    if (pendingCaretRef.current) placeCaret(pendingCaretRef.current);
  };

  // ⌘B and ⌘I, from the menu bar or a key on the web, while the field has focus.
  useCommand('bold', () => applyEdit(toggleBold), focused);
  useCommand('italic', () => applyEdit(toggleItalic), focused);

  const toolbar: ToolbarItem[] = [
    { label: 'B', accessibilityLabel: 'Bold', action: toggleBold, textStyle: styles.boldButton },
    { label: 'I', accessibilityLabel: 'Italic', action: toggleItalic, textStyle: styles.italicButton },
    { label: 'S', accessibilityLabel: 'Strikethrough', action: toggleStrikethrough, textStyle: styles.strikeButton },
    { label: 'Link', accessibilityLabel: 'Insert link', action: insertLink },
    { label: '•', accessibilityLabel: 'Bulleted list', action: toggleBulletList },
    { label: '1.', accessibilityLabel: 'Numbered list', action: toggleNumberedList },
    { label: '❯', accessibilityLabel: 'Block quote', action: toggleQuote },
    { label: '<>', accessibilityLabel: 'Inline code', action: toggleInlineCode, textStyle: styles.monoButton },
    { label: '{ }', accessibilityLabel: 'Code block', action: toggleCodeBlock, textStyle: styles.monoButton },
    { label: 'H2', accessibilityLabel: 'Heading', action: toggleHeading, textStyle: styles.boldButton },
  ];

  return (
    <View>
      <View style={styles.header}>
        <Text style={[styles.sectionLabel, { flex: 1 }]}>Markdown</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Use formatted editor"
          hitSlop={8} onPress={onFormatted}>
          <Text style={[styles.modeButton, { color: accent }]}>Formatted</Text>
        </Pressable>
      </View>

      <ScrollView
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        style={styles.toolbarScroll}
        contentContainerStyle={styles.toolbar}
        accessibilityRole="toolbar"
      >
        {toolbar.map((item) => (
          <Pressable
            key={item.accessibilityLabel}
            onPress={() => applyEdit(item.action)}
            style={({ pressed }) => [styles.toolbarButton, pressed && styles.toolbarButtonPressed]}
            accessibilityRole="button"
            accessibilityLabel={item.accessibilityLabel}
          >
            <Text style={[styles.toolbarButtonText, item.textStyle]}>{item.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <NativeOwnedTextInput
        ref={inputRef as never}
        sheet={sheet}
        syncKey={taskId}
        onExternalText={onExternalText}
        value={value}
        onChangeText={(next) => {
          valueRef.current = next;
          onChangeText(next);
        }}
        onSelectionChange={(event) => {
          selectionRef.current = event.nativeEvent.selection;
        }}
        placeholder="Add notes with Markdown…"
        placeholderTextColor={styles.notesPlaceholder.color}
        style={[
          styles.notesInput,
          WEB_FIELD_SIZING && styles.notesInputFieldSizing,
          growsByMeasure && { height: Math.max(NOTES_MIN_HEIGHT, measuredHeight) },
        ]}
        onContentSizeChange={
          growsByMeasure
            ? (event) => setMeasuredHeight(Math.ceil(event.nativeEvent.contentSize.height))
            : undefined
        }
        multiline
        scrollEnabled={false}
        inputAccessoryViewID={inputAccessoryViewID}
        onFocus={() => {
          setFocused(true);
          onFocus();
        }}
        onBlur={() => {
          setFocused(false);
          onBlur();
          onFlush();
        }}
      />
    </View>
  );
});

export default RichNotes;

const useStyles = makeStyles((c) => ({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionLabel: {
    fontFamily: fonts.monoRegular,
    fontSize: 11.5,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.textTertiary,
  },
  modeButton: {
    fontFamily: fonts.sansMedium,
    fontSize: 13.5,
  },
  toolbarScroll: {
    marginHorizontal: -14,
    marginTop: 9,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: c.divider,
  },
  toolbar: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 4,
  },
  toolbarButton: {
    minWidth: 32,
    height: 30,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
    backgroundColor: c.surfaceMuted,
    borderWidth: 1,
    borderColor: c.border,
  },
  toolbarButtonPressed: {
    backgroundColor: c.chipBg,
  },
  toolbarButtonText: {
    fontFamily: fonts.sansMedium,
    fontSize: 13,
    color: c.textSecondary,
  },
  boldButton: {
    fontFamily: fonts.sansBold,
  },
  italicButton: {
    fontStyle: 'italic',
  },
  strikeButton: {
    textDecorationLine: 'line-through',
  },
  monoButton: {
    fontFamily: fonts.monoMedium,
    fontSize: 12,
  },
  notesInput: {
    fontFamily: fonts.sansRegular,
    fontSize: 15,
    lineHeight: 22,
    color: c.textPrimary,
    marginTop: 10,
    padding: 0,
    minHeight: NOTES_MIN_HEIGHT,
  },
  notesInputFieldSizing: {
    // Spread as a plain object, as `subtaskTitleInput` in TaskDetailView does:
    // the property isn't in React Native's style types.
    ...({ fieldSizing: 'content' } as object),
  },
  notesPlaceholder: {
    color: c.textTertiary,
  },
}));
