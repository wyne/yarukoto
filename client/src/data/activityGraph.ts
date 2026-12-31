import { ACTIVITY_FILTERS, ActivityDay, ActivityFilter } from './activityFilter';

/** Days the graph covers. Trash is purged after 30 by default, taking its history along, so further back would undercount. */
export const ACTIVITY_GRAPH_DAYS = 30;

/**
 * Bottom of a bar to the top. Finished work sits on the baseline, where heights
 * compare most easily. Created and Deleted are kept apart: green against red is
 * the pair that colour-blind readers can't tell apart.
 */
const STACK_ORDER: ActivityFilter[] = ['complete', 'create', 'edit', 'delete'];

/** The series drawn for a filter selection, in stacking order. None selected means all. */
export function graphSeries(selected: ReadonlySet<ActivityFilter>): ActivityFilter[] {
  return selected.size === 0 ? STACK_ORDER : STACK_ORDER.filter((filter) => selected.has(filter));
}

export function dayTotal(day: ActivityDay, series: ActivityFilter[]): number {
  return series.reduce((sum, filter) => sum + day[filter], 0);
}

/** The top of the axis: the smallest round, even number that holds `max`, so its half is whole too. */
export function axisTop(max: number): number {
  if (max <= 2) return 2;
  for (let unit = 1; ; unit *= 10) {
    for (const step of [2, 4, 6, 10]) {
      if (step * unit >= max) return step * unit;
    }
  }
}

/** "4 completed, 1 created", in the order the filters are listed. Zeroes are left out. */
export function describeCounts(day: ActivityDay, series: ActivityFilter[]): string {
  return ACTIVITY_FILTERS.filter(({ id }) => series.includes(id) && day[id] > 0)
    .map(({ id, label }) => `${day[id].toLocaleString()} ${label.toLowerCase()}`)
    .join(', ');
}

/** Every day added up, for the figure shown while no day is picked out. */
export function sumDays(days: ActivityDay[]): ActivityDay {
  const total: ActivityDay = { date: '', create: 0, edit: 0, complete: 0, delete: 0 };
  for (const day of days) for (const { id } of ACTIVITY_FILTERS) total[id] += day[id];
  return total;
}
