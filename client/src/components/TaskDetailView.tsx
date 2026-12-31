import React, { useEffect, useRef, useState } from 'react';
import { InputAccessoryView, Keyboard, KeyboardAvoidingView, Platform, ScrollView, ScrollViewProps, StyleSheet, Text, TextInput, View } from 'react-native';
import Pressable from './HoverPressable';
import { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { priorityColor } from '../theme/colors';
import { makeStyles } from '../theme/styles';
import { useHoverBg } from '../theme/hover';
import { fonts } from '../theme/typography';
import { useAccent, useColors } from '../theme/ThemeContext';
import { DESKTOP_UI, FINE_POINTER } from '../data/platform';
import { useTasks } from '../data/TaskContext';
import { getListById } from '../data/selectors';
import { formatDueFull, formatTime24to12 } from '../data/dateUtils';
import { confirmDestructive } from '../data/confirm';
import { Priority } from '../data/types';
import {
  clearDateLabel,
  normalizeReminders,
  reminderOffsetLabel,
  reminderSummary,
  taskPatchForReminders,
} from '../data/reminders';
import Card from './Card';
import Divider from './Divider';
import DragList from './DragList';
import TaskCheckbox from './TaskCheckbox';
import {
  IconCalendarBox,
  IconBell,
  IconChevronDown,
  IconClock,
  IconFlag,
  IconPlus,
  IconRepeat,
  IconTag,
  IconTrash,
} from '../icons/Icons';
import DueDateQuickMenu from './pickers/DueDateQuickMenu';
import DueTimeQuickMenu from './pickers/DueTimeQuickMenu';
import ReminderQuickMenu from './pickers/ReminderQuickMenu';
import RepeatQuickMenu from './pickers/RepeatQuickMenu';
import { describeRepeat } from '../data/recurrence';
import ListPickerSheet from './pickers/ListPickerSheet';
import TagPickerSheet from './pickers/TagPickerSheet';
import PriorityPickerSheet from './pickers/PriorityPickerSheet';
import Tooltip from './Tooltip';
import TaskHistorySheet from './TaskHistorySheet';
import { measureAnchor, PopoverAnchor } from './Popover';
import { useNativeDateTimePicker } from '../navigation/DateTimePickerContext';
import { useTaskTextDraft } from './useTaskTextDraft';
import { useSheetBottomPadding } from './useSheetInsets';
import NativeOwnedTextInput from './NativeOwnedTextInput';
import { dismissKeyboard, isEditorFocused } from '../data/keyboard';
import RichNotes, { RichNotesHandle } from './RichNotes';
import KeyCommandsView from '../../modules/mac-pointer/src/KeyCommandsView';
import { focusNextPane, focusPane, usePaneFocus } from '../navigation/focusPanes';
import { useCommand } from '../navigation/MenuCommands';

interface Props {
  taskId: string;
  onClose: () => void;
  /** 'pane' is the wide-layout third column; 'sheet' is the narrow pull-up. */
  variant: 'pane' | 'sheet';
  /** False while a dismissed sheet remains mounted for its closing animation. */
  active?: boolean;
}

const PRIORITY_LABELS: Record<Priority, string> = { none: 'None', low: 'Low', medium: 'Medium', high: 'High' };

const KEYBOARD_ACCESSORY_ID = 'task-detail-keyboard-accessory';

export default function TaskDetailView({ taskId, onClose, variant, active = true }: Props) {
  const hoverBg = useHoverBg();
  const colors = useColors();
  const styles = useStyles();
  const accent = useAccent();
  const insets = useSafeAreaInsets();
  const {
    state,
    updateTask,
    beginTaskEdit,
    endTaskEdit,
    toggleComplete,
    skipOccurrence,
    deleteTasks,
    addSubtask,
    toggleSubtask,
    supportsFeature,
  } = useTasks();
  const presentDateTimePicker = useNativeDateTimePicker();
  const task = state.tasks.find((t) => t.id === taskId);
  const textDraft = useTaskTextDraft({
    taskId,
    task,
    active: active && !!task,
    updateTask,
    beginTaskEdit,
    endTaskEdit,
  });
  // The sheet supplies its own top chrome and safe-area padding.
  // A touch screen with no top inset still keeps its first few points for the
  // system, which takes the taps there, so the header starts below them, level
  // with the list's.
  const paneTop = FINE_POINTER ? insets.top : Math.max(insets.top, 8);
  const topPad = variant === 'pane' ? paneTop + 6 : 6;
  // Both variants run to the bottom edge of the screen, so the scroll's own
  // tail is what has to clear the home indicator and the display's corners.
  const bottomPad = useSheetBottomPadding();

  // In the sheet, the scrollable must be the library's so the sheet's pan gesture
  // coordinates with it: drag down at the top closes the sheet, otherwise the
  // content scrolls. Outside a sheet (the wide-layout pane) it throws, so the
  // plain ScrollView stays for that variant.
  const Scroll: React.ComponentType<ScrollViewProps> =
    variant === 'sheet' ? (BottomSheetScrollView as React.ComponentType<ScrollViewProps>) : ScrollView;

  const [picker, setPicker] = useState<'list' | 'tags' | 'priority' | null>(null);
  const [pickerAnchor, setPickerAnchor] = useState<PopoverAnchor | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyAnchor, setHistoryAnchor] = useState<PopoverAnchor | null>(null);
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [newSubtask, setNewSubtask] = useState('');
  const [focusedSubtaskId, setFocusedSubtaskId] = useState<string | null>(null);
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<string, string>>({});
  const subtaskDraftsRef = useRef<Record<string, string>>({});

  const notesRef = useRef<RichNotesHandle>(null);

  // Pushed, not switched: these sit over the detail sheet rather than replacing it.
  // Measured from the pressed row so the desktop can tether the picker to it.
  const openPicker = (which: 'list' | 'tags' | 'priority') => (e: { currentTarget: unknown }) => {
    dismissKeyboard();
    measureAnchor(e, (at) => {
      setPickerAnchor(at);
      setPicker(which);
    });
  };
  const closePicker = () => setPicker(null);
  // The date and time rows, measured so the desktop can open the custom
  // picker beside the row it was chosen from.
  const dateRowRef = useRef<View>(null);
  const timeRowRef = useRef<View>(null);
  const measureRow = (row: React.RefObject<View | null>, then: (anchor: PopoverAnchor | null) => void) => {
    if (row.current) row.current.measureInWindow((x, y, width, height) => then({ x, y, width, height }));
    else then(null);
  };
  const openDatePicker = () => {
    if (!task) return;
    dismissKeyboard();
    measureRow(dateRowRef, (anchor) => presentDateTimePicker({
      anchor,
      mode: 'date',
      date: task.dueDate,
      time: task.dueTime,
      clearDateLabel: clearDateLabel(task),
      onChange: (dueDate, dueTime) => updateTask(task.id, { dueDate, dueTime }),
    }));
  };
  const openTimePicker = () => {
    if (!task) return;
    measureRow(timeRowRef, (anchor) => presentDateTimePicker({
      anchor,
      mode: 'time',
      date: task.dueDate,
      time: task.dueTime,
      onChange: (dueDate, dueTime) => updateTask(task.id, { dueDate, dueTime }),
    }));
  };

  const subtaskInputRef = useRef<TextInput>(null);
  const [keyboardUp, setKeyboardUp] = useState(false);
  const [keyboardInputFocused, setKeyboardInputFocused] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const show = Keyboard.addListener(showEvent, () => setKeyboardUp(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardUp(false);
      setKeyboardInputFocused(false);
    });
    return () => { show.remove(); hide.remove(); };
  }, []);

  /**
   * Tab through the pane's fields, on the desktop: the title, the notes, each
   * subtask, then the add-subtask field. Shift-Tab goes back. Past either end,
   * the keyboard moves on round the window's panes (focusPanes.ts), so a title
   * never gets a tab character typed into it and Tab always goes somewhere.
   * Escape hands the keyboard back to the list, with the task still open.
   *
   * Which field has focus is tracked here rather than asked of the platform,
   * since the Mac has no way to ask; each field reports it as it gains focus.
   */
  const titleRef = useRef<TextInput>(null);
  const subtaskRefs = useRef<Record<string, TextInput | null>>({});
  const focusedField = useRef<string | null>(null);
  const fieldFocused = (field: string) => () => {
    focusedField.current = field;
  };
  const fieldBlurred = (field: string) => () => {
    if (focusedField.current === field) focusedField.current = null;
  };
  const focusField = (field: string) => {
    if (field === 'title') titleRef.current?.focus();
    else if (field === 'notes') notesRef.current?.focusAtEnd();
    else if (field === 'newSubtask') {
      if (addingSubtask) subtaskInputRef.current?.focus();
      // Mounts with autoFocus.
      else setAddingSubtask(true);
    } else subtaskRefs.current[field.slice('subtask:'.length)]?.focus();
  };
  const stepField = (delta: 1 | -1): boolean => {
    const order = ['title', 'notes', ...(task?.subtasks ?? []).map((st) => `subtask:${st.id}`), 'newSubtask'];
    const at = focusedField.current ? order.indexOf(focusedField.current) : -1;
    // Nothing of ours has focus — a button, on the web: Tab there is the browser's.
    if (at === -1) return false;
    const next = at + delta;
    if (next < 0 || next >= order.length) focusNextPane('pane', delta);
    else focusField(order[next]);
    return true;
  };
  const handlePaneKey = (name: string): boolean => {
    if (name === 'tab') return stepField(1);
    if (name === 'shift+tab') return stepField(-1);
    if (name !== 'escape') return false;
    textDraft.flush();
    if (!focusPane('list')) dismissKeyboard();
    return true;
  };
  usePaneFocus('pane', () => focusField('title'), variant === 'pane' && !!task, taskId);

  // The server's record of this task. Local and sample mode keep none, which
  // supportsFeature would otherwise answer yes to.
  const historySupported = state.mode === 'server' && supportsFeature('taskHistory');
  // From the link it hangs off the link; from the menu bar or ⌘K there is
  // nothing pressed to tether to, so it opens as a dialog.
  const openHistory = (e?: { currentTarget: unknown }) => {
    textDraft.flush();
    if (!e) {
      setHistoryAnchor(null);
      setHistoryOpen(true);
      return;
    }
    measureAnchor(e, (at) => {
      setHistoryAnchor(at);
      setHistoryOpen(true);
    });
  };
  useCommand('showHistory', () => openHistory(), variant === 'pane' && active && !!task && historySupported);
  // ⌘↩ from a subtask's field checks off that subtask, not the task it belongs
  // to: the caret says which one the hand means. Registered on focus, over the
  // list's answer, and withdrawn on blur, so from anywhere else ⌘↩ is the
  // list's again. A toggle, since a subtask has no undo toast to take it back.
  useCommand(
    'completeTask',
    () => {
      if (!task || !focusedSubtaskId) return;
      // The title typed so far first, so the toggle lands on it rather than
      // being written over when the field later blurs and commits.
      commitSubtaskTitle(focusedSubtaskId);
      toggleSubtask(task.id, focusedSubtaskId);
    },
    variant === 'pane' && active && !!task && !!focusedSubtaskId
  );

  if (!task) {
    return (
      <View style={[styles.screen, { paddingTop: topPad + 6 }]}>
        <Text style={styles.notFound}>This task no longer exists.</Text>
      </View>
    );
  }

  const list = getListById(state.lists, task.listId);
  const folder = list ? state.folders.find((f) => f.id === list.folderId) : undefined;
  const doneCount = task.subtasks.filter((s) => s.done).length;
  const listLabel = list ? (folder ? `${folder.name} / ${list.name}` : list.name) : 'Inbox';
  const reminders = normalizeReminders(task.reminders);
  const reminderLabel = reminderSummary(reminders);
  const remindersSupported = supportsFeature('taskReminders');
  const repeatSupported = supportsFeature('taskRepeat');

  const confirmDelete = () => {
    confirmDestructive('Delete task?', textDraft.title, () => {
      textDraft.flush();
      deleteTasks([task.id]);
      onClose();
    });
  };

  const reorderSubtasks = (ids: string[]) => {
    const byId = new Map(task.subtasks.map((s) => [s.id, s]));
    const subtasks = ids.map((id) => byId.get(id)).filter((s): s is (typeof task.subtasks)[number] => !!s);
    if (subtasks.length !== task.subtasks.length) return;
    updateTask(task.id, { subtasks });
  };

  const removeSubtask = (subtaskId: string) => {
    const { [subtaskId]: _removed, ...rest } = subtaskDraftsRef.current;
    subtaskDraftsRef.current = rest;
    setSubtaskDrafts(rest);
    if (focusedSubtaskId === subtaskId) setFocusedSubtaskId(null);
    updateTask(task.id, { subtasks: task.subtasks.filter((s) => s.id !== subtaskId) });
  };

  const setSubtaskDraft = (subtaskId: string, title: string) => {
    const next = { ...subtaskDraftsRef.current, [subtaskId]: title };
    subtaskDraftsRef.current = next;
    setSubtaskDrafts(next);
  };

  const commitSubtaskTitle = (subtaskId: string) => {
    const draft = subtaskDraftsRef.current[subtaskId];
    if (draft === undefined) return;
    const subtask = task.subtasks.find((s) => s.id === subtaskId);
    const { [subtaskId]: _removed, ...rest } = subtaskDraftsRef.current;
    subtaskDraftsRef.current = rest;
    setSubtaskDrafts(rest);
    if (!subtask) {
      return;
    }

    const title = draft.trim();
    if (!title || title === subtask.title) return;
    updateTask(task.id, {
      subtasks: task.subtasks.map((s) => (s.id === subtaskId ? { ...s, title } : s)),
    });
  };

  const submitNewSubtask = () => {
    const title = newSubtask.trim();
    if (!title) {
      setNewSubtask('');
      setAddingSubtask(false);
      return;
    }

    addSubtask(task.id, title);
    // Clearing the state is enough on its own: on the web the field is
    // controlled, and on native NativeOwnedTextInput pushes the emptied value
    // down to the field it owns. `setNativeProps` is not on the web host node,
    // and calling it threw before the reset below ever ran.
    subtaskInputRef.current?.clear();
    setNewSubtask('');
    requestAnimationFrame(() => subtaskInputRef.current?.focus());
  };

  /**
   * Return in the title moves to the end of the notes. The keyboard never drops,
   * so the field switch reads as one continuous motion.
   */
  const jumpToNotes = () => {
    notesRef.current?.focusAtEnd();
  };

  const submitTitle = () => {
    textDraft.flush();
    jumpToNotes();
  };

  const closeDetail = () => {
    textDraft.flush();
    onClose();
  };

  /** See the title field below: the web deliberately does not wrap. */
  const titleWraps = Platform.OS !== 'web';
  /**
   * Subtasks do wrap on the web, so they stay textareas — but a textarea opens
   * two rows tall and stays that height, which left a one-line subtask sitting
   * in a box built for a paragraph and clipped anything past two lines. Start
   * it at a single row and hand the sizing to the browser, which grows and
   * shrinks the box with the text. `rows` is web-only here: on Android the same
   * prop caps a multiline field instead of seeding it.
   */
  const subtaskGrowProps = Platform.OS === 'web' ? ({ rows: 1 } as const) : null;
  /**
   * `submitBehavior` is what native reads to keep a field focused through
   * Return; the web still reads the older `blurOnSubmit`, and without it the
   * add-subtask row blurs itself just after submitting, so the second subtask
   * in a row could not be typed. Native is left on `submitBehavior` alone,
   * which warns if the two are passed together.
   */
  const keepFocusOnSubmitProps = Platform.OS === 'web' ? ({ blurOnSubmit: false } as const) : null;
  /**
   * Pane only, and deliberately just one field's worth.
   *
   * RCTInputAccessoryComponentView binds to a single input: on didMoveToWindow it
   * takes the *first* view in the window whose inputAccessoryViewID matches, keeps
   * one weak ref to it, and never re-binds. Tagging every input with the same id
   * therefore wires the accessory to whichever mounts first and leaves the rest
   * bare — so the sheet uses a bottom-sheet footer instead.
   */
  const accessoryProps = Platform.OS === 'ios' && variant === 'pane' ? { inputAccessoryViewID: KEYBOARD_ACCESSORY_ID } : {};
  const registerInputWithSheet = variant === 'sheet' && Platform.OS !== 'ios';
  const showFloatingKeyboardDismiss = variant === 'sheet' && Platform.OS !== 'ios' && (keyboardUp || keyboardInputFocused);

  /**
   * The task's fields, split by whether they hold anything.
   *
   * A field with a value gets a labeled row, since the value is worth reading. An
   * empty one folds into the tray below as an icon, so a bare task doesn't spend
   * a row on each thing it doesn't have. The tray uses the composer's icons in the
   * composer's order. Reminder and Repeat keep a word beside theirs: the composer
   * never shows them, so nothing else teaches what the icons mean. Time, reminders
   * and repeat all count from the date, so they only appear once there is one.
   */
  const dated = !!task.dueDate;
  const offerReminders = dated && remindersSupported;
  const offerRepeat = dated && repeatSupported && !task.completed;
  const priorityTint = task.priority === 'none' ? colors.textTertiary : priorityColor(task.priority, colors);

  const fieldRows: { key: string; node: React.ReactNode }[] = [];
  const trayItems: { key: string; label: string; node: React.ReactNode }[] = [];
  /** A tray icon's face. Inside a menu, the menu is the button, so the face only names itself natively. */
  const trayFace = (
    Icon: React.ComponentType<{ size?: number; color?: string }>,
    label: string,
    word?: string
  ) => (
    <View
      style={styles.trayItem}
      accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
      accessibilityLabel={Platform.OS === 'web' ? undefined : `Add ${label.toLowerCase()}`}
    >
      <Icon size={17} color={colors.textTertiary} />
      {!!word && <Text style={styles.trayWord}>{word}</Text>}
    </View>
  );

  const dateMenu = (trigger: React.ReactNode, style?: object) => (
    <DueDateQuickMenu
      date={task.dueDate}
      time={task.dueTime}
      style={style}
      onChange={(dueDate, dueTime) => updateTask(task.id, { dueDate, dueTime })}
      onCustomDate={openDatePicker}
      clearLabel={clearDateLabel(task)}
    >
      {trigger}
    </DueDateQuickMenu>
  );
  if (dated) {
    fieldRows.push({
      key: 'date',
      node: (
        <View ref={dateRowRef} collapsable={false} style={styles.metaRow}>
          <IconCalendarBox size={18} color={colors.textSecondary} />
          <Text style={styles.metaLabelFixed}>Date</Text>
          {dateMenu(
            <View style={[styles.metaValueButton, styles.menuValueButton]}>
              <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.metaValue, styles.dueValue, { color: accent }]}>
                {formatDueFull(task.dueDate)}
              </Text>
              <IconChevronDown size={12} color={accent} strokeWidth={1.8} />
            </View>,
            styles.metaValueMenu
          )}
        </View>
      ),
    });
  } else {
    trayItems.push({
      key: 'date',
      label: 'Date',
      node: (
        <View ref={dateRowRef} collapsable={false}>
          {dateMenu(trayFace(IconCalendarBox, 'Date'))}
        </View>
      ),
    });
  }

  if (dated) {
    const timeMenu = (trigger: React.ReactNode, style?: object) => (
      <DueTimeQuickMenu
        time={task.dueTime}
        style={style}
        onChange={(dueTime) => updateTask(task.id, { dueTime })}
        onPickTime={openTimePicker}
      >
        {trigger}
      </DueTimeQuickMenu>
    );
    if (task.dueTime) {
      fieldRows.push({
        key: 'time',
        node: (
          <View ref={timeRowRef} collapsable={false} style={styles.metaRow}>
            <IconClock size={18} color={colors.textSecondary} />
            <Text style={styles.metaLabelFixed}>Time</Text>
            {timeMenu(
              <View
                accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
                accessibilityLabel={Platform.OS === 'web' ? undefined : `Time, ${formatTime24to12(task.dueTime)}`}
                style={[styles.metaValueButton, styles.menuValueButton]}
              >
                <Text style={[styles.metaValue, { color: accent }]}>{formatTime24to12(task.dueTime)}</Text>
                <IconChevronDown size={12} color={accent} strokeWidth={1.8} />
              </View>,
              styles.metaValueMenu
            )}
          </View>
        ),
      });
    } else {
      trayItems.push({
        key: 'time',
        label: 'Time',
        node: (
          <View ref={timeRowRef} collapsable={false}>
            {timeMenu(trayFace(IconClock, 'Time'))}
          </View>
        ),
      });
    }
  }

  if (offerReminders) {
    const reminderMenu = (trigger: React.ReactNode, style?: object) => (
      <ReminderQuickMenu
        reminders={reminders}
        dueTime={task.dueTime}
        style={style}
        onChange={(next) => updateTask(task.id, taskPatchForReminders(task, next))}
      >
        {trigger}
      </ReminderQuickMenu>
    );
    if (reminders.length > 0) {
      fieldRows.push({
        key: 'reminders',
        node: (
          <View style={styles.metaRow}>
            <IconBell size={18} color={colors.textSecondary} />
            <Text style={styles.metaLabelFixed}>Reminders</Text>
            {reminderMenu(
              <View style={[styles.metaValueButton, styles.menuValueButton]}>
                {reminders.length === 1 ? (
                  <View style={styles.reminderValue}>
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={[styles.metaValue, styles.reminderMainValue, { color: accent }]}
                    >
                      {reminderOffsetLabel(reminders[0].offsetDays)}
                    </Text>
                    <Text numberOfLines={1} style={styles.reminderTimeValue}>
                      ({formatTime24to12(reminders[0].time)})
                    </Text>
                  </View>
                ) : (
                  <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.metaValue, styles.dueValue, { color: accent }]}>
                    {reminderLabel}
                  </Text>
                )}
                <IconChevronDown size={12} color={accent} strokeWidth={1.8} />
              </View>,
              styles.metaValueMenu
            )}
          </View>
        ),
      });
    } else {
      trayItems.push({ key: 'reminders', label: 'Reminders', node: <View>{reminderMenu(trayFace(IconBell, 'Reminder', 'Remind'))}</View> });
    }
  }

  if (offerRepeat) {
    const repeatMenu = (trigger: React.ReactNode, style?: object) => (
      <RepeatQuickMenu
        dueDate={task.dueDate!}
        repeat={task.repeat}
        style={style}
        onChange={(repeat) => updateTask(task.id, { repeat })}
        onSkip={() => skipOccurrence(task.id)}
      >
        {trigger}
      </RepeatQuickMenu>
    );
    if (task.repeat) {
      fieldRows.push({
        key: 'repeat',
        node: (
          <View style={styles.metaRow}>
            <IconRepeat size={18} color={colors.textSecondary} />
            <Text style={styles.metaLabelFixed}>Repeat</Text>
            {repeatMenu(
              <View style={[styles.metaValueButton, styles.menuValueButton]}>
                <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.metaValue, styles.dueValue, { color: accent }]}>
                  {describeRepeat(task.repeat, task.dueDate!)}
                </Text>
                <IconChevronDown size={12} color={accent} strokeWidth={1.8} />
              </View>,
              styles.metaValueMenu
            )}
          </View>
        ),
      });
    } else {
      trayItems.push({ key: 'repeat', label: 'Repeat', node: <View>{repeatMenu(trayFace(IconRepeat, 'Repeat', 'Repeat'))}</View> });
    }
  }

  if (task.priority !== 'none') {
    fieldRows.push({
      key: 'priority',
      node: (
        <Pressable style={hoverBg(styles.metaRow)} onPress={openPicker('priority')}>
          <IconFlag size={18} color={priorityTint} filled />
          <Text style={styles.metaLabelFixed}>Priority</Text>
          <View style={[styles.metaValueButton, styles.metaValueMenu]}>
            <Text style={[styles.metaValue, { color: priorityTint }]}>{PRIORITY_LABELS[task.priority]}</Text>
            <IconChevronDown size={12} color={priorityTint} strokeWidth={1.8} />
          </View>
        </Pressable>
      ),
    });
  } else {
    trayItems.push({
      key: 'priority',
      label: 'Priority',
      node: (
        <Pressable style={hoverBg(styles.trayItem)} onPress={openPicker('priority')} accessibilityLabel="Add priority">
          <IconFlag size={17} color={colors.textTertiary} />
        </Pressable>
      ),
    });
  }

  if (task.tags.length > 0) {
    fieldRows.push({
      key: 'tags',
      node: (
        <Pressable style={hoverBg(styles.metaRow)} onPress={openPicker('tags')}>
          <IconTag size={18} color={colors.textSecondary} />
          <Text style={styles.metaLabelFixed}>Tags</Text>
          <View style={styles.tagsWrap}>
            {task.tags.map((t) => (
              <View key={t} style={styles.tagChip}>
                <Text style={styles.tagChipText}>#{t}</Text>
              </View>
            ))}
          </View>
        </Pressable>
      ),
    });
  } else {
    trayItems.push({
      key: 'tags',
      label: 'Tags',
      node: (
        <Pressable style={hoverBg(styles.trayItem)} onPress={openPicker('tags')} accessibilityLabel="Add tags">
          <IconTag size={17} color={colors.textTertiary} />
        </Pressable>
      ),
    });
  }

  const content = (
    <View
      style={[styles.screen, { paddingTop: topPad }]}
      // A tap on nothing in particular ends editing in the notes, as the scroll
      // view below already does for its text fields. Controls claim their own
      // taps first, and a scroll takes the touch away before it is released.
      onStartShouldSetResponder={() => Platform.OS !== 'web' && isEditorFocused()}
      onResponderRelease={dismissKeyboard}
    >
      <View style={styles.header}>
        {/* Both flanks hold their width so the list stays optically centred. */}
        <View style={styles.headerSide}>
          {variant === 'pane' && (
            <Pressable onPress={closeDetail} hitSlop={8}>
              <Text style={[styles.close, { color: accent }]} numberOfLines={1}>
                Close
              </Text>
            </Pressable>
          )}
        </View>
        <Pressable
          style={hoverBg(styles.listCrumb)}
          onPress={openPicker('list')}
          accessibilityRole="button"
          accessibilityLabel={`List, ${listLabel}. Move this task`}
        >
          {!!list && <View style={[styles.crumbDot, { backgroundColor: list.color }]} />}
          <Text style={styles.crumbText} numberOfLines={1}>
            {listLabel}
          </Text>
          <IconChevronDown size={11} color={colors.textTertiary} strokeWidth={2} />
        </Pressable>
        {/* Empty: it is here to balance the left flank and keep the crumb centred. */}
        <View style={styles.headerSide} />
      </View>

      <Scroll
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: bottomPad },
          Platform.OS !== 'ios' && keyboardUp && styles.scrollKeyboard,
        ]}
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios' && variant === 'sheet'}
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
        keyboardShouldPersistTaps="handled"
      >
        <Card style={styles.pad14}>
          <View style={styles.titleRow}>
            <TaskCheckbox completed={task.completed} priority={task.priority} onPress={() => toggleComplete(task.id)} size={22} />
            {/*
              Wraps on native, one line on the web.

              A multiline field renders a textarea there, and a textarea is two
              rows tall before anything is typed — it stood taller than the text
              in it and read as an invitation to write a paragraph. Growing one
              to fit its content means measuring and re-measuring on every
              keystroke; a plain input is one line by construction, and a long
              title scrolls rather than wrapping. Native has no such problem, so
              it keeps wrapping.

              Return goes to the notes either way. Only the multiline case needs
              telling — left alone it would put a newline into a title.
            */}
            <NativeOwnedTextInput
              sheet={registerInputWithSheet}
              value={textDraft.title}
              onChangeText={textDraft.setTitle}
              style={[styles.titleInput, task.completed && styles.titleCompleted]}
              multiline={titleWraps}
              returnKeyType="next"
              onSubmitEditing={submitTitle}
              {...(titleWraps ? ({ submitBehavior: 'submit' } as const) : {})}
              ref={titleRef}
              {...accessoryProps}
              onFocus={() => {
                setKeyboardInputFocused(true);
                fieldFocused('title')();
              }}
              onBlur={() => {
                setKeyboardInputFocused(false);
                fieldBlurred('title')();
                textDraft.flush();
              }}
            />
          </View>
        </Card>

        <Card style={{ marginTop: 12 }}>
          {fieldRows.map((row, i) => (
            <React.Fragment key={row.key}>
              {i > 0 && <Divider indent={44} />}
              {row.node}
            </React.Fragment>
          ))}
          {trayItems.length > 0 && (
            <>
              {fieldRows.length > 0 && <Divider indent={0} />}
              <View style={styles.tray}>
                {trayItems.map((item) => (
                  <Tooltip key={item.key} label={item.label} align="center">
                    {item.node}
                  </Tooltip>
                ))}
              </View>
            </>
          )}
        </Card>

        <Card style={[styles.pad14, { marginTop: 12 }]}>
          <RichNotes
            key={task.id}
            ref={notesRef}
            taskId={task.id}
            sheet={registerInputWithSheet}
            allowPhotos={supportsFeature('notePhotos')}
            value={textDraft.notes}
            onChangeText={textDraft.setNotes}
            onFlush={textDraft.flush}
            inputAccessoryViewID={Platform.OS === 'ios' && variant === 'pane' ? KEYBOARD_ACCESSORY_ID : undefined}
            onFocus={() => {
              setKeyboardInputFocused(true);
              fieldFocused('notes')();
            }}
            onBlur={() => {
              setKeyboardInputFocused(false);
              fieldBlurred('notes')();
            }}
          />
        </Card>

        <Card style={styles.subtasksCard}>
          <View style={styles.subtasksHeader}>
            <Text style={styles.sectionLabel}>Subtasks</Text>
            {task.subtasks.length > 0 && (
              <>
                <Text style={styles.subtaskCount}>
                  {doneCount}/{task.subtasks.length}
                </Text>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { backgroundColor: accent, width: `${(doneCount / task.subtasks.length) * 100}%` },
                    ]}
                  />
                </View>
              </>
            )}
          </View>
          <DragList
            items={task.subtasks}
            keyExtractor={(st) => st.id}
            enabled={task.subtasks.length > 1}
            onReorder={(ids) => reorderSubtasks(ids)}
            renderItem={(st) => (
              <View style={[styles.subtaskRow, FINE_POINTER && task.subtasks.length > 1 && styles.subtaskRowWithHandle]}>
                <TaskCheckbox completed={st.done} priority="none" onPress={() => toggleSubtask(task.id, st.id)} size={17} />
                <NativeOwnedTextInput
                  sheet={registerInputWithSheet}
                  value={subtaskDrafts[st.id] ?? st.title}
                  syncKey={st.title}
                  onChangeText={(title) => setSubtaskDraft(st.id, title)}
                  multiline
                  scrollEnabled={false}
                  {...subtaskGrowProps}
                  returnKeyType="done"
                  submitBehavior="blurAndSubmit"
                  style={[
                    styles.subtaskInput,
                    styles.subtaskTitleInput,
                    st.done && focusedSubtaskId !== st.id && styles.subtaskDone,
                  ]}
                  ref={(input) => {
                    subtaskRefs.current[st.id] = input;
                  }}
                  onFocus={() => {
                    setFocusedSubtaskId(st.id);
                    setKeyboardInputFocused(true);
                    fieldFocused(`subtask:${st.id}`)();
                  }}
                  onBlur={() => {
                    if (focusedSubtaskId === st.id) setFocusedSubtaskId(null);
                    setKeyboardInputFocused(false);
                    fieldBlurred(`subtask:${st.id}`)();
                    commitSubtaskTitle(st.id);
                  }}
                  onSubmitEditing={() => commitSubtaskTitle(st.id)}
                  {...accessoryProps}
                />
                <View style={styles.subtaskActions}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${st.title}`}
                    hitSlop={6}
                    style={hoverBg(styles.subtaskIconButton)}
                    onPress={() => removeSubtask(st.id)}
                  >
                    <IconTrash size={15} color={colors.priorityHigh} strokeWidth={1.6} />
                  </Pressable>
                </View>
              </View>
            )}
          />
          {addingSubtask ? (
            <View style={[styles.subtaskRow, styles.addSubtaskRow]}>
              <IconPlus size={15} color={colors.textTertiary} />
              <NativeOwnedTextInput
                ref={subtaskInputRef as never}
                sheet={registerInputWithSheet}
                autoFocus
                value={newSubtask}
                onChangeText={setNewSubtask}
                placeholder="Subtask title"
                placeholderTextColor={colors.textFaint}
                style={styles.subtaskInput}
                onFocus={() => {
                  setKeyboardInputFocused(true);
                  fieldFocused('newSubtask')();
                }}
                onBlur={() => {
                  setKeyboardInputFocused(false);
                  fieldBlurred('newSubtask')();
                }}
                {...accessoryProps}
                onSubmitEditing={submitNewSubtask}
                submitBehavior="submit"
                {...keepFocusOnSubmitProps}
                returnKeyType="next"
              />
            </View>
          ) : (
            <Pressable style={hoverBg([styles.subtaskRow, styles.addSubtaskRow])} onPress={() => setAddingSubtask(true)}>
              <IconPlus size={15} color={colors.textTertiary} />
              <Text style={styles.addSubtaskText}>Add subtask</Text>
            </Pressable>
          )}
        </Card>

        <View style={styles.footer}>
          {historySupported && (
            <Pressable onPress={openHistory} accessibilityRole="button" hitSlop={6}>
              <Text style={styles.history}>Show history</Text>
            </Pressable>
          )}
          <Pressable onPress={confirmDelete} accessibilityRole="button" hitSlop={6}>
            <Text style={styles.delete}>Delete task</Text>
          </Pressable>
        </View>
      </Scroll>
      {Platform.OS === 'ios' && variant === 'pane' && (
        <InputAccessoryView nativeID={KEYBOARD_ACCESSORY_ID} backgroundColor="transparent">
          <View pointerEvents="box-none" style={styles.keyboardAccessory}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss keyboard"
              style={styles.keyboardDismissButton}
              onPress={dismissKeyboard}
              hitSlop={8}
            >
              <IconChevronDown size={20} color={colors.textPrimary} strokeWidth={2.2} />
            </Pressable>
          </View>
        </InputAccessoryView>
      )}
      {showFloatingKeyboardDismiss && (
        <View pointerEvents="box-none" style={styles.sheetKeyboardDismissLayer}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss keyboard"
            style={styles.keyboardDismissButton}
            onPress={dismissKeyboard}
            hitSlop={8}
          >
            <IconChevronDown size={20} color={colors.textPrimary} strokeWidth={2.2} />
          </Pressable>
        </View>
      )}
      {variant === 'pane' && Platform.OS !== 'ios' && keyboardUp && (
        <Pressable style={styles.dismissBar} onPress={dismissKeyboard}>
          <Text style={styles.dismissText}>Done</Text>
        </Pressable>
      )}
      <ListPickerSheet
        visible={picker === 'list'}
        onClose={closePicker}
        anchor={pickerAnchor}
        value={task.listId}
        onApply={(listId) => updateTask(task.id, { listId })}
      />
      <TagPickerSheet
        visible={picker === 'tags'}
        onClose={closePicker}
        anchor={pickerAnchor}
        initialTags={task.tags}
        onApply={(tags) => updateTask(task.id, { tags })}
      />
      <PriorityPickerSheet
        visible={picker === 'priority'}
        onClose={closePicker}
        anchor={pickerAnchor}
        onApply={(priority) => updateTask(task.id, { priority })}
      />
      {historySupported && (
        <TaskHistorySheet
          visible={historyOpen}
          onClose={() => setHistoryOpen(false)}
          taskId={task.id}
          anchor={historyAnchor}
        />
      )}
    </View>
  );

  if (variant === 'pane') {
    return (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* The desktop's Tab and Escape (handlePaneKey), heard ahead of whichever field has them. */}
        {DESKTOP_UI ? (
          <KeyCommandsView
            style={{ flex: 1 }}
            keys={['tab', 'shift+tab', 'escape']}
            onKeyCommand={({ nativeEvent }) => handlePaneKey(nativeEvent.key)}
          >
            {content}
          </KeyCommandsView>
        ) : (
          content
        )}
      </KeyboardAvoidingView>
    );
  }
  return content;
}

const useStyles = makeStyles((c) => ({
  screen: {
    flex: 1,
    backgroundColor: c.screenBg,
  },
  notFound: {
    textAlign: 'center',
    fontFamily: fonts.sansRegular,
    color: c.textTertiary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  close: {
    fontFamily: fonts.sansMedium,
    fontSize: 16,
  },
  /**
   * Wide enough to balance the crumb against the pane's Close button, and it
   * grows into any spare room so the crumb stays optically centred.
   *
   * It does not shrink, though: the pane is user-resizable, and with `flex: 1`
   * (basis 0) a narrow pane squeezed this flank below the width of "Close",
   * which then wrapped to two lines. The crumb is the one thing here that
   * shrinks, so a narrow pane truncates the list name instead.
   */
  headerSide: {
    flexGrow: 1,
    flexShrink: 0,
    flexBasis: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
  },
  listCrumb: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  crumbDot: {
    width: 8,
    height: 8,
    borderRadius: 2.5,
  },
  crumbText: {
    flexShrink: 1,
    fontFamily: fonts.monoRegular,
    fontSize: 12.5,
    color: c.textTertiary,
  },
  scroll: {
    paddingHorizontal: 12,
    gap: 0,
  },
  scrollView: {
    flex: 1,
  },
  scrollKeyboard: {
    paddingBottom: 92,
  },
  pad14: {
    padding: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  titleInput: {
    flex: 1,
    fontFamily: fonts.sansSemiBold,
    fontSize: 19,
    lineHeight: 25,
    color: c.textPrimary,
    padding: 0,
  },
  titleCompleted: {
    textDecorationLine: 'line-through',
    color: c.textSecondary,
  },
  tray: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  trayItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minWidth: 34,
    minHeight: 32,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: c.border,
  },
  trayWord: {
    fontFamily: fonts.sansRegular,
    fontSize: 13,
    color: c.textTertiary,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 44,
  },
  metaLabelFixed: {
    fontFamily: fonts.sansRegular,
    fontSize: 16,
    color: c.textPrimary,
  },
  metaValue: {
    fontFamily: fonts.monoRegular,
    fontSize: 14,
    color: c.textSecondary,
  },
  // The native menus host their label in SwiftUI or Compose, which draw it
  // centered (or leading) in whatever width they are given. Sized to the label
  // and pushed to the trailing edge, every value lines up with the tag chips.
  metaValueMenu: {
    flexShrink: 1,
    marginLeft: 'auto',
  },
  metaValueButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    minHeight: 30,
    borderRadius: 8,
    paddingLeft: 8,
  },
  menuValueButton: {
    width: '100%',
  },
  dueValue: {
    flexShrink: 1,
  },
  reminderValue: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexShrink: 1,
    minWidth: 0,
    gap: 4,
  },
  reminderMainValue: {
    flexShrink: 1,
  },
  reminderTimeValue: {
    fontFamily: fonts.monoRegular,
    fontSize: 12,
    color: c.textTertiary,
  },
  tagsWrap: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
  },
  tagChip: {
    backgroundColor: c.chipBg,
    borderRadius: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  tagChipText: {
    fontFamily: fonts.monoRegular,
    fontSize: 12.5,
    color: c.textSecondary,
  },
  sectionLabel: {
    fontFamily: fonts.monoRegular,
    fontSize: 11.5,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.textTertiary,
  },
  subtasksCard: {
    marginTop: 12,
    // By touch the 44pt Add subtask row already leaves room below it.
    paddingBottom: FINE_POINTER ? 4 : 0,
  },
  subtasksHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: FINE_POINTER ? 4 : 6,
  },
  subtaskCount: {
    fontFamily: fonts.monoRegular,
    fontSize: 11.5,
    color: c.textTertiary,
  },
  progressTrack: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: c.chipBg,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  // Subtasks sit a step below the task list's rows (32 with a pointer, 44 by
  // touch): a checklist inside one task reads as one block, not as a list of
  // its own. The remove button sets the height, so it shrinks with the row.
  subtaskRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: FINE_POINTER ? 8 : 10,
    paddingHorizontal: 14,
    paddingVertical: FINE_POINTER ? 3 : 4,
    minHeight: FINE_POINTER ? 30 : 36,
  },
  // Add subtask keeps a full 44pt tap target by touch: it has no hitSlop, and
  // growing one would reach into the subtask above it.
  addSubtaskRow: {
    minHeight: FINE_POINTER ? 30 : 44,
  },
  subtaskRowWithHandle: {
    paddingRight: 40,
  },
  subtaskDone: {
    textDecorationLine: 'line-through',
    color: c.textTertiary,
  },
  subtaskInput: {
    flex: 1,
    fontFamily: fonts.sansRegular,
    fontSize: 15,
    color: c.textPrimary,
    padding: 0,
  },
  subtaskTitleInput: {
    minWidth: 0,
    lineHeight: 20,
    paddingVertical: 2,
    // Web only, and the other half of the `rows={1}` above: without it the
    // textarea would hold that one row and clip a title that wrapped.
    // Spread as a plain object rather than suppressed line by line: a
    // `@ts-expect-error` inside the builder stops `makeStyles` inferring the
    // sheet's shape at all, and every style name goes missing.
    ...({ fieldSizing: 'content' } as object),
  },
  subtaskActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  subtaskIconButton: {
    width: FINE_POINTER ? 24 : 28,
    height: FINE_POINTER ? 24 : 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addSubtaskText: {
    fontFamily: fonts.sansRegular,
    fontSize: 15,
    color: c.textTertiary,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 24,
  },
  history: {
    paddingVertical: 14,
    fontFamily: fonts.sansMedium,
    fontSize: 15,
    color: c.textTertiary,
  },
  delete: {
    textAlign: 'center',
    paddingVertical: 14,
    fontFamily: fonts.sansMedium,
    fontSize: 15,
    color: c.priorityHigh,
  },
  dismissBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: c.surface,
    borderTopWidth: 1,
    borderTopColor: c.border,
    paddingVertical: 10,
    alignItems: 'center',
  },
  dismissText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 16,
    color: c.textPrimary,
  },
  sheetKeyboardDismissLayer: {
    position: 'absolute',
    right: 12,
    bottom: 10,
    alignItems: 'flex-end',
    justifyContent: 'center',
    zIndex: 20,
    elevation: 20,
  },
  keyboardAccessory: {
    minHeight: 62,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingRight: 12,
    paddingBottom: 10,
  },
  keyboardDismissButton: {
    width: 46,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.glassBorder,
    backgroundColor: c.glassFill,
    shadowColor: c.shadow,
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 20,
  },
}));
