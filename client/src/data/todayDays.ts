import { useSyncExternalStore } from 'react';
import { TodayDays, loadTodayDays, saveTodayDays } from './storage';

export const TODAY_DAYS_LABEL: Record<TodayDays, string> = {
  1: 'Today',
  2: 'Next 2 days',
  3: 'Next 3 days',
  7: 'Week',
};

// Storage updates its in-memory snapshot synchronously. Notify both the
// Agenda header and the tab menu, even when Agenda is in the background.
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useTodayDays() {
  return useSyncExternalStore(subscribe, loadTodayDays, loadTodayDays);
}

export function setTodayDays(days: TodayDays) {
  if (days === loadTodayDays()) return;
  saveTodayDays(days);
  listeners.forEach((listener) => listener());
}
