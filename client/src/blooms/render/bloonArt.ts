import { BLOONS } from '../core/bloons';
import type { BloonKind } from '../core/types';

/** lighter and darker shades of a colour for the gradients */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (k >= 0) {
    r += (255 - r) * k;
    g += (255 - g) * k;
    b += (255 - b) * k;
  } else {
    r *= 1 + k;
    g *= 1 + k;
    b *= 1 + k;
  }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

const RAINBOW = ['#e8352e', '#ff8a2a', '#ffd51e', '#4cbf2a', '#2f8cf0', '#9c3fe0'];

function bodyPath(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 0.86, r, 0, 0, Math.PI * 2);
}

function camoPattern(ctx: CanvasRenderingContext2D, r: number) {
  const blots = [
    [-0.4, -0.3, 0.35, '#4f6b2a'],
    [0.3, -0.5, 0.3, '#7a6a3a'],
    [0.35, 0.2, 0.38, '#3a5a22'],
    [-0.3, 0.45, 0.3, '#6a5a2a'],
    [0, 0, 0.25, '#5a7a32'],
  ] as const;
  for (const [x, y, s, c] of blots) {
    ctx.fillStyle = c;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.ellipse(x * r, y * r, s * r, s * r * 0.75, x * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** A plain (not blimp) bloon drawn around (0, 0) in world units. `stage` = ceramic cracks, 0–3. */
export function paintBloon(ctx: CanvasRenderingContext2D, kind: BloonKind, camo: boolean, regrow: boolean, fort: boolean, stage: number) {
  const d = BLOONS[kind];
  const r = d.r;
  // knot
  ctx.fillStyle = shade(kind === 'rainbow' ? '#9c3fe0' : kind === 'zebra' ? '#222226' : d.color, -0.25);
  ctx.beginPath();
  ctx.moveTo(-r * 0.18, r * 0.95);
  ctx.lineTo(r * 0.18, r * 0.95);
  ctx.lineTo(0, r * 1.25);
  ctx.closePath();
  ctx.fill();
  ctx.save();
  bodyPath(ctx, r);
  ctx.clip();
  if (kind === 'rainbow') {
    for (let i = 0; i < RAINBOW.length; i++) {
      ctx.fillStyle = RAINBOW[i]!;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * (1 - i * 0.15), r * 1.1 * (1 - i * 0.15), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === 'zebra') {
    ctx.fillStyle = '#f4f6f8';
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.fillStyle = '#222226';
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(-r, i * r * 0.33 - r * 0.1);
      ctx.quadraticCurveTo(0, i * r * 0.33 + r * 0.15, r, i * r * 0.33 - r * 0.1);
      ctx.lineTo(r, i * r * 0.33 + r * 0.04);
      ctx.quadraticCurveTo(0, i * r * 0.33 + r * 0.29, -r, i * r * 0.33 + r * 0.04);
      ctx.fill();
    }
  } else {
    const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.1);
    const base = kind === 'lead' ? '#8a92a2' : d.color;
    g.addColorStop(0, shade(base, kind === 'black' ? 0.35 : 0.45));
    g.addColorStop(0.55, base);
    g.addColorStop(1, shade(base, kind === 'white' ? -0.2 : -0.35));
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r * 1.1, r * 2, r * 2.2);
    if (kind === 'ceramic') {
      // ribs of a clay pot and cracks as it takes damage
      ctx.strokeStyle = 'rgba(80,40,10,0.45)';
      ctx.lineWidth = 1.4;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.ellipse(0, i * r * 0.45, r * 0.9, r * 0.18, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(40,20,5,0.8)';
      ctx.lineWidth = 1.2;
      const cracks = [
        [-0.5, -0.6, -0.1, -0.1, -0.3, 0.3],
        [0.5, -0.4, 0.15, 0.05, 0.45, 0.5],
        [-0.1, 0.7, 0.1, 0.2, -0.4, -0.2],
      ];
      for (let i = 0; i < stage && i < cracks.length; i++) {
        const c = cracks[i]!;
        ctx.beginPath();
        ctx.moveTo(c[0]! * r, c[1]! * r);
        ctx.lineTo(c[2]! * r, c[3]! * r);
        ctx.lineTo(c[4]! * r, c[5]! * r);
        ctx.stroke();
      }
    }
    if (kind === 'lead') {
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(-r * 0.6, -r * 0.2, r * 1.2, r * 0.12);
    }
  }
  if (camo) camoPattern(ctx, r);
  if (fort) {
    ctx.strokeStyle = '#c9ccd2';
    ctx.lineWidth = r * 0.22;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.95, r * 0.25, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#6b707a';
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(-r * 0.6 + i * r * 0.4, 0, r * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
  // highlight
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.35, -r * 0.45, r * 0.18, r * 0.28, -0.5, 0, Math.PI * 2);
  ctx.fill();
  // outline
  bodyPath(ctx, r);
  ctx.strokeStyle = kind === 'white' || kind === 'zebra' ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  if (regrow) {
    // the regrow mark: a pink outline with little leaves
    ctx.strokeStyle = '#ff5fa8';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([3, 2.5]);
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.86 + 2.2, r + 2.2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ff5fa8';
    ctx.beginPath();
    ctx.moveTo(0, -r - 6);
    ctx.lineTo(4, -r - 1);
    ctx.lineTo(-4, -r - 1);
    ctx.closePath();
    ctx.fill();
  }
}

/** sprites of plain bloons per look and scale: drawImage is much faster than paths for hundreds of bloons */
export class BloonSprites {
  private cache = new Map<string, { c: HTMLCanvasElement; s: number }>();
  constructor(private px: number) {}

  setScale(px: number) {
    if (Math.abs(px - this.px) > 0.001) {
      this.px = px;
      this.cache.clear();
    }
  }

  get(kind: BloonKind, camo: boolean, regrow: boolean, fort: boolean, stage: number) {
    const key = `${kind}${camo ? 'c' : ''}${regrow ? 'r' : ''}${fort ? 'f' : ''}${stage}`;
    let e = this.cache.get(key);
    if (!e) {
      const r = BLOONS[kind].r;
      const half = (r + 8) * this.px;
      const c = document.createElement('canvas');
      c.width = c.height = Math.ceil(half * 2);
      const ctx = c.getContext('2d')!;
      ctx.translate(c.width / 2, c.height / 2);
      ctx.scale(this.px, this.px);
      paintBloon(ctx, kind, camo, regrow, fort, stage);
      e = { c, s: c.width / this.px };
      this.cache.set(key, e);
    }
    return e;
  }
}

/** a blimp, pointing along +x, around (0, 0); `t` = null leaves the propeller out (sprites draw it live) */
export function paintBlimp(ctx: CanvasRenderingContext2D, kind: BloonKind, frac: number, fort: boolean, camo: boolean, t: number | null) {
  const d = BLOONS[kind];
  const r = d.r;
  const L = r * 1.35;
  const H = r * 0.82;
  const base = kind === 'zomg' ? '#2f8f3a' : kind === 'ddt' ? '#3a3f48' : d.color;
  // fins at the tail
  ctx.fillStyle = shade(base, -0.35);
  ctx.beginPath();
  ctx.moveTo(-L * 0.7, 0);
  ctx.lineTo(-L * 1.15, -H * 1.05);
  ctx.lineTo(-L * 0.95, -H * 0.2);
  ctx.closePath();
  ctx.moveTo(-L * 0.7, 0);
  ctx.lineTo(-L * 1.15, H * 1.05);
  ctx.lineTo(-L * 0.95, H * 0.2);
  ctx.closePath();
  ctx.fill();
  // body
  const g = ctx.createLinearGradient(0, -H, 0, H);
  g.addColorStop(0, shade(base, 0.35));
  g.addColorStop(0.45, base);
  g.addColorStop(1, shade(base, -0.4));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.ellipse(0, 0, L, H, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, L, H, 0, 0, Math.PI * 2);
  ctx.clip();
  // stripes and panels
  ctx.fillStyle = kind === 'zomg' ? '#1a1a1f' : kind === 'bad' ? '#3a1a5a' : 'rgba(255,255,255,0.2)';
  ctx.fillRect(-L * 0.25, -H, L * 0.12, H * 2);
  ctx.fillRect(L * 0.25, -H, L * 0.12, H * 2);
  if (camo || kind === 'ddt') {
    ctx.save();
    ctx.scale(L / r, H / r);
    camoPattern(ctx, r);
    ctx.restore();
  }
  if (fort) {
    ctx.fillStyle = 'rgba(200,204,210,0.8)';
    ctx.fillRect(-L, -H * 0.15, L * 2, H * 0.3);
    ctx.fillStyle = '#6b707a';
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath();
      ctx.arc(i * L * 0.25, 0, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // damage: dark cracks
  const stage = frac > 0.75 ? 0 : frac > 0.5 ? 1 : frac > 0.25 ? 2 : 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 2;
  const cracks = [
    [0.4, -0.7, 0.1, -0.1, 0.35, 0.3],
    [-0.4, 0.6, -0.1, 0.1, -0.5, -0.3],
    [0.7, 0.4, 0.5, 0, 0.75, -0.3],
  ];
  for (let i = 0; i < stage; i++) {
    const c = cracks[i]!;
    ctx.beginPath();
    ctx.moveTo(c[0]! * L, c[1]! * H);
    ctx.lineTo(c[2]! * L, c[3]! * H);
    ctx.lineTo(c[4]! * L, c[5]! * H);
    ctx.stroke();
  }
  ctx.restore();
  // nose cone and outline
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, L, H, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = shade(base, -0.5);
  ctx.beginPath();
  ctx.ellipse(L * 0.92, 0, L * 0.12, H * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();
  // the gondola and a spinning propeller
  ctx.fillStyle = '#2a2a30';
  ctx.fillRect(-L * 0.2, -H * 0.12, L * 0.4, H * 0.24);
  if (t !== null) propeller(ctx, kind, t);
  // a highlight
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.beginPath();
  ctx.ellipse(L * 0.1, -H * 0.55, L * 0.55, H * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();
  if (kind === 'boss') {
    // gold bands and a crown
    ctx.fillStyle = '#ffd84d';
    ctx.fillRect(-L * 0.6, -H * 0.08, L * 1.2, H * 0.16);
    ctx.beginPath();
    ctx.moveTo(L * 0.05, -H * 0.55);
    for (let i = 0; i <= 4; i++) ctx.lineTo(L * 0.05 + i * L * 0.1, i % 2 ? -H * 0.75 : -H * 1.05);
    ctx.lineTo(L * 0.45, -H * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#e8352e';
    ctx.beginPath();
    ctx.arc(L * 0.25, -H * 0.72, H * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }
  if (kind === 'bad') {
    // the B.A.D. gets a skull
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(L * 0.35, 0, H * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3a1a5a';
    ctx.beginPath();
    ctx.arc(L * 0.3, -H * 0.1, H * 0.08, 0, Math.PI * 2);
    ctx.arc(L * 0.42, -H * 0.1, H * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** the spinning propeller at the tail of a blimp */
export function propeller(ctx: CanvasRenderingContext2D, kind: BloonKind, t: number) {
  const r = BLOONS[kind].r;
  ctx.save();
  ctx.translate(-r * 1.35 * 1.05, 0);
  ctx.rotate(t * 30);
  ctx.fillStyle = 'rgba(40,40,48,0.8)';
  ctx.fillRect(-1.5, -r * 0.82 * 0.45, 3, r * 0.82 * 0.9);
  ctx.restore();
}

/** blimps per look, damage stage and scale: gradients and paths only once */
export class BlimpSprites {
  private cache = new Map<string, { c: HTMLCanvasElement; w: number; h: number }>();
  constructor(private px: number) {}

  setScale(px: number) {
    if (Math.abs(px - this.px) > 0.001) {
      this.px = px;
      this.cache.clear();
    }
  }

  get(kind: BloonKind, frac: number, fort: boolean, camo: boolean) {
    const stage = frac > 0.75 ? 0 : frac > 0.5 ? 1 : frac > 0.25 ? 2 : 3;
    const key = `${kind}${stage}${fort ? 'f' : ''}${camo ? 'c' : ''}`;
    let e = this.cache.get(key);
    if (!e) {
      const r = BLOONS[kind].r;
      // the body reaches 1.55 r to the tail fins, 1.35 r to the nose
      const w = r * 3.3;
      const h = r * 2;
      const c = document.createElement('canvas');
      c.width = Math.ceil(w * this.px);
      c.height = Math.ceil(h * this.px);
      const ctx = c.getContext('2d')!;
      ctx.scale(this.px, this.px);
      ctx.translate(r * 1.7, h / 2);
      paintBlimp(ctx, kind, [0.9, 0.6, 0.4, 0.1][stage]!, fort, camo, null);
      e = { c, w, h };
      this.cache.set(key, e);
    }
    return e;
  }
}

/** an icon of a bloon for the interface, as a data URL */
const iconCache = new Map<string, string>();
export function bloonIcon(kind: BloonKind, camo = false, regrow = false, fort = false, size = 28): string {
  const key = `${kind}${camo}${regrow}${fort}${size}`;
  const hit = iconCache.get(key);
  if (hit) return hit;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement('canvas');
  c.width = c.height = Math.round(size * dpr);
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width / 2, c.height / 2);
  const d = BLOONS[kind];
  if (d.moab) {
    const k = (size * dpr) / (d.r * 2.9);
    ctx.scale(k, k);
    ctx.rotate(-0.35);
    paintBlimp(ctx, kind, 1, fort, camo, 0);
  } else {
    const k = (size * dpr) / (d.r * 2.7);
    ctx.scale(k, k);
    ctx.translate(0, -d.r * 0.12);
    paintBloon(ctx, kind, camo, regrow, fort, 0);
  }
  const url = c.toDataURL();
  iconCache.set(key, url);
  return url;
}
