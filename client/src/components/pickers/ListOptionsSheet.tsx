import React, { useEffect, useState } from 'react';
import { useColors } from '../../theme/ThemeContext';
import { Pressable, Switch, Text, View } from 'react-native';
import Sheet from '../Sheet';
import NativeOwnedTextInput from '../NativeOwnedTextInput';
import { LIST_COLORS } from '../../theme/colors';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { ownsList, useTasks } from '../../data/TaskContext';
import { memberName } from '../../data/household';
import { ListDef } from '../../data/types';
import { confirmDestructive } from '../../data/confirm';
import { paperFor } from '../../theme/papers';
import { MINCHO } from '../../theme/typography';
import PaperChip from '../washi/PaperChip';

interface Props {
  /** The list being edited; null closes the sheet. */
  list: ListDef | null;
  onClose: () => void;
}

/** Rename, recolour or delete a list. Replaces the colour-only sheet. */
export default function ListOptionsSheet({ list, onClose }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const { state, household, setListColor, setListShared, renameList, deleteList } = useTasks();
  const [name, setName] = useState('');

  useEffect(() => {
    if (list) setName(list.name);
  }, [list]);

  if (!list) return <Sheet visible={false} onClose={onClose} title="List" children={null} />;

  const paper = paperFor(list.color);
  const owned = ownsList(list, household);
  const ownerName = owned ? null : memberName(household, list.ownerId);
  const taskCount = state.tasks.filter((t) => t.listId === list.id && !t.deletedAt).length;
  const trimmed = name.trim();
  const renamed = trimmed && trimmed !== list.name;

  const commitRename = () => {
    if (renamed) renameList(list.id, trimmed);
    onClose();
  };

  const confirmDelete = () => {
    // Say what happens to the tasks — "delete list" is otherwise ambiguous about
    // whether it takes them with it.
    const fate =
      taskCount === 0
        ? 'It has no tasks.'
        : `Its ${taskCount} task${taskCount === 1 ? '' : 's'} will move to Inbox, not be deleted.`;
    confirmDestructive(`Delete "${list.name}"?`, fate, () => {
      deleteList(list.id);
      onClose();
    });
  };

  return (
    <Sheet visible onClose={onClose} title={`Edit ${list.name}`} keyboard>
      <Text style={styles.label}>Name</Text>
      <NativeOwnedTextInput
        sheet
        syncKey={list.id}
        value={name}
        onChangeText={setName}
        placeholder="List name"
        placeholderTextColor={colors.textFaint}
        style={styles.input}
        onSubmitEditing={commitRename}
        returnKeyType="done"
      />

      <Text style={styles.label}>Paper</Text>
      <View style={styles.swatches} accessibilityRole="radiogroup" accessibilityLabel="Paper">
        {LIST_COLORS.map((color) => (
          <PaperChip
            key={color}
            color={color}
            size={44}
            active={list.color === color}
            onPress={() => setListColor(list.id, color)}
          />
        ))}
      </View>
      {paper && (
        <View style={styles.paperLine}>
          <Text style={[styles.paperKanji, { color: list.color }]}>{paper.kanji}</Text>
          <Text style={styles.paperName}>
            {paper.name} · {paper.meaning}
            <Text style={styles.paperWish}>{'  '}{paper.wish}</Text>
          </Text>
        </View>
      )}

      {household && (
        <>
          <Text style={[styles.label, { marginTop: 18 }]}>Household</Text>
          {owned ? (
            <View style={styles.shareRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.shareTitle}>Share with household</Text>
                <Text style={styles.shareHint}>
                  {list.shared
                    ? 'Everyone in the household sees and edits this list.'
                    : 'Only you see this list.'}
                </Text>
              </View>
              <Switch
                value={!!list.shared}
                onValueChange={(shared) => setListShared(list.id, shared)}
                accessibilityLabel="Share with household"
              />
            </View>
          ) : (
            <Text style={styles.shareHint}>
              {ownerName ? `Shared by ${ownerName}.` : 'Shared with you.'} Only they can make it private or delete it.
            </Text>
          )}
        </>
      )}

      <Pressable
        style={[styles.saveBtn, !renamed && styles.saveBtnDisabled]}
        onPress={commitRename}
        disabled={!renamed}
      >
        <Text style={styles.saveText}>{renamed ? 'Save name' : 'Done'}</Text>
      </Pressable>

      {owned && (
        <Pressable style={styles.deleteBtn} onPress={confirmDelete}>
          <Text style={styles.deleteText}>Delete list</Text>
        </Pressable>
      )}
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
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.sansRegular,
    fontSize: 16,
    color: c.textPrimary,
    backgroundColor: c.surface,
    marginBottom: 18,
  },
  swatches: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  paperLine: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
    marginTop: 12,
  },
  paperKanji: {
    fontFamily: MINCHO,
    fontSize: 18,
    fontWeight: '600',
  },
  paperName: {
    flexShrink: 1,
    fontFamily: fonts.sansMedium,
    fontSize: 14,
    color: c.textPrimary,
  },
  paperWish: {
    fontFamily: fonts.sansRegular,
    color: c.textSecondary,
  },
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  shareTitle: {
    fontFamily: fonts.sansRegular,
    fontSize: 16,
    color: c.textPrimary,
  },
  shareHint: {
    marginTop: 2,
    fontFamily: fonts.sansRegular,
    fontSize: 13,
    lineHeight: 17,
    color: c.textTertiary,
  },
  saveBtn: {
    marginTop: 20,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: c.inverseSurface,
  },
  saveBtnDisabled: {
    backgroundColor: c.textFaint,
  },
  saveText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 16,
    color: c.inverseText,
  },
  deleteBtn: {
    marginTop: 4,
    paddingVertical: 14,
    alignItems: 'center',
  },
  deleteText: {
    fontFamily: fonts.sansMedium,
    fontSize: 15,
    color: c.priorityHigh,
  },
}));
