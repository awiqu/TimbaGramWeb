import { BLOONS } from '../core/bloons';
import type { Bloon, Fx, Proj, Sim, Tower } from '../core/sim';
import { WORLD_H, WORLD_W } from '../core/types';
import { BlimpSprites, BloonSprites, propeller } from './bloonArt';
import { THEMES, paintMap } from './mapArt';
import { paintTower } from './towerArt';

export interface View {
  selected: Tower | null;
  ghost: { id: string; x: number; y: number; ok: boolean; range: number; size: number } | null;
  /** a power waiting to be put on the track */
  trap: { x: number; y: number } | null;
  /** the mortar of this tower waits for a point */
  aiming: Tower | null;
  /** seconds, for animations */
  time: number;
  showRanges: boolean;
}

const TAU = Math.PI * 2;

/**
 * Soft round glows (fire, plasma, explosions) drawn once into small canvases: building a gradient for
 * every fireball in every frame is what costs the most when the screen is full.
 */
const glows = new Map<string, HTMLCanvasElement>();
let popStar: HTMLCanvasElement | null = null;
/** the white star of a pop, drawn once */
function POP_STAR(): HTMLCanvasElement {
  if (popStar) return popStar;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.translate(32, 32);
  g.fillStyle = '#ffffff';
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    const rr = i % 2 ? 13 : 29;
    i ? g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  g.closePath();
  g.fill();
  g.stroke();
  return (popStar = c);
}
function glow(inner: string, mid: string, at = 0.5, outer = 'rgba(0,0,0,0)'): HTMLCanvasElement {
  const key = `${inner}|${mid}|${at}|${outer}`;
  let c = glows.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 1, 32, 32, 32);
    gr.addColorStop(0, inner);
    gr.addColorStop(at, mid);
    gr.addColorStop(1, outer);
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    glows.set(key, c);
  }
  return c;
}
const BLASTS: Record<string, [string, string]> = {
  boom: ['#fff2a0', '#ff7a2a'],
  fire: ['#ffe14d', '#e8352e'],
  ice: ['#ffffff', '#7cc4ec'],
  plasma: ['#ffffff', '#ff4fd8'],
  acid: ['#e8ffb0', '#5fbf4a'],
  shock: ['#ffffff', '#5fa8ff'],
  glue: ['#ffffe0', '#d8e85a'],
  sun: ['#ffffff', '#ffd84d'],
  smoke: ['#e0e0e0', '#8a8f9a'],
};
/** towers are drawn a bit bigger than the room they take, as in the original */
const ART = 1.35;

export class Renderer {
  readonly ctx: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement | null = null;
  private sprites: BloonSprites;
  private blimpSprites: BlimpSprites;
  scale = 1;
  /** fewer effects for older devices */
  lowFx = false;
  ox = 0;
  oy = 0;
  dpr = 1;
  private w = 0;
  private h = 0;

  /** the map lies on its own canvas underneath, painted only when the size changes */
  private bgCanvas: HTMLCanvasElement | null = null;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private sim: Sim,
    bgCanvas?: HTMLCanvasElement,
  ) {
    this.bgCanvas = bgCanvas ?? null;
    this.ctx = canvas.getContext('2d', { alpha: !!bgCanvas })!;
    this.sprites = new BloonSprites(1);
    this.blimpSprites = new BlimpSprites(1);
  }

  setSim(sim: Sim) {
    if (sim.map !== this.sim.map) this.bg = null;
    this.sim = sim;
  }

  /** the canvas fills `w × h` CSS pixels; the map keeps its proportions in the middle */
  resize(w: number, h: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (w === this.w && h === this.h && dpr === this.dpr && this.bg) return;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    for (const c of [this.canvas, this.bgCanvas]) {
      if (!c) continue;
      c.width = Math.max(1, Math.round(w * dpr));
      c.height = Math.max(1, Math.round(h * dpr));
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    this.scale = Math.min(w / WORLD_W, h / WORLD_H);
    this.ox = (w - WORLD_W * this.scale) / 2;
    this.oy = (h - WORLD_H * this.scale) / 2;
    this.sprites.setScale(this.scale * dpr);
    this.blimpSprites.setScale(this.scale * dpr);
    this.bg = null;
  }

  toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: (clientX - r.left - this.ox) / this.scale, y: (clientY - r.top - this.oy) / this.scale };
  }

  /** how many world units one CSS pixel is */
  get unit() {
    return 1 / this.scale;
  }

  private paintBg() {
    const c = document.createElement('canvas');
    const k = this.scale * this.dpr;
    c.width = Math.round(WORLD_W * k);
    c.height = Math.round(WORLD_H * k);
    const ctx = c.getContext('2d')!;
    ctx.scale(k, k);
    paintMap(ctx, this.sim.map, THEMES[this.sim.map.theme]);
    this.bg = c;
    if (this.bgCanvas) {
      const b = this.bgCanvas.getContext('2d')!;
      b.fillStyle = THEMES[this.sim.map.theme].letterbox;
      b.fillRect(0, 0, this.bgCanvas.width, this.bgCanvas.height);
      b.drawImage(c, Math.round(this.ox * this.dpr), Math.round(this.oy * this.dpr));
    }
  }

  draw(view: View) {
    const { ctx, sim } = this;
    if (!this.bg) this.paintBg();
    const theme = THEMES[sim.map.theme];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.bgCanvas) ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    else {
      ctx.fillStyle = theme.letterbox;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.drawImage(this.bg!, Math.round(this.ox * this.dpr), Math.round(this.oy * this.dpr));
    }
    const k = this.scale * this.dpr;
    ctx.setTransform(k, 0, 0, k, this.ox * this.dpr, this.oy * this.dpr);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_W, WORLD_H);
    ctx.clip();
    const t = view.time;

    this.drawZones(t);
    // spikes and caltrops lie under the bloons
    for (const p of sim.projs) if (p.spec.stay) this.drawProj(p, t);
    this.drawBananas(t);
    for (const tw of sim.towers) if (!tw.stats.fly) this.drawTower(tw, t, view);
    this.drawBloons(t);
    for (const p of sim.projs) if (!p.spec.stay) this.drawProj(p, t);
    this.drawShells();
    for (const tw of sim.towers) if (tw.stats.fly) this.drawTower(tw, t, view);
    this.drawFx(t);
    this.drawOverlays(view, t);
    ctx.restore();
    // flashes cover the whole screen
    for (const f of sim.fx) {
      if (f.k !== 'flash') continue;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = (f.t / f.max) * 0.6;
      ctx.fillStyle = f.color ?? '#ffffff';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.globalAlpha = 1;
    }
  }

  private drawZones(t: number) {
    const { ctx } = this;
    for (const z of this.sim.zones) {
      const r = z.spec.radius;
      const fade = Math.min(1, z.t / 0.6, z.t);
      ctx.globalAlpha = Math.max(0, Math.min(1, fade)) * 0.85;
      switch (z.spec.look) {
        case 'fire': {
          const img = glow('#ffe14d', '#ff7a2a', 0.5, 'rgba(210,58,26,0)');
          const fr = r * 0.45;
          for (let i = 0; i < 7; i++) {
            const a = (i / 7) * TAU + t * 2;
            const rr = r * (0.4 + 0.3 * Math.sin(t * 9 + i));
            ctx.drawImage(img, z.x + Math.cos(a) * rr - fr, z.y + Math.sin(a) * rr - fr, fr * 2, fr * 2);
          }
          break;
        }
        case 'glue':
        case 'tar':
        case 'acid': {
          ctx.fillStyle = z.spec.look === 'glue' ? 'rgba(190,230,90,0.75)' : z.spec.look === 'acid' ? 'rgba(120,230,90,0.6)' : 'rgba(30,30,36,0.7)';
          ctx.beginPath();
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * TAU;
            const rr = r * (0.8 + 0.15 * Math.sin(i * 2.3 + (z.spec.look === 'acid' ? t * 3 : 0)));
            i ? ctx.lineTo(z.x + Math.cos(a) * rr, z.y + Math.sin(a) * rr) : ctx.moveTo(z.x + Math.cos(a) * rr, z.y + Math.sin(a) * rr);
          }
          ctx.closePath();
          ctx.fill();
          if (z.power === 'mine') {
            ctx.fillStyle = '#d23a3a';
            ctx.beginPath();
            ctx.arc(z.x, z.y, 8, 0, TAU);
            ctx.fill();
          }
          if (z.power === 'camo') {
            ctx.strokeStyle = '#ffd84d';
            ctx.lineWidth = 2;
            ctx.stroke();
          }
          break;
        }
        case 'thorns': {
          ctx.strokeStyle = '#2f6a2a';
          ctx.lineWidth = 3;
          for (let i = 0; i < 9; i++) {
            const a = (i / 9) * TAU;
            ctx.beginPath();
            ctx.moveTo(z.x, z.y);
            ctx.quadraticCurveTo(z.x + Math.cos(a + 0.5) * r * 0.6, z.y + Math.sin(a + 0.5) * r * 0.6, z.x + Math.cos(a) * r, z.y + Math.sin(a) * r);
            ctx.stroke();
          }
          ctx.fillStyle = '#3f9a3a';
          ctx.beginPath();
          ctx.arc(z.x, z.y, r * 0.35, 0, TAU);
          ctx.fill();
          break;
        }
        default: {
          ctx.fillStyle = z.spec.look === 'ice' ? 'rgba(190,234,255,0.6)' : 'rgba(255,79,216,0.5)';
          ctx.beginPath();
          ctx.arc(z.x, z.y, r, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  private drawBananas(t: number) {
    const { ctx } = this;
    for (const b of this.sim.bananas) {
      let x = b.x;
      let y = b.y;
      let s = 1;
      if (b.fly >= 0) {
        // up and to the cash counter at the top
        const k = b.fly;
        x = b.x + (WORLD_W * 0.9 - b.x) * k * k;
        y = b.y + (-30 - b.y) * k * k;
        s = 1 - k * 0.5;
      } else y += Math.sin(t * 4 + b.x) * 1.5;
      if (b.t < 3 && b.fly < 0 && Math.floor(t * 6) % 2 === 0) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(s, s);
      if (b.crate) {
        ctx.fillStyle = '#a8742f';
        ctx.fillRect(-9, -7, 18, 14);
        ctx.strokeStyle = '#5a3a14';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-9, -7, 18, 14);
        ctx.fillStyle = '#ffe14d';
        ctx.fillRect(-4, -3, 8, 6);
      } else {
        ctx.rotate(-0.6);
        ctx.strokeStyle = '#ffd51e';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, -6, 9, 0.35, Math.PI - 0.35);
        ctx.stroke();
        ctx.strokeStyle = '#6b4a14';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(-8.3, -2.5, 1, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawTower(tw: Tower, t: number, view: View) {
    const { ctx } = this;
    const id = tw.summon === 'plane' ? 'ace' : (tw.summon ?? tw.def?.id ?? tw.hero?.id ?? 'dart');
    const flying = !!tw.stats.fly;
    if (flying && !tw.summon) {
      // the helipad / runway where it was put
      ctx.fillStyle = 'rgba(40,40,48,0.45)';
      ctx.beginPath();
      ctx.arc(tw.x, tw.y, tw.size * 0.75, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.font = `bold ${tw.size * 0.8}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tw.def?.id === 'heli' ? 'H' : '✈', tw.x, tw.y + 1);
      // its shadow on the ground
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.beginPath();
      ctx.ellipse(tw.px + 10, tw.py + 16, tw.size * 0.9, tw.size * 0.5, 0, 0, TAU);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(tw.px, tw.py);
    if (tw.summon && tw.life < 2) ctx.globalAlpha = Math.max(0.2, tw.life / 2);
    if (view.selected === tw) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, tw.size * 1.25, 0, TAU);
      ctx.fill();
    }
    if (tw.paragon) {
      // golden rays behind a paragon
      ctx.save();
      ctx.rotate(t * 0.8);
      ctx.fillStyle = 'rgba(255,216,77,0.55)';
      for (let i = 0; i < 8; i++) {
        ctx.rotate(TAU / 8);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(tw.size * 2.4, -tw.size * 0.35);
        ctx.lineTo(tw.size * 2.4, tw.size * 0.35);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    paintTower(ctx, id, tw.size * ART * (tw.stats.scale ?? 1), tw.a, tw.up, t, { flying, level: tw.hero ? tw.level : undefined });
    if (tw.paragon) {
      ctx.fillStyle = '#1a1c20';
      ctx.beginPath();
      ctx.arc(tw.size * 1.1, tw.size * 1.1, 9, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffd84d';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(tw.paragon), tw.size * 1.1, tw.size * 1.13);
    }
    if (tw.buffT > 0) {
      ctx.strokeStyle = `rgba(255,216,77,${0.5 + Math.sin(t * 10) * 0.3})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, tw.size * 1.2, 0, TAU);
      ctx.stroke();
    }
    if (tw.bank > 0) {
      ctx.fillStyle = '#3cbf4a';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`$${Math.floor(tw.bank)}`, 0, -tw.size - 6);
    }
    ctx.restore();
  }

  private drawBloons(t: number) {
    const { ctx, sim } = this;
    const list = sim.bloons;
    // blimps above the rest
    const blimps: Bloon[] = [];
    for (const b of list) {
      if (b.dead) continue;
      if (b.moab) {
        blimps.push(b);
        continue;
      }
      const stage = b.kind === 'ceramic' ? Math.min(3, Math.floor((1 - b.hp / (b.fort ? 20 : 10)) * 4)) : 0;
      const sp = this.sprites.get(b.kind, b.camo, b.regrow, b.fort, Math.max(0, stage));
      const s = sp.s;
      const bob = this.lowFx ? 0 : Math.sin(t * 5 + b.id) * 0.8;
      ctx.drawImage(sp.c, b.x - s / 2, b.y - s / 2 + bob, s, s);
      this.status(b, t);
    }
    blimps.sort((a, b) => BLOONS[a.kind].rank - BLOONS[b.kind].rank);
    for (const b of blimps) {
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.a);
      const max = b.kind === 'boss' && sim.boss ? sim.boss.max : ((BLOONS[b.kind].hp * (b.fort ? 2 : 1)) as number);
      const sp = this.blimpSprites.get(b.kind, Math.min(1, b.hp / max), b.fort, b.camo);
      ctx.drawImage(sp.c, -b.r * 1.7, -sp.h / 2, sp.w, sp.h);
      propeller(ctx, b.kind, t);
      ctx.restore();
      this.status(b, t);
      // health bar
      const w = b.r * 1.8;
      const frac = Math.max(0, Math.min(1, b.hp / Math.max(b.hp, max * (sim.round > 80 ? 1 : 1))));
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(b.x - w / 2, b.y - b.r - 10, w, 4);
      ctx.fillStyle = frac > 0.5 ? '#3cbf4a' : frac > 0.25 ? '#ffd51e' : '#e8352e';
      ctx.fillRect(b.x - w / 2, b.y - b.r - 10, w * frac, 4);
    }
  }

  /** frozen, glued, burning, stunned */
  private status(b: Bloon, t: number) {
    const { ctx } = this;
    const r = b.moab ? b.r * 0.9 : b.r;
    if (b.frozenT > 0) {
      ctx.fillStyle = 'rgba(190,234,255,0.55)';
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      // older Safari has no roundRect
      if (ctx.roundRect) ctx.roundRect(b.x - r * 1.05, b.y - r * 1.15, r * 2.1, r * 2.3, 3);
      else ctx.rect(b.x - r * 1.05, b.y - r * 1.15, r * 2.1, r * 2.3);
      ctx.fill();
      ctx.stroke();
    }
    if (b.glueT > 0) {
      ctx.fillStyle = b.glueDmg > 0 ? 'rgba(120,220,60,0.6)' : 'rgba(220,230,90,0.6)';
      ctx.beginPath();
      ctx.ellipse(b.x, b.y - r * 0.5, r * 0.8, r * 0.45, 0, 0, TAU);
      ctx.fill();
    }
    if (b.burnT > 0) {
      const f = 0.6 + Math.sin(t * 20 + b.id) * 0.3;
      ctx.fillStyle = `rgba(255,122,42,${f})`;
      ctx.beginPath();
      ctx.moveTo(b.x - r * 0.4, b.y - r * 0.6);
      ctx.quadraticCurveTo(b.x, b.y - r * 1.6, b.x + r * 0.4, b.y - r * 0.6);
      ctx.fill();
    }
    if (b.stunT > 0) {
      ctx.fillStyle = '#ffd84d';
      for (let i = 0; i < 3; i++) {
        const a = t * 6 + (i / 3) * TAU;
        ctx.beginPath();
        ctx.arc(b.x + Math.cos(a) * r, b.y - r - 3 + Math.sin(a) * 3, 2, 0, TAU);
        ctx.fill();
      }
    }
    if (b.hitT > 0 && !b.moab) {
      ctx.fillStyle = `rgba(255,255,255,${b.hitT * 3})`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, r * 0.9, 0, TAU);
      ctx.fill();
    }
  }

  private drawProj(p: Proj, t: number) {
    const { ctx } = this;
    const s = p.spec;
    const sc = s.scale ?? 1;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.a);
    ctx.scale(sc, sc);
    switch (s.look) {
      case 'dart':
      case 'arrow':
      case 'bigdart':
        ctx.strokeStyle = s.look === 'arrow' ? '#6b4a1a' : '#4a4f58';
        ctx.lineWidth = s.look === 'bigdart' ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(6, 0);
        ctx.stroke();
        ctx.fillStyle = s.look === 'arrow' ? '#ffffff' : '#e8352e';
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(-12, -3);
        ctx.lineTo(-11, 0);
        ctx.lineTo(-12, 3);
        ctx.fill();
        break;
      case 'nail':
      case 'tack':
      case 'thorn':
        ctx.strokeStyle = s.look === 'thorn' ? '#3f7f2f' : '#5a5f6a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-5, 0);
        ctx.lineTo(5, 0);
        ctx.stroke();
        break;
      case 'ball':
        ctx.fillStyle = '#7a7f8a';
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, TAU);
        ctx.fill();
        ctx.rotate(t * 10);
        ctx.fillStyle = '#c9ccd2';
        for (let i = 0; i < 8; i++) {
          ctx.rotate(TAU / 8);
          ctx.beginPath();
          ctx.moveTo(7, -2);
          ctx.lineTo(11, 0);
          ctx.lineTo(7, 2);
          ctx.fill();
        }
        break;
      case 'boomerang':
        ctx.strokeStyle = '#e8a020';
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-7, -5);
        ctx.lineTo(0, 0);
        ctx.lineTo(-7, 5);
        ctx.stroke();
        break;
      case 'glaive':
      case 'blade':
      case 'shuriken':
      case 'star':
        ctx.fillStyle = s.look === 'star' ? '#e8e0ff' : s.look === 'blade' ? '#c9ccd2' : s.look === 'shuriken' ? '#4a4f58' : '#d8dce4';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          const r = i % 2 ? 2.5 : 7;
          i ? ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r) : ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fill();
        if (s.look === 'star') {
          ctx.fillStyle = 'rgba(200,180,255,0.4)';
          ctx.beginPath();
          ctx.arc(0, 0, 10, 0, TAU);
          ctx.fill();
        }
        break;
      case 'bomb':
      case 'cannon':
        ctx.fillStyle = '#1f2228';
        ctx.beginPath();
        ctx.arc(0, 0, 6, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(-2, -2, 2, 0, TAU);
        ctx.fill();
        if (s.look === 'bomb') {
          ctx.fillStyle = Math.floor(t * 20) % 2 ? '#ffd84d' : '#ff7a2a';
          ctx.beginPath();
          ctx.arc(-6, -4, 2, 0, TAU);
          ctx.fill();
        }
        break;
      case 'missile':
      case 'torpedo':
        ctx.fillStyle = '#d8dce4';
        ctx.fillRect(-7, -2.5, 13, 5);
        ctx.fillStyle = '#e8352e';
        ctx.beginPath();
        ctx.moveTo(6, -2.5);
        ctx.lineTo(10, 0);
        ctx.lineTo(6, 2.5);
        ctx.fill();
        ctx.fillStyle = Math.floor(t * 30) % 2 ? '#ffd84d' : '#ff7a2a';
        ctx.beginPath();
        ctx.moveTo(-7, -2);
        ctx.lineTo(-13, 0);
        ctx.lineTo(-7, 2);
        ctx.fill();
        break;
      case 'fireball':
        ctx.drawImage(glow('#fff2a0', '#ff8a2a', 0.5, 'rgba(210,58,26,0)'), -8, -8, 16, 16);
        break;
      case 'ice':
        ctx.fillStyle = '#bfeaff';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(8, 0);
        ctx.lineTo(0, -4);
        ctx.lineTo(-8, 0);
        ctx.lineTo(0, 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      case 'glue':
      case 'potion':
        ctx.fillStyle = s.look === 'potion' ? '#a8f070' : '#d8e85a';
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.3)';
        ctx.lineWidth = 1;
        ctx.stroke();
        if (s.look === 'potion') {
          ctx.fillStyle = '#c9ccd2';
          ctx.fillRect(-1.5, -9, 3, 4);
        }
        break;
      case 'bullet':
        ctx.fillStyle = '#ffd84d';
        ctx.fillRect(-4, -1, 8, 2);
        break;
      case 'bolt':
      case 'plasma':
      case 'sun': {
        const c = s.color ?? (s.look === 'sun' ? '#ffd84d' : s.look === 'plasma' ? '#ff6fd8' : '#b07aff');
        const gr = s.look === 'sun' ? 10 : 7;
        ctx.drawImage(glow('#ffffff', c, 0.4), -gr, -gr, gr * 2, gr * 2);
        break;
      }
      case 'laser':
        ctx.strokeStyle = s.color ?? '#ff3b3b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-10, 0);
        ctx.lineTo(10, 0);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();
        break;
      case 'spike':
        ctx.rotate(-p.a);
        ctx.fillStyle = s.type === 'normal' ? '#ff9a5a' : '#8a8f9a';
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU + p.x;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
          ctx.lineTo(Math.cos(a + 0.5) * 2, Math.sin(a + 0.5) * 2);
          ctx.lineTo(Math.cos(a - 0.5) * 2, Math.sin(a - 0.5) * 2);
          ctx.fill();
        }
        if (p.pierce < 3) {
          ctx.globalAlpha = 0.5;
        }
        break;
      case 'tornado':
        ctx.rotate(t * 12);
        ctx.strokeStyle = 'rgba(220,240,255,0.85)';
        ctx.lineWidth = 2.5;
        for (let i = 0; i < 3; i++) {
          ctx.rotate(TAU / 3);
          ctx.beginPath();
          ctx.arc(4, 0, 10, 0, Math.PI);
          ctx.stroke();
        }
        break;
      default:
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 3, 0, TAU);
        ctx.fill();
    }
    ctx.restore();
  }

  private drawShells() {
    const { ctx } = this;
    for (const s of this.sim.shells) {
      if (s.t < 0) continue;
      const k = Math.min(1, s.t / s.total);
      const x = s.x0 + (s.x - s.x0) * k;
      const y0 = s.y0 + (s.y - s.y0) * k;
      const lift = s.look === 'missile' ? 0 : Math.sin(k * Math.PI) * 90;
      // target marker and shadow
      ctx.strokeStyle = 'rgba(255,60,60,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 6 + (1 - k) * 8, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(x, y0, 5, 3, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = s.look === 'missile' ? '#d8dce4' : '#1f2228';
      ctx.beginPath();
      ctx.arc(x, y0 - lift, 5 + Math.sin(k * Math.PI) * 3, 0, TAU);
      ctx.fill();
    }
  }

  private drawFx(t: number) {
    const { ctx } = this;
    for (const f of this.sim.fx) {
      const k = 1 - f.t / f.max;
      switch (f.k) {
        case 'pop':
          if (!this.lowFx || (f.x * 7 + f.y) % 3 < 1) this.pop(f, k);
          break;
        case 'blast': {
          const r = (f.r ?? 30) * (0.4 + k * 0.7);
          const [a, b] = BLASTS[f.look ?? 'boom'] ?? BLASTS.boom!;
          ctx.globalAlpha = 1 - k;
          ctx.drawImage(glow(a, b, 0.6), f.x - r, f.y - r, r * 2, r * 2);
          ctx.globalAlpha = 1;
          break;
        }
        case 'ring':
          ctx.globalAlpha = (1 - k) * 0.7;
          ctx.strokeStyle = f.color ?? '#ffffff';
          ctx.lineWidth = 4 * (1 - k) + 1;
          ctx.beginPath();
          ctx.arc(f.x, f.y, Math.max(1, (f.r ?? 50) * (0.3 + k * 0.7)), 0, TAU);
          ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        case 'line':
          ctx.globalAlpha = 1 - k * 0.6;
          ctx.strokeStyle = f.color ?? '#ffffff';
          ctx.lineWidth = f.w ?? 3;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(f.x2!, f.y2!);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255,255,255,0.8)';
          ctx.lineWidth = (f.w ?? 3) * 0.35;
          ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        case 'chain': {
          const pts = f.pts!;
          ctx.globalAlpha = 1 - k;
          ctx.strokeStyle = f.color ?? '#bfe3ff';
          ctx.lineWidth = f.w ?? 2;
          ctx.beginPath();
          ctx.moveTo(pts[0]!, pts[1]!);
          for (let i = 2; i < pts.length; i += 2) {
            const px = pts[i - 2]!;
            const py = pts[i - 1]!;
            const nx = pts[i]!;
            const ny = pts[i + 1]!;
            if ((f.w ?? 2) >= 3) {
              // lightning zigzags
              for (let j = 1; j < 4; j++) ctx.lineTo(px + ((nx - px) * j) / 4 + (Math.sin(t * 50 + j * 7 + i) * 6), py + ((ny - py) * j) / 4 + Math.cos(t * 43 + j * 5 + i) * 6);
            }
            ctx.lineTo(nx, ny);
          }
          ctx.stroke();
          ctx.globalAlpha = 1;
          break;
        }
        case 'text':
          ctx.globalAlpha = Math.min(1, (1 - k) * 2);
          ctx.font = 'bold 15px ui-rounded, system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(0,0,0,0.6)';
          ctx.strokeText(f.text!, f.x, f.y - k * 24);
          ctx.fillStyle = f.color ?? '#ffffff';
          ctx.fillText(f.text!, f.x, f.y - k * 24);
          ctx.globalAlpha = 1;
          break;
        case 'clink':
          ctx.strokeStyle = `rgba(230,230,240,${1 - k})`;
          ctx.lineWidth = 1.5;
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * TAU + 0.4;
            ctx.beginPath();
            ctx.moveTo(f.x + Math.cos(a) * 4, f.y + Math.sin(a) * 4);
            ctx.lineTo(f.x + Math.cos(a) * (8 + k * 6), f.y + Math.sin(a) * (8 + k * 6));
            ctx.stroke();
          }
          break;
        case 'muzzle':
          ctx.fillStyle = `rgba(255,230,120,${1 - k})`;
          ctx.beginPath();
          ctx.arc(f.x, f.y, 5, 0, TAU);
          ctx.fill();
          break;
        case 'hook': {
          const hx = f.x + (f.x2! - f.x) * Math.min(1, k * 2);
          const hy = f.y + (f.y2! - f.y) * Math.min(1, k * 2);
          ctx.strokeStyle = '#5a3a1a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(f.x, f.y);
          ctx.lineTo(hx, hy);
          ctx.stroke();
          ctx.strokeStyle = '#c9ccd2';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(hx, hy, 6, 0, Math.PI);
          ctx.stroke();
          break;
        }
        default:
          break;
      }
    }
  }

  /** the classic white star of a pop, with a few coloured bits */
  private pop(f: Fx, k: number) {
    const { ctx } = this;
    const r = (f.r ?? 12) * (0.6 + k * 0.6);
    ctx.globalAlpha = 1 - k;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.x);
    ctx.drawImage(POP_STAR(), -r, -r, r * 2, r * 2);
    ctx.restore();
    if (!this.lowFx) {
      ctx.fillStyle = f.color ?? '#e8352e';
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + f.y;
        const d = r * (0.9 + k * 0.8);
        ctx.fillRect(f.x + Math.cos(a) * d - 1.5, f.y + Math.sin(a) * d - 1.5, 3, 3);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawOverlays(view: View, t: number) {
    const { ctx, sim } = this;
    const sel = view.selected;
    if (sel) {
      const r = Number.isFinite(sel.stats.range) ? sel.stats.range * sel.mod.range : 0;
      if (r > 0) {
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sel.px, sel.py, r, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      if (sel.stats.aura && sel.stats.aura.range < 1000) {
        ctx.strokeStyle = 'rgba(255,216,77,0.7)';
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(sel.x, sel.y, sel.stats.aura.range, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (sel.tx !== null && sel.ty !== null) this.crosshair(sel.tx, sel.ty, '#ff5f5f', t);
    }
    if (view.aiming) this.crosshair(view.aiming.tx ?? WORLD_W / 2, view.aiming.ty ?? WORLD_H / 2, '#ffd84d', t);
    if (view.showRanges) {
      for (const tw of sim.towers) {
        if (!Number.isFinite(tw.stats.range) || tw.summon) continue;
        ctx.strokeStyle = 'rgba(255,255,255,0.25)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(tw.px, tw.py, tw.stats.range * tw.mod.range, 0, TAU);
        ctx.stroke();
      }
    }
    const g = view.ghost;
    if (g) {
      ctx.fillStyle = g.ok ? 'rgba(255,255,255,0.18)' : 'rgba(255,60,60,0.22)';
      ctx.strokeStyle = g.ok ? 'rgba(255,255,255,0.85)' : 'rgba(255,60,60,0.9)';
      ctx.lineWidth = 2;
      if (Number.isFinite(g.range)) {
        ctx.beginPath();
        ctx.arc(g.x, g.y, g.range, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.globalAlpha = 0.8;
      paintTower(ctx, g.id.replace('hero:', ''), g.size * ART, -Math.PI / 2, [0, 0, 0], t, { flying: g.id === 'ace' || g.id === 'heli' });
      ctx.restore();
      if (!g.ok) {
        ctx.strokeStyle = '#ff3b3b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(g.x - 8, g.y - 8);
        ctx.lineTo(g.x + 8, g.y + 8);
        ctx.moveTo(g.x + 8, g.y - 8);
        ctx.lineTo(g.x - 8, g.y + 8);
        ctx.stroke();
      }
    }
    if (view.trap) this.crosshair(view.trap.x, view.trap.y, '#5fdc7a', t);
  }

  private crosshair(x: number, y: number, color: string, t: number) {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    const r = 16 + Math.sin(t * 6) * 2;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.moveTo(x - r - 6, y);
    ctx.lineTo(x - r + 6, y);
    ctx.moveTo(x + r - 6, y);
    ctx.lineTo(x + r + 6, y);
    ctx.moveTo(x, y - r - 6);
    ctx.lineTo(x, y - r + 6);
    ctx.moveTo(x, y + r - 6);
    ctx.lineTo(x, y + r + 6);
    ctx.stroke();
  }
}
