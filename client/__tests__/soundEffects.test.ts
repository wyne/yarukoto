import { setAudioModeAsync } from 'expo-audio';
import { playSoundEffect } from '../src/data/soundEffects';

jest.mock('expo-audio', () => ({ setAudioModeAsync: jest.fn() }));

test('effects wait for mixing and respect silent mode on every play', async () => {
  const player = { seekTo: jest.fn(), play: jest.fn() };
  for (let i = 0; i < 2; i++) {
    let ready!: () => void;
    jest.mocked(setAudioModeAsync).mockReturnValueOnce(new Promise<void>(resolve => { ready = resolve; }));
    const pending = playSoundEffect(player);
    expect(setAudioModeAsync).toHaveBeenNthCalledWith(i + 1, {
      interruptionMode: 'mixWithOthers',
      playsInSilentMode: false,
    });
    await Promise.resolve();
    expect(player.play).toHaveBeenCalledTimes(i);
    ready();
    await pending;
    expect(player.play).toHaveBeenCalledTimes(i + 1);
  }
});

test('a failed audio setup skips the effect', async () => {
  const player = { seekTo: jest.fn(), play: jest.fn() };
  jest.mocked(setAudioModeAsync).mockRejectedValueOnce(new Error('Session unavailable'));
  await playSoundEffect(player);
  expect(player.play).not.toHaveBeenCalled();
});

test('closing the gallery during a seek cancels the crane sound', async () => {
  let closed = false;
  const player = { seekTo: jest.fn(async () => { closed = true; }), play: jest.fn() };
  await playSoundEffect(player, 1.2, () => closed);
  expect(player.seekTo).toHaveBeenCalledWith(1.2);
  expect(player.play).not.toHaveBeenCalled();
});
