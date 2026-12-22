import { useMemo, useRef } from 'react';
import { Gesture, PanGesture } from 'react-native-gesture-handler';
import { DragPayload, useDrag } from './DragContext';

/** Matches the row's own `delayLongPress`, so a hold takes as long here as anywhere else. */
const PICKUP_DELAY_MS = 350;

/**
 * The pickup for a row inside a bottom sheet on Android, in place of the
 * responder handlers from `useDraggable`.
 *
 * The sheet pans with whatever is in it, through a gesture-handler recognizer,
 * and on Android a recognizer that activates cancels the touch JavaScript is
 * following. A pickup armed from a JavaScript long press can only stand the sheet
 * down a render later, so a finger that moves before then, or has drifted at all
 * during the hold, moves the sheet and drops the task.
 *
 * Making the pickup a recognizer too settles it where the sheet's is settled: the
 * hold activates this one on the UI thread, and that cancels the sheet's pan, the
 * list's scroll and the row's press together, before the finger goes anywhere.
 */
export function useSheetDragGesture(payload: DragPayload, onPickup: () => void): PanGesture {
  const { begin, move, end, cancel } = useDrag();
  // Read through a ref so the gesture is built once: the pickup itself re-renders
  // the row, and the recognizer following the finger must not be touched by that.
  const latest = useRef({ payload, onPickup });
  latest.current = { payload, onPickup };

  // A ref and not a local: the callbacks below are compiled as worklets, each with
  // its own copy of any variable it closes over.
  const carrying = useRef(false);

  return useMemo(
    () =>
      Gesture.Pan()
        .activateAfterLongPress(PICKUP_DELAY_MS)
        .shouldCancelWhenOutside(false)
        .runOnJS(true)
        .onStart((e) => {
          carrying.current = true;
          begin(latest.current.payload, { x: e.absoluteX, y: e.absoluteY });
          requestAnimationFrame(() => latest.current.onPickup());
        })
        .onUpdate((e) => move({ x: e.absoluteX, y: e.absoluteY }))
        // Runs for touches that never became a pickup as well: taps and scrolls.
        .onFinalize((_e, success) => {
          if (!carrying.current) return;
          carrying.current = false;
          if (success) end();
          else cancel();
        }),
    [begin, move, end, cancel]
  );
}
