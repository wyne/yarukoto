jest.mock('../src/data/platform', () => ({
  DESKTOP_APP: true,
  MAC: true,
  WINDOWS_APP: false,
}));
jest.mock('../modules/mac-updater/src/MacUpdater', () => ({
  __esModule: true,
  default: {
    isAvailable: jest.fn(),
    getPendingVersion: jest.fn(),
    checkForUpdates: jest.fn(async () => {}),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));
jest.mock('../src/data/confirm', () => ({
  confirmAsync: jest.fn(async () => false),
  notify: jest.fn(),
}));
jest.mock('../src/data/links', () => ({ openLink: jest.fn() }));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '1.4.1' } },
}));

import MacUpdater from '../modules/mac-updater/src/MacUpdater';
import { notify } from '../src/data/confirm';
import { checkForAppUpdatesInteractively, pendingUpdateVersion, updatesInPlace } from '../src/data/appUpdates';

const mockUpdater = MacUpdater as unknown as {
  isAvailable: jest.Mock;
  getPendingVersion: jest.Mock;
  checkForUpdates: jest.Mock;
};
const mockNotify = notify as jest.Mock;

describe('checking for updates on the Mac', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  test('hands the check to the in-place updater when the build carries it', async () => {
    mockUpdater.isAvailable.mockReturnValue(true);
    expect(updatesInPlace()).toBe(true);
    await checkForAppUpdatesInteractively();
    expect(mockUpdater.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  test('falls back to the release page check in a build without it', async () => {
    mockUpdater.isAvailable.mockReturnValue(false);
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v1.4.1',
        html_url: 'https://github.com/wyne/yarukoto/releases/tag/v1.4.1',
        draft: false,
        prerelease: false,
        assets: [
          {
            name: 'Yarukoto-mac.dmg',
            browser_download_url: 'https://github.com/wyne/yarukoto/releases/download/v1.4.1/Yarukoto-mac.dmg',
          },
        ],
      }),
    });
    expect(updatesInPlace()).toBe(false);
    await checkForAppUpdatesInteractively();
    expect(mockUpdater.checkForUpdates).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith('Yarukoto is up to date', expect.any(String));
  });

  test('reports the update a scheduled check is holding', () => {
    mockUpdater.isAvailable.mockReturnValue(true);
    mockUpdater.getPendingVersion.mockReturnValue('1.12.0');
    expect(pendingUpdateVersion()).toBe('1.12.0');
    mockUpdater.getPendingVersion.mockReturnValue(null);
    expect(pendingUpdateVersion()).toBeNull();
  });

  test('has no pending update in a build that updates from the release page', () => {
    mockUpdater.isAvailable.mockReturnValue(false);
    mockUpdater.getPendingVersion.mockReturnValue('1.12.0');
    expect(pendingUpdateVersion()).toBeNull();
  });
});
