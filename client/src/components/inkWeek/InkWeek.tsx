import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { indexCheckIns } from '@yarukoto/domain/habits';
import { toISODate } from '../../data/dateUtils';
import { loadInkWeekSeen, saveInkWeekSeen } from '../../data/storage';
import { useTasks } from '../../data/TaskContext';
import { navigationRef } from '../../navigation/DateTimePickerContext';
import { tabNavigation } from '../../navigation/destinations';
import { useCommand } from '../../navigation/MenuCommands';
import { inkWeek, inkWeekDue } from './inkWeek';
import InkWeekScroll from './InkWeekScroll';

/** How often an open app looks at the clock for Sunday evening. */
const CHECK_MS = 5 * 60_000;

/**
 * The week's scroll: it opens by itself once on Sunday evening, when the week
 * had something done in it, and from the command menu at any time. It only
 * reads what is already here — finished tasks and habit check-ins — so there is
 * nothing to sync and nothing to negotiate with a server.
 */
export default function InkWeek() {
  const { state, supportsFeature } = useTasks();
  const [open, setOpen] = useState<null | 'evening' | 'asked'>(null);
  const [now, setNow] = useState(() => new Date());
  const today = toISODate(now);
  const habitsKept = state.mode !== 'server' || supportsFeature('habits');
  const habits = useMemo(
    () => (habitsKept ? state.habits.filter((h) => !h.deletedAt) : []),
    [habitsKept, state.habits]
  );
  const index = useMemo(() => indexCheckIns(state.habitCheckIns), [state.habitCheckIns]);
  const week = useMemo(() => inkWeek(state.tasks, habits, index, today), [state.tasks, habits, index, today]);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const sub = AppState.addEventListener('change', (s) => s === 'active' && tick());
    const timer = setInterval(tick, CHECK_MS);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (open || state.mode === 'none') return;
    if (!inkWeekDue(now, week, loadInkWeekSeen())) return;
    saveInkWeekSeen(week.start);
    setOpen('evening');
  }, [now, week, open, state.mode]);

  const ask = useCallback(() => {
    setNow(new Date());
    setOpen('asked');
  }, []);
  useCommand('weekRecap', ask, state.mode !== 'none');

  const close = useCallback(() => setOpen(null), []);
  const go = useCallback((route: string) => {
    setOpen(null);
    if (!navigationRef.isReady()) return;
    const [name, params] = tabNavigation(route);
    (navigationRef.navigate as (name: string, params?: object) => void)('Main', { screen: name, params });
  }, []);

  if (!open) return null;
  return (
    <InkWeekScroll
      week={week}
      evening={open === 'evening'}
      showCranes={habits.length > 0}
      onClose={close}
      onLookBack={() => go('ActivityTab')}
      onPlan={() => go('CalendarTab')}
    />
  );
}
