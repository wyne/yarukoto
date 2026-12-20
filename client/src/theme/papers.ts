import { LIST_COLORS, type Scheme } from './colors';

/**
 * The traditional patterns a list's paper can carry. Each is drawn by
 * `components/washi/WashiPattern`.
 */
export type PaperPattern =
  | 'kikko'
  | 'seigaiha'
  | 'asanoha'
  | 'shippo'
  | 'uroko'
  | 'kanoko'
  | 'yagasuri'
  | 'ichimatsu';

export interface Paper {
  pattern: PaperPattern;
  /** Its name in Japanese, romanised. */
  name: string;
  kanji: string;
  /** What the pattern shows, in English. */
  meaning: string;
  /** What it is traditionally worn for, as the picker says it. */
  wish: string;
}

/**
 * The paper is the colour: each of the eight list colours comes with exactly
 * one paper, so choosing one chooses the other.
 *
 * That is why a list stores nothing new. Its `color` already names its paper,
 * so the paper syncs wherever the colour does, a server needs nothing to keep
 * it, and an app that predates papers still shows the same list in the same
 * colour. A colour outside this table, from a hand-edited database or a future
 * palette, has no paper and its list is shown plain.
 */
export const PAPERS: Record<(typeof LIST_COLORS)[number], Paper> = {
  '#2E62D9': { pattern: 'kikko', name: 'Kikkō', kanji: '亀甲', meaning: 'Tortoiseshell', wish: 'for a long life' },
  '#0E8A8A': { pattern: 'seigaiha', name: 'Seigaiha', kanji: '青海波', meaning: 'Blue sea waves', wish: 'for calm that keeps coming' },
  '#1E7A3C': { pattern: 'asanoha', name: 'Asanoha', kanji: '麻の葉', meaning: 'Hemp leaf', wish: 'for growing straight and fast' },
  '#DB8A00': { pattern: 'shippo', name: 'Shippō', kanji: '七宝', meaning: 'Seven treasures', wish: 'for links that last' },
  '#C22B23': { pattern: 'uroko', name: 'Uroko', kanji: '鱗', meaning: 'Scales', wish: 'for protection' },
  '#C2317F': { pattern: 'kanoko', name: 'Kanoko', kanji: '鹿の子', meaning: 'Fawn spots', wish: 'for something new' },
  '#8A5FD6': { pattern: 'yagasuri', name: 'Yagasuri', kanji: '矢絣', meaning: 'Arrow feathers', wish: 'for aiming true' },
  '#55554F': { pattern: 'ichimatsu', name: 'Ichimatsu', kanji: '市松', meaning: 'Checks', wish: 'for going on and on' },
};

export function paperFor(color: string | undefined): Paper | undefined {
  if (!color) return undefined;
  return (PAPERS as Record<string, Paper | undefined>)[color.toUpperCase()];
}

/** The colours a paper is printed in, for one scheme. */
export interface PaperInk {
  /** The paper itself. */
  ground: string;
  /** The pattern printed on it. */
  ink: string;
  /** How strongly the pattern is printed. */
  strength: number;
}

/**
 * Light paper is the colour washed nearly to white with the pattern printed in
 * the colour itself. Dark paper is dyed deep, and its pattern is printed in a
 * lifted shade, since the colour at full strength would sink into the ground.
 */
export function paperInk(color: string, scheme: Scheme): PaperInk {
  return scheme === 'dark'
    ? { ground: mix(color, '#1C1C1A', 0.84), ink: mix(color, '#FFFFFF', 0.3), strength: 0.3 }
    : { ground: mix(color, '#FFFFFF', 0.88), ink: color, strength: 0.28 };
}

/** `a` moved toward `b` by `t`, for two `#RRGGBB` colours. */
export function mix(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  let out = '#';
  for (let i = 0; i < 3; i++) {
    const v = Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t);
    out += v.toString(16).padStart(2, '0').toUpperCase();
  }
  return out;
}
