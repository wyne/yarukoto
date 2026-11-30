import React, { memo, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, type RefreshControlProps, Pressable, ScrollView, Text, TextInput, View, type ViewToken } from 'react-native';
import { makeStyles } from '../theme/styles';
import { fonts } from '../theme/typography';
import { useAccent, useColors } from '../theme/ThemeContext';
import { Task } from '../data/types';
import { FINE_POINTER } from '../data/platform';
import { BoardColumn, COMPLETED_KEY } from '../data/viewOptions';
import { DragPayload, taskIdsFromDrag, useDrag, useDragActive, useDragPayload } from '../drag/DragContext';
import { useDraggable } from '../drag/useDraggable';
import { useDropTarget, type Measurable } from '../drag/useDropTarget';
import { useDragSource } from '../drag/dragSource';
import { Point, Rect } from '../drag/hitTest';
import { IconChevronDown, IconPlus } from '../icons/Icons';
import { ROW_HIGHLIGHTED, type RowRenderInfo } from './VirtualTaskList';

/** How wide a column is drawn. Fixed, so cards keep one width however many columns there are. */
export const BOARD_COLUMN_WIDTH = 280;
/** A folded column: wide enough for its count and its name written down the side. */
const FOLDED_WIDTH = 40;
const COLUMN_GAP = 12;
/** Under this, two columns and their gap don't fit side by side, and the board shows one at a time. */
const NARROW_BOARD_WIDTH = BOARD_COLUMN_WIDTH * 2 + COLUMN_GAP + 32;
/** How much of a folded strip its name may run down before it is cut short. */
const FOLDED_LABEL_RUN = 180;
const FOLDED_LABEL_LINE = 16;

interface Props {
  columns: BoardColumn[];
  isColumnFolded: (key: string) => boolean;
  toggleColumn: (key: string) => void;
  /** The list's own row renderer, so a card is a row and behaves like one. */
  renderCard: (task: Task, info: RowRenderInfo) => React.ReactNode;
  /** `ROW_*` bits for a card; `groupKey` is null for a completed one, as in the list. */
  cardMark: (id: string, groupKey: string | null) => number;
  /** The tasks a drag of `id` out of `groupKey` carries. */
  movingIdsFor: (id: string, groupKey: string) => string[];
  /** Whether column `to` would take a drag of `id` out of `from`. Asks only, to dim refusing columns. */
  accepts: (from: string, to: string, id: string) => boolean;
  /** The same question for a drop being made, which may explain a refusal. */
  acceptsDrop: (from: string, to: string, id: string) => boolean;
  /** As VirtualTaskList's `onReorder`: a drag came to rest with `groupKey`'s order now `nextIds`. */
  onReorder: (
    groupKey: string,
    nextIds: string[],
    moved: { id: string; prevId: string | null; nextId: string | null },
    fromGroupKey: string
  ) => void;
  /** Adds a task titled `text` in this column, which says what it starts with. */
  onAdd: (column: BoardColumn, text: string) => void;
  dragEnabled: boolean;
  /**
   * Whether this board's screen is the one in front. A visited view stays
   * mounted behind the others, and only the board on screen takes drops.
   */
  active: boolean;
  /** The keyboard's cursor, scrolled into sight when it moves onto a card that isn't. */
  revealTaskId?: string | null;
  /** The column of the cursor's card, which a task under two tags has two of. */
  revealGroupKey?: string | null;
  /** The column the cursor is in, when it is on a folded column rather than a card. */
  cursorColumn?: string | null;
  emptyText: string;
  /** Room left under each column's last card, for a phone's tab bar and add button. */
  bottomInset?: number;
  /** Pull to refresh on the one column a narrow board shows. */
  refreshControl?: React.ReactElement<RefreshControlProps>;
  /** A column picked from a narrow board's strip, so the keyboard can start from it. */
  onPickColumn?: (key: string) => void;
  /** Told when the board switches between columns side by side and one at a time. */
  onNarrowChange?: (narrow: boolean) => void;
}

/**
 * The board layout: a view's groups side by side as columns.
 *
 * Every card is the list's own row, so what a row does — open, complete, the
 * context menu, the swipe-free desktop buttons — a card does too. Drags go
 * through the app-wide drag layer rather than the list's reorderable library,
 * because they move in two directions: each card is a drop target that says
 * "before me" or "after me" by which half the pointer is in, and each column is
 * a larger one behind its cards that takes a drop at its end.
 */
export default function BoardView({
  columns,
  isColumnFolded,
  toggleColumn,
  renderCard,
  cardMark,
  movingIdsFor,
  accepts,
  acceptsDrop,
  onReorder,
  onAdd,
  dragEnabled,
  active,
  revealTaskId,
  revealGroupKey,
  cursorColumn,
  emptyText,
  bottomInset = 0,
  refreshControl,
  onPickColumn,
  onNarrowChange,
}: Props) {
  const styles = useStyles();
  // Two views can draw the same columns and cards, so every target is named
  // within this board, or one view's would replace the other's.
  const scopeId = useId();
  const scope = useMemo(() => ({ id: scopeId, active }), [scopeId, active]);
  const boardRef = useRef<ScrollView>(null);
  const columnX = useRef(new Map<string, { x: number; width: number }>()).current;
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const scrollX = useRef(0);

  const live = useRef({ movingIdsFor, acceptsDrop, onReorder, columns });
  live.current = { movingIdsFor, acceptsDrop, onReorder, columns };

  /** Lands what the drag is carrying in `to`, before `beforeId` or at the end when null. */
  const dropInto = useCallback((payload: DragPayload, to: string, beforeId: string | null) => {
    const from = payload.groupKey;
    if (!from) return;
    const { movingIdsFor: carrying, acceptsDrop: canDrop, onReorder: reorder, columns: cols } = live.current;
    if (from !== to && !canDrop(from, to, payload.taskId)) return;
    const target = cols.find((c) => c.key === to);
    if (!target) return;
    const moving = carrying(payload.taskId, from);
    const movingSet = new Set(moving);
    const remaining = target.tasks.map((t) => t.id).filter((id) => !movingSet.has(id));
    let at = beforeId === null ? remaining.length : remaining.indexOf(beforeId);
    if (at === -1) {
      // The card it was aimed before is one of those moving: land after the
      // last card ahead of it that stays.
      const ids = target.tasks.map((t) => t.id);
      const before = ids.slice(0, ids.indexOf(beforeId!)).filter((id) => !movingSet.has(id));
      at = before.length;
    }
    const nextIds = [...remaining.slice(0, at), ...moving, ...remaining.slice(at)];
    const before = target.tasks.map((t) => t.id);
    if (from === to && nextIds.every((id, i) => id === before[i])) return;
    reorder(to, nextIds, { id: payload.taskId, prevId: remaining[at - 1] ?? null, nextId: remaining[at] ?? null }, from);
  }, []);

  // The cursor's column, brought into sight when the keyboard moves it there.
  const revealColumn =
    cursorColumn ?? revealGroupKey ?? (revealTaskId ? columns.find((c) => c.tasks.some((t) => t.id === revealTaskId))?.key : undefined);
  useEffect(() => {
    if (!revealColumn) return;
    const at = columnX.get(revealColumn);
    if (!at || viewport.width === 0) return;
    const left = scrollX.current;
    const right = left + viewport.width;
    if (at.x >= left && at.x + at.width <= right) return;
    const x = at.x < left ? at.x - COLUMN_GAP : at.x + at.width - viewport.width + COLUMN_GAP;
    boardRef.current?.scrollTo({ x: Math.max(0, x), animated: true });
  }, [revealColumn, viewport.width, columnX]);

  const hasCards = columns.some((c) => c.tasks.length > 0);
  const rootRef = useClickAfterDragSwallowed();

  // Too narrow for two columns side by side, as on a phone: one column at a
  // time, picked from a strip of their names above it. The keyboard's column
  // picks it too, so l and h still step through them in a narrow window.
  const narrow = viewport.width > 0 && viewport.width < NARROW_BOARD_WIDTH;
  useEffect(() => onNarrowChange?.(narrow), [narrow, onNarrowChange]);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    if (revealColumn) setPicked(revealColumn);
  }, [revealColumn]);
  const shown =
    columns.find((c) => c.key === picked) ?? columns.find((c) => c.tasks.length > 0) ?? columns[0];
  const pickColumn = useCallback(
    (key: string) => {
      setPicked(key);
      onPickColumn?.(key);
    },
    [onPickColumn]
  );
  // Cards a narrow column has scrolled out of sight stay mounted and measured,
  // some of them up behind the strip; this keeps a drop on a name from landing
  // on one of them.
  const singleRef = useRef<View>(null);

  if (narrow && shown) {
    return (
      <BoardScope.Provider value={scope}>
      <NextCardProvider columns={columns}>
      <View
        ref={rootRef}
        style={styles.board}
        onLayout={(e) => setViewport({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      >
        <ColumnStrip columns={columns} shown={shown.key} onPick={pickColumn} onDrop={dropInto} accepts={accepts} />
        <View ref={singleRef} collapsable={false} style={styles.single}>
          <Column
            // Its own instance per column, so a half-typed task stays with the column it was typed in.
            key={shown.key}
            column={shown}
            fill
            bottomInset={bottomInset}
            onFold={() => undefined}
            renderCard={renderCard}
            cardMark={cardMark}
            movingIdsFor={movingIdsFor}
            accepts={accepts}
            onDrop={dropInto}
            onAdd={onAdd}
            dragEnabled={dragEnabled}
            revealTaskId={!revealGroupKey || revealGroupKey === shown.key ? revealTaskId : null}
            clipTo={singleRef as unknown as React.RefObject<Measurable | null>}
            refreshControl={refreshControl}
          />
        </View>
        {!hasCards && <Text style={styles.empty}>{emptyText}</Text>}
      </View>
      </NextCardProvider>
      </BoardScope.Provider>
    );
  }

  return (
    <BoardScope.Provider value={scope}>
    <NextCardProvider columns={columns}>
    <View
      ref={rootRef}
      style={styles.board}
      onLayout={(e) => setViewport({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      <ScrollView
        ref={boardRef}
        horizontal
        style={styles.scroller}
        contentContainerStyle={[styles.columns, viewport.height > 0 && { height: viewport.height }]}
        onScroll={(e) => {
          scrollX.current = e.nativeEvent.contentOffset.x;
        }}
        scrollEventThrottle={32}
      >
        {columns.map((column) => {
          const folded = isColumnFolded(column.key);
          return (
            <View
              key={column.key}
              style={styles.slot}
              onLayout={(e) => columnX.set(column.key, { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width })}
            >
              {folded ? (
                <FoldedColumn
                  column={column}
                  current={cursorColumn === column.key}
                  onUnfold={() => toggleColumn(column.key)}
                  onDrop={dropInto}
                  accepts={accepts}
                  clipTo={boardRef as unknown as React.RefObject<Measurable | null>}
                />
              ) : (
                <Column
                  column={column}
                  onFold={() => toggleColumn(column.key)}
                  renderCard={renderCard}
                  cardMark={cardMark}
                  movingIdsFor={movingIdsFor}
                  accepts={accepts}
                  onDrop={dropInto}
                  onAdd={onAdd}
                  dragEnabled={dragEnabled}
                  revealTaskId={!revealGroupKey || revealGroupKey === column.key ? revealTaskId : null}
                  clipTo={boardRef as unknown as React.RefObject<Measurable | null>}
                />
              )}
            </View>
          );
        })}
      </ScrollView>
      {!hasCards && <Text style={styles.empty}>{emptyText}</Text>}
    </View>
    </NextCardProvider>
    </BoardScope.Provider>
  );
}

/**
 * A drop that lands a card under the pointer would otherwise end in a click on
 * it, since the button comes up over the card in its new place, and open the
 * task as if it had been pressed. On the web the click right after a drag ends
 * is caught on its way down and dropped, before any card hears it.
 */
function useClickAfterDragSwallowed() {
  const rootRef = useRef<View>(null);
  const active = useDragActive();
  const endedAt = useRef(0);
  const wasActive = useRef(false);
  useLayoutEffect(() => {
    if (wasActive.current && !active) endedAt.current = Date.now();
    wasActive.current = active;
  }, [active]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = rootRef.current as unknown as HTMLElement | null;
    if (!node?.addEventListener) return;
    const swallow = (e: MouseEvent) => {
      // A drag still on the books is ending with this very click.
      if (wasActive.current || Date.now() - endedAt.current < CLICK_AFTER_DRAG_MS) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    node.addEventListener('click', swallow, true);
    return () => node.removeEventListener('click', swallow, true);
  }, []);
  return rootRef;
}
/** Long enough for the click that ends a drop to arrive, short enough that no deliberate click is lost. */
const CLICK_AFTER_DRAG_MS = 300;

/**
 * The column names, side by side, over a narrow board's one column. A tap shows
 * that column; a card dragged onto a name lands at the end of its column, the
 * way a drop on a column does when they are side by side.
 */
function ColumnStrip({
  columns,
  shown,
  onPick,
  onDrop,
  accepts,
}: {
  columns: BoardColumn[];
  shown: string;
  onPick: (key: string) => void;
  onDrop: (payload: DragPayload, to: string, beforeId: string | null) => void;
  accepts: Props['accepts'];
}) {
  const styles = useStyles();
  const stripRef = useRef<ScrollView>(null);
  const tabX = useRef(new Map<string, { x: number; width: number }>()).current;
  const [stripWidth, setStripWidth] = useState(0);
  // The shown column's name is kept in sight as it changes, by tap or by key.
  useEffect(() => {
    const at = tabX.get(shown);
    if (!at || stripWidth === 0) return;
    stripRef.current?.scrollTo({ x: Math.max(0, at.x + at.width / 2 - stripWidth / 2), animated: true });
  }, [shown, stripWidth, tabX]);
  return (
    <ScrollView
      ref={stripRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.strip}
      contentContainerStyle={styles.stripContent}
      onLayout={(e) => setStripWidth(e.nativeEvent.layout.width)}
    >
      {columns.map((column) => (
        <View
          key={column.key}
          onLayout={(e) => tabX.set(column.key, { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width })}
        >
          <StripTab
            column={column}
            current={column.key === shown}
            onPick={() => onPick(column.key)}
            onDrop={onDrop}
            accepts={accepts}
            clipTo={stripRef as unknown as React.RefObject<Measurable | null>}
          />
        </View>
      ))}
    </ScrollView>
  );
}

function StripTab({
  column,
  current,
  onPick,
  onDrop,
  accepts,
  clipTo,
}: {
  column: BoardColumn;
  current: boolean;
  onPick: () => void;
  onDrop: (payload: DragPayload, to: string, beforeId: string | null) => void;
  accepts: Props['accepts'];
  /** The strip, so a name scrolled out of it takes no drops. */
  clipTo: React.RefObject<Measurable | null>;
}) {
  const styles = useStyles();
  const accent = useAccent();
  const scope = useContext(BoardScope);
  const { dragging, takes } = useColumnTakesDrag(column.key, accepts);
  const { ref, onLayout, isOver } = useDropTarget(
    `board/${scope.id}/tab:${column.key}`,
    (payload) => onDrop(payload, column.key, null),
    scope.active && !current,
    clipTo
  );
  return (
    <Pressable
      ref={ref}
      onLayout={onLayout}
      onPress={onPick}
      accessibilityRole="tab"
      accessibilityState={{ selected: current }}
      style={[
        styles.tab,
        current && styles.tabCurrent,
        dragging && !takes && styles.columnRefusing,
        isOver && takes && { borderColor: accent },
      ]}
    >
      {!!column.color && <View style={[styles.swatch, { backgroundColor: column.color }]} />}
      <Text style={[styles.tabLabel, current && styles.tabLabelCurrent]} numberOfLines={1}>
        {column.label}
      </Text>
      <Text style={styles.tabCount}>{column.tasks.length}</Text>
    </Pressable>
  );
}

interface ColumnProps {
  column: BoardColumn;
  onFold: () => void;
  renderCard: Props['renderCard'];
  cardMark: Props['cardMark'];
  movingIdsFor: Props['movingIdsFor'];
  accepts: Props['accepts'];
  onDrop: (payload: DragPayload, to: string, beforeId: string | null) => void;
  onAdd: Props['onAdd'];
  dragEnabled: boolean;
  revealTaskId?: string | null;
  clipTo: React.RefObject<Measurable | null>;
  /** The only column on screen, as wide as the board, with the strip above it for picking another. */
  fill?: boolean;
  bottomInset?: number;
  refreshControl?: React.ReactElement<RefreshControlProps>;
}

/** Whether a drag in flight could land in this column. True when nothing is being dragged. */
function useColumnTakesDrag(key: string, accepts: Props['accepts']): { dragging: boolean; takes: boolean } {
  const payload = useDragPayload();
  if (!payload?.groupKey) return { dragging: !!payload, takes: true };
  return { dragging: true, takes: accepts(payload.groupKey, key, payload.taskId) };
}

function Column({
  column,
  onFold,
  renderCard,
  cardMark,
  movingIdsFor,
  accepts,
  onDrop,
  onAdd,
  dragEnabled,
  revealTaskId,
  clipTo,
  fill = false,
  bottomInset = 0,
  refreshControl,
}: ColumnProps) {
  const styles = useStyles();
  const colors = useColors();
  const accent = useAccent();
  const listRef = useRef<FlatList<Task>>(null);
  const { dragging, takes } = useColumnTakesDrag(column.key, accepts);
  const completed = column.key === COMPLETED_KEY;

  // Behind the cards, so a drop below the last one, or into an empty column, lands at the end.
  const scope = useContext(BoardScope);
  const { ref, onLayout, isOver } = useDropTarget(
    `board/${scope.id}/column:${column.key}`,
    (payload) => onDrop(payload, column.key, null),
    dragEnabled && scope.active,
    clipTo
  );

  // Only cards not already in sight are scrolled to, so a click never moves the column.
  const viewable = useRef(new Set<string>());
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken<Task>[] }) => {
    viewable.current = new Set(viewableItems.map((v) => v.item.id));
  }).current;
  // A card past the rows the list has measured can't be scrolled to by index
  // yet. Jump by the average card height instead, and try again once the cards
  // around it have rendered. The request names the card, not its place, and
  // each attempt finds it again in the column as it is then: a sync between
  // attempts can move or remove it, and an index past the end throws.
  const tasksRef = useRef(column.tasks);
  tasksRef.current = column.tasks;
  const revealRequest = useRef<string | null>(null);
  const revealTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelReveal = useCallback(() => {
    if (revealTimer.current !== null) clearTimeout(revealTimer.current);
    revealTimer.current = null;
    revealRequest.current = null;
  }, []);
  const retryReveal = useCallback(() => {
    revealTimer.current = null;
    const taskId = revealRequest.current;
    if (!taskId) return;
    const index = tasksRef.current.findIndex((t) => t.id === taskId);
    if (index === -1) {
      revealRequest.current = null;
      return;
    }
    listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
    // A failed attempt synchronously schedules another pass after measurement.
    if (revealTimer.current === null) revealRequest.current = null;
  }, []);
  useEffect(() => cancelReveal, [cancelReveal]);
  useEffect(() => {
    // Whatever was on its way is dropped first, so a cursor that has moved on
    // never leaves this column scrolling after it.
    cancelReveal();
    if (!revealTaskId || viewable.current.has(revealTaskId)) return;
    revealRequest.current = revealTaskId;
    retryReveal();
  }, [revealTaskId, column.tasks, cancelReveal, retryReveal]);

  const renderItem = useCallback(
    ({ item }: { item: Task }) => (
      <BoardCard
        task={item}
        groupKey={column.key}
        mark={cardMark(item.id, completed ? null : column.key)}
        renderCard={renderCard}
        movingIdsFor={movingIdsFor}
        onDrop={onDrop}
        dragEnabled={dragEnabled}
        clipTo={clipTo}
      />
    ),
    // A cell re-renders when its mark changes, which cardMark answers fresh each render.
    [column.key, completed, cardMark, renderCard, movingIdsFor, onDrop, dragEnabled, clipTo]
  );

  return (
    <View
      style={[
        styles.column,
        fill && styles.columnFill,
        dragging && !takes && styles.columnRefusing,
        isOver && takes && { borderColor: accent },
      ]}
    >
      {/* Alone on screen, the strip above already names it and there is nothing beside it to fold away for. */}
      {!fill && (
        <Pressable onPress={onFold} style={styles.header} accessibilityRole="button" accessibilityLabel={`Fold ${column.label}`}>
          {!!column.color && <View style={[styles.swatch, { backgroundColor: column.color }]} />}
          <Text style={styles.label} numberOfLines={1}>
            {column.label}
          </Text>
          <Text style={styles.count}>{column.tasks.length}</Text>
          <IconChevronDown size={14} color={colors.textTertiary} />
        </Pressable>
      )}
      <View ref={ref} onLayout={onLayout} collapsable={false} style={[styles.body, fill && styles.bodyFill]}>
        <FlatList
          ref={listRef}
          data={column.tasks}
          keyExtractor={(t) => t.id}
          renderItem={renderItem}
          contentContainerStyle={[styles.cards, fill && styles.cardsFill, bottomInset > 0 && { paddingBottom: bottomInset }]}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={VIEWABILITY}
          onScrollToIndexFailed={({ averageItemLength, index }) => {
            listRef.current?.scrollToOffset({ offset: averageItemLength * index, animated: false });
            if (revealRequest.current && revealTimer.current === null) {
              revealTimer.current = setTimeout(retryReveal, 50);
            }
          }}
          extraData={revealTaskId}
          refreshControl={refreshControl}
          ListFooterComponent={
            column.prefill ? <AddCard onAdd={(text) => onAdd(column, text)} /> : null
          }
        />
      </View>
    </View>
  );
}

const VIEWABILITY = { itemVisiblePercentThreshold: 100 };

function FoldedColumn({
  column,
  current,
  onUnfold,
  onDrop,
  accepts,
  clipTo,
}: {
  column: BoardColumn;
  current: boolean;
  onUnfold: () => void;
  onDrop: (payload: DragPayload, to: string, beforeId: string | null) => void;
  accepts: Props['accepts'];
  clipTo: React.RefObject<Measurable | null>;
}) {
  const styles = useStyles();
  const accent = useAccent();
  const { dragging, takes } = useColumnTakesDrag(column.key, accepts);
  const scope = useContext(BoardScope);
  const { ref, onLayout, isOver } = useDropTarget(
    `board/${scope.id}/column:${column.key}`,
    (payload) => onDrop(payload, column.key, null),
    scope.active,
    clipTo
  );
  return (
    <Pressable
      ref={ref}
      onLayout={onLayout}
      onPress={onUnfold}
      accessibilityRole="button"
      accessibilityLabel={`Unfold ${column.label}`}
      style={[
        styles.folded,
        current && styles.foldedCurrent,
        dragging && !takes && styles.columnRefusing,
        isOver && takes && { borderColor: accent },
      ]}
    >
      <Text style={[styles.count, styles.foldedCount]}>{column.tasks.length}</Text>
      {!!column.color && <View style={[styles.swatch, { backgroundColor: column.color }]} />}
      <View style={styles.foldedLabelWrap}>
        <View style={styles.foldedLabel}>
          <Text style={[styles.label, styles.foldedLabelText]} numberOfLines={1}>
            {column.label}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

interface CardProps {
  task: Task;
  groupKey: string;
  mark: number;
  renderCard: Props['renderCard'];
  movingIdsFor: Props['movingIdsFor'];
  onDrop: (payload: DragPayload, to: string, beforeId: string | null) => void;
  dragEnabled: boolean;
  clipTo: React.RefObject<Measurable | null>;
}

/**
 * One card: the row, a drag source, and a drop target that puts what lands on
 * it before or after itself by which half of it the pointer is over.
 */
const BoardCard = memo(function BoardCard({
  task,
  groupKey,
  mark,
  renderCard,
  movingIdsFor,
  onDrop,
  dragEnabled,
  clipTo,
}: CardProps) {
  const styles = useStyles();
  const accent = useAccent();
  const completed = groupKey === COMPLETED_KEY;
  const { pointer } = useDrag();
  const rect = useRef<Rect | null>(null);
  const [half, setHalf] = useState<'before' | 'after' | null>(null);

  const payload = useMemo<DragPayload>(
    () => ({ taskId: task.id, taskIds: movingIdsFor(task.id, groupKey), title: task.title, groupKey }),
    // The selection a drag carries is read when the mark says this card is in one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [task.id, task.title, groupKey, movingIdsFor, mark]
  );
  // A mouse arms the drag by moving; a finger arms it by holding the card, through
  // the card's own long press.
  const { onLongPress: touchArm, ...handlers } = useDraggable(payload);
  const isSource = useDragSource(task.id);

  const after = (point: Point, r: Rect) => point.y > r.y + r.height / 2;
  const scope = useContext(BoardScope);
  const target = useDropTarget(
    `board/${scope.id}/card:${groupKey}:${task.id}`,
    (dropped, point, r) => {
      if (after(point, r)) {
        onDrop(dropped, groupKey, nextIdRef.current);
      } else onDrop(dropped, groupKey, task.id);
    },
    dragEnabled && !completed && scope.active,
    clipTo
  );
  // The card after this one, for a drop on this card's lower half. Read at drop time.
  const nextIdRef = useRef<string | null>(null);
  nextIdRef.current = useNextCardId(groupKey, task.id);

  // Which half the pointer is over, for the insertion line; followed only while over this card.
  useEffect(() => {
    if (!target.isOver) {
      setHalf(null);
      return;
    }
    target.ref.current?.measureInWindow((x, y, width, height) => {
      rect.current = { x, y, width, height };
    });
    const id = pointer.addListener((p) => {
      const r = rect.current;
      if (r) setHalf(after(p, r) ? 'after' : 'before');
    });
    return () => pointer.removeListener(id);
  }, [target.isOver, pointer, target.ref]);

  return (
    <View
      ref={target.ref}
      onLayout={target.onLayout}
      collapsable={false}
      style={[styles.card, (mark & ROW_HIGHLIGHTED) !== 0 && styles.cardCurrent, isSource && styles.cardSource]}
      {...(dragEnabled ? handlers : {})}
    >
      {renderCard(task, {
        groupKey: completed ? null : groupKey,
        mark,
        board: true,
        drag: dragEnabled && !FINE_POINTER ? touchArm : undefined,
      })}
      {half && <View pointerEvents="none" style={[styles.insertLine, half === 'before' ? styles.insertBefore : styles.insertAfter, { backgroundColor: accent }]} />}
    </View>
  );
});

/** Which board a target belongs to, and whether that board is the one on screen. */
const BoardScope = React.createContext<{ id: string; active: boolean }>({ id: '', active: true });

/**
 * The id of the card after `taskId` in its column, which a drop on its lower
 * half lands before. Cards learn it from the column through a context, since a
 * FlatList cell knows only its own item.
 */
const NextCardContext = React.createContext<Map<string, string | null>>(new Map());
function useNextCardId(groupKey: string, taskId: string): string | null {
  const map = React.useContext(NextCardContext);
  return map.get(`${groupKey}:${taskId}`) ?? null;
}
export function NextCardProvider({ columns, children }: { columns: BoardColumn[]; children: React.ReactNode }) {
  const map = useMemo(() => {
    const next = new Map<string, string | null>();
    for (const column of columns) {
      column.tasks.forEach((t, i) => next.set(`${column.key}:${t.id}`, column.tasks[i + 1]?.id ?? null));
    }
    return next;
  }, [columns]);
  return <NextCardContext.Provider value={map}>{children}</NextCardContext.Provider>;
}

/** The foot of a column: a button that becomes a field, for adding a task that starts in it. */
function AddCard({ onAdd }: { onAdd: (text: string) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  if (!editing) {
    return (
      <Pressable onPress={() => setEditing(true)} style={styles.add} accessibilityRole="button" accessibilityLabel="Add task">
        <IconPlus size={14} color={colors.textTertiary} />
        <Text style={styles.addText}>Add task</Text>
      </Pressable>
    );
  }
  const submit = () => {
    const title = text.trim();
    if (title) onAdd(title);
    setText('');
  };
  return (
    <TextInput
      autoFocus
      value={text}
      onChangeText={setText}
      onSubmitEditing={submit}
      blurOnSubmit={false}
      onBlur={() => {
        if (!text.trim()) setEditing(false);
      }}
      onKeyPress={(e) => {
        if (e.nativeEvent.key === 'Escape') {
          setText('');
          setEditing(false);
        }
      }}
      placeholder="New task"
      placeholderTextColor={colors.textFaint}
      style={styles.addField}
    />
  );
}

const useStyles = makeStyles((c) => ({
  board: {
    flex: 1,
  },
  scroller: {
    flex: 1,
  },
  columns: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: COLUMN_GAP,
    paddingHorizontal: 16,
    paddingBottom: 16,
    paddingTop: 4,
  },
  /**
   * As tall as the board, so a column inside it can be as tall as its cards
   * and no taller than the board. The column's own height then comes from its
   * cards: a card list set to fill a column of no fixed height measures zero on
   * the Mac, which drew every column empty there.
   */
  slot: {
    alignSelf: 'stretch',
    minHeight: 0,
  },
  column: {
    width: BOARD_COLUMN_WIDTH,
    flexGrow: 0,
    flexShrink: 1,
    minHeight: 0,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: c.surfaceMuted,
    overflow: 'hidden',
  },
  columnRefusing: {
    opacity: 0.45,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
  },
  swatch: {
    width: 8,
    height: 8,
    borderRadius: 2,
  },
  label: {
    flexShrink: 1,
    fontFamily: fonts.monoRegular,
    fontSize: 11.5,
    letterSpacing: 1,
    color: c.textTertiary,
    textTransform: 'uppercase',
  },
  count: {
    flex: 1,
    fontFamily: fonts.monoRegular,
    fontSize: 11.5,
    color: c.textFaint,
  },
  /** The one column on a narrow screen: the board's whole width and height. */
  // Longhands, since the column and body styles beneath set flexGrow 0 and a
  // longhand there outranks the shorthand here.
  columnFill: {
    width: '100%',
    flexGrow: 1,
    flexBasis: 0,
    borderRadius: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
  },
  bodyFill: {
    flexGrow: 1,
    flexBasis: 0,
  },
  cardsFill: {
    paddingHorizontal: 12,
    paddingTop: 4,
  },
  single: {
    flex: 1,
  },
  strip: {
    flexGrow: 0,
    flexShrink: 0,
  },
  stripContent: {
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 10,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: c.border,
  },
  tabCurrent: {
    backgroundColor: c.selectedRowBg,
    borderColor: c.selectedRowBg,
  },
  tabLabel: {
    fontFamily: fonts.sansMedium,
    fontSize: 14,
    color: c.textSecondary,
    maxWidth: 180,
  },
  tabLabelCurrent: {
    color: c.textPrimary,
  },
  tabCount: {
    fontFamily: fonts.monoRegular,
    fontSize: 12,
    color: c.textTertiary,
  },
  /** Its cards' height, giving way to scroll once the column meets the board's foot. */
  body: {
    flexGrow: 0,
    flexShrink: 1,
    minHeight: 0,
  },
  cards: {
    gap: 6,
    paddingHorizontal: 8,
    paddingBottom: 8,
  },
  card: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 10,
    overflow: 'hidden',
  },
  cardCurrent: {
    borderColor: c.dividerStrong,
  },
  cardSource: {
    opacity: 0.5,
  },
  insertLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 2,
  },
  insertBefore: {
    top: 0,
  },
  insertAfter: {
    bottom: 0,
  },
  folded: {
    width: FOLDED_WIDTH,
    flex: 1,
    alignItems: 'center',
    gap: 8,
    paddingTop: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: c.surfaceMuted,
  },
  foldedCurrent: {
    backgroundColor: c.selectedRowBg,
  },
  /**
   * The strip's name, written down the side from just under the count. The
   * label is laid out across, centred on this box, and turned a quarter: its
   * start then sits at the box's top, where the column's name would be.
   */
  foldedLabelWrap: {
    width: FOLDED_WIDTH,
    height: FOLDED_LABEL_RUN,
  },
  foldedLabel: {
    position: 'absolute',
    width: FOLDED_LABEL_RUN,
    height: FOLDED_LABEL_LINE,
    left: (FOLDED_WIDTH - FOLDED_LABEL_RUN) / 2,
    top: (FOLDED_LABEL_RUN - FOLDED_LABEL_LINE) / 2,
    justifyContent: 'center',
    transform: [{ rotate: '90deg' }],
  },
  foldedLabelText: {
    flexShrink: 0,
    lineHeight: FOLDED_LABEL_LINE,
  },
  /** In a column's header the count pushes the chevron over; in a strip it stays its own size. */
  foldedCount: {
    flex: 0,
  },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 8,
  },
  addText: {
    fontFamily: fonts.sansRegular,
    fontSize: 13,
    color: c.textTertiary,
  },
  addField: {
    fontFamily: fonts.sansRegular,
    fontSize: 14,
    color: c.textPrimary,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  empty: {
    position: 'absolute',
    top: 40,
    left: 0,
    right: 0,
    textAlign: 'center',
    fontFamily: fonts.sansRegular,
    fontSize: 14,
    color: c.textTertiary,
  },
}));
