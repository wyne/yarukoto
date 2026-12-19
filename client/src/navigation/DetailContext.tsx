import React, { createContext, useCallback, useContext, useId, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

interface DetailActions {
  openTask: (taskId: string) => void;
  closeTask: () => void;
}

interface DetailValue extends DetailActions {
  /** Task currently shown in the detail pane / sheet, or null when nothing is open. */
  openTaskId: string | null;
}

const DetailContext = createContext<DetailValue | null>(null);
/**
 * The two actions on their own. They never change, so a screen that only opens
 * tasks — the calendar, the activity log — isn't redrawn each time a different
 * one is opened, which with the pane up is every ↑ and ↓ in a list.
 */
const DetailActionsContext = createContext<DetailActions | null>(null);
/**
 * Where the screen in front wants an open task: beside it as a column, over it,
 * or nowhere at all. Separate from the rest so that setting it, once per focus,
 * redraws only the layout that reads it.
 */
export type DetailPlacement = 'beside' | 'over' | 'none';
const PlacementContext = createContext<{
  placement: DetailPlacement;
  /** Sets the placement on behalf of `owner`, the screen now in front. */
  claim: (owner: string, placement: DetailPlacement) => void;
  /** Back to beside, unless another screen has claimed it since. */
  release: (owner: string) => void;
} | null>(null);

const BESIDE = { owner: null, placement: 'beside' } as const;

/**
 * Which task is open is layout-independent: wide layouts render it as a third
 * column, narrow ones as a pull-up sheet. Both read the same state, so resizing
 * across the breakpoint keeps the task open.
 */
export function DetailProvider({ children }: { children: React.ReactNode }) {
  const [openTaskId, setOpenTaskId] = useState<string | null>(null);
  /**
   * Who set the placement, as well as what it is. A screen arriving for the first
   * time claims it as it mounts, which is before the navigator blurs the screen
   * it replaces — so the departing screen's release must not undo the newcomer's
   * claim, only its own.
   */
  const [claimed, setClaimed] = useState<{ owner: string | null; placement: DetailPlacement }>(BESIDE);
  const claim = useCallback((owner: string, placement: DetailPlacement) => setClaimed({ owner, placement }), []);
  const release = useCallback(
    (owner: string) => setClaimed((now) => (now.owner === owner ? BESIDE : now)),
    []
  );
  const placement = claimed.placement;
  const placementValue = useMemo(() => ({ placement, claim, release }), [placement, claim, release]);

  const openTask = useCallback((taskId: string) => setOpenTaskId(taskId), []);
  const closeTask = useCallback(() => setOpenTaskId(null), []);

  const actions = useMemo<DetailActions>(() => ({ openTask, closeTask }), [openTask, closeTask]);
  const value = useMemo<DetailValue>(() => ({ openTaskId, ...actions }), [openTaskId, actions]);

  return (
    <PlacementContext.Provider value={placementValue}>
      <DetailActionsContext.Provider value={actions}>
        <DetailContext.Provider value={value}>{children}</DetailContext.Provider>
      </DetailActionsContext.Provider>
    </PlacementContext.Provider>
  );
}

export function useDetail(): DetailValue {
  const ctx = useContext(DetailContext);
  if (!ctx) throw new Error('useDetail must be used within a DetailProvider');
  return ctx;
}

/** Opening and closing a task, for whatever doesn't show which one is open. */
export function useDetailActions(): DetailActions {
  const ctx = useContext(DetailActionsContext);
  if (!ctx) throw new Error('useDetailActions must be used within a DetailProvider');
  return ctx;
}

/** Where an open task goes, for the screen in front. */
export function useDetailPlacement(): DetailPlacement {
  const ctx = useContext(PlacementContext);
  if (!ctx) throw new Error('useDetailPlacement must be used within a DetailProvider');
  return ctx.placement;
}

function usePlacementWhileFocused(placement: DetailPlacement): void {
  const ctx = useContext(PlacementContext);
  if (!ctx) throw new Error('A detail placement must be set within a DetailProvider');
  const { claim, release } = ctx;
  const owner = useId();
  useFocusEffect(
    useCallback(() => {
      claim(owner, placement);
      return () => release(owner);
    }, [claim, release, owner, placement])
  );
}

/**
 * Asks for an open task to come over this screen rather than beside it, while
 * the screen is in front. For a screen whose content is laid out to the width
 * it has, where a column arriving and leaving reflows everything on it.
 */
export function useOverlayDetailWhileFocused(): void {
  usePlacementWhileFocused('over');
}

/**
 * Keeps the task pane, and a selection's actions, away while this screen is in
 * front, for a screen with no tasks on it. The task stays open, and comes back
 * with the list it was opened from.
 */
export function useHideDetailWhileFocused(): void {
  usePlacementWhileFocused('none');
}
