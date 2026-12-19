type Point = [number, number];
const PI = Math.PI;
const length = Math.hypot(437, 649);
const tilt = Math.atan2(437, 649);
const half = length / 2;
const crease = length * (1 - Math.SQRT1_2);

function step(t: number, start: number, end: number) {
  'worklet';
  const u = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return u * u * (3 - 2 * u);
}

function mix(a: Point, b: Point, t: number): Point {
  'worklet';
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function rotate([x, y]: Point, angle: number): Point {
  'worklet';
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  return [x * c - y * s, x * s + y * c];
}

// Project a rigid flap rotating about a crease onto the paper plane.
// The distance along the crease stays fixed, only the perpendicular part changes.
function hinge(p: Point, a: Point, b: Point, turn: number): Point {
  'worklet';
  const x = b[0] - a[0];
  const y = b[1] - a[1];
  const u = ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y);
  return mix([a[0] + x * u, a[1] + y * u], p, Math.cos(PI * turn));
}

function polygon(...points: Point[]) {
  'worklet';
  return 'M' + points.map(([x, y]) => x.toFixed(2) + ' ' + y.toFixed(2)).join('L') + 'Z';
}

// The wing runs up the middle of the open sheet. Measure the neck and
// beak from its bottom point in the app icon's 1024-point coordinates.
function local(x: number, y: number) {
  'worklet';
  return rotate([x - 432, y - 868], -tilt);
}

/** One set of paths for the small progress ring and the full-size reveal. */
export function craneFrame(t: number) {
  'worklet';
  if (t < 0.56) {
    const turn = Math.max(0, (t - 0.39) / 0.17);
    const angle = -0.6 * (1 - step(t, 0, 0.21));
    const project = ([x, y]: Point) => rotate([x * Math.cos(PI * turn / 2), y], angle);
    const top: Point = [0, -half];
    const tip = project(top);
    const bottom = project([0, half]);
    const left: Point = [-crease, half - crease];
    const right: Point = [crease, half - crease];
    const l = project(left);
    const r = project(right);
    return {
      wing: polygon(tip, l, bottom),
      chest: polygon(tip, r, bottom),
      flap: polygon(tip, l, project(hinge([-half, 0], left, top, step(t, 0.12, 0.31)))),
      light: polygon(tip, r, project(hinge([half, 0], right, top, step(t, 0.19, 0.39)))),
    };
  }

  // As the sheet comes out of the turn its two halves overlap. The
  // tucked-in neck swings out first, then the beak makes the last fold.
  const open = Math.sin(PI / 2 * Math.min(1, (t - 0.56) / 0.15));
  const neck = step(t, 0.66, 0.9);
  const head = step(t, 0.81, 0.98);
  const sweep = step(t, 0.6, 0.95);
  const axis = mix([-176, -229], local(393, 625), neck);
  const pivot = mix([0, half], rotate([-65, 320], -tilt), sweep);
  const project = ([x, y]: Point) => rotate([pivot[0] + x * open, pivot[1] + y], tilt * sweep);
  const unfold = (p: Point) => project(hinge(p, [0, 0], axis, 1 - neck));
  const crown = local(250, 457);
  const chin = local(227, 498);
  const beak = (x: number, y: number) => unfold(hinge(local(x, y), crown, chin, 1 - head));
  const v = project([0, 0]);
  const tip = project([0, -length]);
  const joint = project(mix([-crease, -crease], axis, open));
  const a = unfold(crown);
  const b = unfold(local(290, 695));
  const j = unfold(chin);
  const p = beak(128, 536);
  const g = beak(200, 495);
  const h = beak(212, 448);
  return {
    wing: polygon(v, joint, tip),
    rim: polygon(v, project([6, -3]), tip),
    seam: polygon(v, joint, mix(joint, tip, 0.08)),
    neck: polygon(a, j, unfold(local(249, 651)), v),
    chest: polygon(b, v, joint),
    flap: polygon(a, b, joint),
    shade: polygon(p, j, a),
    light: polygon(p, g, h),
    crown: polygon(h, a, g),
  };
}
