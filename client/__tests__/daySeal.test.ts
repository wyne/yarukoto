import { lastFinished, sealWeek, withToday } from '../src/components/seal/sealDays';
import type { Task } from '../src/data/types';

const task = (id: string, completedAt?: string) => ({ id, title: id, completedAt }) as Task;

describe('withToday', () => {
  it('adds today once the Agenda is sealed', () => {
    expect(withToday(['2026-12-14'], '2026-12-16', true)).toEqual(['2026-12-14', '2026-12-16']);
  });

  it('takes today back out when a task comes back', () => {
    expect(withToday(['2026-12-14', '2026-12-16'], '2026-12-16', false)).toEqual(['2026-12-14']);
  });

  it('leaves earlier days alone and drops days ahead of the clock', () => {
    expect(withToday(['2026-12-10', '2026-12-20'], '2026-12-16', false)).toEqual(['2026-12-10']);
  });

  it('keeps about two months', () => {
    const days = Array.from({ length: 80 }, (_, i) => `2026-0${1 + Math.floor(i / 28)}-${String(1 + (i % 28)).padStart(2, '0')}`);
    const next = withToday(days, '2026-12-16', true);
    expect(next).toHaveLength(62);
    expect(next[next.length - 1]).toBe('2026-12-16');
  });
});

describe('sealWeek', () => {
  it('starts on Monday and marks sealed, today and future days', () => {
    // 2026-12-16 is a Wednesday.
    const week = sealWeek(['2026-12-14', '2026-12-16', '2026-12-18'], '2026-12-16');
    expect(week.map((d) => d.date)).toEqual([
      '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20',
    ]);
    expect(week.map((d) => d.sealed)).toEqual([true, false, true, false, false, false, false]);
    expect(week.findIndex((d) => d.today)).toBe(2);
    expect(week.filter((d) => d.future)).toHaveLength(4);
  });
});

describe('lastFinished', () => {
  it('is the task completed last', () => {
    const done = [task('a', '2026-12-16T09:00:00.000Z'), task('b', '2026-12-16T18:42:00.000Z'), task('c')];
    expect(lastFinished(done)?.id).toBe('b');
    expect(lastFinished([])).toBeUndefined();
  });
});
