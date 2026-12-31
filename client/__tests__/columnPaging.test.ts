import { settleSlot } from '../src/screens/calendar/columnPaging';

const settle = (dragged: number, velocityX = 0, restSlot = 0) =>
  settleSlot({ scrollX: -restSlot * 120 + dragged, velocityX, stride: 120, restSlot, maxThrow: 3 });

describe('settleSlot', () => {
  it('rests on the nearest day when let go without speed', () => {
    expect(settle(-50)).toBe(0);
    expect(settle(-70)).toBe(1);
    expect(settle(70)).toBe(-1);
  });

  it('crosses several days in one drag', () => {
    expect(settle(-230)).toBe(2);
    expect(settle(350, 0, 5)).toBe(2);
  });

  it('turns one day on a short flick and more on a hard throw', () => {
    expect(settle(-25, -400)).toBe(1);
    expect(settle(-60, -900)).toBe(1);
    expect(settle(-100, -2000)).toBe(3);
  });

  it('limits how far a throw runs past the finger', () => {
    expect(settle(-120, -20000)).toBe(4);
  });

  it('stays put when flicked back towards where it started', () => {
    expect(settle(-50, 500)).toBe(0);
  });

  it('stays put before the columns have been measured', () => {
    expect(settleSlot({ scrollX: 0, velocityX: -900, stride: 0, restSlot: 4, maxThrow: 3 })).toBe(4);
  });
});
