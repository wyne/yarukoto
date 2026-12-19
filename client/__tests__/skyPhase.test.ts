import { doneLine, msUntilNextPhase, skyLook, skyPhase } from '../src/components/clearSky/skyPhase';

const at = (h: number, m = 0) => new Date(2026, 11, 19, h, m);

describe('skyPhase', () => {
  it('follows the hour through the day', () => {
    expect(skyPhase(at(4, 59))).toBe('night');
    expect(skyPhase(at(5))).toBe('dawn');
    expect(skyPhase(at(9))).toBe('day');
    expect(skyPhase(at(16, 59))).toBe('day');
    expect(skyPhase(at(17))).toBe('dusk');
    expect(skyPhase(at(20))).toBe('night');
    expect(skyPhase(at(0))).toBe('night');
  });

  it('waits exactly until the light changes', () => {
    expect(msUntilNextPhase(at(8, 30))).toBe(30 * 60_000);
    expect(msUntilNextPhase(at(23))).toBe(6 * 3_600_000);
    expect(msUntilNextPhase(at(2))).toBe(3 * 3_600_000);
  });

  it('paints every phase dark in dark mode', () => {
    for (const p of ['dawn', 'day', 'dusk', 'night'] as const) {
      expect(skyLook(p, 'dark').ground.startsWith('#1') || skyLook(p, 'dark').ground.startsWith('#2')).toBe(true);
    }
  });

  it('counts what was done', () => {
    expect(doneLine(0)).toMatch(/^Nothing was due/);
    expect(doneLine(1)).toMatch(/^One task done/);
    expect(doneLine(9)).toMatch(/^9 tasks done/);
  });
});
