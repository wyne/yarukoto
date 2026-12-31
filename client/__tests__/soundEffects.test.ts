const mockSetAudioMode = jest.fn();
jest.mock('expo-audio', () => ({ setAudioModeAsync: mockSetAudioMode }));

let playSoundEffect: typeof import('../src/data/soundEffects').playSoundEffect;

// The configured mode is module state, so each test starts with a fresh module.
beforeEach(() => {
  jest.resetModules();
  mockSetAudioMode.mockReset().mockResolvedValue(undefined);
  ({ playSoundEffect } = require('../src/data/soundEffects'));
});

const makePlayer = () => ({ seekTo: jest.fn(async () => {}), play: jest.fn() });

test('sounds wait for one shared mixing setup that respects silent mode', async () => {
  let ready!: () => void;
  mockSetAudioMode.mockReturnValueOnce(new Promise<void>((resolve) => { ready = resolve; }));
  const first = makePlayer();
  const second = makePlayer();
  const pending = [playSoundEffect(first), playSoundEffect(second)];
  await Promise.resolve();
  expect(first.play).not.toHaveBeenCalled();
  expect(second.play).not.toHaveBeenCalled();

  ready();
  await Promise.all(pending);
  await playSoundEffect(first);
  expect(first.play).toHaveBeenCalledTimes(2);
  expect(second.play).toHaveBeenCalledTimes(1);
  expect(mockSetAudioMode).toHaveBeenCalledTimes(1);
  expect(mockSetAudioMode).toHaveBeenCalledWith({
    interruptionMode: 'mixWithOthers',
    playsInSilentMode: false,
  });
});

test('a failed audio setup skips the sound and is retried by the next one', async () => {
  const player = makePlayer();
  mockSetAudioMode.mockRejectedValueOnce(new Error('Session unavailable'));
  await playSoundEffect(player);
  expect(player.play).not.toHaveBeenCalled();
  await playSoundEffect(player);
  expect(player.play).toHaveBeenCalledTimes(1);
  expect(mockSetAudioMode).toHaveBeenCalledTimes(2);
});

test('closing the gallery during a seek cancels the crane sound', async () => {
  let closed = false;
  const player = { seekTo: jest.fn(async () => { closed = true; }), play: jest.fn() };
  await playSoundEffect(player, 1.2, () => closed);
  expect(player.seekTo).toHaveBeenCalledWith(1.2);
  expect(player.play).not.toHaveBeenCalled();
});
