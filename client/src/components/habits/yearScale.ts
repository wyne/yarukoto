/** The year view's measures, apart from the view so they can be worked out, and tested, without it. */

/** A year of weeks, plus the one under way. */
export const WEEKS = 53;
/** The widest a day gets. Past this the year reads as a grid of buttons rather than one picture. */
export const MAX_PITCH = 15;
/** The day names' column. */
export const LABEL_W = 26;
/** A month's name needs this many weeks to itself, at a phone's width. */
export const MONTH_WEEKS = 4;
export const MONTH = new Intl.DateTimeFormat(undefined, { month: 'short' });
export const AXIS_SIZE = 10;
/** The longest month name here: "Sept" in British English, where most are three letters. */
const MONTH_CHARS = Math.max(...Array.from({ length: 12 }, (_, m) => MONTH.format(new Date(2026, m, 1)).length));
/** A monospaced character's width, as a share of its size. */
const MONO_ADVANCE = 0.6;
const MONTH_GAP = 2;

/**
 * The fewest weeks between month names for a picture `width` points wide,
 * day names included when it has them. A narrow picture keeps every other
 * month rather than running one name into the next, as does larger text
 * (`textScale`) or a language with longer names. A small integer, so a
 * container can read it from the window size and re-render only when it moves.
 */
export function yearLabelWeeks(width: number, dayNames = false, textScale = 1, chars = MONTH_CHARS): number {
  const drawn = Math.min(width - (dayNames ? LABEL_W : 0), WEEKS * MAX_PITCH);
  const label = chars * MONO_ADVANCE * AXIS_SIZE * textScale + MONTH_GAP;
  return Math.max(MONTH_WEEKS, Math.ceil(label / (Math.max(1, drawn) / WEEKS)));
}
