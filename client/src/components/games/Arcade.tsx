import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../strings';
import { type Dir, GameBar, Joystick, rand, useBest, useDirections } from './common';

const css = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

// ---------- Флэппи Бёрд ----------

const FW = 320;
const FH = 460;

export function Flappy() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [best, submit] = useBest('flappy');
  const [phase, setPhase] = useState<'ready' | 'play' | 'over'>('ready');
  const game = useRef({ y: FH / 2, v: 0, pipes: [] as { x: number; gap: number; passed: boolean }[], score: 0, t: 0 });
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const flap = useCallback(() => {
    const g = game.current;
    if (phaseRef.current === 'over') {
      game.current = { y: FH / 2, v: 0, pipes: [], score: 0, t: 0 };
      setScore(0);
      setPhase('ready');
      return;
    }
    if (phaseRef.current === 'ready') setPhase('play');
    g.v = -6.2;
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === 'ArrowUp') {
        e.preventDefault();
        flap();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flap]);

  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const accent = css('--accent', '#18c29c');
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(2, (now - last) / 16.67);
      last = now;
      const g = game.current;
      const p = phaseRef.current;
      if (p === 'play') {
        g.t += dt;
        g.v += 0.38 * dt;
        g.y += g.v * dt;
        if (!g.pipes.length || g.pipes[g.pipes.length - 1]!.x < FW - 170) {
          g.pipes.push({ x: FW + 10, gap: 90 + rand(FH - 250), passed: false });
        }
        for (const pipe of g.pipes) {
          pipe.x -= 2.4 * dt;
          if (!pipe.passed && pipe.x + 52 < 70) {
            pipe.passed = true;
            g.score++;
            setScore(g.score);
          }
        }
        g.pipes = g.pipes.filter((pp) => pp.x > -60);
        const hit =
          g.y > FH - 30 ||
          g.y < 0 ||
          g.pipes.some((pp) => pp.x < 70 + 14 && pp.x + 52 > 70 - 14 && (g.y - 12 < pp.gap || g.y + 12 > pp.gap + 140));
        if (hit) {
          submit(g.score);
          setPhase('over');
        }
      } else if (p === 'ready') {
        g.t += dt;
        g.y = FH / 2 + Math.sin(g.t / 10) * 8;
      }
      // sky
      const sky = ctx.createLinearGradient(0, 0, 0, FH);
      sky.addColorStop(0, '#6ec6ff');
      sky.addColorStop(1, '#c7ecff');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, FW, FH);
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      for (let i = 0; i < 4; i++) {
        const x = ((i * 110 - g.t * 0.6) % (FW + 80)) + FW + 40;
        ctx.beginPath();
        ctx.ellipse(x % (FW + 80) - 40, 60 + i * 55, 34, 12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // pipes
      for (const pp of g.pipes) {
        ctx.fillStyle = '#43b049';
        ctx.fillRect(pp.x, 0, 52, pp.gap);
        ctx.fillRect(pp.x, pp.gap + 140, 52, FH - pp.gap - 140);
        ctx.fillStyle = '#2f8a35';
        ctx.fillRect(pp.x - 4, pp.gap - 18, 60, 18);
        ctx.fillRect(pp.x - 4, pp.gap + 140, 60, 18);
      }
      // ground
      ctx.fillStyle = '#e2c275';
      ctx.fillRect(0, FH - 30, FW, 30);
      ctx.fillStyle = '#8bc34a';
      ctx.fillRect(0, FH - 30, FW, 6);
      // bird
      ctx.save();
      ctx.translate(70, g.y);
      ctx.rotate(Math.max(-0.5, Math.min(1.2, g.v / 9)));
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.ellipse(0, 0, 16, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(6, -4, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#222';
      ctx.beginPath();
      ctx.arc(7.5, -4, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffb300';
      ctx.beginPath();
      ctx.moveTo(13, 0);
      ctx.lineTo(22, 3);
      ctx.lineTo(13, 6);
      ctx.fill();
      ctx.restore();
      // score
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = 'rgba(0,0,0,.35)';
      ctx.lineWidth = 4;
      ctx.font = 'bold 38px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeText(String(g.score), FW / 2, 60);
      ctx.fillText(String(g.score), FW / 2, 60);
      if (p !== 'play') {
        ctx.font = 'bold 18px system-ui, sans-serif';
        const msg = p === 'ready' ? t.games.tapToStart : `${t.games.gameOver} · ${t.games.tapToStart}`;
        ctx.strokeText(msg, FW / 2, FH / 2 + 70);
        ctx.fillText(msg, FW / 2, FH / 2 + 70);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [submit]);

  return (
    <div className="game">
      <GameBar left={t.games.score(score)} right={`🏆 ${best}`} />
      <canvas
        ref={canvas}
        width={FW}
        height={FH}
        className="game-canvas"
        onPointerDown={(e) => {
          e.preventDefault();
          flap();
        }}
      />
    </div>
  );
}

// ---------- Змейка ----------

const SN = 18;

export function Snake() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [score, setScore] = useState(0);
  const [best, submit] = useBest('snake');
  const [over, setOver] = useState(false);
  const fresh = () => ({
    body: [
      [8, 9],
      [7, 9],
      [6, 9],
    ] as [number, number][],
    dir: 'right' as Dir,
    next: 'right' as Dir,
    food: [13, 9] as [number, number],
    alive: true,
    started: false,
  });
  const s = useRef(fresh());

  const onDir = useCallback((d: Dir) => {
    const opposite: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
    const g = s.current;
    if (opposite[d] !== g.dir) g.next = d;
    g.started = true;
  }, []);
  useDirections(wrap, onDir);

  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const px = canvas.current!.width / SN;
    const accent = css('--accent', '#18c29c');
    const draw = () => {
      const g = s.current;
      ctx.fillStyle = '#17212b';
      ctx.fillRect(0, 0, SN * px, SN * px);
      ctx.fillStyle = 'rgba(255,255,255,.03)';
      for (let i = 0; i < SN; i++) for (let j = (i % 2); j < SN; j += 2) ctx.fillRect(i * px, j * px, px, px);
      ctx.font = `${px * 0.85}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🍎', g.food[0] * px + px / 2, g.food[1] * px + px / 2 + 1);
      g.body.forEach(([x, y], i) => {
        ctx.fillStyle = i === 0 ? '#fff' : accent;
        ctx.globalAlpha = i === 0 ? 1 : 1 - (i / g.body.length) * 0.5;
        ctx.beginPath();
        ctx.roundRect(x * px + 1, y * px + 1, px - 2, px - 2, 5);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      if (!g.started && g.alive) {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 16px system-ui';
        ctx.fillText(t.games.tapToStart, (SN * px) / 2, (SN * px) / 2 + 40);
      }
    };
    const id = setInterval(() => {
      const g = s.current;
      if (g.alive && g.started) {
        g.dir = g.next;
        const [hx, hy] = g.body[0]!;
        const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[g.dir];
        const head: [number, number] = [hx + d[0]!, hy + d[1]!];
        if (head[0] < 0 || head[1] < 0 || head[0] >= SN || head[1] >= SN || g.body.some(([x, y]) => x === head[0] && y === head[1])) {
          g.alive = false;
          submit(g.body.length - 3);
          setOver(true);
        } else {
          g.body.unshift(head);
          if (head[0] === g.food[0] && head[1] === g.food[1]) {
            setScore(g.body.length - 3);
            let f: [number, number];
            do f = [rand(SN), rand(SN)];
            while (g.body.some(([x, y]) => x === f[0] && y === f[1]));
            g.food = f;
          } else g.body.pop();
        }
      }
      draw();
    }, 120);
    draw();
    return () => clearInterval(id);
  }, [submit]);

  const restart = () => {
    s.current = fresh();
    setScore(0);
    setOver(false);
  };
  return (
    <div className="game" ref={wrap}>
      <GameBar left={t.games.score(score)} right={`🏆 ${best}`} onRestart={restart} />
      <div className="game-status">{over ? t.games.gameOver : ''}</div>
      <canvas ref={canvas} width={SN * 18} height={SN * 18} className="game-canvas square" onPointerDown={() => (s.current.started = true)} />
      <Joystick onDir={onDir} />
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

// ---------- 2048 ----------

type Grid = number[];

function slide(g: Grid, d: Dir): { grid: Grid; gained: number; moved: boolean } {
  const out = Array(16).fill(0) as Grid;
  let gained = 0;
  for (let k = 0; k < 4; k++) {
    const idx = [0, 1, 2, 3].map((i) =>
      d === 'left' ? k * 4 + i : d === 'right' ? k * 4 + 3 - i : d === 'up' ? i * 4 + k : (3 - i) * 4 + k,
    );
    const vals = idx.map((i) => g[i]!).filter(Boolean);
    const merged: number[] = [];
    for (let i = 0; i < vals.length; i++) {
      if (vals[i] === vals[i + 1]) {
        merged.push(vals[i]! * 2);
        gained += vals[i]! * 2;
        i++;
      } else merged.push(vals[i]!);
    }
    idx.forEach((i, j) => (out[i] = merged[j] ?? 0));
  }
  return { grid: out, gained, moved: out.some((v, i) => v !== g[i]) };
}

function addTile(g: Grid): Grid {
  const free = g.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
  if (!free.length) return g;
  const n = [...g];
  n[free[rand(free.length)]!] = Math.random() < 0.9 ? 2 : 4;
  return n;
}

export function Game2048() {
  const wrap = useRef<HTMLDivElement>(null);
  const start = () => addTile(addTile(Array(16).fill(0)));
  const [grid, setGrid] = useState<Grid>(start);
  const [score, setScore] = useState(0);
  const [best, submit] = useBest('2048');
  const over = (['up', 'down', 'left', 'right'] as Dir[]).every((d) => !slide(grid, d).moved);

  const onDir = useCallback(
    (d: Dir) => {
      setGrid((g) => {
        const r = slide(g, d);
        if (!r.moved) return g;
        setScore((s) => {
          const n = s + r.gained;
          submit(n);
          return n;
        });
        return addTile(r.grid);
      });
    },
    [submit],
  );
  useDirections(wrap, onDir);

  return (
    <div className="game" ref={wrap}>
      <GameBar
        left={t.games.score(score)}
        right={`🏆 ${best}`}
        onRestart={() => {
          setGrid(start());
          setScore(0);
        }}
      />
      <div className="game-status">{over ? t.games.gameOver : grid.includes(2048) ? t.games.youWin : ''}</div>
      <div className="g2048">
        {grid.map((v, i) => (
          <div key={i} className={`g2048-tile v${Math.min(v, 4096)}`}>
            {v || ''}
          </div>
        ))}
      </div>
      <Pad onDir={onDir} />
    </div>
  );
}
