import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../strings';
import { type Dir, GameBar, buzz, makeSparks, rand, useBest, useDirections } from './common';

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
  const fresh = () => ({ y: FH / 2, v: 0, pipes: [] as { x: number; gap: number; h: number; passed: boolean }[], score: 0, t: 0, shake: 0, flash: 0, flapAt: -99 });
  const game = useRef(fresh());
  const sparks = useRef(makeSparks(0.1));
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const flap = useCallback(() => {
    const g = game.current;
    if (phaseRef.current === 'over') {
      game.current = fresh();
      sparks.current.clear();
      setScore(0);
      setPhase('ready');
      return;
    }
    if (phaseRef.current === 'ready') setPhase('play');
    g.v = -6.2;
    g.flapAt = g.t;
    // a puff of air under the wing
    sparks.current.burst(60, g.y + 8, '#ffffff', 4, 1.2, 3);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
        // it gets faster and the gaps narrower as the score grows, up to a limit
        const gapH = Math.max(112, 140 - g.score * 1.2);
        const speed = Math.min(3.6, 2.4 + g.score * 0.035);
        if (!g.pipes.length || g.pipes[g.pipes.length - 1]!.x < FW - 170) {
          g.pipes.push({ x: FW + 10, gap: 70 + rand(FH - 100 - gapH - 60), h: gapH, passed: false });
        }
        for (const pipe of g.pipes) {
          pipe.x -= speed * dt;
          if (!pipe.passed && pipe.x + 52 < 70) {
            pipe.passed = true;
            g.score++;
            setScore(g.score);
            sparks.current.burst(70, g.y, '#ffd84d', 6, 2, 3);
            if (g.score % 10 === 0) {
              sparks.current.burst(FW / 2, 50, '#ffffff', 18, 3.5, 4);
              buzz(30);
            }
          }
        }
        g.pipes = g.pipes.filter((pp) => pp.x > -60);
        const hit =
          g.y > FH - 30 ||
          g.y < 0 ||
          g.pipes.some((pp) => pp.x < 70 + 14 && pp.x + 52 > 70 - 14 && (g.y - 12 < pp.gap || g.y + 12 > pp.gap + pp.h));
        if (hit) {
          g.shake = 12;
          g.flash = 1;
          sparks.current.burst(70, g.y, accent, 18, 3.4, 4);
          sparks.current.burst(70, g.y, '#ffffff', 8, 2.4, 3);
          buzz(100);
          submit(g.score);
          setPhase('over');
        }
      } else if (p === 'ready') {
        g.t += dt;
        g.y = FH / 2 + Math.sin(g.t / 10) * 8;
      }
      sparks.current.step(dt);
      g.shake = Math.max(0, g.shake - dt * 0.6);
      g.flash = Math.max(0, g.flash - dt * 0.05);
      ctx.save();
      if (g.shake) ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake);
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
        ctx.fillRect(pp.x, pp.gap + pp.h, 52, FH - pp.gap - pp.h);
        ctx.fillStyle = '#2f8a35';
        ctx.fillRect(pp.x - 4, pp.gap - 18, 60, 18);
        ctx.fillRect(pp.x - 4, pp.gap + pp.h, 60, 18);
        // a light edge, so the pipes are not flat
        ctx.fillStyle = 'rgba(255,255,255,.22)';
        ctx.fillRect(pp.x + 6, 0, 6, pp.gap - 18);
        ctx.fillRect(pp.x + 6, pp.gap + pp.h + 18, 6, FH - pp.gap - pp.h - 18);
      }
      // ground: the stripes run with the pipes
      ctx.fillStyle = '#e2c275';
      ctx.fillRect(0, FH - 30, FW, 30);
      ctx.fillStyle = '#8bc34a';
      ctx.fillRect(0, FH - 30, FW, 6);
      ctx.fillStyle = 'rgba(0,0,0,.08)';
      for (let x = -((g.t * 2.4) % 24); x < FW; x += 24) ctx.fillRect(x, FH - 24, 12, 4);
      // bird
      ctx.save();
      ctx.translate(70, g.y);
      ctx.rotate(Math.max(-0.5, Math.min(1.2, g.v / 9)));
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.ellipse(0, 0, 16, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      // the wing beats after a flap
      const beat = Math.max(0, 1 - (g.t - g.flapAt) / 14);
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.beginPath();
      ctx.ellipse(-5, 3, 8, 5 + beat * 4, -0.4 - beat * 0.9, 0, Math.PI * 2);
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
      sparks.current.draw(ctx);
      ctx.restore();
      if (g.flash) {
        ctx.fillStyle = `rgba(255,255,255,${g.flash * 0.5})`;
        ctx.fillRect(0, 0, FW, FH);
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
const SNAKE_OPPOSITE: Record<Dir, Dir> = { up: 'down', down: 'up', left: 'right', right: 'left' };
const SNAKE_STEP: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
/** every this many apples a golden grape shows up for a few seconds */
const BONUS_EVERY = 5;
const BONUS_MS = 7000;

type Cell = [number, number];

export function Snake() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [score, setScore] = useState(0);
  const [best, submit] = useBest('snake');
  const [over, setOver] = useState(false);
  const [started, setStarted] = useState(false);
  const fresh = () => ({
    body: [
      [8, 9],
      [7, 9],
      [6, 9],
    ] as Cell[],
    dir: 'right' as Dir,
    /** turns waiting for the next steps: a quick double swipe does not lose the second turn */
    queue: [] as Dir[],
    food: [13, 9] as Cell,
    bonus: null as { cell: Cell; left: number } | null,
    eaten: 0,
    points: 0,
    grow: 0,
    alive: true,
    started: false,
    acc: 0,
    shake: 0,
    flash: 0,
    t: 0,
  });
  const s = useRef(fresh());
  const sparks = useRef(makeSparks(0.08));

  const onDir = useCallback((d: Dir) => {
    const g = s.current;
    if (!g.alive) return;
    const last = g.queue[g.queue.length - 1] ?? g.dir;
    if (d === last || d === SNAKE_OPPOSITE[last]) return;
    if (g.queue.length < 3) g.queue.push(d);
    if (!g.started) {
      g.started = true;
      setStarted(true);
    }
  }, []);
  useDirections(wrap, onDir);

  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const px = canvas.current!.width / SN;
    const accent = css('--accent', '#18c29c');
    const free = (c: Cell) => !s.current.body.some(([x, y]) => x === c[0] && y === c[1]);
    const place = (): Cell => {
      let f: Cell;
      do f = [rand(SN), rand(SN)];
      while (!free(f) || (s.current.bonus && s.current.bonus.cell[0] === f[0] && s.current.bonus.cell[1] === f[1]));
      return f;
    };
    const centre = (c: Cell): [number, number] => [c[0] * px + px / 2, c[1] * px + px / 2];

    /** the pace grows with the length: 125 ms at the start, 65 ms at the limit */
    const pace = (g: ReturnType<typeof fresh>) => Math.max(65, 125 - (g.body.length - 3) * 1.8);

    const step = (g: ReturnType<typeof fresh>) => {
      if (g.queue.length) g.dir = g.queue.shift()!;
      const [hx, hy] = g.body[0]!;
      const [dx, dy] = SNAKE_STEP[g.dir];
      const head: Cell = [hx + dx, hy + dy];
      const tail = g.grow > 0 ? null : g.body[g.body.length - 1];
      const hitsSelf = g.body.some(([x, y], i) => x === head[0] && y === head[1] && !(tail && i === g.body.length - 1));
      if (head[0] < 0 || head[1] < 0 || head[0] >= SN || head[1] >= SN || hitsSelf) {
        g.alive = false;
        g.shake = 10;
        g.flash = 1;
        const [cx, cy] = centre([hx, hy]);
        sparks.current.burst(cx, cy, '#fff', 14, 3.5, 4);
        sparks.current.burst(cx, cy, accent, 14, 3, 4);
        buzz(120);
        submit(g.points);
        setOver(true);
        return;
      }
      g.body.unshift(head);
      let grew = false;
      if (head[0] === g.food[0] && head[1] === g.food[1]) {
        g.eaten++;
        g.points++;
        grew = true;
        const [cx, cy] = centre(head);
        sparks.current.burst(cx, cy, '#ff5a4d', 10, 2.6, 3);
        buzz(15);
        g.food = place();
        if (g.eaten % BONUS_EVERY === 0) g.bonus = { cell: place(), left: BONUS_MS };
        setScore(g.points);
      } else if (g.bonus && head[0] === g.bonus.cell[0] && head[1] === g.bonus.cell[1]) {
        const [cx, cy] = centre(head);
        sparks.current.burst(cx, cy, '#ffd84d', 22, 3.6, 4);
        sparks.current.burst(cx, cy, '#af52de', 12, 3, 3);
        buzz(40);
        g.bonus = null;
        // a golden grape is worth three: the snake grows by three segments in all
        g.points += 3;
        g.grow += 2;
        grew = true;
        setScore(g.points);
      }
      if (!grew) {
        if (g.grow > 0) g.grow--;
        else g.body.pop();
      }
    };

    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dtMs = Math.min(100, now - last);
      last = now;
      const g = s.current;
      g.t += dtMs;
      if (g.alive && g.started) {
        g.acc += dtMs;
        while (g.acc >= pace(g) && g.alive) {
          g.acc -= pace(g);
          step(g);
        }
        if (g.bonus) {
          g.bonus.left -= dtMs;
          if (g.bonus.left <= 0) g.bonus = null;
        }
      }
      sparks.current.step(dtMs / 16.67);
      g.shake = Math.max(0, g.shake - dtMs / 40);
      g.flash = Math.max(0, g.flash - dtMs / 400);
      draw(g);
      raf = requestAnimationFrame(loop);
    };

    const draw = (g: ReturnType<typeof fresh>) => {
      ctx.save();
      if (g.shake) ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake);
      ctx.fillStyle = '#17212b';
      ctx.fillRect(-10, -10, SN * px + 20, SN * px + 20);
      ctx.fillStyle = 'rgba(255,255,255,.03)';
      for (let i = 0; i < SN; i++) for (let j = i % 2; j < SN; j += 2) ctx.fillRect(i * px, j * px, px, px);
      ctx.font = `${px * 0.85}px system-ui`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // the apple bounces a little
      const bounce = Math.sin(g.t / 180) * 1.5;
      ctx.fillText('🍎', g.food[0] * px + px / 2, g.food[1] * px + px / 2 + bounce);
      if (g.bonus) {
        const [bx, by] = centre(g.bonus.cell);
        // a ring that runs out with the time left
        ctx.strokeStyle = 'rgba(255,216,77,.9)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bx, by, px * 0.62, -Math.PI / 2, -Math.PI / 2 + (g.bonus.left / BONUS_MS) * Math.PI * 2);
        ctx.stroke();
        ctx.fillText('🍇', bx, by + bounce);
      }
      // the body, thinner towards the tail
      const n = g.body.length;
      g.body.forEach(([x, y], i) => {
        const inset = 1 + (i / n) * 2.5;
        ctx.fillStyle = i === 0 ? '#fff' : accent;
        ctx.globalAlpha = i === 0 ? 1 : 1 - (i / n) * 0.5;
        ctx.beginPath();
        ctx.roundRect(x * px + inset, y * px + inset, px - inset * 2, px - inset * 2, 5);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      // eyes on the head, they look where the snake goes
      const [hx, hy] = g.body[0]!;
      const [dx, dy] = SNAKE_STEP[g.dir];
      ctx.fillStyle = '#17212b';
      for (const side of [-1, 1]) {
        const ex = hx * px + px / 2 + dx * px * 0.18 + -dy * side * px * 0.2;
        const ey = hy * px + px / 2 + dy * px * 0.18 + dx * side * px * 0.2;
        ctx.beginPath();
        ctx.arc(ex, ey, px * 0.09, 0, Math.PI * 2);
        ctx.fill();
      }
      sparks.current.draw(ctx);
      if (g.flash) {
        ctx.fillStyle = `rgba(255,80,80,${g.flash * 0.35})`;
        ctx.fillRect(0, 0, SN * px, SN * px);
      }
      ctx.restore();
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [submit]);

  const restart = () => {
    s.current = fresh();
    sparks.current.clear();
    setScore(0);
    setOver(false);
    setStarted(false);
  };
  return (
    <div className="game" ref={wrap}>
      <GameBar left={t.games.score(score)} right={`🏆 ${best}`} onRestart={restart} />
      <div className="game-status">{over ? t.games.gameOver : started ? '' : t.games.snakeHint}</div>
      <canvas
        ref={canvas}
        width={SN * 18}
        height={SN * 18}
        className="game-canvas square"
        onPointerDown={() => {
          const g = s.current;
          if (!g.started && g.alive) {
            g.started = true;
            setStarted(true);
          } else if (!g.alive) restart();
        }}
      />
      <Pad onDir={onDir} always />
    </div>
  );
}

/** Arrow buttons; they are hidden on a computer unless `always` (the keyboard does there). */
function Pad({ onDir, always }: { onDir: (d: Dir) => void; always?: boolean }) {
  return (
    <div className={`game-pad${always ? ' always' : ''}`}>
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
