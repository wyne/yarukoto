import type { Scheme } from '../../theme/colors';

/** The four lights the empty Today scene is painted in. */
export type SkyPhase = 'dawn' | 'day' | 'dusk' | 'night';

/** The hour each phase starts, in the order they come. Night runs past midnight to dawn. */
const STARTS: [SkyPhase, number][] = [
  ['dawn', 5],
  ['day', 9],
  ['dusk', 17],
  ['night', 20],
];

export function skyPhase(now: Date): SkyPhase {
  const h = now.getHours();
  let phase: SkyPhase = 'night';
  for (const [p, start] of STARTS) if (h >= start) phase = p;
  return phase;
}

/** Milliseconds until the light next changes, so the scene can wait for exactly that. */
export function msUntilNextPhase(now: Date): number {
  const h = now.getHours();
  const next = STARTS.find(([, start]) => start > h);
  const at = new Date(now);
  if (next) at.setHours(next[1], 0, 0, 0);
  else {
    at.setDate(at.getDate() + 1);
    at.setHours(STARTS[0][1], 0, 0, 0);
  }
  return Math.max(1000, at.getTime() - now.getTime());
}

export interface SkyLook {
  /** The washi the scene is painted on, and the mist, which is the same paper showing through. */
  ground: string;
  water: string;
  /** Sumi: the hills, the heron, the crane. */
  ink: string;
  /** The one warm mark: sun, or moon at night. */
  sun: string;
  /** Where the sun sits, in the scene's 996 × 560 drawing. */
  sunX: number;
  sunY: number;
  text: string;
  muted: string;
  /**
   * How much denser the wash is laid. Ink on dark paper barely shows at the
   * strength that reads on light paper, so the dark looks lay it thicker.
   */
  wash: number;
}

const LIGHT: Record<SkyPhase, SkyLook> = {
  dawn: { ground: '#F3ECE6', water: '#EDE3DC', ink: '#3B3A44', sun: '#E7907F', sunX: 170, sunY: 300, text: '#25242B', muted: '#5F5A61', wash: 1 },
  day: { ground: '#F4F1E8', water: '#ECE8DC', ink: '#22251F', sun: '#C8372D', sunX: 820, sunY: 120, text: '#1A1A18', muted: '#55554F', wash: 1 },
  dusk: { ground: '#F1E4D3', water: '#E9D8C4', ink: '#2C2420', sun: '#D9662B', sunX: 800, sunY: 280, text: '#22180F', muted: '#5E4C3D', wash: 1 },
  night: { ground: '#16213A', water: '#202C48', ink: '#05080F', sun: '#F3E6C4', sunX: 820, sunY: 110, text: '#F6EEDC', muted: '#B9C0D2', wash: 1.9 },
};

/**
 * In dark mode every phase is painted like night: a deep ground with the ink
 * darker still, so the scene sits in a dark window instead of glaring out of
 * it. The phase still shows, in the ground's tint and the sun's colour and place.
 */
const DARK: Record<SkyPhase, SkyLook> = {
  dawn: { ...LIGHT.dawn, ground: '#2A2330', water: '#372E3D', ink: '#0B090E', text: '#F3EAE6', muted: '#C2B6BE', wash: 1.9 },
  day: { ...LIGHT.day, ground: '#1F2420', water: '#2C322D', ink: '#080A08', sun: '#E0574B', text: '#EDEDE6', muted: '#B5B8AE', wash: 1.9 },
  dusk: { ...LIGHT.dusk, ground: '#2D2119', water: '#3B2C21', ink: '#0C0805', sun: '#E57A3E', text: '#F5E9DC', muted: '#C9B5A2', wash: 1.9 },
  night: LIGHT.night,
};

export function skyLook(phase: SkyPhase, scheme: Scheme): SkyLook {
  return (scheme === 'dark' ? DARK : LIGHT)[phase];
}

export const HEADLINES: Record<SkyPhase, string> = {
  dawn: 'Nothing due yet. The day is unwritten.',
  day: 'All clear. Enjoy the afternoon.',
  dusk: 'Everything for today is done.',
  night: 'Done for today. Rest well.',
};

/** The line under the headline. */
export function doneLine(doneToday: number): string {
  if (doneToday === 0) return 'Nothing was due. The heron stays until something is.';
  const n = doneToday === 1 ? 'One task' : `${doneToday} tasks`;
  return `${n} done. The heron stays until something new is due.`;
}
