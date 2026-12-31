import { useCallback } from 'react';
import { useAudioPlayer } from 'expo-audio';
import { playSoundEffect } from '../../data/soundEffects';

/**
 * The sound of a habit's day being kept: a soft press and two rising wooden
 * notes, timed to the check button's disc springing in.
 *
 * Its own sound rather than the task ding, because the two mean different
 * things. A task is finished and leaves the list; a habit is kept and comes
 * back tomorrow, and the sound is half of what makes the tap worth repeating.
 * It plays only when the day is made, not on each step toward a count, and
 * never on an undo.
 */
export function useHabitChime(): () => void {
  const player = useAudioPlayer(require('../../../assets/sounds/habit.wav'));
  return useCallback(() => {
    player.pause();
    void playSoundEffect(player);
  }, [player]);
}
