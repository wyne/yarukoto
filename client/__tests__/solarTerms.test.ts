import { SOLAR_TERMS, solarTermFor } from '../src/components/seasons/solarTerms';

function on(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const { term, start, end } = solarTermFor(new Date(y, m - 1, d));
  const day = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  return { kanji: term.kanji, start: day(start), end: day(end) };
}

describe('solar terms', () => {
  it('lists all 24, a scene for each', () => {
    expect(SOLAR_TERMS).toHaveLength(24);
    expect(new Set(SOLAR_TERMS.map((t) => t.kanji)).size).toBe(24);
  });

  it('finds the term and the days it runs', () => {
    expect(on('2026-12-19')).toEqual({ kanji: '大雪', start: '2026-12-07', end: '2026-12-21' });
    expect(on('2026-12-22').kanji).toBe('冬至');
  });

  it('starts terms on the day they begin in Japan', () => {
    // Published dates for 2026 and 2027.
    expect(on('2026-02-04').kanji).toBe('立春');
    expect(on('2026-02-03').kanji).toBe('大寒');
    expect(on('2026-03-20').kanji).toBe('春分');
    expect(on('2026-04-05').kanji).toBe('清明');
    expect(on('2026-06-21').kanji).toBe('夏至');
    expect(on('2026-08-07').kanji).toBe('立秋');
    expect(on('2026-09-23').kanji).toBe('秋分');
    expect(on('2026-10-23').kanji).toBe('霜降');
    expect(on('2027-01-05').kanji).toBe('小寒');
    expect(on('2027-01-04').kanji).toBe('冬至');
  });
});
