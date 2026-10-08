import { type Track, buildTrack, distToTrack, pointInPoly, seeded } from '../core/geom';
import type { MapDef } from '../core/types';
import { WORLD_H, WORLD_W } from '../core/types';

/** colours of a map theme */
export interface Theme {
  ground: [string, string];
  speck: string[];
  path: string;
  pathEdge: string;
  pathLine: string;
  water: [string, string];
  shore: string;
  letterbox: string;
  deco: 'flowers' | 'leaves' | 'snow' | 'stones' | 'shells' | 'stars' | 'sprinkles' | 'embers';
}

export const THEMES: Record<MapDef['theme'], Theme> = {
  meadow: { ground: ['#7fcf4f', '#5fb33a'], speck: ['#8fdc5c', '#6cc243', '#4fa232'], path: '#d9b47a', pathEdge: '#9b7443', pathLine: '#e6c793', water: ['#4fb3f0', '#2f86d0'], shore: '#e8d9a8', letterbox: '#3f7f2a', deco: 'flowers' },
  autumn: { ground: ['#b8c25a', '#98a542'], speck: ['#d98c3a', '#e8b04a', '#c4602f', '#a8b850'], path: '#cfa06a', pathEdge: '#8b6235', pathLine: '#ddb57f', water: ['#5aa8d8', '#3a7fb5'], shore: '#d8c79a', letterbox: '#6b6f2a', deco: 'leaves' },
  snow: { ground: ['#f4f8fc', '#dbe7f2'], speck: ['#ffffff', '#cfdeeb', '#e6eef6'], path: '#b7c9da', pathEdge: '#7d93ab', pathLine: '#cad9e6', water: ['#9fd4f0', '#6fb2dc'], shore: '#ffffff', letterbox: '#8fa7bf', deco: 'snow' },
  desert: { ground: ['#efd29a', '#dcb877'], speck: ['#f6dfae', '#d2aa66', '#e6c487'], path: '#c99a5a', pathEdge: '#9a6c35', pathLine: '#d8ad72', water: ['#5cc4e0', '#2f9cc4'], shore: '#a8d070', letterbox: '#b08a50', deco: 'stones' },
  lava: { ground: ['#4a3a36', '#2f2422'], speck: ['#5a4640', '#3a2c29', '#6a4a3a'], path: '#7a6a62', pathEdge: '#2a1e1a', pathLine: '#8c7b72', water: ['#ff7a2a', '#d23a1a'], shore: '#ffb02e', letterbox: '#1f1513', deco: 'embers' },
  beach: { ground: ['#8fd16a', '#6fbb4c'], speck: ['#a2dc80', '#7cc65a', '#f0dca8'], path: '#f0d9a2', pathEdge: '#c4a76a', pathLine: '#f7e6bd', water: ['#3fc0e8', '#1f8fd0'], shore: '#f3e2b0', letterbox: '#1f8fd0', deco: 'shells' },
  night: { ground: ['#2f4a5a', '#1f3242'], speck: ['#3a5a6a', '#26404f', '#4a6a7a'], path: '#6a7290', pathEdge: '#2a2f48', pathLine: '#8088a8', water: ['#2a6aa8', '#1a4a80'], shore: '#4a6a7a', letterbox: '#141f2a', deco: 'stars' },
  candy: { ground: ['#ffd6ec', '#ffbfdf'], speck: ['#ffffff', '#b8f0e0', '#ffe9a8', '#c8d8ff'], path: '#a8e8d8', pathEdge: '#5cbfa8', pathLine: '#c8f4ea', water: ['#c89cff', '#9c6ae0'], shore: '#ffffff', letterbox: '#e08ab5', deco: 'sprinkles' },
};

const tracksOf = new WeakMap<MapDef, Track[]>();
export function mapTracks(m: MapDef): Track[] {
  let t = tracksOf.get(m);
  if (!t) tracksOf.set(m, (t = m.paths.map((p) => buildTrack(p))));
  return t;
}

function polyPath(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function linePath(ctx: CanvasRenderingContext2D, pts: [number, number][]) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
}

/** trees, rocks and the like, drawn the same in the menu previews */
export function drawBlocker(ctx: CanvasRenderingContext2D, b: MapDef['blockers'][number], theme: Theme) {
  const { x, y, r } = b;
  ctx.save();
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(x + r * 0.25, y + r * 0.35, r, r * 0.8, 0, 0, Math.PI * 2);
  ctx.fill();
  switch (b.kind) {
    case 'tree':
    case 'snowtree':
    case 'bush': {
      const leaf = b.kind === 'snowtree' ? ['#4f8f6a', '#3a7556', '#f4f8fc'] : theme.deco === 'leaves' ? ['#e08a2a', '#c4602f', '#f0b24a'] : ['#3f9a3a', '#2f7a2c', '#5fbf4a'];
      const blobs = b.kind === 'bush' ? 4 : 6;
      for (let i = 0; i < blobs; i++) {
        const a = (i / blobs) * Math.PI * 2;
        ctx.fillStyle = leaf[1]!;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * r * 0.45, y + Math.sin(a) * r * 0.45, r * 0.55, 0, Math.PI * 2);
        ctx.fill();
      }
      const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
      g.addColorStop(0, leaf[2]!);
      g.addColorStop(1, leaf[0]!);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.7, 0, Math.PI * 2);
      ctx.fill();
      if (b.kind === 'snowtree') {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(x - r * 0.2, y - r * 0.25, r * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'palm': {
      ctx.strokeStyle = '#8a5a2b';
      ctx.lineWidth = r * 0.18;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.15, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        ctx.fillStyle = i % 2 ? '#3f9a3a' : '#2f7a2c';
        ctx.beginPath();
        ctx.ellipse(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, r * 0.55, r * 0.18, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#7a4a1f';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.18, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'rock': {
      const g = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
      g.addColorStop(0, '#b8bcc4');
      g.addColorStop(1, '#6b707a');
      ctx.fillStyle = g;
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const rr = r * (0.8 + ((i * 37) % 10) / 40);
        i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      break;
    }
    case 'crystal': {
      // a lollipop on a stick
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = r * 0.15;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + r * 0.5, y + r * 0.9);
      ctx.stroke();
      const cols = ['#ff5fa8', '#ffffff', '#5fd8c0', '#ffffff'];
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = cols[i]!;
        ctx.beginPath();
        ctx.arc(x, y, r * (0.75 - i * 0.17), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'cactus': {
      ctx.fillStyle = '#3f8f4a';
      ctx.beginPath();
      ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
      ctx.fill();
      for (const [dx, dy] of [
        [-0.6, -0.1],
        [0.6, 0.15],
      ] as const) {
        ctx.beginPath();
        ctx.arc(x + dx * r, y + dy * r, r * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ff6fae';
      ctx.beginPath();
      ctx.arc(x, y - r * 0.2, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'lava': {
      const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
      g.addColorStop(0, '#ffe14d');
      g.addColorStop(0.5, '#ff7a2a');
      g.addColorStop(1, '#a8261a');
      ctx.fillStyle = g;
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const rr = r * (0.85 + ((i * 53) % 10) / 50);
        i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#2a1e1a';
      ctx.lineWidth = 4;
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

/** The whole static picture of a map in world units: ground, water, track, trees. */
export function paintMap(ctx: CanvasRenderingContext2D, m: MapDef, theme: Theme, detail = true) {
  const tracks = mapTracks(m);
  const width = m.width ?? 42;
  const rnd = seeded(m.id.length * 7919 + m.id.charCodeAt(0) * 31);
  // ground
  const g = ctx.createLinearGradient(0, 0, WORLD_W * 0.3, WORLD_H);
  g.addColorStop(0, theme.ground[0]);
  g.addColorStop(1, theme.ground[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, WORLD_W, WORLD_H);
  if (detail) {
    // soft patches and specks
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = theme.speck[i % theme.speck.length]!;
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.ellipse(rnd() * WORLD_W, rnd() * WORLD_H, 20 + rnd() * 60, 12 + rnd() * 34, rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = theme.speck[i % theme.speck.length]!;
      const x = rnd() * WORLD_W;
      const y = rnd() * WORLD_H;
      ctx.fillRect(x, y, 2 + rnd() * 2, 2 + rnd() * 2);
    }
  }
  // water with a sandy shore
  for (const w of m.water) {
    ctx.save();
    ctx.lineJoin = 'round';
    polyPath(ctx, w);
    ctx.strokeStyle = theme.shore;
    ctx.lineWidth = 16;
    ctx.stroke();
    const wg = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    wg.addColorStop(0, theme.water[0]);
    wg.addColorStop(1, theme.water[1]);
    ctx.fillStyle = wg;
    ctx.fill();
    ctx.clip();
    if (detail) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 40; i++) {
        const x = rnd() * WORLD_W;
        const y = rnd() * WORLD_H;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 8, y - 5, x + 16, y);
        ctx.quadraticCurveTo(x + 24, y + 5, x + 32, y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  // decorations that never touch the track or the water
  if (detail) {
    for (let i = 0; i < 140; i++) {
      const x = rnd() * WORLD_W;
      const y = rnd() * WORLD_H;
      if (tracks.some((t) => distToTrack(t, x, y) < width / 2 + 10)) continue;
      if (m.water.some((w) => pointInPoly(x, y, w))) continue;
      decoration(ctx, theme, x, y, rnd);
    }
  }
  // the track: shadow, edge, surface, a lighter middle
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const t of tracks) {
    linePath(ctx, t.points);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = width + 14;
    ctx.save();
    ctx.translate(2, 4);
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = theme.pathEdge;
    ctx.lineWidth = width + 8;
    ctx.stroke();
    ctx.strokeStyle = theme.path;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.strokeStyle = theme.pathLine;
    ctx.lineWidth = width * 0.45;
    ctx.globalAlpha = 0.6;
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (detail) {
      // pebbles along the track
      for (let i = 0; i < t.xs.length; i += 9) {
        const ox = (rnd() - 0.5) * width * 0.8;
        const oy = (rnd() - 0.5) * width * 0.8;
        ctx.fillStyle = 'rgba(0,0,0,0.08)';
        ctx.beginPath();
        ctx.arc(t.xs[i]! + ox, t.ys[i]! + oy, 1.5 + rnd() * 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // where a track ends inside the map there is a hole the bloons escape into (and on drawn maps one they come out of)
  for (const t of tracks) {
    for (const [ex, ey] of [t.points[t.points.length - 1]!, t.points[0]!]) {
      if (!(ex > 10 && ex < WORLD_W - 10 && ey > 10 && ey < WORLD_H - 10)) continue;
      const hg = ctx.createRadialGradient(ex, ey, 2, ex, ey, width * 0.8);
      hg.addColorStop(0, '#000000');
      hg.addColorStop(1, 'rgba(0,0,0,0.2)');
      ctx.fillStyle = hg;
      ctx.beginPath();
      ctx.arc(ex, ey, width * 0.75, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  for (const b of m.blockers) drawBlocker(ctx, b, theme);
}

function decoration(ctx: CanvasRenderingContext2D, theme: Theme, x: number, y: number, rnd: () => number) {
  switch (theme.deco) {
    case 'flowers': {
      const c = ['#ffffff', '#ffd84d', '#ff6fae', '#8fb8ff'][Math.floor(rnd() * 4)]!;
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * 3, y + Math.sin(a) * 3, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffb02e';
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'leaves':
      ctx.fillStyle = ['#e08a2a', '#c4602f', '#f0b24a', '#b84a2a'][Math.floor(rnd() * 4)]!;
      ctx.beginPath();
      ctx.ellipse(x, y, 5, 2.5, rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'snow':
      ctx.fillStyle = 'rgba(160,190,215,0.6)';
      ctx.beginPath();
      ctx.ellipse(x, y, 8 + rnd() * 8, 3 + rnd() * 3, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'stones':
    case 'shells':
      ctx.fillStyle = theme.deco === 'shells' ? ['#ffffff', '#ffd6c8', '#f0dca8'][Math.floor(rnd() * 3)]! : 'rgba(120,90,50,0.45)';
      ctx.beginPath();
      ctx.arc(x, y, 2 + rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'stars':
      ctx.fillStyle = 'rgba(200,230,255,0.5)';
      ctx.fillRect(x, y, 2, 2);
      if (rnd() < 0.2) {
        ctx.fillStyle = 'rgba(120,200,120,0.5)';
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'sprinkles':
      ctx.strokeStyle = ['#ff5f7a', '#5fd8c0', '#ffd84d', '#8f7aff', '#ffffff'][Math.floor(rnd() * 5)]!;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      {
        const a = rnd() * Math.PI;
        ctx.moveTo(x - Math.cos(a) * 4, y - Math.sin(a) * 4);
        ctx.lineTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4);
      }
      ctx.stroke();
      break;
    case 'embers':
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(255,122,42,0.5)' : 'rgba(255,200,80,0.35)';
      ctx.beginPath();
      ctx.arc(x, y, 1.5 + rnd() * 2, 0, Math.PI * 2);
      ctx.fill();
      break;
  }
}

/** a small picture of a map for the menu */
export function mapPreview(m: MapDef, w: number, h: number, dpr: number, detail = false): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpr);
  c.height = Math.round(h * dpr);
  const ctx = c.getContext('2d')!;
  ctx.scale((w * dpr) / WORLD_W, (h * dpr) / WORLD_H);
  paintMap(ctx, m, THEMES[m.theme], detail);
  return c;
}
