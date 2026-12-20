import { LIST_COLORS } from '../src/theme/colors';
import { PAPERS, mix, paperFor, paperInk } from '../src/theme/papers';

describe('list papers', () => {
  it('gives every list colour its own paper', () => {
    for (const color of LIST_COLORS) expect(paperFor(color)).toBeDefined();
    const patterns = Object.values(PAPERS).map((p) => p.pattern);
    expect(new Set(patterns).size).toBe(LIST_COLORS.length);
  });

  it('finds a paper whatever the case of the stored colour', () => {
    expect(paperFor('#1e7a3c')?.pattern).toBe('asanoha');
  });

  it('leaves a colour outside the palette plain', () => {
    expect(paperFor('#123456')).toBeUndefined();
    expect(paperFor(undefined)).toBeUndefined();
    expect(paperFor('')).toBeUndefined();
  });

  it('washes the colour light, and dyes it deep in dark mode', () => {
    expect(paperInk('#1E7A3C', 'light')).toEqual({ ground: mix('#1E7A3C', '#FFFFFF', 0.88), ink: '#1E7A3C', strength: 0.28 });
    const dark = paperInk('#1E7A3C', 'dark');
    expect(dark.ground).toBe(mix('#1E7A3C', '#1C1C1A', 0.84));
    expect(dark.ink).toBe(mix('#1E7A3C', '#FFFFFF', 0.3));
  });

  it('mixes two colours', () => {
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mix('#2E62D9', '#2E62D9', 0.3)).toBe('#2E62D9');
    expect(mix('#102030', '#FFFFFF', 0)).toBe('#102030');
  });
});
