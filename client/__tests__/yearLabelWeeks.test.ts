import { yearLabelWeeks } from '../src/components/habits/yearScale';

/** The points between two names that many weeks apart, in a picture this wide. */
const apart = (width: number, weeks: number) => (weeks * width) / 53;
/** A phone-width window's picture: 390 points less the rail and the padding. */
const NARROW = 268;

test.each([
  ['three letters', 1, 3],
  ['three letters in larger text', 1.3, 3],
  ['four letters', 1, 4],
  ['four letters in larger text', 1.3, 4],
])('month names keep clear of each other in a narrow window: %s', (_name, scale, chars) => {
  const weeks = yearLabelWeeks(NARROW, false, scale, chars);
  expect(apart(NARROW, weeks)).toBeGreaterThan(chars * 6 * scale);
});

test('every month is named where there is room', () => {
  expect(yearLabelWeeks(NARROW, false, 1, 3)).toBe(4);
  expect(yearLabelWeeks(800, true, 1.3, 4)).toBe(4);
});
