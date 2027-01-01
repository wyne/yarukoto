import type { TaskCriteria } from './taskFilter';

export type Priority = 'none' | 'low' | 'medium' | 'high';

/**
 * Optional backend capabilities, advertised by `GET /api/v1/health` and
 * negotiated at runtime — never inferred from an app or server version. Ids are
 * permanent: they outlive every deployed client, so they are not renamed or
 * recycled. When a connected server omits one, the client hides the UI behind it and
 * strips its fields before pushing. An *unreachable* server is a third state:
 * the client hides the UI but keeps sending the field, since a wrongly stripped field
 * is unrecoverable and a wrongly hidden row is not. See AGENTS.md.
 */
export const SERVER_FEATURES = ['taskReminders', 'savedFilters', 'household', 'taskRepeat', 'deleteAccount', 'eraseHousehold', 'taskHistory', 'boardLayout', 'habits', 'habitReminders', 'notePhotos', 'activityGraph', 'assistants'] as const;
export type ServerFeature = (typeof SERVER_FEATURES)[number];

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export interface TaskReminder {
  id: string;
  /** 0 = due date, 1 = one day before, etc. */
  offsetDays: number;
  /** 24h 'HH:mm' in the device's local time. */
  time: string;
}

/**
 * How a task comes back after it is completed.
 *
 * `rule` is an RFC 5545 RRULE body — `FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,WE` — the
 * common notation for repeats, so an imported rule survives as written. See
 * `recurrence.ts` for the subset that is understood.
 */
export interface TaskRepeat {
  rule: string;
  /**
   * `due`: the next date follows the rule from the current due date, the way a
   * calendar repeats. `completion`: it is counted from the day the task is
   * actually done, for chores whose clock restarts when you do them.
   */
  from: 'due' | 'completion';
}

/** Fields every synced record carries, so last-write-wins has something to compare. */
export interface Synced {
  /** ISO timestamp of the last change. Stamped centrally by the reducer. */
  updatedAt: string;
  /** Set = in the trash. Rows are kept so they can be restored. */
  deletedAt?: string;
}

export interface Task extends Synced {
  id: string;
  title: string;
  notes: string;
  priority: Priority;
  /** ISO date, e.g. '2026-08-07'. Undefined = no due date. */
  dueDate?: string;
  /** 24h 'HH:mm'. Undefined = all-day. */
  dueTime?: string;
  /** Relative reminders anchored to dueDate. Missing means none. */
  reminders?: TaskReminder[];
  /**
   * Repeats on completion; needs a dueDate, like reminders. Absent means "not
   * sent" and leaves the stored value alone — a build from before repeats must
   * not stop someone else's — while `null` clears it. Gated behind `taskRepeat`.
   */
  repeat?: TaskRepeat | null;
  /** null = Inbox (unfiled), which only the task's owner sees. */
  listId: string | null;
  /**
   * Who in the household the task is for, on a shared list. Absent means
   * "not sent" and leaves the stored value alone; `null` clears it. Gated
   * behind the `household` feature.
   */
  assigneeId?: string | null;
  tags: string[];
  subtasks: Subtask[];
  completed: boolean;
  completedAt?: string;
  createdAt: string;
  order: number;
}

export interface ListDef extends Synced {
  id: string;
  name: string;
  color: string;
  /** null = at the root of the nav, alongside the folders rather than inside one. */
  folderId: string | null;
  /**
   * Position among this list's siblings — the other lists in its folder, or, for
   * a root list, the folders and other root lists it sits between.
   *
   * That second case is why a root list's `order` and a folder's are values in
   * one shared space: the nav interleaves them, so they have to be comparable.
   *
   * Scoping to the parent is what lets a move between folders write exactly one
   * record — `folderId` and `order` change together and no sibling shifts.
   * Fractional like `Task.order`, for the same reason.
   */
  order: number;
  /**
   * Visible to everyone in the household, not just its owner. Absent means "not
   * sent" — an app build from before households — and the server keeps what it
   * has rather than unsharing the list. Gated behind the `household` feature.
   */
  shared?: boolean;
  /** Set by the server, never by a client: who owns the list. */
  ownerId?: string;
}

export interface FolderDef extends Synced {
  id: string;
  name: string;
  /** Position among the root's rows, which it shares with the root's lists. */
  order: number;
}

export type GroupBy = 'none' | 'list' | 'date' | 'tag' | 'priority';
export type SortBy = 'manual' | 'date' | 'title' | 'tag' | 'priority';

export const GROUP_BY_VALUES: GroupBy[] = ['none', 'list', 'date', 'tag', 'priority'];
export const SORT_BY_VALUES: SortBy[] = ['manual', 'date', 'title', 'tag', 'priority'];

/** How a view lays out its groups: stacked as sections, or side by side as columns. */
export type ViewLayout = 'list' | 'board';
export const VIEW_LAYOUT_VALUES: ViewLayout[] = ['list', 'board'];

/**
 * Grouping + sort saved for one view, so each list remembers its own arrangement.
 * `id` is the view key — 'today', 'inbox:list:l_home', 'inbox:tag:dev' — which
 * makes a view's preferences an ordinary synced record like any other.
 */
export interface ViewPref extends Synced {
  id: string;
  groupBy: GroupBy;
  sortBy: SortBy;
  /**
   * Arrangements the user has dragged out by hand, keyed `sortBy → group → task id`
   * and holding each task's position within that group.
   *
   * Scoping them this narrowly is what keeps a drag under a sort from disturbing
   * anything else: the task's own `order` — which *is* the Custom arrangement — is
   * never touched, and a drop never rewrites the field being sorted on, so a
   * reorder can't quietly change a priority or a due date. A group with no entry
   * here is sorted by the comparator, exactly as before.
   */
  arrangements?: Record<string, Record<string, Record<string, number>>>;
  /**
   * Whether the view's groups are drawn as sections or as board columns. Absent
   * means "not sent" — a build from before boards — and the server keeps what it
   * has, so an older device changing a view's sort can't turn its board back
   * into a list. Gated behind `boardLayout`.
   */
  layout?: ViewLayout;
}

/**
 * A Browse question kept under a name, so it can be asked again in one tap and
 * read by callers outside the app — `GET /api/v1/filters/:id/tasks`, which is
 * what a Home Assistant to-do entity polls.
 *
 * The criteria are stored as asked, not as results: "due today" means today
 * whenever it is evaluated, on whichever side evaluates it. Gated behind the
 * `savedFilters` feature id, since an older server has nowhere to keep one.
 */
export interface SavedFilter extends Synced {
  /** `sf-` prefixed, so it cannot collide with another record in the outbox. */
  id: string;
  name: string;
  criteria: TaskCriteria;
  /** Position among the saved filters. Fractional like `Task.order`. */
  order: number;
}

/**
 * When a habit asks to be done.
 *
 * `weekdays` lists days as `Date.getDay()` numbers, 0 for Sunday. `interval`
 * counts from the last time it was done, not from a fixed calendar, so a late
 * watering moves the next one rather than leaving it due twice. `perPeriod`
 * lets any day count toward a target for the calendar week (Monday first) or month.
 */
export type HabitSchedule =
  | { kind: 'daily' }
  | { kind: 'weekdays'; days: number[] }
  | { kind: 'interval'; every: number; unit: 'day' | 'week' }
  | { kind: 'perPeriod'; times: number; period: 'week' | 'month' };

/**
 * Something done again and again, kept as a record of days rather than as a
 * task that comes back: a missed day stays in the history instead of turning
 * overdue. Private to the person who made it. Gated behind `habits`.
 */
export interface Habit extends Synced {
  /** `h-` prefixed. */
  id: string;
  name: string;
  color: string;
  schedule: HabitSchedule;
  /** Check-ins that make a day count as done — 1 for most, 8 for "8 glasses". */
  perDay: number;
  /** ISO date. Days before it are not part of the habit's history. */
  startDate: string;
  /** Position among the habits. Fractional like `Task.order`. */
  order: number;
  /** Set = put away: kept with its history, but no longer asked for. */
  archivedAt?: string;
  /**
   * Times of day, 24h 'HH:mm' in the device's local time, at which a day the
   * habit asks for sends a reminder — unless it is already done by then.
   * Gated behind `habitReminders`.
   */
  reminderTimes?: string[];
  /**
   * Also remind a little before the time of day the habit is usually done,
   * learned from when its check-ins were made. Gated behind `habitReminders`.
   */
  smartReminder?: boolean;
}

/**
 * One habit's count for one day. The id is built from the two —
 * `hc:<habitId>:<date>` — so two devices checking the same day write the same
 * record and last-write-wins settles it, instead of each adding a row. Undoing a
 * check-in writes a count of 0 rather than deleting, for the same reason.
 */
export interface HabitCheckIn extends Synced {
  id: string;
  habitId: string;
  /** ISO date, in the wall-clock day of whoever checked in. */
  date: string;
  count: number;
}

export type HouseholdRole = 'admin' | 'member';

/** A person in the household. Removed people keep their rows, with `deletedAt`. */
export interface HouseholdMember {
  id: string;
  name: string;
  role: HouseholdRole;
  createdAt: string;
  deletedAt?: string;
}

/**
 * A signed-in device. `userId` null is a household integration (Home Assistant).
 * An `assistant` is an AI client holding a token that only opens `/mcp`.
 */
export interface HouseholdDevice {
  id: string;
  userId: string | null;
  name: string;
  kind: 'app' | 'integration' | 'assistant';
  createdAt: string;
  lastSeenAt?: string;
  revokedAt?: string;
}
