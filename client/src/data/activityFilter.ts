import { ActivityFilter, ActivityKind, activityFilterOf } from '@yarukoto/domain/activity';

// Lives in the domain package so the server counts a day the way the list shows it.
export { activityFilterOf };
export type { ActivityCounts, ActivityDay, ActivityFilter, ActivityKind } from '@yarukoto/domain/activity';

export const ACTIVITY_FILTERS: { id: ActivityFilter; label: string }[] = [
  { id: 'create', label: 'Created' },
  { id: 'edit', label: 'Edited' },
  { id: 'complete', label: 'Completed' },
  { id: 'delete', label: 'Deleted' },
];

/** An empty selection means no filter, so the list is never blank by accident. */
export function matchesActivityFilter(kind: ActivityKind, selected: ReadonlySet<ActivityFilter>): boolean {
  return selected.size === 0 || selected.has(activityFilterOf(kind));
}

/** Toggles one filter; selecting the last unselected one is the same as "All". */
export function toggleActivityFilter(
  selected: ReadonlySet<ActivityFilter>,
  filter: ActivityFilter
): Set<ActivityFilter> {
  const next = new Set(selected);
  if (next.has(filter)) next.delete(filter);
  else next.add(filter);
  return next.size === ACTIVITY_FILTERS.length ? new Set() : next;
}
