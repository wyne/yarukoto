import React, { memo, useId } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Svg, { Circle, Defs, G, Path, Pattern, Rect } from 'react-native-svg';
import type { PaperInk, PaperPattern } from '../../theme/papers';

interface Props {
  pattern: PaperPattern;
  ink: PaperInk;
  width: number | `${number}%`;
  height: number;
  /** How large the pattern's repeat is drawn; 1 is its natural size. */
  scale?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * A sheet of washi: one traditional pattern repeated across a box.
 *
 * Each pattern is a single tile handed to SVG as a `<pattern>`, so the paper
 * costs the same few shapes however wide the box is, and widening the window
 * only lays out the same tile again. Nothing here moves.
 */
export default memo(function WashiPattern({ pattern, ink, width, height, scale = 1, style }: Props) {
  const id = 'washi' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const tile = TILES[pattern];
  return (
    <Svg width={width} height={height} style={style} pointerEvents="none">
      <Defs>
        <Pattern
          id={id}
          patternUnits="userSpaceOnUse"
          width={tile.w * scale}
          height={tile.h * scale}
          viewBox={`0 0 ${tile.w} ${tile.h}`}
        >
          <Rect width={tile.w} height={tile.h} fill={ink.ground} />
          {tile.draw(ink)}
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
});

interface Tile {
  w: number;
  h: number;
  draw: (ink: PaperInk) => React.ReactNode;
}

const line = (k: PaperInk, width = 1.2) => ({
  stroke: k.ink,
  strokeOpacity: k.strength,
  strokeWidth: width,
  fill: 'none',
});

const rings = (cx: number, cy: number, radii: number[]) =>
  radii.map((r) => <Circle key={`${cx},${cy},${r}`} cx={cx} cy={cy} r={r} />);

/**
 * Hemp leaf: a lattice of triangles, each split into three by lines from its
 * corners to its centre. Worked out once, since it never changes.
 */
const ASANOHA = (() => {
  const a = 30;
  const h = (a * Math.sqrt(3)) / 2;
  let d = '';
  const seg = (p: number[], q: number[]) => {
    d += `M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
  };
  for (let row = -1; row < 4; row++) {
    for (let col = -1; col < 3; col++) {
      const x = col * a + (row % 2 ? a / 2 : 0);
      const y = row * h;
      const triangles = [
        [[x, y], [x + a, y], [x + a / 2, y + h]],
        [[x + a / 2, y + h], [x + a, y], [x + 1.5 * a, y + h]],
      ];
      for (const t of triangles) {
        const c = [(t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3];
        for (let i = 0; i < 3; i++) {
          seg(t[i], t[(i + 1) % 3]);
          seg(t[i], c);
        }
      }
    }
  }
  return { w: a, h: 2 * h, d };
})();

const TILES: Record<PaperPattern, Tile> = {
  // Overlapping fans of waves. Each row is drawn after the one above it, so
  // it lies on top, the way the pattern is printed.
  seigaiha: {
    w: 40,
    h: 20,
    draw: (k) => (
      <G fill={k.ground} stroke={k.ink} strokeOpacity={k.strength} strokeWidth={1.2}>
        {([[0, 0], [40, 0], [20, 10], [0, 20], [40, 20], [20, 30]] as const).map(([x, y]) => rings(x, y, [19, 14, 9, 4]))}
      </G>
    ),
  },
  kikko: {
    w: 24,
    h: 41.57,
    draw: (k) => (
      <Path
        d="M6 0L18 0L24 10.39L18 20.78L6 20.78L0 10.39ZM6 20.78L0 31.18L6 41.57M18 20.78L24 31.18L18 41.57M8 4L16 4L20 10.39L16 16.78L8 16.78L4 10.39Z"
        {...line(k)}
      />
    ),
  },
  asanoha: {
    w: ASANOHA.w,
    h: ASANOHA.h,
    draw: (k) => <Path d={ASANOHA.d} {...line(k, 1)} />,
  },
  shippo: {
    w: 20,
    h: 20,
    draw: (k) => (
      <G {...line(k)}>
        {([[0, 0], [20, 0], [0, 20], [20, 20], [10, 10]] as const).map(([x, y]) => (
          <Circle key={`${x},${y}`} cx={x} cy={y} r={10} />
        ))}
      </G>
    ),
  },
  uroko: {
    w: 24,
    h: 20,
    draw: (k) => (
      <>
        <Path d="M0 20L12 0L24 20Z" fill={k.ink} opacity={k.strength * 0.8} />
        <Path d="M-12 20L0 0L12 20M12 20L24 0L36 20" {...line(k)} />
      </>
    ),
  },
  kanoko: {
    w: 16,
    h: 16,
    draw: (k) => {
      const spots = [[0, 0], [16, 0], [0, 16], [16, 16], [8, 8]] as const;
      return (
        <>
          <G fill="none" stroke={k.ink} strokeOpacity={Math.min(1, k.strength * 1.3)} strokeWidth={2.2}>
            {spots.map(([x, y]) => (
              <Rect key={`${x},${y}`} x={x - 3.2} y={y - 3.2} width={6.4} height={6.4} rx={2} transform={`rotate(45 ${x} ${y})`} />
            ))}
          </G>
          <G fill={k.ink} fillOpacity={Math.min(1, k.strength * 1.6)}>
            {spots.map(([x, y]) => <Circle key={`${x},${y}`} cx={x} cy={y} r={1} />)}
          </G>
        </>
      );
    },
  },
  // Columns of arrow feathers, the second column half a feather lower.
  yagasuri: {
    w: 24,
    h: 24,
    draw: (k) => (
      <>
        <Path
          d="M0 0L6 6L12 0L12 12L6 18L0 12ZM12 12L18 18L24 12L24 24L18 30L12 24ZM12 -12L18 -6L24 -12L24 0L18 6L12 0Z"
          fill={k.ink}
          opacity={Math.min(1, k.strength * 1.1)}
        />
        <Path d="M0 12L6 18L12 12M12 0L18 6L24 0M12 0V24M0 0V24" {...line(k)} />
      </>
    ),
  },
  ichimatsu: {
    w: 24,
    h: 24,
    draw: (k) => (
      <G fill={k.ink} opacity={k.strength * 0.8}>
        <Rect width={12} height={12} />
        <Rect x={12} y={12} width={12} height={12} />
      </G>
    ),
  },
};
