import type { Scheme } from '../../theme/colors';
import type { SeasonScene } from './solarTerms';

/**
 * The drawings behind the Plan header, one for each stretch of the year.
 *
 * Everything is laid out in a 480 × 120 box that hangs from the header's right
 * edge, so the left side, where the title is, stays plain. Branches come in
 * from the top right corner, as if from a tree just out of frame.
 */
export const ART_W = 480;
export const ART_H = 120;

export interface StillShape {
  kind: 'stroke' | 'fill';
  d: string;
  color: string;
  width?: number;
  opacity?: number;
}

/**
 * Something that moves. Its position comes from one clock shared by the whole
 * scene; `laps` is how many trips it makes per turn of that clock, a whole
 * number so the loop has no seam.
 */
export interface Mote {
  motion: 'fall' | 'rise' | 'wander' | 'glide' | 'pulse';
  x: number;
  y: number;
  /** Where in its trip it starts, 0–1. Also where it rests under Reduce Motion. */
  phase: number;
  laps: number;
  /** Side-to-side sway, in box units. */
  sway: number;
  color: string;
  /** A dot of this radius, or this outline drawn around the mote's centre. */
  r?: number;
  shape?: readonly number[];
  opacity?: number;
}

export interface Scene {
  /** The wash that rises behind the drawing toward the right edge. */
  tint: string;
  still: StillShape[];
  motes: Mote[];
  /** Grass that bends with the clock. Each blade is [root x, height, lean]. */
  blades?: { color: string; width: number; blades: [number, number, number][]; plume?: string };
}

const TAU = Math.PI * 2;

/** An outline made of `n` points around the origin, alternating between two radii. */
function star(n: number, outer: number, inner: number, squash = 1): number[] {
  const points: number[] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? inner : outer;
    const a = (i / (n * 2)) * TAU - Math.PI / 2;
    points.push(Math.cos(a) * r, Math.sin(a) * r * squash);
  }
  return points;
}

const PETAL = star(4, 3.6, 3, 0.55);
const MAPLE = star(5, 7, 2.6);
const SMALL_MAPLE = star(5, 5, 1.9);

function polygon(points: readonly number[], x: number, y: number): string {
  let d = '';
  for (let i = 0; i < points.length; i += 2) d += (i ? 'L' : 'M') + (x + points[i]).toFixed(1) + ' ' + (y + points[i + 1]).toFixed(1);
  return d + 'Z';
}

/** Five round petals around a point, as one path. */
function blossom(x: number, y: number, r: number): string {
  let d = '';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU - Math.PI / 2;
    const cx = x + Math.cos(a) * r * 0.62;
    const cy = y + Math.sin(a) * r * 0.62;
    const pr = r * 0.48;
    d += `M${(cx - pr).toFixed(1)} ${cy.toFixed(1)}a${pr} ${pr} 0 1 0 ${(pr * 2).toFixed(1)} 0a${pr} ${pr} 0 1 0 ${(-pr * 2).toFixed(1)} 0`;
  }
  return d;
}

function circle(x: number, y: number, r: number): string {
  return `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;
}

/** Tufts of needles along a pine branch. */
function needles(points: [number, number][]): string {
  const angles = [200, 160, 235, 125, 265];
  let d = '';
  for (const [x, y] of points) {
    for (const deg of angles) {
      const a = (deg * Math.PI) / 180;
      d += `M${x} ${y}l${(Math.cos(a) * 15).toFixed(1)} ${(Math.sin(a) * 15).toFixed(1)}`;
    }
  }
  return d;
}

/** A soft heap of snow resting on a twig. */
function snowCap(x: number, y: number, w: number): string {
  return `M${x - w / 2} ${y}q${w / 2} ${-w * 0.42} ${w} ${-w * 0.08}q${-w / 2} ${w * 0.2} ${-w} ${w * 0.08}z`;
}

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function scatter(
  count: number,
  seed: number,
  make: (rand: () => number, i: number) => Mote,
): Mote[] {
  const rand = seeded(seed);
  return Array.from({ length: count }, (_, i) => make(rand, i));
}

function leaf(x: number, y: number, rot: number, points: readonly number[]): string {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const turned: number[] = [];
  for (let i = 0; i < points.length; i += 2) {
    turned.push(points[i] * c - points[i + 1] * s, points[i] * s + points[i + 1] * c);
  }
  return polygon(turned, x, y);
}

function snow(dark: boolean): Scene {
  const ink = dark ? '#8C9599' : '#26282A';
  const pine = dark ? '#5E7D6C' : '#2F4A3E';
  const white = dark ? '#E8EEF0' : '#FFFFFF';
  return {
    tint: dark ? '#1E2629' : '#E2E8EA',
    still: [
      { kind: 'fill', d: 'M0 120 C120 119 180 110 260 104 C340 97 410 102 480 92 V120Z', color: dark ? '#263034' : '#D4DCDF' },
      { kind: 'stroke', d: 'M480 4 C430 16 380 26 320 54 C292 66 266 74 236 78', color: ink, width: 6 },
      { kind: 'stroke', d: 'M392 26 C382 46 366 60 344 84', color: ink, width: 3.5 },
      {
        kind: 'stroke',
        d: needles([[238, 78], [264, 72], [292, 64], [320, 54], [350, 40], [344, 84], [360, 64], [410, 20], [450, 10]]),
        color: pine,
        width: 1.8,
        opacity: 0.9,
      },
      {
        kind: 'fill',
        d: [snowCap(244, 74, 26), snowCap(296, 60, 32), snowCap(352, 36, 34), snowCap(416, 16, 36), snowCap(350, 80, 22)].join(''),
        color: white,
      },
    ],
    motes: scatter(16, 7, (rand) => ({
      motion: 'fall',
      x: rand() * 500,
      y: 0,
      phase: rand(),
      laps: 5 + Math.floor(rand() * 3),
      sway: 4 + rand() * 6,
      r: 1.2 + rand() * 1.4,
      color: white,
      opacity: 0.95,
    })),
  };
}

function cherry(dark: boolean): Scene {
  const ink = dark ? '#9C8486' : '#3B2A2A';
  const bloom = dark ? '#D98E99' : '#F2B8BE';
  const deep = dark ? '#E9A3AE' : '#E58B98';
  return {
    tint: dark ? '#2B2224' : '#F6E5E7',
    still: [
      { kind: 'stroke', d: 'M480 4 C430 18 398 30 350 56 C330 66 310 72 288 74 M404 28 C398 48 388 62 370 84', color: ink, width: 4.5 },
      {
        kind: 'fill',
        d: [blossom(350, 52, 9), blossom(318, 68, 8), blossom(290, 70, 7), blossom(372, 82, 8), blossom(430, 16, 9), blossom(398, 36, 7), blossom(460, 10, 6)].join(''),
        color: bloom,
      },
      { kind: 'fill', d: [circle(350, 52, 1.8), circle(318, 68, 1.6), circle(372, 82, 1.6), circle(430, 16, 1.8)].join(''), color: deep },
    ],
    motes: scatter(9, 11, (rand) => ({
      motion: 'fall',
      x: 60 + rand() * 420,
      y: 0,
      phase: rand(),
      laps: 4 + Math.floor(rand() * 2),
      sway: 10 + rand() * 10,
      shape: PETAL,
      color: deep,
    })),
  };
}

function plum(dark: boolean): Scene {
  const ink = dark ? '#998A8F' : '#3A2C30';
  const red = dark ? '#E07A8C' : '#D9566B';
  const white = dark ? '#F1E6EA' : '#FFFFFF';
  return {
    tint: dark ? '#29232A' : '#F0E7EC',
    still: [
      { kind: 'stroke', d: 'M480 10 L432 24 L402 48 L356 58 L326 82 M432 24 L414 6 M402 48 L396 76', color: ink, width: 4.5 },
      { kind: 'fill', d: [blossom(356, 58, 8), blossom(414, 8, 7), blossom(326, 80, 7)].join(''), color: white },
      { kind: 'fill', d: [blossom(400, 46, 7), blossom(396, 74, 6), blossom(452, 18, 6)].join(''), color: red },
      { kind: 'fill', d: [circle(380, 52, 2.4), circle(344, 66, 2.2), circle(424, 34, 2.2)].join(''), color: red },
    ],
    motes: scatter(6, 3, (rand) => ({
      motion: 'fall',
      x: 120 + rand() * 360,
      y: 0,
      phase: rand(),
      laps: 3 + Math.floor(rand() * 2),
      sway: 8 + rand() * 8,
      shape: PETAL,
      color: rand() > 0.5 ? red : white,
    })),
  };
}

function leaves(dark: boolean): Scene {
  const ink = dark ? '#8F9A88' : '#3A3A2C';
  const green = dark ? '#7DB868' : '#6FA35A';
  const fresh = dark ? '#A6D38F' : '#9BC77F';
  const spots: [number, number, number, boolean][] = [
    [356, 42, -0.4, true], [384, 30, 0.3, false], [330, 52, 0.8, false], [420, 22, -0.2, true],
    [402, 52, 0.5, true], [452, 14, 0.1, false], [372, 64, -0.7, false],
  ];
  return {
    tint: dark ? '#1E2A22' : '#E4EEDF',
    still: [
      { kind: 'stroke', d: 'M480 0 C444 22 408 32 360 42 C346 45 334 50 322 56 M420 24 C414 40 404 52 394 62', color: ink, width: 3.5 },
      { kind: 'fill', d: spots.filter((s) => s[3]).map(([x, y, r]) => leaf(x, y, r, MAPLE)).join(''), color: green },
      { kind: 'fill', d: spots.filter((s) => !s[3]).map(([x, y, r]) => leaf(x, y, r, MAPLE)).join(''), color: fresh },
    ],
    motes: scatter(10, 5, (rand) => ({
      motion: 'rise',
      x: rand() * 480,
      y: 0,
      phase: rand(),
      laps: 2 + Math.floor(rand() * 2),
      sway: 6 + rand() * 6,
      r: 0.9 + rand() * 0.9,
      color: dark ? '#E9F3C8' : '#FFFFFF',
      opacity: 0.8,
    })),
  };
}

function fireflies(dark: boolean): Scene {
  const glow = dark ? '#E8E58A' : '#C9B200';
  const blades: [number, number, number][] = [];
  const rand = seeded(19);
  for (let i = 0; i < 22; i++) blades.push([200 + rand() * 280, 40 + rand() * 50, (rand() - 0.5) * 30]);
  return {
    tint: dark ? '#16211D' : '#DFE6DB',
    still: [],
    blades: { color: dark ? '#3F5A45' : '#7C9A72', width: 2, blades },
    motes: scatter(9, 23, (rand) => ({
      motion: 'wander',
      x: 200 + rand() * 270,
      y: 24 + rand() * 70,
      phase: rand(),
      laps: 2 + Math.floor(rand() * 2),
      sway: 10 + rand() * 10,
      r: 1.6 + rand() * 1.2,
      color: glow,
    })),
  };
}

function clouds(dark: boolean): Scene {
  const cloud = dark ? '#3A4852' : '#FFFFFF';
  const sea = dark ? '#4E6A7A' : '#8FB3C6';
  const puffs = [[0, 0, 14], [16, -6, 16], [34, 0, 13], [-14, 4, 9], [48, 5, 9]] as const;
  const motes: Mote[] = [];
  const banks: [number, number, number][] = [[0, 44, 0.15], [0, 70, 0.6], [0, 30, 0.85]];
  for (const [, y, phase] of banks) {
    for (const [dx, dy, r] of puffs) {
      motes.push({ motion: 'glide', x: dx, y: y + dy, phase, laps: 1, sway: 0, r, color: cloud });
    }
  }
  return {
    tint: dark ? '#1B252C' : '#E1EDF3',
    still: [
      { kind: 'fill', d: circle(420, 40, 16), color: dark ? '#E07856' : '#E0603A' },
      { kind: 'stroke', d: 'M180 106 q12 -5 24 0 t24 0 t24 0 M300 112 q12 -5 24 0 t24 0 t24 0 t24 0 M260 100 q10 -4 20 0 t20 0', color: sea, width: 1.8 },
    ],
    motes,
  };
}

function grass(dark: boolean): Scene {
  const blades: [number, number, number][] = [];
  const rand = seeded(29);
  for (let i = 0; i < 12; i++) blades.push([230 + rand() * 250, 60 + rand() * 40, -10 - rand() * 22]);
  return {
    tint: dark ? '#24231E' : '#EEEADD',
    still: [{ kind: 'fill', d: circle(380, 38, 22), color: dark ? '#E9E1C6' : '#FFFFFF' }],
    blades: { color: dark ? '#8E8466' : '#8A7B55', width: 1.6, blades, plume: dark ? '#B5A57D' : '#C9B98F' },
    motes: [],
  };
}

function maple(dark: boolean): Scene {
  const ink = dark ? '#9A8A7E' : '#3B2A22';
  const red = dark ? '#D9603F' : '#C8452D';
  const amber = dark ? '#E0A040' : '#DB8A00';
  return {
    tint: dark ? '#2A221B' : '#F3E7D7',
    still: [
      { kind: 'stroke', d: 'M480 0 C444 28 412 38 366 44 M430 24 C424 42 414 54 400 66', color: ink, width: 4 },
      { kind: 'fill', d: [leaf(366, 50, 0.3, MAPLE), leaf(400, 72, -0.2, MAPLE), leaf(452, 18, 0.6, MAPLE)].join(''), color: red },
      { kind: 'fill', d: [leaf(386, 40, -0.5, SMALL_MAPLE), leaf(422, 32, 0.2, SMALL_MAPLE)].join(''), color: amber },
    ],
    motes: scatter(6, 13, (rand, i) => ({
      motion: 'fall',
      x: 100 + rand() * 360,
      y: 0,
      phase: rand(),
      laps: 2 + Math.floor(rand() * 2),
      sway: 14 + rand() * 10,
      shape: i % 2 ? SMALL_MAPLE : MAPLE,
      color: i % 3 ? red : amber,
    })),
  };
}

const builders: Record<SeasonScene, (dark: boolean) => Scene> = {
  plum, cherry, leaves, fireflies, clouds, grass, maple, snow,
};

export function sceneFor(scene: SeasonScene, scheme: Scheme): Scene {
  return builders[scene](scheme === 'dark');
}
