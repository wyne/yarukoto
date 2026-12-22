import React, { useEffect, useRef, useState } from 'react';
import { useColors } from '../../theme/ThemeContext';
import { useFieldFocus } from '../../theme/focus';
import { Pressable, Text, TextInput, View } from 'react-native';
import { PaperChoices } from '../ListPaper';
import { LIST_COLORS } from '../../theme/colors';
import Sheet from '../Sheet';
import NativeOwnedTextInput from '../NativeOwnedTextInput';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { useTasks } from '../../data/TaskContext';
import { FolderDef } from '../../data/types';

interface Props {
  visible: boolean;
  /**
   * The folder the list goes into, or null for the root — where it sits among
   * the folders rather than inside one. `visible` carries open/closed, because
   * null is now a destination in its own right.
   */
  folder: FolderDef | null;
  onClose: () => void;
}

export default function NewListSheet({ visible, folder, onClose }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const { addList } = useTasks();
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(LIST_COLORS[0]);
  const inputRef = useRef<TextInput>(null);
  const { focusProps, focusStyle } = useFieldFocus();

  useEffect(() => {
    if (!visible) return;
    setName('');
    setColor(LIST_COLORS[Math.floor(Math.random() * LIST_COLORS.length)]);
  }, [visible]);

  const create = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    addList(trimmed, folder?.id ?? null, color);
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={folder ? `New list in ${folder.name}` : 'New list'}
      keyboard
      scroll
      // Focus when the sheet presents, not on mount (the sheet can stay mounted
      // hidden), so the keyboard rises with the sheet.
      onShow={() => inputRef.current?.focus()}
    >
      <NativeOwnedTextInput
        ref={inputRef}
        sheet
        syncKey={visible}
        value={name}
        onChangeText={setName}
        placeholder="List name"
        placeholderTextColor={colors.textFaint}
        style={[styles.input, focusStyle]}
        {...focusProps}
        onSubmitEditing={create}
      />
      <Text style={styles.label}>Washi paper</Text>
      <PaperChoices color={color} onSelect={setColor} />
      <Pressable style={[styles.createBtn, !name.trim() && styles.createBtnDisabled]} onPress={create} disabled={!name.trim()}>
        <Text style={styles.createText}>Create</Text>
      </Pressable>
    </Sheet>
  );
}

const useStyles = makeStyles((c) => ({
  label: {
    fontFamily: fonts.monoRegular,
    fontSize: 11.5,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.textTertiary,
    marginTop: 14,
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.sansRegular,
    fontSize: 15,
    color: c.textPrimary,
    backgroundColor: c.surface,
  },
  createBtn: {
    marginTop: 14,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: c.inverseSurface,
  },
  createBtnDisabled: {
    opacity: 0.35,
  },
  createText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 16,
    color: c.inverseText,
  },
}));
