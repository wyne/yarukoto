import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import MenuView, { type MenuAction } from '../components/NativeMenu';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { makeStyles } from '../theme/styles';
import { fonts } from '../theme/typography';
import { useAccent, useColors } from '../theme/ThemeContext';
import { useTasks } from '../data/TaskContext';
import {
  activeTasks,
  completedInboxTasks,
  completedTasksList,
  inboxTasks,
  listsInFolder,
  tasksDueWithin,
} from '../data/selectors';
import { TODAY_DAYS_OPTIONS, TodayDays, loadTodayDays, saveTodayDays } from '../data/storage';
import { formatDueShort, isSameDay, toISODate } from '../data/dateUtils';
import ClearSky from '../components/clearSky/ClearSky';
import { QuickAddDefaults } from '../data/TaskContext';
import { hapticPickup, hapticSelect } from '../data/haptics';
import { useSyncRefresh } from '../data/useSyncRefresh';
import { DESKTOP_UI, FINE_POINTER, FLOATING_TAB_BAR, MAC_KEYS } from '../data/platform';
import {
  BoardColumn,
  COMPLETED_KEY,
  EmptyGroups,
  GroupBy,
  INBOX_GROUP_KEY,
  SortBy,
  ViewLayout,
  ViewOptions,
  boardColumns,
  resolveLayoutChange,
  groupByDay,
  layoutOf,
  LATER_REPEATS_KEY,
  groupTasks,
  laterRepeatsGroup,
  splitLaterRepeats,
  viewKey,
} from '../data/viewOptions';
import { useCollapsedSections } from '../data/uiPrefs';
import { Task } from '../data/types';
import { useIsFocused } from '@react-navigation/native';
import { TaskListFilter } from '../navigation/types';
import { PANE_MAX_WIDTH, useSidebar } from '../navigation/SidebarContext';
import { NATIVE_FAB_CLEARANCE, nativeTabBarClearance } from '../navigation/nativeTabBarLayout';
import { useDetail } from '../navigation/DetailContext';
import { useSelection } from '../navigation/SelectionContext';
import { showPalettePicker, useCommand } from '../navigation/MenuCommands';
import { commandDef, formatShortcut } from '../navigation/commands';
import { showKeyHint } from '../navigation/keyHint';
import { useGroupDrop } from '../components/useGroupDrop';
import BoardView from '../components/BoardView';
import { showAddedNotice } from '../navigation/addedNotice';
import { taskHome } from '../navigation/showTask';
import { type ListStop, cardStop, columnJump, columnStep, groupStop, listStops, rangeBetween, stepCursor, stepStop } from '../data/listCursor';
import TaskRow from '../components/TaskRow';
import { ListPaperFrame, ListPaperHeader } from '../components/ListPaperLayout';
import ListKeys from '../components/ListKeys';
import {
  focusNextPane,
  focusPane,
  releaseWebField,
  takeKeyboardFromSidebar,
  useListHasKeyboard,
  usePaneFocus,
} from '../navigation/focusPanes';

/** How far Page Up and Page Down move the cursor: about a window's worth of rows. */
const PAGE_ROWS = 10;
import { useRowContext } from '../components/useRowContext';
import Divider from '../components/Divider';
import VirtualTaskList, {
  ROW_HIGHLIGHTED,
  ROW_MUTED,
  ROW_SELECTED,
  type RowRenderInfo,
  type VirtualTaskListHandle,
  type VirtualTaskListRef,
} from '../components/VirtualTaskList';
import QuickAddBar from '../components/QuickAddBar';
import BulkActionBar from '../components/BulkActionBar';
import AddTaskFab from '../components/AddTaskFab';
import ViewOptionsSheet from '../components/ViewOptionsSheet';
import ContextMenuTarget from '../components/ContextMenuTarget';
import TaskContextMenu from '../components/TaskContextMenu';
import { taskMenuPatch, type TaskMenuCommand } from '../components/taskMenuActions';
import Popover, { type PopoverAnchor } from '../components/Popover';
import Tooltip from '../components/Tooltip';
import { closeOpenSwipeRow } from '../components/SwipeableRow';
import { useLazyMount } from '../components/lazyMount';
import GlassIconButton, { GlassIconMenuLabel, GlassTextButton } from '../components/GlassIconButton';
import { MenuRow } from '../components/menu/MenuItems';
import DueDatePickerSheet from '../components/pickers/DueDatePickerSheet';
import ListPickerSheet from '../components/pickers/ListPickerSheet';
import TagPickerSheet from '../components/pickers/TagPickerSheet';
import { IconCheckBig, IconChevronDown, IconDotsHorizontal, IconMenu, IconViewOptions } from '../icons/Icons';

const TITLES = { all: 'All', inbox: 'Inbox', today: 'Agenda' } as const;
/** The Agenda's title is the stretch it covers, so it always says what is on screen. */
const TODAY_DAYS_LABEL: Record<TodayDays, string> = { 1: 'Today', 2: 'Next 2 days', 3: 'Next 3 days', 7: 'Week' };

interface Props {
  mode: 'all' | 'inbox' | 'today';
  filter?: TaskListFilter;
}

/**
 * The screen proper sits behind a memo that holds it still while it isn't in
 * front. Tab screens stay mounted, and each one reads the open task and the
 * cursor, so without this every ↑ and ↓ in the list on screen also re-rendered
 * every list that wasn't. What those two were is handed down rather than read
 * from context inside, since a context read would go around the memo.
 */
export default function TaskListScreen({ mode, filter }: Props) {
  const detail = useDetail();
  const selection = useSelection();
  const focused = useIsFocused();
  return <TaskListBody mode={mode} filter={filter} detail={detail} selection={selection} focused={focused} />;
}

/** The date columns a one-day Agenda keeps when empty: what it holds is overdue or due today. */
const AGENDA_DATE_COLUMNS = ['today'] as const;

interface BodyProps extends Props {
  detail: ReturnType<typeof useDetail>;
  selection: ReturnType<typeof useSelection>;
  focused: boolean;
}

const sameFilter = (a?: TaskListFilter, b?: TaskListFilter) =>
  a === b || (!!a && !!b && a.type === b.type && a.value === b.value && a.label === b.label);

const TaskListBody = memo(
  function TaskListBody({ mode, filter, detail, selection, focused }: BodyProps) {
  const colors = useColors();
  const styles = useStyles();
  const accent = useAccent();
  const insets = useSafeAreaInsets();
  const refreshControl = useSyncRefresh();
  const { wide, openDrawer } = useSidebar();
  const rowContext = useRowContext();
  const { openTask, openTaskId, closeTask } = detail;
  const {
    state,
    updateTask,
    toggleComplete,
    skipOccurrence,
    scheduleToday,
    snoozeTask,
    scheduleNextWeek,
    clearArrangement,
    deleteTasks,
    bulkUpdate,
    setListColor,
    getViewOptions,
    setViewOptions,
    supportsFeature,
    addTaskFromQuickAdd,
  } = useTasks();
  const now = new Date();

  const listRef = useRef<VirtualTaskListRef>(null);
  const listHandle = useRef<VirtualTaskListHandle>(null);

  const key = viewKey(mode, filter);
  // getViewOptions normalises a stored preference into a new object. Keep that
  // identity stable until this view's preferences actually change, otherwise
  // local UI state (opening a menu, selection, sync status) needlessly
  // invalidates the comparatively expensive group/sort pass below.
  const options = useMemo(() => getViewOptions(key), [getViewOptions, key]);
  const listsById = useMemo(
    () => new Map(state.lists.filter((list) => !list.deletedAt).map((list) => [list.id, list])),
    [state.lists]
  );

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const sections = useCollapsedSections(key);
  /**
   * The folded group whose header the keyboard's cursor is on, in place of a
   * task. Set only by the keys; anything that puts the cursor on a task again
   * clears it.
   */
  const [foldStop, setFoldStop] = useState<string | null>(null);
  /**
   * The column the cursor's card is in, on a board. A task with two tags is a
   * card in both tag columns, and the cursor is on one of them; anywhere it
   * no longer fits, the task's first card stands in.
   */
  const [cursorGroup, setCursorGroup] = useState<string | null>(null);
  /**
   * How far ahead Today looks. Past one day it is sectioned by day, and those
   * sections stand in for Group by, which is set aside rather than changed so
   * it comes back with a one-day Today.
   */
  const [todayDays, setTodayDaysState] = useState<TodayDays>(loadTodayDays);
  const setTodayDays = (days: TodayDays) => {
    setTodayDaysState(days);
    saveTodayDays(days);
  };
  const days = mode === 'today' && !filter ? todayDays : 1;
  const byDay = days > 1;
  const [daysMenuOpen, setDaysMenuOpen] = useState(false);
  const daysBtn = useRef<View>(null);
  const [daysAnchor, setDaysAnchor] = useState<PopoverAnchor | null>(null);
  const openDaysMenu = () => {
    daysBtn.current?.measureInWindow((x, y, width, height) => {
      setDaysAnchor({ x, y, width, height });
      setDaysMenuOpen(true);
    });
  };
  const [optionsOpen, setOptionsOpen] = useState(false);
  // Measured on press rather than on layout: the title's count can change width,
  // so a stale rect would tether the popover to where the button used to be.
  const headerMenuBtn = useRef<View>(null);
  const [optionsAnchor, setOptionsAnchor] = useState<PopoverAnchor | null>(null);
  const openHeaderMenu = () => {
    headerMenuBtn.current?.measureInWindow((x, y, width, height) => {
      setOptionsAnchor({ x, y, width, height });
      setOptionsOpen(true);
    });
  };
  const enterSelectionMode = () => {
    closeOpenSwipeRow();
    setSelectionMode(true);
  };
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  // The task the context menu is open on. A context menu never implies a
  // selection, so this is deliberately separate from `selectedIds`.
  const [menuTask, setMenuTask] = useState<string | null>(null);
  const [menuAt, setMenuAt] = useState<PopoverAnchor | null>(null);
  const contextTask = state.tasks.find((t) => t.id === menuTask) ?? null;
  const closeMenu = useCallback(() => {
    setMenuAt(null);
    setMenuTask(null);
  }, []);
  useEffect(() => {
    if (!focused) closeMenu();
  }, [focused, closeMenu]);

  /**
   * The task a picker was opened for, captured when the menu handed off.
   *
   * The pickers are shared with bulk select, so they need to know which of the
   * two opened them. Reading `menuTask` directly would not do: it is cleared as
   * the menu closes, and leaving it set instead would quietly aim the next bulk
   * action at whatever was last right-clicked.
   */
  const [pickerTask, setPickerTask] = useState<string | null>(null);
  // Kept alongside it so the picker can open as a popover at the same point the
  // menu did, rather than sliding up from the bottom of the window.
  const [pickerAt, setPickerAt] = useState<PopoverAnchor | null>(null);
  const previousViewKey = useRef(key);
  /**
   * This render is the one where a different view's content first appears.
   *
   * Read during the render rather than from the effect below, because what it
   * gates has to be decided before the elements are built: the groups carry
   * layout and entering animations, and a change of view is the one case where
   * every one of them fires at once, over content nobody is comparing to what
   * was there a moment ago. It is motion that costs frames to say nothing.
   *
   * Within a view they stay: a group growing as a task lands in it, or folding
   * shut, is a change worth being able to follow.
   */
  const switchingView = previousViewKey.current !== key;

  // Native task destinations share one screen so changing lists does not mount
  // another complete drag/swipe/sheet tree. Reset the transient view state that
  // the old route change used to discard, without throwing that tree away.
  useEffect(() => {
    if (previousViewKey.current === key) return;
    previousViewKey.current = key;
    closeOpenSwipeRow();
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    setSelectionMode(false);
    setSelectedIds((current) => current.length > 0 ? [] : current);
    setOptionsOpen(false);
    setOptionsAnchor(null);
    setScheduleOpen(false);
    setMoveOpen(false);
    setTagOpen(false);
    setMenuTask(null);
    setMenuAt(null);
    setPickerTask(null);
    setPickerAt(null);
    setFoldStop(null);
  }, [key]);

  /**
   * The row the context-menu flow is currently acting on, whether that is the
   * menu itself or a picker it handed off to. Holding the highlight across both
   * lets the pointer travel row → menu → picker without losing sight of what is
   * being edited; the menu is already closed by the time a picker is up.
   */
  const contextTaskId = menuTask ?? pickerTask;
  const targetIds = pickerTask ? [pickerTask] : selectedIds;
  const pickerFor = state.tasks.find((t) => t.id === pickerTask) ?? null;
  const openPicker = (open: (v: boolean) => void, taskId: string) => {
    setPickerTask(taskId);
    setPickerAt(menuAt);
    open(true);
  };
  const onTaskAction = (task: Task, action: TaskMenuCommand) => {
    const patch = taskMenuPatch(action, new Date());
    if (patch) return updateTask(task.id, patch);
    switch (action) {
      case 'complete': return toggleComplete(task.id);
      case 'skip': return skipOccurrence(task.id);
      case 'pickDate': return openPicker(setScheduleOpen, task.id);
      case 'move': return openPicker(setMoveOpen, task.id);
      case 'tags': return openPicker(setTagOpen, task.id);
      case 'delete': return deleteTasks([task.id]);
    }
  };
  /**
   * A picker reached from the menu can step back to it, rather than leaving
   * dismissal as the only way out of a choice you opened by mistake. Reopening
   * at the same point puts the menu back exactly where it was.
   */
  const backToMenu = (open: (v: boolean) => void) =>
    pickerTask && pickerAt && DESKTOP_UI
      ? () => {
          setMenuTask(pickerTask);
          setMenuAt(pickerAt);
          open(false);
          setPickerTask(null);
          setPickerAt(null);
        }
      : undefined;
  const closePicker = (open: (v: boolean) => void) => () => {
    open(false);
    setPickerTask(null);
    setPickerAt(null);
  };
  // Only a bulk edit has a selection to leave behind.
  const finishPickers = () => {
    if (!pickerTask) exitSelection();
    setPickerTask(null);
    setPickerAt(null);
  };

  // The Inbox tab doubles as the host for list/folder/tag filtered views, so the untriaged
  // restriction only applies when it's showing the actual Inbox.
  const untriagedOnly = mode === 'inbox' && !filter;
  const folderLists = useMemo(
    () => (filter?.type === 'folder' ? listsInFolder(state.lists, filter.value) : []),
    [filter, state.lists]
  );
  const folderListIds = useMemo(() => new Set(folderLists.map((list) => list.id)), [folderLists]);

  const { active, completed } = useMemo(() => {
    let a: Task[];
    let c: Task[];
    if (mode === 'today') {
      a = tasksDueWithin(state.tasks, now, days);
      c = completedTasksList(state.tasks, now).filter((t) => t.completedAt && isSameDay(new Date(t.completedAt), now));
    } else if (untriagedOnly) {
      a = inboxTasks(state.tasks);
      c = completedInboxTasks(state.tasks, now);
    } else {
      a = activeTasks(state.tasks);
      c = completedTasksList(state.tasks, now);
    }
    if (filter) {
      const matchFilter = (t: (typeof a)[number]) => {
        if (filter.type === 'list') return t.listId === filter.value;
        if (filter.type === 'folder') return !!t.listId && folderListIds.has(t.listId);
        return t.tags.includes(filter.value);
      };
      a = a.filter(matchFilter);
      c = c.filter(matchFilter);
    }
    return { active: a, completed: c };
  }, [state.tasks, mode, filter, untriagedOnly, folderListIds, days]);

  /**
   * An empty Agenda is a finished day, so it gets a picture rather than a line
   * of text. Only for the Agenda itself: a list or tag narrowed to today being
   * empty says nothing about the day.
   */
  const clearSky = useMemo(() => {
    if (mode !== 'today' || filter || active.length > 0) return null;
    const today = toISODate(now);
    let next: Task | undefined;
    for (const t of activeTasks(state.tasks)) {
      if (!t.dueDate || t.dueDate <= today) continue;
      if (!next || t.dueDate < next.dueDate! || (t.dueDate === next.dueDate && (t.dueTime ?? '') < (next.dueTime ?? ''))) next = t;
    }
    const nextDue = next ? { title: next.title, when: formatDueShort(now, next.dueDate, next.dueTime) ?? '' } : null;
    return <ClearSky doneToday={completed.length} nextDue={nextDue} />;
  }, [mode, filter, active.length, completed.length, state.tasks, toISODate(now)]);

  /**
   * Drawn as a board: chosen for this view, on any device. A window too narrow
   * for two columns side by side shows them one at a time (BoardView decides).
   * A server that no longer advertises boards gets the list, whose controls are
   * all still there; the chosen layout stays saved for when support returns.
   */
  const canBoard = supportsFeature('boardLayout');
  // A board needs a grouping. None can arrive with Columns saved, synced from
  // another device, and then the list is drawn; the saved layout is kept for
  // when the view is grouped again.
  const board = canBoard && layoutOf(options) === 'board' && (byDay || options.groupBy !== 'none');
  /** The layout on screen, which the options sheet shows rather than the one saved. */
  const shownLayout: ViewLayout = board ? 'board' : 'list';
  const shownOptions = useMemo(
    () => (canBoard && layoutOf(options) !== shownLayout ? { ...options, layout: shownLayout } : options),
    [canBoard, options, shownLayout]
  );
  /**
   * The empty columns a board keeps, so there is somewhere to drop into: the
   * lists this view can hold, and Inbox when it can hold unfiled tasks. Inbox
   * holds only unfiled tasks, so a list column there would lose every card
   * dropped or added into it.
   */
  const keepEmpty = useMemo((): EmptyGroups | undefined => {
    if (!board) return undefined;
    if (untriagedOnly) return { lists: [], inbox: true };
    if (filter?.type === 'list') return { lists: state.lists.filter((l) => l.id === filter.value), inbox: false };
    if (filter?.type === 'folder') return { lists: folderLists, inbox: false };
    // A one-day Agenda holds what is due by today, so a Tomorrow or No date
    // column would hide every card dropped into it.
    if (mode === 'today') return { lists: state.lists, inbox: true, dates: AGENDA_DATE_COLUMNS };
    return { lists: state.lists, inbox: true };
  }, [board, untriagedOnly, filter, mode, state.lists, folderLists]);
  const groups = useMemo(() => {
    // Today only ever holds what is due soon, so there is nothing to set aside.
    const { soon, later } = mode === 'today' ? { soon: active, later: [] } : splitLaterRepeats(active, now);
    const main = byDay
      ? groupByDay(soon, options, now, days)
      : groupTasks(soon, options, { lists: state.lists, folders: state.folders, now }, keepEmpty);
    return [...main, ...laterRepeatsGroup(later)];
  }, [active, mode, options, state.lists, state.folders, byDay, days, keepEmpty]);
  /** The dimension the rows are grouped by, which day sections set aside. */
  const groupDimension: GroupBy = byDay ? 'none' : options.groupBy;
  const grouped = byDay || options.groupBy !== 'none';
  /** Whether a group has a header to fold it under, which an ungrouped view's rows don't. */
  const headed = useCallback(
    (groupKey: string) => grouped || groupKey === LATER_REPEATS_KEY,
    [grouped]
  );
  // A board showing one column at a time has nothing folded: every column is
  // a name in its strip, and the cursor can go into any of them.
  const [boardNarrow, setBoardNarrow] = useState(false);
  const isFolded = useCallback(
    (groupKey: string) =>
      headed(groupKey) && !(board && boardNarrow) && sections.isGroupCollapsed(groupKey),
    [headed, board, boardNarrow, sections.isGroupCollapsed]
  );
  /** Whether any group on screen can fold. */
  const foldable = grouped || groups.some((g) => g.key === LATER_REPEATS_KEY);
  /** Whether the cursor is on a folded group's header, which is still there and still folded. */
  const onFoldStop =
    foldStop !== null &&
    isFolded(foldStop) &&
    groups.some((g) => g.key === foldStop && g.tasks.length > 0);

  const {
    selectedIds: webSelection,
    anchorId,
    setAnchor,
    replaceAnchor,
    select,
    clear: clearSelection,
  } = selection;

  /**
   * Whether Shift was down for the press being handled.
   *
   * Taken from the pointer event that starts the press rather than from tracked
   * key state: React Native's press events carry no modifier of their own, and
   * reading the real one leaves no window for the two to disagree — a key
   * released while the window was unfocused, say. Capture phase, so it lands
   * before the press handler asks.
   *
   * Web only: it listens on `document`, which the Mac doesn't have. There a
   * click still opens a row and makes it the anchor, and ⇧↑ and ⇧↓ extend a
   * selection from it (see `extendTo`); shift-click is not wired up yet.
   */
  const shiftHeld = useRef(false);
  /** The moving end of a keyboard selection; see `extendTo`. */
  const head = useRef<string | null>(null);
  /** Bumped to hand the keyboard to the list, on the Mac; see ListKeys. */
  const [keyFocus, setKeyFocus] = useState(0);
  const claimKeyboard = () => takeKeyboardFromSidebar(() => setKeyFocus((n) => n + 1));
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onDown = (e: PointerEvent) => {
      shiftHeld.current = e.shiftKey;
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, []);

  const isSelected = (id: string) =>
    DESKTOP_UI ? webSelection.includes(id) : selectedIds.includes(id);

  /**
   * Rows drawn with a tint: selected, or the one the surrounding UI is about.
   *
   * The anchor keeps its tint after the detail closes: on the desktop it is the
   * keyboard's cursor and where the next shift-click measures from, and on a
   * phone it is the task last opened or added, so closing the sheet, or adding
   * a task that lands mid-list, leaves you knowing where you were. Picking
   * tasks out on a phone is its own mode, whose checkmarks say all there is.
   */
  const highlighted = (id: string) =>
    isSelected(id) ||
    contextTaskId === id ||
    openTaskId === id ||
    (anchorId === id && !onFoldStop && (DESKTOP_UI || !selectionMode));

  /** Every visible task in display order — the sequence a shift range spans. */
  const flatIds = useMemo(() => groups.flatMap((g) => g.tasks.map((t) => t.id)), [groups]);

  /**
   * Shift extends from the last row clicked on its own; anything else opens the
   * task and makes it the new anchor. Matches how a file list behaves, and means
   * selecting never needs a mode to be entered first.
   */
  const pressRow = (id: string, groupKey?: string) => {
    setPickedEmpty(false);
    closeOpenSwipeRow();
    claimKeyboard();
    setFoldStop(null);
    setCursorGroup(groupKey ?? null);
    if (!DESKTOP_UI) {
      if (selectionMode) return toggleSelected(id);
      setAnchor(id);
      openTask(id);
      return;
    }
    if (shiftHeld.current && anchorId) {
      const from = flatIds.indexOf(anchorId);
      const to = flatIds.indexOf(id);
      if (from !== -1 && to !== -1) {
        const [lo, hi] = from < to ? [from, to] : [to, from];
        select(flatIds.slice(lo, hi + 1));
        head.current = id;
        return;
      }
    }
    clearSelection();
    setAnchor(id);
    head.current = id;
    openTask(id);
  };

  /**
   * The keyboard's way through the list, on the desktop.
   *
   * The anchor is the cursor: the row a plain click last landed on, drawn with
   * its tint, which ↑ and ↓ move and the task commands act on. ⇧↑ and ⇧↓ grow
   * a selection from it, as a shift-click does, with `head` as the moving end.
   * With a selection, the task commands act on all of it instead.
   *
   * Only the rows on screen count: a folded group's are skipped, and the
   * Completed section is left out, since every task command is about open work.
   */
  const navIds = useMemo(
    () =>
      // A task under two tags is listed twice; one stop is enough.
      Array.from(
        new Set(
          groups
            .filter((g) => !isFolded(g.key))
            .flatMap((g) => g.tasks.map((t) => t.id))
        )
      ),
    [groups, isFolded]
  );
  // A narrow board's column picked from its strip that has no cards to put the
  // cursor on: the cursor is off the board until it moves, rather than left on
  // a card in a column out of sight.
  const [pickedEmpty, setPickedEmpty] = useState(false);
  const cursor =
    !onFoldStop && !pickedEmpty && anchorId && navIds.includes(anchorId) ? anchorId : null;
  // The cursor leaves a header when it lands on a task by any other route.
  useEffect(() => setFoldStop(null), [anchorId]);
  /** The cursor's places, with folded groups' headers among the tasks; see ListStop. */
  const stops = useMemo(
    () => listStops(groups, isFolded, board),
    [groups, isFolded, board]
  );
  const stopAt = onFoldStop
    ? stops.findIndex((s) => s.taskId === null && s.groupKey === foldStop)
    : cursor
      ? cardStop(stops, cursor, board ? cursorGroup : null)
      : -1;
  // The selection is held above the screen, so only what this view shows of it
  // counts: a key must never act on a task you can't see.
  const visibleSelection = webSelection.filter((id) => navIds.includes(id));
  const commandTargets = visibleSelection.length > 0 ? visibleSelection : cursor ? [cursor] : [];
  const keyboardList = DESKTOP_UI && !selectionMode;
  /**
   * Whether an open task shows in a pane the keyboard can move into: the column
   * beside the list, or on a narrow desktop window the panel slid over it. Only
   * the phone's sheet is not one.
   */
  const taskPane = wide || FINE_POINTER;

  /** Puts the cursor on a row, and the detail with it if the detail is up beside the list. */
  const moveCursor = (id: string | null) => {
    if (!id) return;
    clearSelection();
    setAnchor(id);
    head.current = id;
    if (taskPane && openTaskId && openTaskId !== id) openTask(id);
  };
  /** Puts the cursor on a stop: a task as `moveCursor` does, or a folded group's header. */
  const moveToStop = (stop: ListStop | undefined) => {
    if (!stop) return;
    setPickedEmpty(false);
    if (stop.taskId) {
      setFoldStop(null);
      setCursorGroup(stop.groupKey);
      moveCursor(stop.taskId);
      return;
    }
    clearSelection();
    setFoldStop(stop.groupKey);
  };
  /** A column picked from a narrow board's strip: the cursor goes to its first card, so keys act on what is shown. */
  const pickColumn = (key: string) => {
    // A phone has no keyboard cursor to bring along.
    if (!DESKTOP_UI) return;
    const stop = stops.find((s) => s.groupKey === key);
    if (stop) return moveToStop(stop);
    clearSelection();
    setFoldStop(null);
    setPickedEmpty(true);
  };
  // On a board ↑ and ↓ stay in the cursor's column, which sits beside the next one, not above it.
  const stepStopBy = (delta: number) =>
    moveToStop(stops[board ? columnStep(stops, stopAt, delta) : stepStop(stops, stopAt, delta)]);
  /** ← and → on a board: the next column over, or false at the board's edge. */
  const stepColumn = (direction: 1 | -1): boolean => {
    const to = columnJump(stops, stopAt, direction);
    if (to === -1) return false;
    moveToStop(stops[to]);
    return true;
  };
  const stepTo = (delta: 1 | -1) => stepStopBy(delta);
  /**
   * Folds or unfolds the cursor's group, as vim's `zc` and `zo`. Folding puts the
   * cursor on the group's header, so the same keys can open it again; opening
   * one from its header puts the cursor on its first task.
   */
  const fold = (collapsed: boolean | 'toggle') => {
    const stop = stops[stopAt];
    if (!stop || !headed(stop.groupKey)) return;
    const folded = sections.isGroupCollapsed(stop.groupKey);
    const next = collapsed === 'toggle' ? !folded : collapsed;
    if (next === folded) return;
    sections.setGroupsCollapsed([stop.groupKey], next);
    if (next) {
      clearSelection();
      setFoldStop(stop.groupKey);
    } else {
      const first = groups.find((g) => g.key === stop.groupKey)?.tasks[0];
      if (first) {
        setFoldStop(null);
        moveCursor(first.id);
      }
    }
  };
  /** `zM` and `zR`: every group, with the cursor kept on whatever group it was in. */
  const foldAll = (collapsed: boolean) => {
    if (!foldable) return;
    const stop = stops[stopAt];
    sections.setGroupsCollapsed(
      groups.filter((g) => headed(g.key)).map((g) => g.key),
      collapsed
    );
    if (!stop) return;
    if (collapsed) {
      clearSelection();
      setFoldStop(stop.groupKey);
    } else if (!stop.taskId) {
      const first = groups.find((g) => g.key === stop.groupKey)?.tasks[0];
      if (first) {
        setFoldStop(null);
        moveCursor(first.id);
      }
    }
  };
  /**
   * vim's ⌃E and ⌃Y: the list moves a row, the cursor doesn't — until it would
   * go off screen, when it comes along at the edge it went past.
   */
  const scrollLines = (lines: number) => {
    listHandle.current?.scrollLines(lines);
  };
  /**
   * A task just added from this view, until the list has drawn it.
   *
   * It lands wherever the view's sort puts it, which can be well off screen,
   * so the list goes to it. It becomes the anchor, which brings it into view
   * and tints it as the last task touched; on the desktop that is the cursor,
   * so the next key acts on what was just typed. With a column beside the list
   * it opens there too, to fill in the rest; a narrow window's pane would cover
   * the field being typed into, so there only the cursor moves.
   *
   * Taken once the task is in the store, which is the add's own render. One
   * that lands in a folded group unfolds it and is taken on the next. One typed
   * into another list, date or tag never shows here, so a notice says where it
   * went instead, with a View that follows it there.
   */
  const justAdded = useRef<string | null>(null);
  useEffect(() => {
    const id = justAdded.current;
    const added = id ? state.tasks.find((t) => t.id === id) : undefined;
    if (!id || !added) return;
    justAdded.current = null;
    if (!navIds.includes(id)) {
      const folded = groups.find((g) => g.tasks.some((t) => t.id === id));
      if (folded && isFolded(folded.key)) {
        justAdded.current = id;
        sections.toggleGroup(folded.key);
      } else {
        showAddedNotice(id, taskHome(added, state.lists).name);
      }
      return;
    }
    clearSelection();
    setAnchor(id);
    head.current = id;
    if (DESKTOP_UI && wide) openTask(id);
  }, [navIds, groups, options.groupBy, sections, state.tasks, state.lists, clearSelection, setAnchor, wide, openTask]);
  const onAdded = (id: string | undefined) => {
    if (id) justAdded.current = id;
  };
  const extendTo = (delta: 1 | -1) => {
    if (!cursor) return stepTo(delta);
    // With nothing selected the range starts here, wherever the cursor came from.
    const from = visibleSelection.length > 0 && head.current && navIds.includes(head.current) ? head.current : cursor;
    const to = stepCursor(navIds, from, delta);
    if (!to) return;
    head.current = to;
    select(rangeBetween(navIds, cursor, to));
  };
  /**
   * Where the cursor goes if the row under it leaves the view — completed,
   * trashed, or rescheduled out of Today. Taken before the act, while the row
   * after it is still known: the next one down, or up at the end of the list.
   */
  const cursorFallback = useRef<string | null>(null);
  const actOnTargets = (act: (ids: string[]) => void, clearsSelection = false) => {
    const ids = commandTargets;
    if (ids.length === 0) return;
    const gone = new Set(ids);
    const last = Math.max(...ids.map((id) => navIds.indexOf(id)));
    cursorFallback.current =
      navIds.slice(last + 1).find((id) => !gone.has(id)) ??
      navIds.slice(0, last).reverse().find((id) => !gone.has(id)) ??
      null;
    act(ids);
    if (clearsSelection) clearSelection();
  };
  useEffect(() => {
    // Read once, on the first change of rows after the act; an act that left
    // the row where it was has nothing to correct.
    const fallback = cursorFallback.current;
    cursorFallback.current = null;
    if (!fallback || !anchorId || navIds.includes(anchorId) || !navIds.includes(fallback)) return;
    setAnchor(fallback);
    head.current = fallback;
    // The detail beside the list was showing the row that left; it follows.
    if (taskPane && openTaskId === anchorId) openTask(fallback);
  }, [navIds, anchorId, setAnchor, taskPane, openTaskId, openTask]);

  /**
   * Takes the keyboard for the list, from the add field's Escape or Down, or a
   * Tab or Escape in the task pane. The cursor comes too: onto the task open
   * beside the list if there is one, else the first row, so ↑ and ↓ have
   * somewhere to start.
   *
   * That default is only for a list with no cursor, and this can run before
   * the list has drawn the one it was just given: Go to Task… sets the cursor,
   * changes list and asks for the keyboard in one go. So it replaces only the
   * anchor this render saw, never one set since.
   */
  const focusList = () => {
    if (!cursor) {
      const start = openTaskId && navIds.includes(openTaskId) ? openTaskId : navIds[0];
      if (start) {
        replaceAnchor(anchorId, start);
        head.current = start;
      }
    }
    releaseWebField();
    claimKeyboard();
  };
  usePaneFocus('list', focusList, keyboardList);
  const listHasKeyboard = useListHasKeyboard();
  useCommand('nextPane', () => focusNextPane('list', 1), keyboardList);
  useCommand('previousPane', () => focusNextPane('list', -1), keyboardList);

  const hasRows = keyboardList && stops.length > 0;
  const hasTargets = keyboardList && commandTargets.length > 0;
  useCommand('nextTask', () => stepTo(1), hasRows);
  useCommand('previousTask', () => stepTo(-1), hasRows);
  useCommand('selectNext', () => extendTo(1), hasRows);
  useCommand('selectPrevious', () => extendTo(-1), hasRows);
  // On a folded group's header, Space and Return open the group, as zo does.
  useCommand('openTask', () => (onFoldStop ? fold(false) : cursor && openTask(cursor)), keyboardList && (!!cursor || onFoldStop));
  /**
   * Return opens the task to edit it: the pane opens, or follows, and the
   * caret goes into its title, so editing is Return, type, Escape. A pane
   * for another task remounts for this one, so the focus waits for it.
   */
  const editCursor = () => {
    if (!cursor) return;
    // A phone opens it as a sheet instead, with no pane to go into.
    if (openTaskId === cursor) {
      // The pane follows the cursor a little behind, so it may still be the
      // last task's; the keyboard waits for this one's.
      if (taskPane) focusPane('pane', { key: cursor });
      return;
    }
    openTask(cursor);
    if (taskPane) focusPane('pane', { mounting: true });
  };
  useCommand('editTask', () => (onFoldStop ? fold(false) : editCursor()), keyboardList && (!!cursor || onFoldStop));
  useCommand('focusTaskPane', () => (board && stepColumn(1) ? undefined : editCursor()), keyboardList && (!!cursor || (board && hasRows)));
  // A narrow window keeps its sidebar in the drawer: the key opens it and the
  // keyboard follows once it has mounted.
  const focusSidebar = () => {
    if (wide) return focusPane('sidebar');
    openDrawer();
    if (!focusPane('sidebar')) focusPane('sidebar', { mounting: true });
  };
  useCommand('focusSidebar', () => (board && stepColumn(-1) ? undefined : focusSidebar()), keyboardList);
  useCommand('nextColumn', () => stepColumn(1), keyboardList && board && hasRows);
  useCommand('previousColumn', () => stepColumn(-1), keyboardList && board && hasRows);
  const hasStops = keyboardList && stops.length > 0;
  useCommand('firstTask', () => stepStopBy(-stops.length), hasStops);
  useCommand('lastTask', () => stepStopBy(stops.length), hasStops);
  useCommand('pageDown', () => stepStopBy(PAGE_ROWS), hasStops);
  useCommand('pageUp', () => stepStopBy(-PAGE_ROWS), hasStops);
  useCommand('nextGroup', () => moveToStop(stops[groupStop(stops, stopAt, 1)]), hasStops);
  useCommand('previousGroup', () => moveToStop(stops[groupStop(stops, stopAt, -1)]), hasStops);
  useCommand('scrollLineDown', () => scrollLines(1), hasStops);
  useCommand('scrollLineUp', () => scrollLines(-1), hasStops);
  const canFold = hasStops && !!stops[stopAt] && headed(stops[stopAt].groupKey);
  useCommand('toggleFold', () => fold('toggle'), canFold);
  useCommand('openFold', () => fold(false), canFold);
  useCommand('closeFold', () => fold(true), canFold);
  useCommand('openAllFolds', () => foldAll(false), hasStops && foldable);
  useCommand('closeAllFolds', () => foldAll(true), hasStops && foldable);
  /** View ▸ Toggle Task Pane: closes the task beside the list, or opens the cursor's. */
  useCommand(
    'toggleTaskPane',
    () => {
      if (openTaskId) {
        closeTask();
        claimKeyboard();
      } else if (cursor) openTask(cursor);
    },
    keyboardList && (!!openTaskId || !!cursor)
  );
  /**
   * Escape backs out one step: a selection first, then the task open beside the
   * list, as the pane's close button would. The row keeps its tint as the cursor,
   * so ↑ and ↓ carry on from where it was, and the list takes the keyboard back
   * from a field in the pane that just went away.
   */
  const backOut = () => {
    if (webSelection.length > 0) return clearSelection();
    if (!openTaskId) return;
    if (navIds.includes(openTaskId)) {
      setAnchor(openTaskId);
      head.current = openTaskId;
    }
    closeTask();
    claimKeyboard();
  };
  useCommand('deselect', backOut, keyboardList && (webSelection.length > 0 || !!openTaskId));
  useCommand(
    'completeTask',
    () =>
      actOnTargets((ids) => {
        // Through toggleComplete one at a time, as the bulk bar does, so each
        // gets its sound and the last one its undo.
        for (const id of ids) {
          if (!state.tasks.find((t) => t.id === id)?.completed) toggleComplete(id);
        }
      }, true),
    hasTargets
  );
  useCommand('dueToday', () => actOnTargets((ids) => ids.forEach(scheduleToday)), hasTargets);
  useCommand('dueTomorrow', () => actOnTargets((ids) => ids.forEach(snoozeTask)), hasTargets);
  useCommand(
    'clearDue',
    () => actOnTargets((ids) => bulkUpdate(ids, { dueDate: undefined, dueTime: undefined })),
    hasTargets
  );
  useCommand('priorityHigh', () => actOnTargets((ids) => bulkUpdate(ids, { priority: 'high' })), hasTargets);
  useCommand('priorityMedium', () => actOnTargets((ids) => bulkUpdate(ids, { priority: 'medium' })), hasTargets);
  useCommand('priorityLow', () => actOnTargets((ids) => bulkUpdate(ids, { priority: 'low' })), hasTargets);
  useCommand('priorityNone', () => actOnTargets((ids) => bulkUpdate(ids, { priority: 'none' })), hasTargets);
  useCommand('deleteTask', () => actOnTargets(deleteTasks, true), hasTargets);
  useCommand(
    'trashKeyHint',
    () => showKeyHint(`Press ${formatShortcut(commandDef('deleteTask').listKeys![0], MAC_KEYS)} to move to Trash`),
    hasTargets
  );
  // Pickers in the command menu, for the tasks the commands act on now: what
  // was chosen in the list before the menu came up.
  useCommand('moveToList', () => showPalettePicker({ kind: 'moveToList', taskIds: commandTargets }), hasTargets);
  /**
   * Moves the cursor's card, and the selected cards in its column with it, to
   * the next column over that takes them, as a drag there would. Lands at the
   * end of that column.
   */
  const moveToColumn = (direction: 1 | -1) => {
    const stop = stops[stopAt];
    if (!stop?.taskId) return;
    const id = stop.taskId;
    const from = stop.groupKey;
    const at = columns.findIndex((c) => c.key === from);
    for (let i = at + direction; i >= 0 && i < columns.length; i += direction) {
      const to = columns[i];
      if (!accepts(from, to.key, id)) continue;
      const moving = movingIdsFor(id, from);
      const remaining = to.tasks.map((t) => t.id).filter((t) => !moving.includes(t));
      actOnTargets(() =>
        handleReorder(to.key, [...remaining, ...moving], { id, prevId: remaining[remaining.length - 1] ?? null, nextId: null }, from)
      );
      // The cursor goes with the card, so the same key moves it on again.
      setCursorGroup(to.key);
      return;
    }
  };
  useCommand('moveToNextColumn', () => moveToColumn(1), board && hasTargets);
  useCommand('moveToPreviousColumn', () => moveToColumn(-1), board && hasTargets);
  useCommand('editTags', () => showPalettePicker({ kind: 'editTags', taskIds: commandTargets }), hasTargets);

  const exitSelection = () => {
    setSelectionMode(false);
    setSelectedIds([]);
  };

  const toggleSelected = (id: string) => {
    hapticSelect();
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const allSelected = selectedIds.length > 0 && selectedIds.length === active.length;
  const customised = options.groupBy !== 'none' || options.sortBy !== 'manual';
  const headerActions: MenuAction[] = [
    {
      id: 'options',
      title: 'Group & sort',
      image: 'line.3.horizontal.decrease',
      imageColor: customised ? accent : undefined,
    },
    { id: 'select', title: 'Select tasks', image: 'checkmark.circle' },
  ];

  // New tasks inherit whatever dimension this view is scoped to. A folder has
  // no task id of its own, so its first list is the predictable destination and
  // is named in the composer; explicit typed or picked lists still win.
  const quickAddDefaults = ((): QuickAddDefaults | undefined => {
    if (filter?.type === 'list') return { listId: filter.value };
    if (filter?.type === 'folder' && folderLists[0]) return { listId: folderLists[0].id };
    if (filter?.type === 'tag') return { tags: [filter.value] };
    if (mode === 'today') return { dueDate: toISODate(now) };
    return undefined;
  })();
  const canQuickAdd = filter?.type !== 'folder' || folderLists.length > 0;

  // The list scrolls to the screen edge with both the tab bar and the FAB
  // standing on it, so the last row has to come out from under the pair. Applied
  // whether or not the button is up, so entering selection mode — which hides it
  // — doesn't shift the rows underneath the finger that started it. A narrow Mac
  // window has the floating tab bar but types into the pinned field, so there
  // it clears the bar alone.
  const bottomChrome = nativeTabBarClearance(insets.bottom) + (DESKTOP_UI ? 0 : NATIVE_FAB_CLEARANCE);
  const quickAddLabel =
    filter?.type === 'folder' ? folderLists[0]?.name : filter ? filter.label : mode === 'today' ? 'Today' : undefined;

  // A filtered view implies its list/tag on every row; so does a group header when
  // grouping by the same dimension. The group wins, since it's the narrower scope.
  const filterHideListId = filter?.type === 'list' ? filter.value : undefined;
  const filterHideTag = filter?.type === 'tag' ? filter.value : undefined;

  // Every view is draggable. Under a sort the drag wins rather than being undone
  // by the comparator: the view remembers that its order was customised and offers
  // to restore the sort, instead of the drop rewriting the task to match where it
  // landed.
  const canReorder = !selectionMode;

  /** The board's columns: the groups, then Completed. Only built for a board. */
  const columns = useMemo(
    () => (board ? boardColumns(groups, completed, byDay ? 'day' : options.groupBy, now) : []),
    // A column's prefill reads the day, so it is rebuilt at midnight, not with each render's clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [board, groups, completed, byDay, options.groupBy, toISODate(now)]
  );
  const { movingIdsFor, accepts, acceptsDrop, handleReorder } = useGroupDrop({
    groups: board ? columns : groups,
    dimension: byDay ? 'day' : options.groupBy,
    viewKey: key,
    sortBy: options.sortBy,
    selection: webSelection,
    isSelected,
    clearSelection,
  });

  /**
   * Nothing below the list is built until something has asked for it. See
   * `useLazyMount`: these are all overlays, and a screen that has just opened
   * has none of them up.
   */
  const optionsMounted = useLazyMount(optionsOpen);
  const contextMenuMounted = useLazyMount(!!menuAt);
  const scheduleMounted = useLazyMount(scheduleOpen);
  const moveMounted = useLazyMount(moveOpen);
  const tagMounted = useLazyMount(tagOpen);
  const daysMenuMounted = useLazyMount(daysMenuOpen);

  const restoreSort = () => clearArrangement(key, options.sortBy);

  /** What choosing in Group & sort does, for the sheet and for View ▸ Group By / Sort By alike. */
  const changeViewOptions = (requested: ViewOptions) => {
    // Where columns are offered, what a change means for the layout is settled
    // by resolveLayoutChange; elsewhere the saved layout passes through as is.
    const next = canBoard ? resolveLayoutChange(requested, options, shownLayout, byDay) : requested;
    if (
      next.groupBy === options.groupBy &&
      next.sortBy === options.sortBy &&
      next.arrangements === options.arrangements &&
      next.layout === options.layout
    ) {
      return;
    }
    setViewOptions(key, next);
    // Sort changes retain the same sections, so there is nothing to reset
    // or persist. A new grouping dimension gets a clean expanded view.
    if (next.groupBy !== options.groupBy) sections.expandAllGroups();
  };
  const groupBy = (value: GroupBy) => () => changeViewOptions({ ...shownOptions, groupBy: value });
  const sortBy = (value: SortBy) => () => changeViewOptions({ ...shownOptions, sortBy: value });
  // Day sections are the grouping while Today covers several days.
  useCommand('groupByNone', groupBy('none'), !byDay, options.groupBy === 'none');
  useCommand('groupByList', groupBy('list'), !byDay, options.groupBy === 'list');
  useCommand('groupByDate', groupBy('date'), !byDay, options.groupBy === 'date');
  useCommand('groupByTag', groupBy('tag'), !byDay, options.groupBy === 'tag');
  useCommand('groupByPriority', groupBy('priority'), !byDay, options.groupBy === 'priority');
  useCommand('sortByManual', sortBy('manual'), true, options.sortBy === 'manual');
  useCommand('sortByDate', sortBy('date'), true, options.sortBy === 'date');
  useCommand('sortByTitle', sortBy('title'), true, options.sortBy === 'title');
  useCommand('sortByTag', sortBy('tag'), true, options.sortBy === 'tag');
  useCommand('sortByPriority', sortBy('priority'), true, options.sortBy === 'priority');
  /** Whether this window and the server can both have a board. */
  const setLayout = (layout: ViewLayout) => () => changeViewOptions({ ...shownOptions, layout });
  useCommand('layoutList', setLayout('list'), canBoard, !board);
  useCommand('layoutBoard', setLayout('board'), canBoard, board);

  /**
   * A row and the divider under it, for the virtualized list, which lays them
   * out itself. A group's hide rules follow the group the row is drawn under,
   * since a task under two tags appears once in each.
   *
   * Both keep their identity across a move of the cursor, which is what lets
   * the list skip every cell the cursor didn't touch (see `TaskCell`). So what
   * the cursor and selection say about a row arrives as its `mark`, never by
   * reading them here; and since a skipped cell keeps the handlers it was last
   * given, those reach this render's functions through `live` rather than
   * closing over an older render's.
   */
  const live = useRef({
    pressRow,
    toggleSelected,
    openTask,
    toggleComplete,
    scheduleToday,
    snoozeTask,
    scheduleNextWeek,
    selectionMode,
    isSelected,
    movingIdsFor,
  });
  live.current = {
    pressRow,
    toggleSelected,
    openTask,
    toggleComplete,
    scheduleToday,
    snoozeTask,
    scheduleNextWeek,
    selectionMode,
    isSelected,
    movingIdsFor,
  };
  // A row only reads the day, so the renderers below change at midnight, not
  // with each render's clock.
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const rowNow = useMemo(() => new Date(today), [today]);
  const groupByDimension = groupDimension;
  const handleGutter = canReorder && FINE_POINTER;

  const rowMark = (id: string, groupKey: string | null) => {
    if (groupKey === null) {
      // A completed row is only ever marked by the phone's select mode, or by
      // being the task that is open.
      return (openTaskId === id ? ROW_HIGHLIGHTED : 0) | (selectedIds.includes(id) ? ROW_SELECTED : 0);
    }
    // On a board the cursor's tint is on its own card, not on the task's card
    // under another tag.
    const elsewhere = board && id === cursor && stops[stopAt]?.groupKey !== groupKey;
    const lit = elsewhere ? isSelected(id) : highlighted(id);
    return (
      (lit ? ROW_HIGHLIGHTED : 0) |
      (isSelected(id) ? ROW_SELECTED : 0) |
      (lit && !listHasKeyboard ? ROW_MUTED : 0)
    );
  };

  const renderVirtualRow = useCallback(
    (task: Task, { groupKey, drag, whenHeld, mark, board: asCard }: RowRenderInfo) => {
      const selected = (mark & ROW_SELECTED) !== 0;
      const active = (mark & ROW_HIGHLIGHTED) !== 0 && !selected;
      const hold: RowRenderInfo['drag'] = Platform.OS === 'android' && !asCard && !selectionMode
        ? (event) => {
            const { pageX, pageY } = event.nativeEvent;
            whenHeld?.((touching) => {
              closeOpenSwipeRow();
              hapticPickup();
              if (touching) drag?.(event);
              setMenuTask(task.id);
              // Leave the lifted row visible between the finger and menu.
              setMenuAt({ x: pageX, y: pageY - 22, width: 0, height: 44 });
            });
          }
        : drag;
      if (groupKey === null) {
        return (
          <TaskRow
            task={task}
            list={task.listId ? listsById.get(task.listId) : undefined}
            now={rowNow}
            selectionMode={selectionMode}
            active={active}
            stacked={asCard}
            showContext={rowContext}
            selected={selected}
            onPress={() =>
              live.current.selectionMode ? live.current.toggleSelected(task.id) : live.current.openTask(task.id)
            }
            onLongPress={hold}
            onToggleComplete={() => live.current.toggleComplete(task.id)}
            onToday={() => live.current.scheduleToday(task.id)}
            onLater={() => live.current.snoozeTask(task.id)}
            onNextWeek={() => live.current.scheduleNextWeek(task.id)}
          />
        );
      }
      return (
        <ContextMenuTarget
          onOpen={(pos) => {
            setMenuTask(task.id);
            setMenuAt({ x: pos.x, y: pos.y, width: 0, height: 0 });
          }}
        >
          <TaskRow
            task={task}
            list={task.listId ? listsById.get(task.listId) : undefined}
            now={rowNow}
            selectionMode={selectionMode}
            active={active}
            muted={(mark & ROW_MUTED) !== 0}
            handleGutter={handleGutter && !asCard}
            stacked={asCard}
            showContext={rowContext}
            hideListId={
              groupByDimension === 'list' && groupKey !== INBOX_GROUP_KEY ? groupKey : filterHideListId
            }
            hideTag={
              groupByDimension === 'tag' && groupKey.startsWith('tag:') ? groupKey.slice(4) : filterHideTag
            }
            selected={selected}
            onPress={() => live.current.pressRow(task.id, asCard ? groupKey : undefined)}
            onLongPress={hold}
            onToggleComplete={() => live.current.toggleComplete(task.id)}
            onToday={() => live.current.scheduleToday(task.id)}
            onLater={() => live.current.snoozeTask(task.id)}
            onNextWeek={() => live.current.scheduleNextWeek(task.id)}
          />
        </ContextMenuTarget>
      );
    },
    [
      listsById,
      rowNow,
      selectionMode,
      rowContext,
      handleGutter,
      groupByDimension,
      filterHideListId,
      filterHideTag,
    ]
  );
  const selectedRowBg = colors.selectedRowBg;
  const renderVirtualDivider = useCallback(
    (task: Task, _next: Task, done: boolean, mark: number, nextMark: number) => {
      const railColor = task.listId ? listsById.get(task.listId)?.color : undefined;
      if (done) return <Divider railColor={railColor} />;
      const touching = ((mark | nextMark) & ROW_HIGHLIGHTED) !== 0;
      const within = (mark & nextMark & ROW_SELECTED) !== 0;
      return (
        <Divider
          indent={touching ? 0 : undefined}
          color={within ? selectedRowBg : undefined}
          railColor={railColor}
        />
      );
    },
    [listsById, selectedRowBg]
  );
  const virtualDragCount = useCallback(
    (id: string, groupKey: string) => live.current.movingIdsFor(id, groupKey).length,
    []
  );

  /** Completed folds as the list's Completed section does, so the two agree. */
  const isColumnFolded = useCallback(
    (key: string) => (key === COMPLETED_KEY ? sections.completedCollapsed : sections.isGroupCollapsed(key)),
    [sections.completedCollapsed, sections.isGroupCollapsed]
  );
  const toggleColumn = (key: string) => (key === COMPLETED_KEY ? sections.toggleCompleted() : sections.toggleGroup(key));
  /**
   * Adds a task from a column's foot: the view's own defaults, then what the
   * column stands for on top, which is the narrower of the two.
   */
  const addInColumn = (column: BoardColumn, text: string) => {
    const prefill = column.prefill ?? {};
    const defaults: QuickAddDefaults = { ...quickAddDefaults };
    if ('listId' in prefill) defaults.listId = prefill.listId;
    if (prefill.priority) defaults.priority = prefill.priority;
    if (prefill.tags) defaults.tags = [...new Set([...(defaults.tags ?? []), ...prefill.tags])];
    if ('dueDate' in prefill) {
      if (prefill.dueDate) defaults.dueDate = prefill.dueDate;
      else delete defaults.dueDate;
    }
    onAdded(addTaskFromQuickAdd(text, defaults));
  };

  // The Agenda's title is its range, and choosing another range is done on the
  // title itself, so the two can never disagree.
  const daysLabel = (
    <View style={styles.daysLabel}>
      <Text style={styles.title} numberOfLines={1}>
        {TODAY_DAYS_LABEL[todayDays]}
      </Text>
      <IconChevronDown size={14} color={colors.textTertiary} />
    </View>
  );
  // A menu rather than a cycling button: the choice is how far ahead to look,
  // and stepping through every length to get back to one is a detour.
  const daysControl = DESKTOP_UI ? (
    <Pressable
      ref={daysBtn}
      onPress={openDaysMenu}
      accessibilityRole="button"
      accessibilityLabel="Days shown"
      style={styles.daysButton}
    >
      {daysLabel}
    </Pressable>
  ) : (
    <MenuView
      actions={TODAY_DAYS_OPTIONS.map((d) => ({
        id: String(d),
        title: TODAY_DAYS_LABEL[d],
        state: d === todayDays ? 'on' : 'off',
      }))}
      onPressAction={({ nativeEvent }) => setTodayDays(Number(nativeEvent.event) as TodayDays)}
    >
      <View accessible accessibilityRole="button" accessibilityLabel="Days shown">
        {daysLabel}
      </View>
    </MenuView>
  );

  const list = filter?.type === 'list' ? listsById.get(filter.value) : undefined;
  const menu = !wide && (
    <GlassIconButton onPress={openDrawer} label="Menu" shortcut="toggleSidebar">
      <IconMenu />
    </GlassIconButton>
  );
  const actions = DESKTOP_UI ? (
    // Group & sort was the menu's only entry on the desktop, so the
    // button opens it directly rather than through a menu of one.
    <Tooltip label="View options">
      <GlassIconButton ref={headerMenuBtn} onPress={openHeaderMenu} label="View options">
        <IconViewOptions size={FINE_POINTER ? 17 : 22} color={customised ? accent : undefined} />
      </GlassIconButton>
    </Tooltip>
  ) : (
    <MenuView
      actions={headerActions}
      onPressAction={({ nativeEvent }) => {
        if (nativeEvent.event === 'options') setOptionsOpen(true);
        if (nativeEvent.event === 'select') enterSelectionMode();
      }}
    >
      <GlassIconMenuLabel label="More actions">
        <IconDotsHorizontal size={FINE_POINTER ? 17 : 22} />
      </GlassIconMenuLabel>
    </MenuView>
  );

  return (
    <>
      <ListPaperFrame list={selectionMode ? undefined : list}>
        {selectionMode ? (
          <View style={[styles.selectHeader, wide && styles.paneWide]}>
            <GlassTextButton
              onPress={() => setSelectedIds(allSelected ? [] : active.map((t) => t.id))}
              label={allSelected ? 'Deselect all tasks' : 'Select all tasks'}
            >
              <Text style={[styles.headerAction, { color: accent }]}>{allSelected ? 'None' : 'All'}</Text>
            </GlassTextButton>
            <Text style={styles.selectedCount}>{selectedIds.length} selected</Text>
            <GlassTextButton onPress={exitSelection} label="Cancel selection">
              <Text style={[styles.headerAction, { color: accent }]}>Cancel</Text>
            </GlassTextButton>
          </View>
        ) : list ? (
          <ListPaperHeader
            key={list.id}
            list={list}
            count={active.length}
            menu={menu}
            actions={actions}
            onSelect={(color) => setListColor(list.id, color)}
          />
        ) : (
          <View style={[styles.header, wide && styles.paneWide]}>
            {menu}
            <View style={styles.titleRow}>
              {mode === 'today' && !filter ? (
                daysControl
              ) : (
                <Text style={styles.title} numberOfLines={1}>
                  {filter ? filter.label : TITLES[mode]}
                </Text>
              )}
              <Text style={styles.count}>{active.length}</Text>
            </View>
            {actions}
          </View>
        )}

        {/* Outside the ScrollView so it stays put instead of scrolling away. */}
        {DESKTOP_UI && !selectionMode && canQuickAdd && (
          <View style={[styles.quickAddBand, wide && styles.paneWide]}>
            <QuickAddBar
              defaults={quickAddDefaults}
              onAdded={onAdded}
              contextLabel={quickAddLabel}
            />
          </View>
        )}

        <ListKeys focusKey={keyFocus}>
          {board ? (
            <BoardView
              columns={columns}
              isColumnFolded={isColumnFolded}
              toggleColumn={toggleColumn}
              renderCard={renderVirtualRow}
              cardMark={rowMark}
              movingIdsFor={movingIdsFor}
              accepts={accepts}
              acceptsDrop={acceptsDrop}
              onReorder={handleReorder}
              onAdd={addInColumn}
              dragEnabled={canReorder}
              active={focused}
              revealTaskId={cursor}
              revealGroupKey={stops[stopAt]?.groupKey ?? null}
              cursorColumn={onFoldStop ? foldStop : null}
              emptyText="Nothing here. Nice work."
              bottomInset={FLOATING_TAB_BAR && !wide ? bottomChrome : DESKTOP_UI ? 0 : 96}
              refreshControl={refreshControl}
              onPickColumn={pickColumn}
              onNarrowChange={setBoardNarrow}
            />
          ) : (
          <VirtualTaskList
            ref={listRef}
            groups={groups}
            grouped={grouped}
            completed={completed}
            isGroupCollapsed={sections.isGroupCollapsed}
            toggleGroup={sections.toggleGroup}
            completedCollapsed={sections.completedCollapsed}
            toggleCompleted={sections.toggleCompleted}
            emptyText="Nothing here. Nice work."
            emptyContent={clearSky}
            dragEnabled={canReorder}
            onTaskAction={onTaskAction}
            onDragMove={closeMenu}
            animateLayout={!switchingView}
            renderRow={renderVirtualRow}
            renderDivider={renderVirtualDivider}
            rowMark={rowMark}
            onReorder={handleReorder}
            acceptsDrop={acceptsDrop}
            dragCount={DESKTOP_UI ? virtualDragCount : undefined}
            refreshControl={refreshControl}
            onScrollBeginDrag={closeOpenSwipeRow}
            revealTaskId={cursor}
            cursorGroup={onFoldStop ? foldStop : null}
            cursorMuted={!listHasKeyboard}
            handleRef={listHandle}
            onCursorScrolledOff={moveToStop}
            contentContainerStyle={[
              styles.listContent,
              !DESKTOP_UI && styles.scrollContentFab,
              FLOATING_TAB_BAR && !wide && { paddingBottom: bottomChrome },
              wide && styles.paneWide,
            ]}
          />
          )}
        </ListKeys>
      </ListPaperFrame>

      {!DESKTOP_UI && canQuickAdd && (
        <AddTaskFab
          defaults={quickAddDefaults}
          contextLabel={quickAddLabel}
          hidden={selectionMode}
          onAdded={onAdded}
        />
      )}

      {selectionMode && (
        <BulkActionBar
          onSchedule={() => setScheduleOpen(true)}
          onMove={() => setMoveOpen(true)}
          onTag={() => setTagOpen(true)}
          onDelete={() => {
            deleteTasks(selectedIds);
            exitSelection();
          }}
        />
      )}

      {DESKTOP_UI && daysMenuMounted && (
        <Popover visible={daysMenuOpen} onClose={() => setDaysMenuOpen(false)} anchor={daysAnchor} width={160}>
          {TODAY_DAYS_OPTIONS.map((d) => (
            <MenuRow
              key={d}
              icon={d === todayDays ? <IconCheckBig size={14} color={accent} /> : null}
              label={TODAY_DAYS_LABEL[d]}
              onPress={() => {
                setDaysMenuOpen(false);
                setTodayDays(d);
              }}
            />
          ))}
        </Popover>
      )}

      {optionsMounted && (
      <ViewOptionsSheet
        visible={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        value={shownOptions}
        onChange={changeViewOptions}
        onRestore={restoreSort}
        anchor={optionsAnchor}
        showGroupBy={!byDay}
        showLayout={canBoard}
      />
      )}

      {contextMenuMounted && (
        <TaskContextMenu task={contextTask} at={menuAt} onClose={closeMenu} onAction={onTaskAction} />
      )}

      {scheduleMounted && (
      <DueDatePickerSheet
        visible={scheduleOpen}
        onClose={closePicker(setScheduleOpen)}
        anchor={pickerAt}
        onBack={backToMenu(setScheduleOpen)}
        initialDate={pickerFor?.dueDate}
        initialTime={pickerFor?.dueTime}
        onApply={(dueDate, dueTime) => {
          bulkUpdate(targetIds, { dueDate, dueTime });
          finishPickers();
        }}
      />
      )}
      {moveMounted && (
      <ListPickerSheet
        visible={moveOpen}
        onClose={closePicker(setMoveOpen)}
        anchor={pickerAt}
        onBack={backToMenu(setMoveOpen)}
        value={pickerFor?.listId ?? null}
        onApply={(listId) => {
          bulkUpdate(targetIds, { listId });
          finishPickers();
        }}
      />
      )}
      {tagMounted && (
      <TagPickerSheet
        visible={tagOpen}
        onClose={closePicker(setTagOpen)}
        anchor={pickerAt}
        onBack={backToMenu(setTagOpen)}
        initialTags={pickerFor?.tags ?? []}
        onApply={(tags) => {
          // One task's sheet opens with its own tags checked, so unchecking one
          // removes it. A selection's opens empty and can only add.
          if (pickerTask) updateTask(pickerTask, { tags });
          else {
            targetIds.forEach((id) => {
              const t = state.tasks.find((x) => x.id === id);
              if (t) bulkUpdate([id], { tags: Array.from(new Set([...t.tags, ...tags])) });
            });
          }
          finishPickers();
        }}
      />
      )}
    </>
  );
  },
  // Held still while behind another screen; coming to the front is itself a
  // change, so it catches up on whatever it missed in that one render.
  (prev, next) =>
    prev.mode === next.mode &&
    sameFilter(prev.filter, next.filter) &&
    prev.focused === next.focused &&
    (!next.focused || (prev.detail === next.detail && prev.selection === next.selection))
);

const useStyles = makeStyles((c) => ({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: FINE_POINTER ? 10 : 12,
    paddingHorizontal: FINE_POINTER ? 12 : 16,
    paddingBottom: FINE_POINTER ? 6 : 10,
    // Lifts the whole bar over the quick-add field below it. A tooltip hangs
    // under its button and so leaves the header's bounds; without this the
    // field, being a later sibling, paints straight over it.
    zIndex: 1,
  },
  titleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  title: {
    flexShrink: 1,
    fontFamily: FINE_POINTER ? fonts.sansSemiBold : fonts.sansBold,
    fontSize: FINE_POINTER ? 16 : 22,
    color: c.textPrimary,
  },
  count: {
    fontFamily: fonts.monoRegular,
    fontSize: FINE_POINTER ? 12 : 13.5,
    color: c.textTertiary,
  },
  daysLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  daysButton: {
    flexShrink: 1,
  },
  selectHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  headerAction: {
    fontFamily: fonts.sansMedium,
    fontSize: 16,
  },
  selectedCount: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 16,
    color: c.textPrimary,
  },
  /**
   * Stretches the content to the viewport when there is less than a screenful
   * of it, so the scrollable area reaches the bottom instead of ending under the
   * last row, and pull-to-refresh answers anywhere on the screen rather than
   * only in the band the rows happen to occupy. `flexGrow` rather than `flex`: a
   * full screenful must still be free to run past the bottom and scroll.
   */
  listContent: {
    flexGrow: 1,
    paddingBottom: 24,
  },
  /** Clears the floating button so it never covers the last row. */
  scrollContentFab: {
    paddingBottom: 96,
  },
  quickAddBand: {
    paddingBottom: 2,
    // Over the list below it, which the chips' tooltips hang down into.
    zIndex: 1,
  },
  /** Keeps the list at a readable width instead of stretching across a desktop window. */
  paneWide: {
    width: '100%',
    maxWidth: PANE_MAX_WIDTH,
  },
}));
