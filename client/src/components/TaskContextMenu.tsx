import React, { useEffect, useState } from 'react';
import { BackHandler, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn } from 'react-native-reanimated';
import Pressable from './HoverPressable';
import { priorityColor } from '../theme/colors';
import { makeStyles } from '../theme/styles';
import { fonts } from '../theme/typography';
import { useAccent, useColors } from '../theme/ThemeContext';
import { hoverable } from '../theme/hover';
import type { Task } from '../data/types';
import { DATES, PRIORITIES, type TaskMenuCommand } from './taskMenuActions';
import Popover, { PopoverAnchor } from './Popover';
import { useClaimDrawerSwipe } from '../navigation/drawerSwipe';
import { IconCheckBig, IconRepeat, IconStack, IconTag, IconTrash } from '../icons/Icons';

interface Props {
  task: Task | null;
  /** Where the press landed, in window coordinates. */
  at: PopoverAnchor | null;
  onClose: () => void;
  onAction: (task: Task, action: TaskMenuCommand) => void;
}

/**
 * Context menu for a task: the edits worth making without opening it.
 *
 * Date and priority lead, as the two fields changed often enough to be worth a
 * single click, and both show what the task currently holds. Anything needing a
 * choice of its own — a specific date, a list, tags — hands off to the sheet
 * that already owns it rather than reimplementing the picker in miniature.
 */
export default function TaskContextMenu({ task, at, onClose, onAction }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const accent = useAccent();
  if (!task || !at) return null;

  const now = new Date();
  // Closing on every choice is deliberate: these are one-shot edits, and leaving
  // the menu up over a row that just moved under a sort would be disorienting.
  const run = (action: TaskMenuCommand) => () => {
    onAction(task, action);
    onClose();
  };

  const content = (
    <>
      <Text style={styles.label}>Date</Text>
      <View style={styles.chips}>
        {DATES.map((d) => {
          const value = d.get(now);
          const active = (task.dueDate ?? undefined) === value;
          return (
            <Pressable
              key={d.label}
              onPress={run(d.id)}
              style={hoverable(
                [styles.chip, active && { backgroundColor: accent, borderColor: accent }],
                active ? null : styles.chipHovered
              )}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{d.label}</Text>
            </Pressable>
          );
        })}
        <Pressable onPress={run('pickDate')} style={hoverable(styles.chip, styles.chipHovered)}>
          <Text style={styles.chipText}>Pick…</Text>
        </Pressable>
      </View>

      <Text style={styles.label}>Priority</Text>
      <View style={styles.chips}>
        {PRIORITIES.map((p) => {
          const active = task.priority === p.value;
          const tint = p.value === 'none' ? colors.ringNone : priorityColor(p.value, colors);
          return (
            <Pressable
              key={p.value}
              onPress={run(p.value)}
              style={hoverable(
                [styles.chip, active && { backgroundColor: tint, borderColor: tint }],
                active ? null : styles.chipHovered
              )}
            >
              <View style={[styles.dot, { borderColor: active ? '#fff' : tint }]} />
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{p.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.divider} />

      <Row
        icon={<IconCheckBig size={15} color={colors.textSecondary} />}
        label={task.completed ? 'Mark as not done' : 'Mark as done'}
        onPress={run('complete')}
      />
      {!!task.repeat && !task.completed && (
        <Row icon={<IconRepeat size={16} color={colors.textSecondary} />} label="Skip this occurrence" onPress={run('skip')} />
      )}
      <Row icon={<IconStack size={16} />} label="Move to…" onPress={run('move')} />
      <Row icon={<IconTag size={16} />} label="Tags…" onPress={run('tags')} />

      <View style={styles.divider} />

      <Row icon={<IconTrash size={16} />} label="Delete" destructive onPress={run('delete')} />
    </>
  );

  if (Platform.OS === 'android') {
    return <HoldMenu anchor={at} onClose={onClose}>{content}</HoldMenu>;
  }
  return (
    <Popover visible onClose={onClose} anchor={at} align="start" width={292}>
      {content}
    </Popover>
  );
}

// An Android Modal opens a new window, cancelling the touch that the list
// needs to continue the drag. Keep this menu inside the screen instead.
function HoldMenu({ anchor, onClose, children }: {
  anchor: PopoverAnchor;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { top } = useSafeAreaInsets();
  useClaimDrawerSwipe();
  const [frame, setFrame] = useState<PopoverAnchor | null>(null);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);

  return (
    <View
      style={[StyleSheet.absoluteFill, { top }]}
      onLayout={(event) => event.currentTarget.measureInWindow((x, y, width, height) => setFrame({ x, y, width, height }))}
    >
      {frame && (
        <Animated.View entering={FadeIn.duration(120)} style={StyleSheet.absoluteFill}>
          <Popover
            inline visible align="start" width={324} bounds={frame} onClose={onClose}
            anchor={{ ...anchor, x: anchor.x - frame.x, y: anchor.y - frame.y }}
          >
            <ScrollView style={{ maxHeight: frame.height - 48 }}>{children}</ScrollView>
          </Popover>
        </Animated.View>
      )}
    </View>
  );
}

function Row({
  icon,
  label,
  onPress,
  destructive,
}: {
  icon: React.ReactNode;
  label: string;
  onPress: () => void;
  destructive?: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} style={hoverable(styles.row, styles.rowHovered)}>
      <View style={styles.rowIcon}>{icon}</View>
      <Text style={[styles.rowText, destructive && { color: colors.priorityHigh }]}>{label}</Text>
    </Pressable>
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
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 14,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 5,
    minHeight: Platform.OS === 'android' ? 40 : undefined,
    justifyContent: 'center',
  },
  chipHovered: {
    backgroundColor: c.hoverBg,
  },
  chipText: {
    fontFamily: fonts.sansMedium,
    fontSize: 12.5,
    color: c.textPrimary,
  },
  chipTextActive: {
    color: '#fff',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 2,
  },
  divider: {
    height: 1,
    backgroundColor: c.divider,
    marginBottom: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 7,
    paddingHorizontal: 6,
    paddingVertical: 8,
    minHeight: Platform.OS === 'android' ? 48 : undefined,
  },
  rowHovered: {
    backgroundColor: c.hoverBg,
  },
  rowIcon: {
    width: 18,
    alignItems: 'center',
  },
  rowText: {
    fontFamily: fonts.sansRegular,
    fontSize: 15,
    color: c.textPrimary,
  },
}));
