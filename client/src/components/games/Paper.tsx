import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../strings';
import { type Dir, GameBar, rand, useBest, useDirections } from './common';

/**
 * Paper.io: leave your land, draw a line and come back to take everything it encloses.
 * Crossing someone's line knocks them out; if someone crosses yours, you are out. Bots play too.
 */

const N = 60;
const CELL = 14;
const TICK = 115;
const BOT_NAMES = ['Тимофей', 'Пупс', 'Барсик', 'Кекс', 'Зефирка', 'Бублик'];
const COLORS = ['#3390ec', '#ff5f6d', '#34c759', '#ff9f0a', '#af52de', '#00c7be', '#ff2d92'];
const DIRS: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };

interface P {
  id: number;
  name: string;
  color: string;
  x: number;
  y: number;
  px: number; // previous cell, for smooth drawing
  py: number;
  dir: Dir;
  next: Dir;
  alive: boolean;
  bot: boolean;
  trail: number[];
  respawnAt: number;
  // bot mind
  wander: number;
  goHome: boolean;
}

interface World {
  own: Int8Array;
  trail: Int8Array;
  players: P[];
  over: boolean;
  tick: number;
}

const idx = (x: number, y: number) => y * N + x;

function claimStart(w: World, p: P) {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) w.own[idx(p.x + dx, p.y + dy)] = p.id;
}

function freeSpot(w: World): [number, number] {
  for (let k = 0; k < 200; k++) {
    const x = 3 + rand(N - 6);
    const y = 3 + rand(N - 6);
    let ok = true;
    for (let dy = -2; dy <= 2 && ok; dy++) for (let dx = -2; dx <= 2; dx++) if (w.own[idx(x + dx, y + dy)] !== -1 || w.trail[idx(x + dx, y + dy)] !== -1) ok = false;
    if (ok) return [x, y];
  }
  return [3 + rand(N - 6), 3 + rand(N - 6)];
}

function spawnPlayer(w: World, p: P) {
  const [x, y] = freeSpot(w);
  Object.assign(p, { x, y, px: x, py: y, alive: true, trail: [], goHome: false, wander: 0 });
  claimStart(w, p);
}

function kill(w: World, p: P) {
  p.alive = false;
  for (const c of p.trail) w.trail[c] = -1;
  p.trail = [];
  for (let i = 0; i < w.own.length; i++) if (w.own[i] === p.id) w.own[i] = -1;
  p.respawnAt = w.tick + 18;
}

/** Turn the trail into land and take everything the land now encloses. */
function capture(w: World, p: P) {
  for (const c of p.trail) {
    w.own[c] = p.id;
    w.trail[c] = -1;
  }
  p.trail = [];
  // flood from the border through everything that is not p's land: what stays unreached is enclosed
  const seen = new Uint8Array(N * N);
  const stack: number[] = [];
  for (let i = 0; i < N; i++) {
    for (const c of [idx(i, 0), idx(i, N - 1), idx(0, i), idx(N - 1, i)]) {
      if (w.own[c] !== p.id && !seen[c]) {
        seen[c] = 1;
        stack.push(c);
      }
    }
  }
  while (stack.length) {
    const c = stack.pop()!;
    const x = c % N;
    const y = (c - x) / N;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
      const n = idx(nx, ny);
      if (seen[n] || w.own[n] === p.id) continue;
      seen[n] = 1;
      stack.push(n);
    }
  }
  for (let i = 0; i < N * N; i++) {
    if (!seen[i] && w.own[i] !== p.id) {
      // an enemy's line inside the new land knocks them out
      const tr = w.trail[i];
      if (tr !== -1) {
        const victim = w.players[tr];
        if (victim && victim.alive && victim.id !== p.id) kill(w, victim);
      }
      w.own[i] = p.id;
    }
  }
}

function botThink(w: World, p: P) {
  const inside = w.own[idx(p.x, p.y)] === p.id;
  if (inside) {
    p.goHome = false;
    p.wander = 6 + rand(12);
  } else if (p.trail.length >= p.wander) p.goHome = true;
  // an enemy close to the line: hurry home
  const danger = w.players.some((o) => o.alive && o.id !== p.id && p.trail.some((c) => Math.abs((c % N) - o.x) + Math.abs(Math.floor(c / N) - o.y) < 4));
  if (danger && p.trail.length) p.goHome = true;

  const options = (Object.keys(DIRS) as Dir[]).filter((d) => d !== OPPOSITE[p.dir]);
  const safe = options.filter((d) => {
    const [dx, dy] = DIRS[d];
    const nx = p.x + dx;
    const ny = p.y + dy;
    if (nx < 1 || ny < 1 || nx >= N - 1 || ny >= N - 1) return false;
    return w.trail[idx(nx, ny)] !== p.id;
  });
  const pool = safe.length ? safe : options;
  let choice = p.dir;
  if (p.goHome) {
    // the nearest own cell, by a coarse search
    let best = Infinity;
    let tx = p.x;
    let ty = p.y;
    for (let i = 0; i < N * N; i += 2) {
      if (w.own[i] !== p.id) continue;
      const d = Math.abs((i % N) - p.x) + Math.abs(Math.floor(i / N) - p.y);
      if (d < best) {
        best = d;
        tx = i % N;
        ty = Math.floor(i / N);
      }
    }
    const score = (d: Dir) => {
      const [dx, dy] = DIRS[d];
      return Math.abs(p.x + dx - tx) + Math.abs(p.y + dy - ty);
    };
    choice = [...pool].sort((a, b) => score(a) - score(b))[0] ?? p.dir;
  } else if (!pool.includes(p.dir) || Math.random() < 0.18) {
    choice = pool[rand(pool.length)] ?? p.dir;
  }
  p.next = choice;
}

function newWorld(): World {
  const w: World = { own: new Int8Array(N * N).fill(-1), trail: new Int8Array(N * N).fill(-1), players: [], over: false, tick: 0 };
  for (let i = 0; i < 6; i++) {
    const p: P = {
      id: i,
      name: i === 0 ? t.games.you : BOT_NAMES[i - 1]!,
      color: COLORS[i]!,
      x: 0,
      y: 0,
      px: 0,
      py: 0,
      dir: 'right',
      next: 'right',
      alive: true,
      bot: i > 0,
      trail: [],
      respawnAt: 0,
      wander: 8,
      goHome: false,
    };
    w.players.push(p);
    spawnPlayer(w, p);
  }
  return w;
}

const share = (w: World, id: number) => {
  let n = 0;
  for (let i = 0; i < w.own.length; i++) if (w.own[i] === id) n++;
  return (n / w.own.length) * 100;
};

export function PaperIo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const world = useRef<World>(newWorld());
  const [pct, setPct] = useState(0);
  const [over, setOver] = useState(false);
  const [started, setStarted] = useState(false);
  const [board, setBoard] = useState<{ name: string; color: string; pct: number }[]>([]);
  const [best, submit] = useBest('paper');
  const lastTick = useRef(performance.now());

  const onDir = useCallback((d: Dir) => {
    const me = world.current.players[0]!;
    if (d !== OPPOSITE[me.dir]) me.next = d;
    setStarted(true);
  }, []);
  useDirections(wrap, onDir);

  useEffect(() => {
    if (!started || over) return;
    const id = setInterval(() => {
      const w = world.current;
      w.tick++;
      for (const p of w.players) {
        if (!p.alive) {
          if (p.bot && w.tick >= p.respawnAt) spawnPlayer(w, p);
          continue;
        }
        if (p.bot) botThink(w, p);
        p.dir = p.next;
        const [dx, dy] = DIRS[p.dir];
        p.px = p.x;
        p.py = p.y;
        const nx = p.x + dx;
        const ny = p.y + dy;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) {
          kill(w, p);
          continue;
        }
        p.x = nx;
        p.y = ny;
        const c = idx(nx, ny);
        const tr = w.trail[c];
        if (tr !== -1) kill(w, w.players[tr]!); // hitting a line breaks its owner, yourself included
        if (!p.alive) continue;
        if (w.own[c] === p.id) {
          if (p.trail.length) capture(w, p);
        } else {
          w.trail[c] = p.id;
          p.trail.push(c);
        }
      }
      // two heads in one cell: the one with the longer line loses
      const alive = w.players.filter((p) => p.alive);
      for (const a of alive)
        for (const b of alive)
          if (a.id < b.id && a.alive && b.alive && a.x === b.x && a.y === b.y) kill(w, a.trail.length >= b.trail.length ? a : b);
      lastTick.current = performance.now();
      const me = w.players[0]!;
      if (!me.alive && !w.over) {
        w.over = true;
        setOver(true);
      }
      if (w.tick % 4 === 0 || w.over) {
        const mine = share(w, 0);
        setPct(mine);
        submit(Math.round(mine * 10) / 10);
        setBoard(
          w.players
            .map((p) => ({ name: p.name, color: p.color, pct: share(w, p.id) }))
            .sort((a, b) => b.pct - a.pct)
            .slice(0, 4),
        );
      }
    }, TICK);
    return () => clearInterval(id);
  }, [started, over, submit]);

  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const W = canvas.current!.width;
    const H = canvas.current!.height;
    let raf = 0;
    const lighten = (hex: string, a: number) => {
      const n = parseInt(hex.slice(1), 16);
      const mix = (v: number) => Math.round(v + (255 - v) * a);
      return `rgb(${mix(n >> 16)},${mix((n >> 8) & 255)},${mix(n & 255)})`;
    };
    const draw = () => {
      const w = world.current;
      const me = w.players[0]!;
      const k = Math.min(1, (performance.now() - lastTick.current) / TICK);
      const mx = (me.px + (me.x - me.px) * (started && !w.over ? k : 1)) * CELL + CELL / 2;
      const my = (me.py + (me.y - me.py) * (started && !w.over ? k : 1)) * CELL + CELL / 2;
      const ox = Math.round(W / 2 - mx);
      const oy = Math.round(H / 2 - my);
      ctx.fillStyle = '#d9dde3';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#f4f5f7';
      ctx.fillRect(ox, oy, N * CELL, N * CELL);
      const x0 = Math.max(0, Math.floor(-ox / CELL));
      const y0 = Math.max(0, Math.floor(-oy / CELL));
      const x1 = Math.min(N, Math.ceil((W - ox) / CELL));
      const y1 = Math.min(N, Math.ceil((H - oy) / CELL));
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const c = idx(x, y);
          const o = w.own[c];
          const tr = w.trail[c];
          if (o !== -1) {
            ctx.fillStyle = lighten(w.players[o]!.color, 0.35);
            ctx.fillRect(ox + x * CELL, oy + y * CELL, CELL + 0.5, CELL + 0.5);
          } else if ((x + y) % 2 === 0) {
            ctx.fillStyle = '#eceef1';
            ctx.fillRect(ox + x * CELL, oy + y * CELL, CELL, CELL);
          }
          if (tr !== -1) {
            ctx.fillStyle = lighten(w.players[tr]!.color, 0.6);
            ctx.fillRect(ox + x * CELL + 2, oy + y * CELL + 2, CELL - 4, CELL - 4);
          }
        }
      }
      for (const p of w.players) {
        if (!p.alive) continue;
        const kk = started && !w.over ? k : 1;
        const x = ox + (p.px + (p.x - p.px) * kk) * CELL;
        const y = oy + (p.py + (p.y - p.py) * kk) * CELL;
        ctx.fillStyle = p.color;
        ctx.shadowColor = 'rgba(0,0,0,.25)';
        ctx.shadowBlur = 4;
        ctx.beginPath();
        ctx.roundRect(x - 2, y - 2, CELL + 4, CELL + 4, 4);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#222';
        ctx.font = '600 11px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(p.name, x + CELL / 2, y - 6);
      }
      if (!started) {
        ctx.fillStyle = 'rgba(0,0,0,.55)';
        ctx.font = '700 16px system-ui';
        ctx.fillText(t.games.paperStart, W / 2, H - 30);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [started]);

  const restart = () => {
    world.current = newWorld();
    setOver(false);
    setStarted(false);
    setPct(0);
  };
  return (
    <div className="game" ref={wrap}>
      <GameBar left={`${t.games.land(pct.toFixed(1))}`} right={`🏆 ${best}%`} onRestart={restart} />
      <div className="paper-stage">
        <canvas ref={canvas} width={340} height={420} className="game-canvas" onPointerDown={() => setStarted(true)} />
        {board.length > 0 && (
          <div className="paper-board">
            {board.map((b) => (
              <div key={b.name}>
                <i style={{ background: b.color }} />
                {b.name} <b>{b.pct.toFixed(1)}%</b>
              </div>
            ))}
          </div>
        )}
        {over && (
          <button className="helix-overlay" onClick={restart}>
            {t.games.paperOver(pct.toFixed(1))}
          </button>
        )}
      </div>
      <Pad onDir={onDir} />
    </div>
  );
}

function Pad({ onDir }: { onDir: (d: Dir) => void }) {
  return (
    <div className="game-pad">
      <button onPointerDown={() => onDir('up')}>▲</button>
      <button onPointerDown={() => onDir('left')}>◀</button>
      <button onPointerDown={() => onDir('down')}>▼</button>
      <button onPointerDown={() => onDir('right')}>▶</button>
    </div>
  );
}
