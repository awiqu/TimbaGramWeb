/**
 * Sounds made on the fly with WebAudio: no files to download. Pops are frequent, so every sound has a
 * minimal gap and a cap per frame; iOS needs the context to be resumed from a touch first.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let enabled = true;
let musicOn = false;
const last = new Map<string, number>();

function ac(): AudioContext | null {
  if (ctx) return ctx;
  const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return null;
  ctx = new C();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return ctx;
}

/** call from a touch: iOS keeps audio silent until then */
export function unlockAudio() {
  const c = ac();
  if (c && c.state === 'suspended') void c.resume();
}

export function setSound(on: boolean) {
  enabled = on;
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0, delay = 0) {
  const c = ctx!;
  const t0 = c.currentTime + delay;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(master!);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function hiss(dur: number, vol: number, filter: BiquadFilterType, freq: number, q = 1, delay = 0) {
  const c = ctx!;
  const t0 = c.currentTime + delay;
  const s = c.createBufferSource();
  s.buffer = noise;
  const f = c.createBiquadFilter();
  f.type = filter;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(f);
  f.connect(g);
  g.connect(master!);
  s.start(t0);
  s.stop(t0 + dur + 0.02);
}

const GAP: Record<string, number> = { pop: 0.035, moabPop: 0.1, boom: 0.06, bigboom: 0.15, clink: 0.12, dart: 0.05, laser: 0.08, zap: 0.08, sniper: 0.06, cash: 0.06, leak: 0.15, freeze: 0.2, fire: 0.15, pulse: 0.15, mortar: 0.12 };

/** play the sounds the simulation asked for in this frame */
export function playAll(names: string[]) {
  if (!enabled || !names.length) return;
  const c = ac();
  if (!c || c.state !== 'running') return;
  const now = c.currentTime;
  const seen = new Set<string>();
  for (const n of names) {
    if (seen.has(n)) continue;
    seen.add(n);
    const gap = GAP[n] ?? 0.05;
    if (now - (last.get(n) ?? -1) < gap) continue;
    last.set(n, now);
    play(n);
  }
}

export function play(name: string) {
  if (!enabled) return;
  const c = ac();
  if (!c || c.state !== 'running') return;
  switch (name) {
    case 'pop':
      tone(500 + Math.random() * 500, 0.06, 'triangle', 0.18, 0.4);
      hiss(0.04, 0.12, 'highpass', 2500);
      break;
    case 'moabPop':
      tone(120, 0.35, 'sawtooth', 0.25, 0.4);
      hiss(0.3, 0.3, 'lowpass', 900);
      break;
    case 'boom':
      hiss(0.25, 0.3, 'lowpass', 700);
      tone(90, 0.2, 'sine', 0.3, 0.5);
      break;
    case 'bigboom':
      hiss(0.6, 0.45, 'lowpass', 500);
      tone(60, 0.5, 'sine', 0.45, 0.5);
      break;
    case 'clink':
      tone(1800, 0.08, 'square', 0.05, 1.2);
      break;
    case 'sniper':
      hiss(0.08, 0.35, 'bandpass', 1500, 2);
      tone(220, 0.12, 'square', 0.08, 0.3);
      break;
    case 'laser':
      tone(1200, 0.08, 'sawtooth', 0.05, 0.5);
      break;
    case 'zap':
      hiss(0.12, 0.2, 'bandpass', 3000, 4);
      tone(800, 0.1, 'square', 0.05, 2);
      break;
    case 'freeze':
      tone(1600, 0.25, 'sine', 0.08, 1.5);
      hiss(0.2, 0.08, 'highpass', 5000);
      break;
    case 'fire':
      hiss(0.25, 0.15, 'bandpass', 900, 0.7);
      break;
    case 'pulse':
      tone(300, 0.15, 'sine', 0.12, 0.5);
      break;
    case 'mortar':
      tone(140, 0.15, 'sine', 0.25, 0.6);
      hiss(0.1, 0.15, 'lowpass', 1200);
      break;
    case 'place':
      tone(420, 0.08, 'triangle', 0.25);
      tone(630, 0.1, 'triangle', 0.2, 1, 0.06);
      break;
    case 'upgrade':
      [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, 'triangle', 0.2, 1, i * 0.06));
      break;
    case 'sell':
      tone(880, 0.08, 'square', 0.1);
      tone(660, 0.12, 'square', 0.1, 1, 0.07);
      break;
    case 'cash':
      tone(1320, 0.06, 'square', 0.06);
      tone(1760, 0.1, 'square', 0.06, 1, 0.05);
      break;
    case 'leak':
      tone(200, 0.2, 'sawtooth', 0.12, 0.6);
      break;
    case 'leakBig':
      tone(110, 0.5, 'sawtooth', 0.25, 0.5);
      break;
    case 'round':
      tone(660, 0.12, 'triangle', 0.18);
      tone(990, 0.18, 'triangle', 0.18, 1, 0.1);
      break;
    case 'level':
      [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.16, 'triangle', 0.18, 1, i * 0.07));
      break;
    case 'ability':
      hiss(0.4, 0.2, 'bandpass', 1200, 1);
      tone(300, 0.4, 'sawtooth', 0.12, 3);
      break;
    case 'win':
      [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.22, 'triangle', 0.22, 1, i * 0.13));
      break;
    case 'lose':
      [392, 330, 262, 196].forEach((f, i) => tone(f, 0.35, 'sawtooth', 0.15, 0.9, i * 0.22));
      break;
    case 'click':
      tone(900, 0.03, 'square', 0.06);
      break;
    case 'error':
      tone(180, 0.12, 'square', 0.1);
      break;
    default:
      break;
  }
}

// ------------------------------------------------------------------ music

let musicTimer: ReturnType<typeof setInterval> | null = null;
let beat = 0;
const MELODY = [0, 4, 7, 12, 7, 4, 2, 5, 9, 12, 9, 5, 4, 7, 11, 14, 11, 7, 2, 5, 9, 7, 4, 2];
const BASS = [0, 0, 5, 5, 7, 7, 5, 5];

/** a light marimba loop in C major */
export function setMusic(on: boolean) {
  musicOn = on;
  if (!on) {
    if (musicTimer) clearInterval(musicTimer);
    musicTimer = null;
    return;
  }
  if (musicTimer) return;
  musicTimer = setInterval(() => {
    if (!musicOn || !enabled) return;
    const c = ac();
    if (!c || c.state !== 'running') return;
    const base = 261.63;
    const note = MELODY[beat % MELODY.length]!;
    tone(base * 2 ** (note / 12), 0.25, 'triangle', 0.05);
    if (beat % 3 === 0) tone((base / 2) * 2 ** (BASS[Math.floor(beat / 3) % BASS.length]! / 12), 0.5, 'sine', 0.07);
    beat++;
  }, 230);
}
