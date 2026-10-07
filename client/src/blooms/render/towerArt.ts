import { shade } from './bloonArt';

/**
 * Towers seen from above, facing +x, around (0, 0) in world units. `up` = tiers of the three paths:
 * the top tier changes the colours and adds details, so upgrades are visible on the field.
 */

const FUR = '#9a6233';
const FACE = '#f2c9a0';

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string, lw = 1.2) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

function shadow(ctx: CanvasRenderingContext2D, r: number) {
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(2, 3, r, r * 0.85, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** a monkey: shoulders, two arms reaching forward, a head with ears */
function monkey(ctx: CanvasRenderingContext2D, s: number, fur: string, opts: { arms?: 'hold' | 'wide' | 'up'; face?: string; shirt?: string } = {}) {
  const o = '#3a2414';
  // shoulders / shirt
  circle(ctx, -s * 0.15, 0, s * 0.72, opts.shirt ?? fur, o);
  // arms
  const arms = opts.arms ?? 'hold';
  const ay = arms === 'wide' ? s * 0.62 : s * 0.42;
  const ax = arms === 'up' ? s * 0.05 : s * 0.45;
  circle(ctx, ax, -ay, s * 0.22, fur, o);
  circle(ctx, ax, ay, s * 0.22, fur, o);
  // ears
  circle(ctx, s * 0.08, -s * 0.5, s * 0.2, fur, o);
  circle(ctx, s * 0.08, s * 0.5, s * 0.2, fur, o);
  circle(ctx, s * 0.08, -s * 0.5, s * 0.1, opts.face ?? FACE);
  circle(ctx, s * 0.08, s * 0.5, s * 0.1, opts.face ?? FACE);
  // head
  circle(ctx, s * 0.1, 0, s * 0.45, fur, o);
  ctx.fillStyle = opts.face ?? FACE;
  ctx.beginPath();
  ctx.ellipse(s * 0.3, 0, s * 0.22, s * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
}

const top = (up: number[]) => {
  let best = 0;
  let path = -1;
  up.forEach((v, i) => {
    if (v > best) {
      best = v;
      path = i;
    }
  });
  return { tier: best, path };
};

/** a ring under towers with a high tier: red, blue or green by the path, gold at tier 5 */
function tierRing(ctx: CanvasRenderingContext2D, s: number, up: number[], t: number) {
  const { tier, path } = top(up);
  if (tier < 3) return;
  const colors = ['#ff5f5f', '#5fa8ff', '#5fdc7a'];
  ctx.save();
  if (tier === 5) {
    ctx.strokeStyle = `rgba(255,216,77,${0.55 + Math.sin(t * 4) * 0.25})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, s * 1.15, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = colors[path]!;
  ctx.globalAlpha = tier >= 4 ? 0.9 : 0.6;
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.arc(0, 0, s * 1.02, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function paintTower(ctx: CanvasRenderingContext2D, id: string, size: number, angle: number, up: number[], t: number, extra: { flying?: boolean; level?: number } = {}) {
  const s = size;
  const [p1, p2, p3] = up as [number, number, number];
  ctx.save();
  if (!extra.flying) {
    shadow(ctx, s);
    tierRing(ctx, s, up, t);
  }
  switch (id) {
    case 'dart': {
      ctx.rotate(angle);
      const shirt = p1 >= 4 ? '#5a5f6a' : p2 >= 3 ? '#2f74d0' : p3 >= 3 ? '#3f6a2a' : undefined;
      monkey(ctx, s, FUR, { shirt });
      // the dart or the crossbow in the hands
      if (p3 >= 3) {
        ctx.strokeStyle = '#5a3a1a';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(s * 0.5, -s * 0.55);
        ctx.quadraticCurveTo(s * 0.9, 0, s * 0.5, s * 0.55);
        ctx.stroke();
      } else if (p1 >= 3) circle(ctx, s * 0.85, 0, s * 0.35, '#7a7f8a', '#3a3f48');
      else {
        ctx.strokeStyle = '#555';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(s * 0.45, s * 0.42);
        ctx.lineTo(s * 1.0, s * 0.42);
        ctx.stroke();
      }
      if (p1 >= 1 || p2 >= 1 || p3 >= 1) {
        // a headband
        ctx.strokeStyle = p2 >= 4 ? '#ffd84d' : '#e8352e';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(s * 0.1, 0, s * 0.42, Math.PI * 0.55, Math.PI * 1.45);
        ctx.stroke();
      }
      break;
    }
    case 'boomerang': {
      ctx.rotate(angle);
      monkey(ctx, s, FUR, { shirt: p2 >= 3 ? '#8a92a2' : p1 >= 3 ? '#c4602f' : '#f0b24a' });
      ctx.strokeStyle = p1 >= 2 ? '#c9ccd2' : '#e8a020';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(s * 0.75, s * 0.2, s * 0.35, -1.2, 1.2);
      ctx.stroke();
      break;
    }
    case 'bomb': {
      ctx.rotate(angle);
      circle(ctx, 0, 0, s * 0.9, '#4a4f58', '#1f2228', 1.5);
      circle(ctx, 0, 0, s * 0.6, '#5f646e');
      const len = p2 >= 2 ? 1.45 : 1.25;
      ctx.fillStyle = p2 >= 3 ? '#8a2f2f' : '#2f3238';
      ctx.fillRect(0, -s * 0.32, s * len, s * 0.64);
      ctx.fillStyle = '#1a1c20';
      ctx.fillRect(s * len - 3, -s * 0.38, 5, s * 0.76);
      if (p1 >= 3) circle(ctx, -s * 0.2, 0, s * 0.3, '#ff7a2a');
      if (p3 >= 2) circle(ctx, -s * 0.45, 0, s * 0.18, '#ffd84d');
      break;
    }
    case 'tack': {
      ctx.rotate(t * (p3 >= 4 ? 4 : 0.6));
      const body = p1 >= 3 ? '#ff7a2a' : p2 >= 3 ? '#9aa4b2' : '#e05a9e';
      ctx.fillStyle = body;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const x = Math.cos(a) * s * 0.85;
        const y = Math.sin(a) * s * 0.85;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = shade('#e05a9e', -0.5);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.fillStyle = '#5a5f6a';
        ctx.save();
        ctx.rotate(a);
        ctx.fillRect(s * 0.6, -2.5, s * 0.45, 5);
        ctx.restore();
      }
      circle(ctx, 0, 0, s * 0.35, p1 >= 4 ? '#ffd84d' : '#ffd0e8');
      break;
    }
    case 'ice': {
      ctx.rotate(angle);
      monkey(ctx, s, '#7cc4ec', { face: '#e8f8ff', shirt: p2 >= 3 ? '#4a8ac0' : p3 >= 3 ? '#a8d8f0' : undefined });
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.translate(-s * 0.2, 0);
        ctx.rotate((i * Math.PI) / 3);
        ctx.beginPath();
        ctx.moveTo(-s * 0.3, 0);
        ctx.lineTo(s * 0.3, 0);
        ctx.stroke();
        ctx.restore();
      }
      if (p3 >= 3) {
        ctx.fillStyle = '#5fa8d8';
        ctx.fillRect(s * 0.4, -s * 0.15, s * 0.7, s * 0.3);
      }
      break;
    }
    case 'glue': {
      ctx.rotate(angle);
      monkey(ctx, s, FUR, { shirt: '#e0c23a' });
      ctx.fillStyle = p1 >= 3 ? '#5fbf4a' : '#a8e05f';
      ctx.fillRect(s * 0.3, -s * 0.18, s * 0.85, s * 0.36);
      circle(ctx, s * 0.25, 0, s * 0.25, p2 >= 3 ? '#ff9a3c' : '#f4f0e0', '#6b6f2a');
      break;
    }
    case 'sniper': {
      ctx.rotate(angle);
      monkey(ctx, s, FUR, { shirt: '#5d6b3a' });
      ctx.fillStyle = '#2a2a30';
      ctx.fillRect(s * 0.2, -s * 0.08, s * (p1 >= 3 ? 1.7 : 1.4), s * 0.16);
      // helmet
      ctx.fillStyle = p2 >= 3 ? '#3a4a2a' : '#6b7a3a';
      ctx.beginPath();
      ctx.arc(s * 0.08, 0, s * 0.42, Math.PI * 0.5, Math.PI * 1.5);
      ctx.fill();
      if (p2 >= 1) circle(ctx, s * 0.32, 0, s * 0.12, '#3cff8a');
      break;
    }
    case 'sub': {
      ctx.rotate(angle);
      const body = p2 >= 3 ? '#2f3a4a' : '#3a5e7a';
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 1.1, s * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1a2a3a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#ffd84d';
      ctx.fillRect(-s * 0.25, -s * 0.22, s * 0.5, s * 0.44);
      circle(ctx, s * 0.6, 0, s * 0.12, '#bfeaff');
      if (p1 >= 4) circle(ctx, -s * 0.6, 0, s * 0.18, '#3cff8a');
      break;
    }
    case 'boat': {
      ctx.rotate(angle);
      ctx.fillStyle = p1 >= 3 ? '#5a5f6a' : '#8a5a2b';
      ctx.beginPath();
      ctx.moveTo(s * 1.25, 0);
      ctx.quadraticCurveTo(s * 0.6, -s * 0.65, -s * 0.9, -s * 0.5);
      ctx.lineTo(-s * 0.9, s * 0.5);
      ctx.quadraticCurveTo(s * 0.6, s * 0.65, s * 1.25, 0);
      ctx.fill();
      ctx.strokeStyle = '#3a2414';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#c49a6a';
      ctx.fillRect(-s * 0.7, -s * 0.32, s * 1.4, s * 0.64);
      // the sail seen from above
      ctx.fillStyle = p3 >= 3 ? '#ffd84d' : p2 >= 4 ? '#1a1a1f' : '#f4f0e0';
      ctx.fillRect(-s * 0.1, -s * 0.75, s * 0.18, s * 1.5);
      if (p2 >= 3) circle(ctx, s * 0.75, 0, s * 0.18, '#2a2a30');
      break;
    }
    case 'ace': {
      ctx.rotate(angle);
      const c = p2 >= 3 ? '#3a3f48' : p3 >= 4 ? '#5a2f8a' : '#c43d3d';
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.ellipse(0, 0, s * 1.05, s * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(s * 0.2, 0);
      ctx.lineTo(-s * 0.2, -s * 1.1);
      ctx.lineTo(-s * 0.45, -s * 1.1);
      ctx.lineTo(-s * 0.2, 0);
      ctx.lineTo(-s * 0.45, s * 1.1);
      ctx.lineTo(-s * 0.2, s * 1.1);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(-s * 1.0, -s * 0.45, s * 0.2, s * 0.9);
      circle(ctx, s * 0.45, 0, s * 0.16, '#bfeaff');
      ctx.save();
      ctx.translate(s * 1.05, 0);
      ctx.rotate(t * 40);
      ctx.fillStyle = 'rgba(30,30,30,0.6)';
      ctx.fillRect(-1, -s * 0.35, 2, s * 0.7);
      ctx.restore();
      break;
    }
    case 'heli': {
      ctx.rotate(angle);
      const c = p1 >= 4 ? '#2a2f3a' : p2 >= 4 ? '#5a6b3a' : '#4a7a3a';
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.ellipse(s * 0.15, 0, s * 0.65, s * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-s * 1.2, -s * 0.1, s * 1.1, s * 0.2);
      ctx.fillRect(-s * 1.25, -s * 0.3, s * 0.15, s * 0.6);
      circle(ctx, s * 0.45, 0, s * 0.2, '#bfeaff');
      ctx.save();
      ctx.rotate(t * 25);
      ctx.fillStyle = 'rgba(30,30,30,0.45)';
      for (let i = 0; i < 2; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.fillRect(-s * 1.2, -1.5, s * 2.4, 3);
      }
      ctx.restore();
      break;
    }
    case 'mortar': {
      circle(ctx, 0, 0, s * 0.95, '#6b6f4a', '#2a2f1a', 1.5);
      ctx.rotate(angle);
      circle(ctx, s * 0.2, 0, s * 0.5, p1 >= 4 ? '#3a3a3f' : '#4a4f3a', '#1a1a1a');
      circle(ctx, s * 0.32, 0, s * 0.28, '#1a1a1a');
      if (p3 >= 2) circle(ctx, -s * 0.55, 0, s * 0.16, '#ff7a2a');
      if (p2 >= 4) {
        circle(ctx, s * 0.1, -s * 0.6, s * 0.2, '#1a1a1a');
        circle(ctx, s * 0.1, s * 0.6, s * 0.2, '#1a1a1a');
      }
      break;
    }
    case 'dartling': {
      ctx.rotate(angle);
      monkey(ctx, s * 0.85, FUR, { shirt: '#4b5560', arms: 'wide' });
      ctx.fillStyle = p1 >= 3 ? '#8a2f5a' : p2 >= 3 ? '#6b4a2a' : '#3a3f48';
      ctx.fillRect(s * 0.1, -s * 0.28, s * 1.3, s * 0.56);
      ctx.fillStyle = '#1a1c20';
      for (let i = -1; i <= 1; i++) ctx.fillRect(s * 1.1, i * s * 0.16 - 2, s * 0.45, 4);
      if (p1 >= 4) circle(ctx, s * 1.4, 0, s * 0.18, '#ff4fd8');
      break;
    }
    case 'wizard': {
      ctx.rotate(angle);
      const robe = p2 >= 3 ? '#c43d3d' : p3 >= 4 ? '#2a2a33' : '#6b46c1';
      monkey(ctx, s, FUR, { shirt: robe });
      // the hat, a star on it
      ctx.fillStyle = robe;
      ctx.beginPath();
      ctx.arc(s * 0.1, 0, s * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = shade(robe, -0.3);
      ctx.beginPath();
      ctx.arc(s * 0.1, 0, s * 0.28, 0, Math.PI * 2);
      ctx.fill();
      circle(ctx, s * 0.1, 0, s * 0.1, '#ffd84d');
      if (p1 >= 3) circle(ctx, s * 0.75, s * 0.4, s * 0.15, '#c8a8ff');
      if (p2 >= 1) circle(ctx, s * 0.75, -s * 0.4, s * 0.15, '#ff8a2a');
      break;
    }
    case 'super': {
      ctx.rotate(angle);
      const cape = p1 >= 3 ? '#ffd84d' : p3 >= 3 ? '#1a1a1f' : '#e8352e';
      ctx.fillStyle = cape;
      ctx.beginPath();
      ctx.moveTo(-s * 0.2, -s * 0.7);
      ctx.lineTo(-s * 1.2, -s * 0.5 + Math.sin(t * 6) * 2);
      ctx.lineTo(-s * 1.2, s * 0.5 + Math.sin(t * 6) * 2);
      ctx.lineTo(-s * 0.2, s * 0.7);
      ctx.fill();
      monkey(ctx, s, FUR, { shirt: p2 >= 3 ? '#8a92a2' : p3 >= 3 ? '#2a2a33' : '#2f6fd0', arms: 'wide' });
      ctx.fillStyle = p1 >= 3 ? '#ff8a2a' : '#ffd84d';
      ctx.font = `bold ${s * 0.5}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.save();
      ctx.translate(-s * 0.3, 0);
      ctx.rotate(Math.PI / 2);
      ctx.fillText('S', 0, 0);
      ctx.restore();
      break;
    }
    case 'ninja': {
      ctx.rotate(angle);
      monkey(ctx, s, '#2a2a33', { face: '#d9b48a', shirt: p2 >= 3 ? '#1a1a1f' : '#3a3a45' });
      ctx.strokeStyle = p1 >= 4 ? '#ffd84d' : '#e8352e';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(s * 0.1, 0, s * 0.42, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s * 0.3, 0);
      ctx.lineTo(-s * 0.8, -s * 0.2);
      ctx.moveTo(-s * 0.3, 0);
      ctx.lineTo(-s * 0.8, s * 0.2);
      ctx.stroke();
      break;
    }
    case 'alch': {
      ctx.rotate(angle);
      monkey(ctx, s, FUR, { shirt: p1 >= 3 ? '#c43d3d' : p3 >= 3 ? '#d4a02a' : '#3a8a6a' });
      // goggles
      circle(ctx, s * 0.32, -s * 0.15, s * 0.11, '#a8f0ff', '#2a2a2a');
      circle(ctx, s * 0.32, s * 0.15, s * 0.11, '#a8f0ff', '#2a2a2a');
      circle(ctx, s * 0.7, s * 0.45, s * 0.2, p2 >= 3 ? '#ff5f5f' : '#a8f070', '#2a4a2a');
      break;
    }
    case 'druid': {
      ctx.rotate(angle);
      monkey(ctx, s, '#8a6a3a', { shirt: p1 >= 3 ? '#5a7ab0' : p2 >= 3 ? '#2f6a2a' : '#3f7f2f' });
      ctx.fillStyle = p3 >= 3 ? '#c43d3d' : '#7fcf4f';
      for (let i = 0; i < 6; i++) {
        const a = Math.PI * 0.6 + (i / 5) * Math.PI * 0.8;
        ctx.beginPath();
        ctx.ellipse(s * 0.1 + Math.cos(a) * s * 0.42, Math.sin(a) * s * 0.42, s * 0.16, s * 0.08, a, 0, Math.PI * 2);
        ctx.fill();
      }
      if (p1 >= 2) circle(ctx, s * 0.75, -s * 0.4, s * 0.13, '#c8e6ff');
      break;
    }
    case 'farm': {
      const field = p2 >= 3 ? '#8a7a5a' : p3 >= 3 ? '#a87a4a' : '#7a5a2a';
      ctx.fillStyle = field;
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.strokeStyle = '#4a3418';
      ctx.lineWidth = 2;
      ctx.strokeRect(-s, -s, s * 2, s * 2);
      ctx.strokeStyle = 'rgba(0,0,0,0.2)';
      ctx.lineWidth = 1;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(-s, i * s * 0.4);
        ctx.lineTo(s, i * s * 0.4);
        ctx.stroke();
      }
      const trees = p1 >= 3 ? 4 : p1 >= 1 ? 3 : 2;
      for (let i = 0; i < trees; i++) {
        const x = (i % 2 ? 0.45 : -0.45) * s;
        const y = (i < 2 ? -0.4 : 0.45) * s;
        circle(ctx, x, y, s * 0.32, '#3f9a3a', '#2f6a2a');
        circle(ctx, x + s * 0.08, y - s * 0.05, s * 0.12, '#ffe14d');
      }
      if (p2 >= 3) {
        // the bank building
        ctx.fillStyle = '#e8e2d0';
        ctx.fillRect(-s * 0.45, -s * 0.3, s * 0.9, s * 0.6);
        ctx.fillStyle = '#3cbf4a';
        ctx.font = `bold ${s * 0.5}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('$', 0, 0);
      }
      if (p3 >= 3) {
        ctx.fillStyle = '#d23a3a';
        ctx.fillRect(-s * 0.95, -s * 0.95, s * 0.6, s * 0.35);
      }
      break;
    }
    case 'spike': {
      ctx.fillStyle = p1 >= 4 ? '#8a2f2f' : '#6b6f78';
      ctx.fillRect(-s * 0.85, -s * 0.85, s * 1.7, s * 1.7);
      ctx.strokeStyle = '#2a2f38';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-s * 0.85, -s * 0.85, s * 1.7, s * 1.7);
      ctx.save();
      ctx.rotate(t * 2);
      ctx.fillStyle = '#c9ccd2';
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.15);
        ctx.lineTo(s * 0.6, 0);
        ctx.lineTo(0, s * 0.15);
        ctx.fill();
      }
      ctx.restore();
      circle(ctx, 0, 0, s * 0.25, p2 >= 3 ? '#ff5f5f' : '#ffd84d');
      break;
    }
    case 'village': {
      const roof = p2 >= 3 ? '#2a2f48' : p3 >= 3 ? '#d4a02a' : p1 >= 3 ? '#c43d3d' : '#b07a3a';
      circle(ctx, 0, 0, s * 0.95, '#e8d9c5', '#7a5a2a', 2);
      ctx.fillStyle = roof;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        const r = i % 2 ? s * 0.55 : s * 0.85;
        i ? ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r) : ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      circle(ctx, 0, 0, s * 0.25, shade(roof, -0.3));
      if (p2 >= 2) {
        ctx.save();
        ctx.rotate(t * 2);
        ctx.strokeStyle = '#3cff8a';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(s * 0.8, 0);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'engineer': {
      ctx.rotate(angle);
      monkey(ctx, s, FUR, { shirt: '#d07a2a' });
      ctx.fillStyle = '#ffd84d';
      ctx.beginPath();
      ctx.arc(s * 0.1, 0, s * 0.46, Math.PI * 0.5, Math.PI * 1.5);
      ctx.fill();
      ctx.fillStyle = '#5a5f6a';
      ctx.fillRect(s * 0.35, s * 0.25, s * 0.7, s * 0.25);
      break;
    }
    // ---- heroes
    case 'quincy': {
      ctx.rotate(angle);
      monkey(ctx, s, FUR, { shirt: '#3f8f4a' });
      ctx.strokeStyle = '#8a5a2b';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(s * 0.45, 0, s * 0.6, -1.2, 1.2);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(s * 0.68, -s * 0.55);
      ctx.lineTo(s * 0.68, s * 0.55);
      ctx.stroke();
      break;
    }
    case 'gwen': {
      ctx.rotate(angle);
      monkey(ctx, s, '#c4602f', { shirt: '#e0603a' });
      ctx.fillStyle = '#5a5f6a';
      ctx.fillRect(s * 0.3, -s * 0.15, s * 0.9, s * 0.3);
      circle(ctx, s * 1.2, 0, s * 0.16 + Math.sin(t * 20) * 1, '#ffb02e');
      break;
    }
    case 'striker': {
      ctx.rotate(angle);
      monkey(ctx, s, FUR, { shirt: '#5a6b3a' });
      ctx.fillStyle = '#3a3f48';
      ctx.fillRect(-s * 0.2, -s * 0.55, s * 1.5, s * 0.3);
      ctx.fillStyle = '#ff7a2a';
      ctx.beginPath();
      ctx.arc(s * 0.1, 0, s * 0.42, Math.PI * 0.5, Math.PI * 1.5);
      ctx.fill();
      break;
    }
    case 'obyn': {
      ctx.rotate(angle);
      monkey(ctx, s, '#3f7f2f', { face: '#a8e05f', shirt: '#2f5a22' });
      ctx.strokeStyle = '#8a5a2b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-s * 0.1, -s * 0.4);
      ctx.lineTo(-s * 0.5, -s * 0.8);
      ctx.moveTo(-s * 0.1, s * 0.4);
      ctx.lineTo(-s * 0.5, s * 0.8);
      ctx.stroke();
      break;
    }
    case 'pat': {
      ctx.rotate(angle);
      monkey(ctx, s, '#7a5a3a', { face: '#e8d9c5', shirt: '#5a3a1a', arms: 'wide' });
      break;
    }
    case 'ben': {
      ctx.rotate(angle);
      monkey(ctx, s, FUR, { shirt: '#2a2f3a' });
      ctx.fillStyle = '#1a1c20';
      ctx.fillRect(s * 0.4, -s * 0.4, s * 0.55, s * 0.8);
      ctx.fillStyle = '#3cff8a';
      ctx.fillRect(s * 0.45, -s * 0.33, s * 0.45, s * 0.6);
      break;
    }
    case 'adora': {
      ctx.rotate(angle);
      ctx.fillStyle = `rgba(255,216,77,${0.3 + Math.sin(t * 3) * 0.15})`;
      ctx.beginPath();
      ctx.arc(0, 0, s * 1.15, 0, Math.PI * 2);
      ctx.fill();
      monkey(ctx, s, '#f5d9a0', { face: '#fff2d8', shirt: '#f5c542' });
      circle(ctx, s * 0.1, 0, s * 0.2, '#ffffff');
      break;
    }
    // ---- helpers summoned by towers
    case 'sentry': {
      circle(ctx, 0, 0, s * 0.8, '#d07a2a', '#5a3a1a');
      ctx.rotate(angle);
      ctx.fillStyle = '#3a3f48';
      ctx.fillRect(0, -s * 0.2, s * 1.1, s * 0.4);
      break;
    }
    case 'phoenix': {
      ctx.rotate(angle);
      ctx.fillStyle = '#ff7a2a';
      ctx.beginPath();
      ctx.moveTo(s * 1.2, 0);
      ctx.lineTo(-s * 0.5, -s * 1.3 + Math.sin(t * 12) * 4);
      ctx.lineTo(-s * 0.2, 0);
      ctx.lineTo(-s * 0.5, s * 1.3 - Math.sin(t * 12) * 4);
      ctx.closePath();
      ctx.fill();
      circle(ctx, s * 0.3, 0, s * 0.4, '#ffd84d');
      circle(ctx, s * 0.6, 0, s * 0.15, '#e8352e');
      break;
    }
    case 'storm': {
      ctx.rotate(t * 8);
      ctx.strokeStyle = 'rgba(220,240,255,0.8)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.rotate((Math.PI * 2) / 3);
        ctx.beginPath();
        ctx.arc(s * 0.3, 0, s * 0.8, 0, Math.PI);
        ctx.stroke();
      }
      break;
    }
    default:
      ctx.rotate(angle);
      monkey(ctx, s, FUR);
  }
  ctx.restore();
  if (extra.level) {
    // the hero's level
    ctx.fillStyle = '#1a1c20';
    ctx.beginPath();
    ctx.arc(s * 0.75, s * 0.75, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffd84d';
    ctx.font = 'bold 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(extra.level), s * 0.75, s * 0.78);
  }
}

const iconCache = new Map<string, string>();

/** a picture of a tower for the shop and the upgrade panel */
export function towerIcon(id: string, up: number[] = [0, 0, 0], size = 56): string {
  const key = `${id}:${up.join('')}:${size}`;
  const hit = iconCache.get(key);
  if (hit) return hit;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement('canvas');
  c.width = c.height = Math.round(size * dpr);
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width / 2, c.height / 2);
  const k = (size * dpr) / 44;
  ctx.scale(k, k);
  paintTower(ctx, id, 16, -Math.PI / 2, up, 0, { flying: id === 'ace' || id === 'heli' });
  const url = c.toDataURL();
  iconCache.set(key, url);
  return url;
}
