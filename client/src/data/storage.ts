import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
import { ACCENT_OPTIONS, AccentColor, DEFAULT_ACCENT, SchemePref } from '../theme/colors';
import { BADGE_COUNT_OPTIONS, BadgeCount } from './badgeCount';
import { SnoozedReminder } from './notificationActions';
import { Household, parseHousehold } from './household';
import {
  FolderDef,
  Habit,
  HabitCheckIn,
  ListDef,
  SERVER_FEATURES,
  SavedFilter,
  ServerFeature,
  Task,
  ViewPref,
} from './types';
import { DESKTOP_UI } from './platform';
import { EMPTY_CRITERIA, TaskCriteria, isEmptyCriteria, normalizeCriteria } from './taskFilter';

/**
 * Persistence for the server connection — which mode the app is in, the server
 * URL and access token — the latest server-backed snapshot, and the device-local
 * UI preferences: accent colour, the Plan screen's layout, and which sections a
 * view has collapsed.
 *
 * These preferences stay on the device rather than syncing. Unlike grouping and
 * sort, which describe how you want a list arranged everywhere, they describe how
 * one screen is set up on one machine — a phone and a desktop have no reason to
 * agree about a collapsed sidebar section or which pane layout is on screen.
 *
 * AsyncStorage is async on every platform (on web it's localStorage underneath),
 * but the callers here are reducer initialisers and render paths that can't await.
 * So the whole keyspace — a handful of small strings — is read once into memory by
 * `initStorage()` at startup, and every read after that is synchronous against
 * that cache. Writes update the cache immediately and persist in the background.
 *
 * The alternative, making every caller async, would mean a loading state
 * threaded through `initState()` and the provider for the sake of a few hundred
 * bytes read once per launch.
 *
 * Credentials — the access token and each saved server's token — live in the
 * Keychain / Android Keystore through SecureStore instead, behind the same
 * cache. On web there is no secure store, so they stay in localStorage there,
 * and a write the keychain refuses stays in AsyncStorage (see `writeSecure`).
 */

const PHOTO_SCOPE = 'yarukoto.photoScope';
const URL_KEY = 'yarukoto.serverUrl';
const MODE_KEY = 'yarukoto.mode';
const TOKEN_KEY = 'yarukoto.token';
const ACCENT_KEY = 'yarukoto.accent';
const PLAN_KEY = 'yarukoto.planPrefs';
const COLLAPSED_KEY = 'yarukoto.collapsedSections';
const SAVED_SERVERS_KEY = 'yarukoto.savedServers';
const FOLDERS_KEY = 'yarukoto.collapsedFolders';
const SERVER_SNAPSHOT_KEY = 'yarukoto.serverSnapshot';
const DIRTY_IDS_KEY = 'yarukoto.dirtyIds';
const BROWSE_KEY = 'yarukoto.browseCriteria';
const LIST_PAPER_LAYOUT_KEY = 'yarukoto.listPaperLayout';
const SCHEME_KEY = 'yarukoto.scheme';
const FIRST_TAB_VIEW_KEY = 'yarukoto.firstTabViews';
const SNOOZES_KEY = 'yarukoto.snoozedReminders';
const SIDEBAR_RAIL_KEY = 'yarukoto.sidebarRail';
const SIDEBAR_WIDTH_KEY = 'yarukoto.sidebarWidth';
const TODAY_DAYS_KEY = 'yarukoto.todayDays';
const TEXT_SCALE_KEY = 'yarukoto.textScale';
const BADGE_COUNT_KEY = 'yarukoto.badgeCount';

const ALL_KEYS = [
  PHOTO_SCOPE,
  URL_KEY,
  MODE_KEY,
  TOKEN_KEY,
  ACCENT_KEY,
  PLAN_KEY,
  COLLAPSED_KEY,
  SAVED_SERVERS_KEY,
  FOLDERS_KEY,
  SERVER_SNAPSHOT_KEY,
  DIRTY_IDS_KEY,
  BROWSE_KEY,
  SCHEME_KEY,
  LIST_PAPER_LAYOUT_KEY,
  FIRST_TAB_VIEW_KEY,
  SNOOZES_KEY,
  SIDEBAR_RAIL_KEY,
  SIDEBAR_WIDTH_KEY,
  TODAY_DAYS_KEY,
  TEXT_SCALE_KEY,
  BADGE_COUNT_KEY,
];

/** Kept in SecureStore rather than AsyncStorage, on platforms that have one. */
const SECURE_KEYS = new Set([TOKEN_KEY, SAVED_SERVERS_KEY]);
const hasSecureStore = Platform.OS === 'ios' || Platform.OS === 'android';
/**
 * Readable after the first unlock since boot, so a reminder action handled in
 * the background while the phone is locked can still sign its request. Never
 * restored to another device: a new phone signs in again.
 */
const SECURE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

function isSecure(key: string): boolean {
  return hasSecureStore && SECURE_KEYS.has(key);
}

/**
 * Reads a credential, moving it out of AsyncStorage on the first launch after
 * an update. The AsyncStorage copy is deleted only once SecureStore holds it,
 * and if SecureStore can't be read the old copy is used, so a keychain hiccup
 * never signs anyone out.
 */
async function readSecure(key: string, legacy: string | null): Promise<string | null> {
  try {
    const stored = await SecureStore.getItemAsync(key, SECURE_OPTIONS);
    if (stored !== null) {
      if (legacy !== null) await AsyncStorage.removeItem(key).catch(() => {});
      return stored;
    }
    if (legacy !== null) {
      await SecureStore.setItemAsync(key, legacy, SECURE_OPTIONS);
      await AsyncStorage.removeItem(key).catch(() => {});
    }
  } catch {
    // Fall through to whatever AsyncStorage still has.
  }
  return legacy;
}

/**
 * The access token, read without `initStorage()`. For the Android headless
 * task that answers a notification action, which runs without the app's cache.
 */
export async function readStoredToken(): Promise<string | null> {
  const legacy = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
  return isSecure(TOKEN_KEY) ? readSecure(TOKEN_KEY, legacy) : legacy;
}

const SERVER_SNAPSHOT_SCHEMA = 1;
const FIRST_TAB_VIEW_SCHEMA = 1;

let cache: Record<string, string | null> = {};
let primed = false;

/**
 * Loads the persisted keys into memory. Must resolve before anything renders —
 * a read before this lands looks exactly like a first run, which would drop a
 * returning user back on the connect screen.
 */
export async function initStorage(): Promise<void> {
  try {
    const entries = await AsyncStorage.multiGet(ALL_KEYS);
    cache = Object.fromEntries(entries);
    for (const key of SECURE_KEYS) {
      if (isSecure(key)) cache[key] = await readSecure(key, cache[key] ?? null);
    }
  } catch {
    // Blocked or unavailable storage (private-mode Safari, for one) shouldn't
    // stop the app from starting — it just won't remember anything.
    cache = {};
  }
  primed = true;
  const scope = read(PHOTO_SCOPE);
  if (scope && loadMode() === 'sample') resetPhotoScope();
  if (scope && loadMode() === 'server') {
    const snapshot = loadServerSnapshot();
    if (snapshot) {
      const { prunePhotoCache } = require('./notePhotos') as typeof import('./notePhotos');
      void prunePhotoCache(scope, snapshot.tasks).catch(() => {});
    }
  }
}

function read(key: string): string | null {
  if (__DEV__ && !primed) {
    console.warn(`storage: read of "${key}" before initStorage() resolved; treated as unset.`);
  }
  return cache[key] ?? null;
}

/**
 * Writes a credential to SecureStore, or keeps it in AsyncStorage when the
 * keychain refuses it. A Mac build signed without a provisioning profile has no
 * keychain access at all, and a dropped write there signs the person out on
 * every relaunch. `readSecure` prefers the keychain copy and moves this one
 * across once the keychain takes it.
 */
function writeSecure(key: string, value: string): void {
  SecureStore.setItemAsync(key, value, SECURE_OPTIONS)
    .then(() => AsyncStorage.removeItem(key))
    .catch(() => {
      if (cache[key] === value) return AsyncStorage.setItem(key, value);
    })
    .catch(() => {});
}

function write(key: string, value: string): void {
  cache[key] = value;
  // Fire-and-forget: the cache is already authoritative for this session, so a
  // failed write costs a re-connect next launch rather than breaking anything now.
  if (isSecure(key)) writeSecure(key, value);
  else AsyncStorage.setItem(key, value).catch(() => {});
}

function remove(key: string): void {
  cache[key] = null;
  if (isSecure(key)) SecureStore.deleteItemAsync(key, SECURE_OPTIONS).catch(() => {});
  // Also clears a copy left from before credentials moved to SecureStore.
  AsyncStorage.removeItem(key).catch(() => {});
}

// Random per connection, including when two accounts use the same server.
// Credentials never become file names or IndexedDB keys.
export function photoScope(): string {
  const scope = read(PHOTO_SCOPE);
  if (scope) return scope;
  const next = (require('./ids') as typeof import('./ids')).uuid();
  write(PHOTO_SCOPE, next);
  return next;
}

export function resetPhotoScope() {
  const scope = read(PHOTO_SCOPE);
  remove(PHOTO_SCOPE);
  if (scope) void (require('./photoCache') as typeof import('./photoCache')).removePhotos(scope + '_').catch(() => {});
}

export function loadServerUrl(): string {
  return read(URL_KEY) ?? '';
}

export function saveServerUrl(url: string): void {
  write(URL_KEY, url);
}

export function clearServerUrl(): void {
  remove(URL_KEY);
}

/**
 * Which mode the app is in. Only the *choice* is persisted — sample data itself
 * is rebuilt on every launch rather than stored, which keeps its due dates
 * relative to today instead of drifting into a wall of overdue tasks.
 */
export type AppMode = 'none' | 'sample' | 'server';

export function loadMode(): AppMode {
  const stored = read(MODE_KEY);
  if (stored === 'sample' || stored === 'server') return stored;
  // A URL saved before modes existed means a previous session connected.
  return loadServerUrl() ? 'server' : 'none';
}

export function saveMode(mode: AppMode): void {
  if (mode === 'none') remove(MODE_KEY);
  else write(MODE_KEY, mode);
}

export function loadToken(): string {
  return read(TOKEN_KEY) ?? '';
}

export function saveToken(token: string): void {
  write(TOKEN_KEY, token);
}

export function clearToken(): void {
  remove(TOKEN_KEY);
}

/** Parses a stored JSON value, treating anything unreadable as unset. */
function readJson<T>(key: string): T | null {
  const raw = read(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  write(key, JSON.stringify(value));
}

/**
 * The accent colour. A value that's no longer in the palette — an older build's
 * choice, or a hand-edited store — falls back to the default rather than tinting
 * the app with something the picker can't show as selected.
 */
export function loadAccent(): AccentColor {
  const stored = read(ACCENT_KEY);
  return ACCENT_OPTIONS.includes(stored as AccentColor) ? (stored as AccentColor) : DEFAULT_ACCENT;
}

export function saveAccent(accent: AccentColor): void {
  write(ACCENT_KEY, accent);
}

export type ListPaperLayout = 'header' | 'cover';

export function loadListPaperLayout(): ListPaperLayout {
  return read(LIST_PAPER_LAYOUT_KEY) === 'cover' ? 'cover' : 'header';
}

export function saveListPaperLayout(layout: ListPaperLayout): void {
  write(LIST_PAPER_LAYOUT_KEY, layout);
}

const SCHEME_PREFS: SchemePref[] = ['system', 'light', 'dark'];

/**
 * Light, dark, or whatever the device says.
 *
 * Device-local like the accent beside it, and for the same reason: it is how
 * one screen is set up on one machine. A phone that goes dark at sunset has no
 * business dimming a desktop.
 */
export function loadScheme(): SchemePref {
  const stored = read(SCHEME_KEY);
  return SCHEME_PREFS.includes(stored as SchemePref) ? (stored as SchemePref) : 'system';
}

export function saveScheme(pref: SchemePref): void {
  write(SCHEME_KEY, pref);
}

/**
 * The desktop's text size, as a multiple of the size the app was drawn at.
 *
 * Device-local like the scheme: it answers to the screen and the eyes in front of
 * it, and a laptop's choice says nothing about a monitor across the room. Anything
 * unreadable comes back as 1.
 */
export function loadTextScale(): number {
  const stored = Number(read(TEXT_SCALE_KEY));
  return Number.isFinite(stored) && stored > 0 ? stored : 1;
}

export function saveTextScale(scale: number): void {
  if (scale === 1) remove(TEXT_SCALE_KEY);
  else write(TEXT_SCALE_KEY, String(scale));
}

/** Which calendar layout the Plan screen is in. 'multi' is the few-day column view. */
export type PlanMode = 'day' | 'multi' | 'week';
export type PlanRangeDays = 2 | 3;
export type PlanSort = 'custom' | 'priority';

const PLAN_MODES: PlanMode[] = ['day', 'multi', 'week'];
const PLAN_RANGE_DAYS: PlanRangeDays[] = [2, 3];
const PLAN_SORTS: PlanSort[] = ['custom', 'priority'];

function readStringArrayRecord(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, string[]> = {};
  for (const [key, ids] of Object.entries(value)) {
    if (Array.isArray(ids)) out[key] = ids.filter((id): id is string => typeof id === 'string');
  }
  return out;
}

export interface PlanPrefs {
  mode: PlanMode;
  rangeDays: PlanRangeDays;
  sort: PlanSort;
  /** Calendar-only custom order, keyed by ISO due date. */
  calendarOrder: Record<string, string[]>;
  showCompleted: boolean;
  /** The calendar collapsed to the selected day's week rather than the month. */
  weekView: boolean;
  /** The tasks-to-plan pane beside the calendar, in a window wide enough to keep it. */
  planPane: boolean;
}

export const DEFAULT_PLAN_PREFS: PlanPrefs = {
  mode: 'day',
  rangeDays: 3,
  sort: 'custom',
  calendarOrder: {},
  showCompleted: false,
  // On the desktop the day columns are where tasks land, so the calendar above
  // them starts as a single week and gives them the height; the month is one
  // click away. A phone's Daily view lists the days below, and keeps the month.
  weekView: DESKTOP_UI,
  planPane: true,
};

export function loadPlanPrefs(): PlanPrefs {
  const stored = readJson<Partial<PlanPrefs>>(PLAN_KEY);
  if (!stored) return DEFAULT_PLAN_PREFS;
  return {
    mode: PLAN_MODES.includes(stored.mode as PlanMode) ? (stored.mode as PlanMode) : DEFAULT_PLAN_PREFS.mode,
    rangeDays: PLAN_RANGE_DAYS.includes(stored.rangeDays as PlanRangeDays)
      ? (stored.rangeDays as PlanRangeDays)
      : DEFAULT_PLAN_PREFS.rangeDays,
    sort: PLAN_SORTS.includes(stored.sort as PlanSort) ? (stored.sort as PlanSort) : DEFAULT_PLAN_PREFS.sort,
    calendarOrder: readStringArrayRecord(stored.calendarOrder),
    showCompleted: typeof stored.showCompleted === 'boolean' ? stored.showCompleted : DEFAULT_PLAN_PREFS.showCompleted,
    weekView: typeof stored.weekView === 'boolean' ? stored.weekView : DEFAULT_PLAN_PREFS.weekView,
    planPane: typeof stored.planPane === 'boolean' ? stored.planPane : DEFAULT_PLAN_PREFS.planPane,
  };
}

export function savePlanPrefs(prefs: PlanPrefs): void {
  writeJson(PLAN_KEY, prefs);
}

/**
 * How many days the Agenda covers, starting with today itself. Three unless
 * chosen otherwise: enough to see what is coming without leaving today behind.
 *
 * Device-local like the Plan layout: a desktop with room for the week ahead and
 * a phone that only wants today have no reason to agree.
 */
export type TodayDays = 1 | 2 | 3 | 7;
export const TODAY_DAYS_OPTIONS: TodayDays[] = [1, 2, 3, 7];

export function loadTodayDays(): TodayDays {
  const stored = Number(read(TODAY_DAYS_KEY));
  return TODAY_DAYS_OPTIONS.includes(stored as TodayDays) ? (stored as TodayDays) : 3;
}

export function saveTodayDays(days: TodayDays): void {
  write(TODAY_DAYS_KEY, String(days));
}

/**
 * The Badge count setting. Device-local, since a phone's badge and a desktop's
 * menu bar can want different things. Today unless chosen otherwise.
 */
export function loadBadgeCount(): BadgeCount {
  const stored = read(BADGE_COUNT_KEY);
  return BADGE_COUNT_OPTIONS.includes(stored as BadgeCount) ? (stored as BadgeCount) : 'today';
}

export function saveBadgeCount(value: BadgeCount): void {
  write(BADGE_COUNT_KEY, value);
}

/** Which sections of one view are folded shut. */
export interface CollapsedSections {
  /** Group header keys, as produced by `groupTasks`. */
  groups: string[];
  /** The Completed section at the bottom of a list. */
  completed: boolean;
}

export const DEFAULT_COLLAPSED_SECTIONS: CollapsedSections = { groups: [], completed: true };

function isDefaultCollapse(value: CollapsedSections): boolean {
  return value.groups.length === 0 && value.completed;
}

/**
 * Collapse state for every view lives under one key, keyed by the same view key
 * that identifies a `ViewPref` — so a list and a tag filter each remember their
 * own folded sections.
 */
function collapsedMap(): Record<string, CollapsedSections> {
  return readJson<Record<string, CollapsedSections>>(COLLAPSED_KEY) ?? {};
}

export function loadCollapsedSections(viewKey: string): CollapsedSections {
  const stored = collapsedMap()[viewKey];
  if (!stored) return DEFAULT_COLLAPSED_SECTIONS;
  return {
    groups: Array.isArray(stored.groups) ? stored.groups.filter((g) => typeof g === 'string') : [],
    completed: stored.completed === true,
  };
}

export function saveCollapsedSections(viewKey: string, value: CollapsedSections): void {
  const map = collapsedMap();
  // A view that's back to fully expanded drops out of the map entirely, so this
  // doesn't accumulate an entry for every view ever opened.
  if (isDefaultCollapse(value)) {
    if (!(viewKey in map)) return;
    delete map[viewKey];
  } else {
    map[viewKey] = value;
  }
  writeJson(COLLAPSED_KEY, map);
}

export interface SavedServer {
  url: string;
  token: string;
}

export function loadSavedServers(): SavedServer[] {
  return readJson<SavedServer[]>(SAVED_SERVERS_KEY) ?? [];
}

function saveSavedServers(servers: SavedServer[]): void {
  writeJson(SAVED_SERVERS_KEY, servers);
}

export function addSavedServer(url: string, token: string): void {
  const servers = loadSavedServers().filter((s) => s.url !== url);
  servers.unshift({ url, token });
  saveSavedServers(servers);
}

export function removeSavedServer(url: string): void {
  saveSavedServers(loadSavedServers().filter((s) => s.url !== url));
}

/**
 * The sync cursor is deliberately *not* persisted. Task data isn't cached
 * locally, so state starts empty on every launch — and a saved cursor would then
 * make the first pull incremental, asking only for rows changed since last time
 * and silently returning nothing. Every existing task would stay invisible until
 * something happened to touch it server-side.
 *
 * Keeping the cursor in memory means each launch does one full hydrate, which is
 * cheap for a personal task list and correct by construction. Persisting it only
 * becomes worthwhile alongside a local cache of the tasks themselves.
 */

/**
 * Folders the user has folded shut in the nav.
 *
 * Device-local rather than synced, like the other collapse state above: which
 * folders you have shut is about the screen in front of you, not about how the
 * lists are arranged. The ordering right next to it in the nav *is* synced,
 * because that is an arrangement you would expect to travel.
 */
export function loadCollapsedFolders(): string[] {
  const stored = readJson<unknown>(FOLDERS_KEY);
  return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
}

export function saveCollapsedFolders(ids: string[]): void {
  if (ids.length === 0) remove(FOLDERS_KEY);
  else writeJson(FOLDERS_KEY, ids);
}

/**
 * Whether the pinned sidebar was shrunk to its icon rail.
 *
 * Device-local for the same reason as the folder state: it is about how much
 * room this window gives the nav, and a laptop's choice says nothing about a
 * wider monitor's.
 */
export function loadSidebarRail(): boolean {
  return read(SIDEBAR_RAIL_KEY) === '1';
}

export function saveSidebarRail(rail: boolean): void {
  if (rail) write(SIDEBAR_RAIL_KEY, '1');
  else remove(SIDEBAR_RAIL_KEY);
}

/**
 * The width the pinned sidebar was dragged to, or null for the default.
 *
 * Device-local like the rail: how wide the nav should be depends on this
 * screen and on how long your list names are on it, not on the lists.
 * The caller clamps it, so a stored value from a build with other limits
 * still lands inside the current ones.
 */
export function loadSidebarWidth(): number | null {
  const n = Number(read(SIDEBAR_WIDTH_KEY));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function saveSidebarWidth(width: number | null): void {
  if (width === null) remove(SIDEBAR_WIDTH_KEY);
  else write(SIDEBAR_WIDTH_KEY, String(Math.round(width)));
}

/**
 * What Browse was last asked.
 *
 * Kept on the device rather than synced: it is where you had got to on this
 * screen, not a decision about your tasks, and arriving at a phone already
 * narrowed by something typed on a laptop would be a puzzle rather than a
 * convenience.
 *
 * Validated a field at a time by `normalizeCriteria`, the same check a synced
 * saved filter goes through.
 */
export function loadBrowseCriteria(): TaskCriteria {
  const stored = readJson<unknown>(BROWSE_KEY);
  return stored ? normalizeCriteria(stored) : EMPTY_CRITERIA;
}

export function saveBrowseCriteria(criteria: TaskCriteria): void {
  // Nothing to remember once it is back to asking for everything, and an absent
  // key is what a fresh install looks like.
  if (isEmptyCriteria(criteria)) remove(BROWSE_KEY);
  else writeJson(BROWSE_KEY, criteria);
}

/** A destination hosted by the stateful first native tab. */
export type SavedFirstTabView =
  | { kind: 'all' }
  | { kind: 'today' }
  | { kind: 'inbox' }
  | { kind: 'list'; id: string }
  | { kind: 'folder'; id: string }
  | { kind: 'tag'; value: string }
  | { kind: 'activity' }
  | { kind: 'trash' }
  | { kind: 'archive' };

interface SavedFirstTabViews {
  schemaVersion: typeof FIRST_TAB_VIEW_SCHEMA;
  workspaces: Record<string, SavedFirstTabView>;
}

/**
 * Device-local navigation is scoped to the data set it names. Tokens are
 * deliberately absent: rotating a credential must not make the same server
 * look like a new workspace.
 */
export function firstTabWorkspace(mode: AppMode, serverUrl: string): string {
  return mode === 'server' ? `server:${serverUrl.replace(/\/+$/, '')}` : mode;
}

function parseFirstTabView(value: unknown): SavedFirstTabView | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as { kind?: unknown; id?: unknown; value?: unknown };
  if (
    candidate.kind === 'all' ||
    candidate.kind === 'today' ||
    candidate.kind === 'inbox' ||
    candidate.kind === 'activity' ||
    candidate.kind === 'trash' ||
    candidate.kind === 'archive'
  ) {
    return { kind: candidate.kind };
  }
  if (
    (candidate.kind === 'list' || candidate.kind === 'folder') &&
    typeof candidate.id === 'string'
  ) {
    return { kind: candidate.kind, id: candidate.id };
  }
  if (candidate.kind === 'tag' && typeof candidate.value === 'string') {
    return { kind: 'tag', value: candidate.value };
  }
  return null;
}

function firstTabViews(): SavedFirstTabViews {
  const stored = readJson<Partial<SavedFirstTabViews>>(FIRST_TAB_VIEW_KEY);
  if (
    stored?.schemaVersion !== FIRST_TAB_VIEW_SCHEMA ||
    !stored.workspaces ||
    typeof stored.workspaces !== 'object' ||
    Array.isArray(stored.workspaces)
  ) {
    return { schemaVersion: FIRST_TAB_VIEW_SCHEMA, workspaces: {} };
  }
  return {
    schemaVersion: FIRST_TAB_VIEW_SCHEMA,
    workspaces: stored.workspaces as Record<string, SavedFirstTabView>,
  };
}

export function loadSavedFirstTabView(workspace: string): SavedFirstTabView | null {
  return parseFirstTabView(firstTabViews().workspaces[workspace]);
}

export function saveFirstTabView(workspace: string, view: SavedFirstTabView): void {
  const stored = firstTabViews();
  stored.workspaces[workspace] = view;
  writeJson(FIRST_TAB_VIEW_KEY, stored);
}

export function clearSavedFirstTabView(workspace: string): void {
  const stored = firstTabViews();
  if (!(workspace in stored.workspaces)) return;
  delete stored.workspaces[workspace];
  if (Object.keys(stored.workspaces).length === 0) remove(FIRST_TAB_VIEW_KEY);
  else writeJson(FIRST_TAB_VIEW_KEY, stored);
}

export interface ServerSnapshot {
  schemaVersion: typeof SERVER_SNAPSHOT_SCHEMA;
  tasks: Task[];
  lists: ListDef[];
  folders: FolderDef[];
  viewPrefs: ViewPref[];
  savedFilters: SavedFilter[];
  /** Absent in a snapshot from before habits. */
  habits?: Habit[];
  habitCheckIns?: HabitCheckIn[];
  /** What the connected server last advertised. Absent means never probed. */
  serverFeatures?: ServerFeature[];
  /** How long the server keeps trash, as it last said. Absent means it never said. */
  trashRetentionDays?: number;
  /** What the server last said it is called. Absent when it has no name, or never said. */
  serverName?: string;
  /** Who was signed in, so a cold start knows whose reminders are whose. */
  household?: Household;
  cursor?: string;
  savedAt: string;
}

function hasStringId(value: unknown): value is { id: string } {
  return !!value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string';
}

function isRecordArray(value: unknown): value is { id: string }[] {
  return Array.isArray(value) && value.every(hasStringId);
}

// Absent is not the same as empty. A snapshot written before this client ever
// probed /health knows nothing about the server, while `[]` is a server that
// answered and supports no optional features. Only the latter may gate UI or
// strip fields off a push.
function parseServerFeatures(value: unknown): ServerFeature[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((feature): feature is ServerFeature => SERVER_FEATURES.includes(feature as ServerFeature));
}

/** The snapshot waiting to be written, if a coalescing window is open. */
let pendingSnapshot: ServerSnapshot | null = null;
let snapshotTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * The last snapshot read from disk, keyed by the exact string it was parsed
 * from. Starting up reads the snapshot several times — the task state, the
 * feature list, retention, household and cursor each take theirs from it — and
 * each read used to parse the whole store again. The string is what's in the
 * cache, so an unchanged string is an unchanged snapshot.
 */
let parsedSnapshot: { raw: string; snapshot: ServerSnapshot | null } | null = null;

export function loadServerSnapshot(): ServerSnapshot | null {
  // A queued write is already the newest snapshot, and this module built it, so
  // it skips the validation below — that is for whatever a previous build, or a
  // hand-edited store, left on disk.
  if (pendingSnapshot) return pendingSnapshot;
  const raw = read(SERVER_SNAPSHOT_KEY);
  if (!raw) return null;
  if (parsedSnapshot?.raw !== raw) parsedSnapshot = { raw, snapshot: parseServerSnapshot(raw) };
  return parsedSnapshot.snapshot;
}

function parseServerSnapshot(raw: string): ServerSnapshot | null {
  let stored: Partial<ServerSnapshot>;
  try {
    stored = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!stored || typeof stored !== 'object' || stored.schemaVersion !== SERVER_SNAPSHOT_SCHEMA) return null;
  if (
    !isRecordArray(stored.tasks) ||
    !isRecordArray(stored.lists) ||
    !isRecordArray(stored.folders) ||
    !isRecordArray(stored.viewPrefs)
  ) {
    return null;
  }
  return {
    schemaVersion: SERVER_SNAPSHOT_SCHEMA,
    tasks: stored.tasks as Task[],
    lists: stored.lists as ListDef[],
    folders: stored.folders as FolderDef[],
    viewPrefs: stored.viewPrefs as ViewPref[],
    // Optional, unlike the collections above: a snapshot written before saved
    // filters existed is still a good snapshot, just one without any.
    savedFilters: isRecordArray(stored.savedFilters) ? (stored.savedFilters as SavedFilter[]) : [],
    habits: isRecordArray(stored.habits) ? (stored.habits as Habit[]) : [],
    habitCheckIns: isRecordArray(stored.habitCheckIns) ? (stored.habitCheckIns as HabitCheckIn[]) : [],
    serverFeatures: parseServerFeatures(stored.serverFeatures),
    trashRetentionDays:
      typeof stored.trashRetentionDays === 'number' && stored.trashRetentionDays > 0 ? stored.trashRetentionDays : undefined,
    serverName: typeof stored.serverName === 'string' && stored.serverName ? stored.serverName : undefined,
    household: parseHousehold(stored.household),
    // A snapshot from before habits were cached may carry a cursor past habit
    // rows it never kept: an older build pulled them and dropped them. Pulling
    // from that cursor would skip them for good, so it starts over with one
    // full pull. The cached rows and pending edits stay.
    cursor:
      typeof stored.cursor === 'string' && isRecordArray(stored.habits) && isRecordArray(stored.habitCheckIns)
        ? stored.cursor
        : undefined,
    savedAt: typeof stored.savedAt === 'string' ? stored.savedAt : new Date(0).toISOString(),
  };
}

/**
 * How long a snapshot write waits for the edit behind it.
 *
 * Long enough to swallow a burst — a reorder drag, a multi-select complete, a
 * repeat that rewrites the task and schedules the next one all dispatch several
 * times within a few frames — and short enough that the window where a hard kill
 * loses the last edit stays smaller than the gap between two deliberate taps.
 */
const SNAPSHOT_COALESCE_MS = 250;

/**
 * Queues the whole store for persistence.
 *
 * The store is one AsyncStorage value, so every edit used to re-stringify every
 * task, list, folder, view pref and saved filter on the JS thread — a checkbox
 * toggle paying for the entire dataset, and a drag paying for it per frame.
 * Holding the latest object and writing once makes a burst cost one pass
 * instead of one per dispatch.
 *
 * Coalescing is safe here because the caller hands over rows *and* the sync
 * cursor as a single object: whichever call wins, the pair it carried is the
 * pair that reaches disk, and a newer cursor can never be written against older
 * rows. See the sync loop's note on why the cursor is not saved there.
 */
export function saveServerSnapshot(snapshot: Omit<ServerSnapshot, 'schemaVersion' | 'savedAt'>): void {
  pendingSnapshot = {
    schemaVersion: SERVER_SNAPSHOT_SCHEMA,
    ...snapshot,
    savedAt: new Date().toISOString(),
  };
  // Once the app has left the foreground, the background flush has already run
  // and there may be no later moment: a sync that lands after it would otherwise
  // arm a timer the OS suspends the process before it fires. Write now instead.
  if (AppState.currentState === 'background' || AppState.currentState === 'inactive') {
    flushServerSnapshot();
    return;
  }
  // The timer is a deadline from the first call of a burst, not a quiet period
  // extended by each one: continuous editing must not keep postponing the write
  // indefinitely.
  if (snapshotTimer) return;
  snapshotTimer = setTimeout(flushServerSnapshot, SNAPSHOT_COALESCE_MS);
}

/**
 * Writes a queued snapshot now. Called when the app is backgrounded, which is
 * the last moment either platform gives JS before the process can be killed —
 * a coalescing window that drops the last edit on quit would be a bug, not a
 * tradeoff.
 */
export function flushServerSnapshot(): void {
  if (snapshotTimer) {
    clearTimeout(snapshotTimer);
    snapshotTimer = null;
  }
  if (!pendingSnapshot) return;
  writeJson(SERVER_SNAPSHOT_KEY, pendingSnapshot);
  pendingSnapshot = null;
}

export function clearServerSnapshot(): void {
  // Drop the queue as well. A write still in flight when the user disconnects
  // would otherwise land afterwards and put the old server's rows back.
  pendingSnapshot = null;
  if (snapshotTimer) {
    clearTimeout(snapshotTimer);
    snapshotTimer = null;
  }
  remove(SERVER_SNAPSHOT_KEY);
}

export function loadDirtyIds(): string[] {
  const stored = readJson<unknown>(DIRTY_IDS_KEY);
  return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
}

export function saveDirtyIds(ids: string[]): void {
  if (ids.length === 0) remove(DIRTY_IDS_KEY);
  else writeJson(DIRTY_IDS_KEY, ids);
}

export function clearDirtyIds(): void {
  remove(DIRTY_IDS_KEY);
}

/**
 * Reminders pushed forward on this device.
 *
 * Device-local on purpose, and not synced: a snooze says "not on this screen,
 * not yet", which is a statement about one phone's notifications rather than
 * about the task. Syncing it would also drag it through the feature-negotiation
 * protocol for no gain — there is nothing on the server to negotiate with.
 */
export function loadSnoozes(): SnoozedReminder[] {
  const stored = readJson<unknown>(SNOOZES_KEY);
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const snooze = entry as Record<string, unknown>;
    if (typeof snooze.taskId !== 'string' || typeof snooze.reminderId !== 'string') return [];
    if (typeof snooze.fireAt !== 'string' || Number.isNaN(Date.parse(snooze.fireAt))) return [];
    return [{ taskId: snooze.taskId, reminderId: snooze.reminderId, fireAt: snooze.fireAt }];
  });
}

export function saveSnoozes(snoozes: SnoozedReminder[]): void {
  if (snoozes.length === 0) remove(SNOOZES_KEY);
  else writeJson(SNOOZES_KEY, snoozes);
}
