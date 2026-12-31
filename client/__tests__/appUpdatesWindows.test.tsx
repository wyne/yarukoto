import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { invoke } from '@tauri-apps/api/core';
import { confirmAsync, notify } from '../src/data/confirm';
import {
  checkForAppUpdatesInteractively as check,
  pendingUpdateVersion,
  updatesInPlace,
  usePendingUpdate,
} from '../src/data/appUpdates';

jest.mock('@tauri-apps/api/core', () => ({ invoke: jest.fn() }));
jest.mock('../src/data/platform', () => ({ DESKTOP_APP: true, MAC: false, WINDOWS_APP: true }));
jest.mock('../src/data/confirm', () => ({ confirmAsync: jest.fn(), notify: jest.fn() }));
jest.mock('../src/data/links', () => ({ openLink: jest.fn() }));
jest.mock('../modules/mac-updater/src/MacUpdater', () => ({ __esModule: true, default: null }));

const native = invoke as jest.Mock;
beforeEach(() => {
  jest.resetAllMocks();
  window.__YARUKOTO_UPDATER__ = true;
});
afterEach(() => {
  delete window.__YARUKOTO_UPDATER__;
  jest.useRealTimers();
});

test('a build without a public key uses manual updates', () => {
  window.__YARUKOTO_UPDATER__ = false;
  expect(updatesInPlace()).toBe(false);
  expect(pendingUpdateVersion()).toBeNull();
});

test('only installs the confirmed version and shares overlapping requests', async () => {
  native.mockResolvedValueOnce('2.0.0');
  (confirmAsync as jest.Mock).mockResolvedValue(true);
  await Promise.all([check(), check()]);
  expect(native.mock.calls).toEqual([['windows_update'], ['windows_update', { installVersion: '2.0.0' }]]);
  expect(notify).not.toHaveBeenCalled();
});

test('cancel leaves the update available', async () => {
  native.mockResolvedValue('2.1.0');
  (confirmAsync as jest.Mock).mockResolvedValue(false);
  await check();
  expect(native).toHaveBeenCalledTimes(1);
  expect(pendingUpdateVersion()).toBe('2.1.0');
});

test('a rejected installer reports failure and allows a retry', async () => {
  native.mockResolvedValueOnce('2.0.0').mockRejectedValueOnce('invalid signature').mockResolvedValueOnce(null);
  (confirmAsync as jest.Mock).mockResolvedValue(true);
  await check();
  expect(notify).toHaveBeenCalledWith('Couldn’t install the update', expect.any(String));
  await check();
  expect(pendingUpdateVersion()).toBeNull();
  expect(notify).toHaveBeenCalledWith('Yarukoto is up to date', expect.any(String));
});

test('the sidebar and Settings share one silent daily check and clean up on unmount', async () => {
  jest.useFakeTimers();
  function Observer() {
    usePendingUpdate();
    return null;
  }
  native.mockRejectedValueOnce('offline').mockResolvedValueOnce('2.2.0');
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<><Observer /><Observer /></>);
  });
  expect(native).toHaveBeenCalledTimes(1);
  expect(notify).not.toHaveBeenCalled();
  await act(async () => { jest.advanceTimersByTime(86400000); });
  expect(pendingUpdateVersion()).toBe('2.2.0');
  act(() => tree.unmount());
  jest.advanceTimersByTime(86400000);
  expect(native).toHaveBeenCalledTimes(2);
});
