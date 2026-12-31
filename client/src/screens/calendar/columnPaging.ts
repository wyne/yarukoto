/**
 * How far past the finger a throw carries, in seconds of its release speed. Short,
 * so an ordinary swipe still means one day and only a hard one runs on.
 */
const THROW_SECONDS = 0.1;
/** A flick this fast, in points a second, turns the day however little ground it covered. */
const FLICK_SPEED = 350;

/**
 * The day slot the columns come to rest on when the finger lifts.
 *
 * Slots count days along the track, so slot n is showing first when `scrollX` is
 * `-n * stride`. The columns stop on the day nearest to where the throw would have
 * carried them, which is what lets one motion cross several days.
 */
export function settleSlot({
  scrollX,
  velocityX,
  stride,
  restSlot,
  maxThrow,
}: {
  scrollX: number;
  velocityX: number;
  /** One column and the gap beside it. */
  stride: number;
  /** Where the columns were resting before this swipe. */
  restSlot: number;
  /** The most days a throw adds beyond where the finger left the columns. */
  maxThrow: number;
}): number {
  'worklet';
  if (stride <= 0) return restSlot;
  const position = (0 - scrollX) / stride;
  const thrown = (0 - velocityX * THROW_SECONDS) / stride;
  const slot = Math.round(position + Math.min(maxThrow, Math.max(-maxThrow, thrown)));
  if (slot !== restSlot || Math.abs(velocityX) < FLICK_SPEED) return slot;
  // Only onward in the direction already travelled: a flick back towards where the
  // swipe began is taking it back, not turning a day the other way.
  const direction = Math.sign(position - restSlot);
  return direction !== 0 && direction === Math.sign(-velocityX) ? restSlot + direction : restSlot;
}
