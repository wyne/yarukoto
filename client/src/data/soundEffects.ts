import { setAudioModeAsync, type AudioPlayer } from 'expo-audio';

// The audio session is shared across the app and can change after startup.
// Wait for mixing to be configured before play() activates the session.
export async function playSoundEffect(
  player: Pick<AudioPlayer, 'seekTo' | 'play'>,
  start = 0,
  cancelled = () => false,
) {
  try {
    await setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' });
    if (cancelled()) return;
    await player.seekTo(start);
    if (!cancelled()) player.play();
  } catch {
    // Skip optional feedback if the session is unavailable or the player was released.
  }
}
