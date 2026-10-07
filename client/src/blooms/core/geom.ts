/** A track sampled every SAMPLE units: positions, directions and the distance travelled. */
export interface Track {
  xs: Float32Array;
  ys: Float32Array;
  /** direction of travel at each sample, radians */
  as: Float32Array;
  length: number;
  /** the polyline with rounded corners, for drawing */
  points: [number, number][];
}

export const SAMPLE = 2;

/** Rounds every corner of a polyline with an arc (radius limited by the neighbouring segments). */
export function roundCorners(pts: [number, number][], radius: number): [number, number][] {
  if (pts.length < 3) return pts.slice();
  const out: [number, number][] = [pts[0]!];
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1]!;
    const [cx, cy] = pts[i]!;
    const [nx, ny] = pts[i + 1]!;
    const l1 = Math.hypot(cx - px, cy - py);
    const l2 = Math.hypot(nx - cx, ny - cy);
    const r = Math.min(radius, l1 / 2, l2 / 2);
    const ax = cx + ((px - cx) / l1) * r;
    const ay = cy + ((py - cy) / l1) * r;
    const bx = cx + ((nx - cx) / l2) * r;
    const by = cy + ((ny - cy) / l2) * r;
    // a quadratic Bézier from a through the corner to b
    const n = 10;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const u = 1 - t;
      out.push([u * u * ax + 2 * u * t * cx + t * t * bx, u * u * ay + 2 * u * t * cy + t * t * by]);
    }
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

export function buildTrack(raw: [number, number][], radius = 46): Track {
  const points = roundCorners(raw, radius);
  // total length
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  const n = Math.ceil(length / SAMPLE) + 1;
  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  const as = new Float32Array(n);
  let seg = 1;
  let segStart = 0;
  let segLen = Math.hypot(points[1]![0] - points[0]![0], points[1]![1] - points[0]![1]);
  for (let i = 0; i < n; i++) {
    const d = Math.min(length, i * SAMPLE);
    while (d > segStart + segLen && seg < points.length - 1) {
      segStart += segLen;
      seg++;
      segLen = Math.hypot(points[seg]![0] - points[seg - 1]![0], points[seg]![1] - points[seg - 1]![1]);
    }
    const [ax, ay] = points[seg - 1]!;
    const [bx, by] = points[seg]!;
    const t = segLen > 0 ? (d - segStart) / segLen : 0;
    xs[i] = ax + (bx - ax) * t;
    ys[i] = ay + (by - ay) * t;
    as[i] = Math.atan2(by - ay, bx - ax);
  }
  return { xs, ys, as, length, points };
}

export function reverseTrack(t: Track): Track {
  return buildTrack(t.points.slice().reverse(), 0);
}

/** position on the track `d` units from its start */
export function trackAt(t: Track, d: number): { x: number; y: number; a: number } {
  const f = Math.max(0, Math.min(t.length, d)) / SAMPLE;
  const i = Math.min(t.xs.length - 2, Math.floor(f));
  const k = f - i;
  return { x: t.xs[i]! + (t.xs[i + 1]! - t.xs[i]!) * k, y: t.ys[i]! + (t.ys[i + 1]! - t.ys[i]!) * k, a: t.as[i]! };
}

/** distance from a point to the nearest part of the track */
export function distToTrack(t: Track, x: number, y: number): number {
  let best = Infinity;
  // a coarse pass every 8 samples, then a fine one near the best
  let bi = 0;
  for (let i = 0; i < t.xs.length; i += 8) {
    const d = (t.xs[i]! - x) ** 2 + (t.ys[i]! - y) ** 2;
    if (d < best) {
      best = d;
      bi = i;
    }
  }
  for (let i = Math.max(0, bi - 10); i < Math.min(t.xs.length, bi + 10); i++) {
    const d = (t.xs[i]! - x) ** 2 + (t.ys[i]! - y) ** 2;
    if (d < best) best = d;
  }
  // local minima elsewhere on a winding track: one more coarse check is enough for placement
  return Math.sqrt(best);
}

/** every sample of the track within `r` of a point, as distances along it */
export function trackPointsNear(t: Track, x: number, y: number, r: number): number[] {
  const out: number[] = [];
  const r2 = r * r;
  for (let i = 0; i < t.xs.length; i += 3) if ((t.xs[i]! - x) ** 2 + (t.ys[i]! - y) ** 2 <= r2) out.push(i * SAMPLE);
  return out;
}

export function pointInPoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!;
    const [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** squared distance from a point to a segment */
export function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + dx * t - px;
  const qy = ay + dy * t - py;
  return qx * qx + qy * qy;
}

/** a small deterministic random generator (maps, decorations) */
export function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

export const angleTo = (ax: number, ay: number, bx: number, by: number) => Math.atan2(by - ay, bx - ax);
