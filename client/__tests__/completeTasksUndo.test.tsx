import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { TaskProvider, useTasks } from '../src/data/TaskContext';
import type { Task } from '../src/data/types';

const task = (id: string, order: number, patch: Partial<Task> = {}): Task => ({
  id,
  title: id,
  notes: '',
  priority: 'none',
  listId: null,
  tags: [],
  subtasks: [],
  completed: false,
  createdAt: '2026-10-02T12:00:00.000Z',
  updatedAt: '2026-10-02T12:00:00.000Z',
  order,
  ...patch,
});

const mockInitialTasks = [
  task('a', 0),
  task('b', 1),
  task('weekly', 2, { dueDate: '2026-10-05', repeat: { rule: 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO', from: 'due' } }),
  task('done', 3, { completed: true, completedAt: '2026-10-02T12:30:00.000Z' }),
];

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(),
  useAudioPlayer: () => ({ pause: jest.fn(), play: jest.fn(), seekTo: jest.fn(async () => undefined) }),
}));

jest.mock('../modules/notification-actions/src/NotificationActionsModule', () => ({
  setNativeCredentials: jest.fn(),
}));

jest.mock('../src/data/storage', () => ({
  addSavedServer: jest.fn(),
  clearDirtyIds: jest.fn(),
  clearServerSnapshot: jest.fn(),
  flushServerSnapshot: jest.fn(),
  clearServerUrl: jest.fn(),
  clearToken: jest.fn(),
  loadDirtyIds: () => [],
  loadMode: () => 'server',
  loadServerSnapshot: () => ({
    schemaVersion: 1,
    tasks: mockInitialTasks,
    lists: [
      { id: 'l-other', name: 'Other', folderId: null, order: 0, updatedAt: '2026-10-02T12:00:00.000Z' },
      {
        id: 'l-shared',
        name: 'Shared',
        folderId: null,
        order: 1,
        shared: true,
        ownerId: 'u-owner',
        updatedAt: '2026-10-02T12:00:00.000Z',
      },
    ],
    folders: [],
    viewPrefs: [],
    savedFilters: [],
    serverFeatures: [],
    cursor: 'cursor-before',
    savedAt: '2026-10-02T12:00:00.000Z',
  }),
  loadServerUrl: () => 'http://server.test',
  loadToken: () => 'token',
  removeSavedServer: jest.fn(),
  saveDirtyIds: jest.fn(),
  saveMode: jest.fn(),
  saveServerSnapshot: jest.fn(),
  saveServerUrl: jest.fn(),
  saveToken: jest.fn(),
}));

jest.mock('../src/data/api', () => {
  const actual = jest.requireActual('../src/data/api');
  const emptyBatch = {
    now: 'cursor-after',
    tasks: [],
    lists: [],
    folders: [],
    viewPrefs: [],
    savedFilters: [],
    removed: { tasks: [], lists: [] },
  };
  return {
    ...actual,
    createApi: () => ({
      health: async () => ({ version: '', commit: null, commitShort: null, builtAt: null, features: [], trashRetentionDays: null, name: null }),
      pull: async () => emptyBatch,
      push: async () => emptyBatch,
    }),
  };
});

let root: ReactTestRenderer | undefined;

beforeEach(() => {
  // Keep the deleted fixture inside the trash retention window on every run.
  jest.useFakeTimers().setSystemTime(new Date('2026-10-03T12:00:00.000Z'));
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  jest.useRealTimers();
});

async function mount() {
  let context: ReturnType<typeof useTasks> | undefined;
  function CaptureContext() {
    context = useTasks();
    return null;
  }
  await act(async () => {
    root = create(
      <TaskProvider>
        <CaptureContext />
      </TaskProvider>
    );
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
  return () => context!;
}

const find = (ctx: ReturnType<typeof useTasks>, id: string) => ctx.state.tasks.find((t) => t.id === id)!;

test('tasks completed together are one undo that puts every one back', async () => {
  const ctx = await mount();
  const before = find(ctx(), 'weekly');

  act(() => ctx().completeTasks(['a', 'weekly', 'b', 'done']));

  expect(find(ctx(), 'a').completed).toBe(true);
  expect(find(ctx(), 'b').completed).toBe(true);
  // The series rolled on and left a completed copy behind.
  expect(find(ctx(), 'weekly').dueDate).not.toBe(before.dueDate);
  const occurrences = ctx().state.tasks.filter((t) => !mockInitialTasks.some((m) => m.id === t.id));
  expect(occurrences).toHaveLength(1);

  act(() => ctx().undo());

  expect(find(ctx(), 'a').completed).toBe(false);
  expect(find(ctx(), 'b').completed).toBe(false);
  expect(find(ctx(), 'weekly')).toMatchObject({ dueDate: before.dueDate, completed: false });
  expect(ctx().state.tasks.find((t) => t.id === occurrences[0].id)?.deletedAt).toBeDefined();
  // A task that was already done before is left as it was.
  expect(find(ctx(), 'done').completed).toBe(true);
});

test('one task completed on its own still undoes', async () => {
  const ctx = await mount();
  act(() => ctx().toggleComplete('a'));
  expect(find(ctx(), 'a').completed).toBe(true);
  act(() => ctx().undo());
  expect(find(ctx(), 'a').completed).toBe(false);
});
