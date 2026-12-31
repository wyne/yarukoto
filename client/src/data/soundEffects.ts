import { setAudioModeAsync, type AudioPlayer } from 'expo-audio';

let audioMode: Promise<void> | null = null;

// The mode is app-wide and lasts until the app exits, so it is set once.
// Setting it also resets call audio routing on Android, which must not happen
// on every sound. A failed attempt is forgotten so the next sound tries again.
function configureAudioMode(): Promise<void> {
  audioMode ??= setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch((error) => {
    audioMode = null;
    throw error;
  });
  return audioMode;
}

/** Plays a short sound alongside other apps' audio, once mixing is configured. */
export async function playSoundEffect(
  player: Pick<AudioPlayer, 'seekTo' | 'play'>,
  start = 0,
  cancelled = () => false,
) {
  try {
    await configureAudioMode();
    if (cancelled()) return;
    await player.seekTo(start);
    if (!cancelled()) player.play();
  } catch {
    // Skip optional feedback if the session is unavailable or the player was released.
  }
}
