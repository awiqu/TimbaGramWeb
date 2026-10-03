import { useEffect, useRef, useState } from 'react';
import { t } from '../../strings';
import { GameBar, buzz, makeSparks, rand, shuffle, useBest } from './common';

const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

// ---------- Арканоид ----------

const AW = 320;
const AH = 440;
const BRICK_COLORS = ['#ff5f6d', '#ff9f0a', '#ffd60a', '#34c759', '#32ade6', '#af52de'];

const PADDLE_W = 68;
const PADDLE_WIDE = 104;
const WIDE_MS = 10_000;

interface Capsule {
  x: number;
  y: number;
}

export function Breakout() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [level, setLevel] = useState(1);
  const [best, submit] = useBest('breakout');
  const sparks = useRef(makeSparks(0.1));
  const state = useRef({
    paddle: AW / 2,
    pw: PADDLE_W,
    wideLeft: 0,
    ball: { x: AW / 2, y: AH - 60, vx: 0, vy: 0 },
    trail: [] as { x: number; y: number }[],
    capsules: [] as Capsule[],
    stuck: true,
    bricks: [] as { x: number; y: number; hp: number; c: string }[],
    score: 0,
    lives: 3,
    level: 1,
    combo: 0,
    shake: 0,
    over: false,
  });

  const build = (lvl: number) => {
    const rows = Math.min(8, 3 + lvl);
    const bricks = [];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < 8; c++) {
        if (lvl > 1 && (r + c + lvl) % 7 === 0) continue;
        bricks.push({ x: 8 + c * 38.5, y: 50 + r * 18, hp: r < lvl - 1 ? 2 : 1, c: BRICK_COLORS[r % BRICK_COLORS.length]! });
      }
    return bricks;
  };

  useEffect(() => {
    const s = state.current;
    s.bricks = build(1);
    const ctx = canvas.current!.getContext('2d')!;
    const accent = css('--accent', '#18c29c');
    let raf = 0;
    let last = performance.now();
    const clampPaddle = (x: number) => Math.max(s.pw / 2, Math.min(AW - s.pw / 2, x));
    const launch = () => {
      if (!s.stuck || s.over) return;
      s.stuck = false;
      const speed = 5 + s.level * 0.5;
      s.ball.vx = (Math.random() - 0.5) * 4;
      s.ball.vy = -speed;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        e.preventDefault();
        launch();
      }
      if (e.key === 'ArrowLeft') s.paddle = clampPaddle(s.paddle - 26);
      if (e.key === 'ArrowRight') s.paddle = clampPaddle(s.paddle + 26);
    };
    window.addEventListener('keydown', onKey);
    const el = canvas.current!;
    const pointer = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      s.paddle = clampPaddle(((e.clientX - r.left) / r.width) * AW);
    };
    // the paddle follows the finger (or the mouse); the finger may leave the field and keep steering
    el.style.touchAction = 'none';
    const down = (e: PointerEvent) => {
      el.setPointerCapture?.(e.pointerId);
      pointer(e);
      launch();
    };
    el.addEventListener('pointermove', pointer);
    el.addEventListener('pointerdown', down);

    const step = (now: number) => {
      const dt = Math.min(2, (now - last) / 16.67);
      last = now;
      const b = s.ball;
      if (s.wideLeft > 0) {
        s.wideLeft -= dt * 16.67;
        s.pw = PADDLE_WIDE;
        if (s.wideLeft <= 0) s.pw = PADDLE_W;
      }
      s.paddle = clampPaddle(s.paddle);
      if (s.stuck) {
        b.x = s.paddle;
        b.y = AH - 40;
        s.trail.length = 0;
      } else if (!s.over) {
        s.trail.push({ x: b.x, y: b.y });
        if (s.trail.length > 9) s.trail.shift();
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.x < 6 || b.x > AW - 6) {
          b.vx = -b.vx;
          b.x = Math.max(6, Math.min(AW - 6, b.x));
        }
        if (b.y < 6) {
          b.vy = Math.abs(b.vy);
        }
        // paddle: the angle depends on where the ball hits
        const half = s.pw / 2 + 6;
        if (b.vy > 0 && b.y > AH - 34 && b.y < AH - 20 && Math.abs(b.x - s.paddle) < half) {
          const speed = Math.hypot(b.vx, b.vy);
          const off = (b.x - s.paddle) / half;
          b.vx = speed * off * 0.9;
          b.vy = -Math.sqrt(Math.max(1, speed * speed - b.vx * b.vx));
          s.combo = 0;
          sparks.current.burst(b.x, AH - 28, accent, 5, 1.8, 3);
        }
        for (const br of s.bricks) {
          if (br.hp <= 0) continue;
          if (b.x > br.x - 5 && b.x < br.x + 35 + 5 && b.y > br.y - 5 && b.y < br.y + 14 + 5) {
            br.hp--;
            const fromSide = b.x < br.x || b.x > br.x + 35;
            if (fromSide) b.vx = -b.vx;
            else b.vy = -b.vy;
            // bricks in a row without touching the paddle pay more
            s.combo++;
            s.score += 10 * Math.min(5, s.combo);
            setScore(s.score);
            const bx = br.x + 17.5;
            const by = br.y + 7;
            if (br.hp <= 0) {
              sparks.current.burst(bx, by, br.c, 12, 2.8, 4);
              // now and then a brick drops a capsule: catch it for a wider paddle
              if (Math.random() < 0.12) s.capsules.push({ x: bx, y: by });
            } else sparks.current.burst(bx, by, '#ffffff', 4, 1.6, 3);
            break;
          }
        }
        s.bricks = s.bricks.filter((br) => br.hp > 0);
        if (!s.bricks.length) {
          s.level++;
          setLevel(s.level);
          s.bricks = build(s.level);
          s.stuck = true;
          s.capsules = [];
          for (let i = 0; i < 4; i++) sparks.current.burst(40 + Math.random() * 240, 120 + Math.random() * 80, BRICK_COLORS[i % BRICK_COLORS.length]!, 14, 3.2, 4);
          buzz(40);
        }
        if (b.y > AH + 10) {
          s.lives--;
          setLives(s.lives);
          s.stuck = true;
          s.combo = 0;
          s.shake = 9;
          buzz(90);
          sparks.current.burst(b.x, AH - 4, '#ff5f6d', 14, 3, 4);
          if (s.lives <= 0) {
            s.over = true;
            submit(s.score);
          }
        }
      }
      // capsules fall; caught ones widen the paddle
      for (const c of s.capsules) c.y += 1.7 * dt;
      s.capsules = s.capsules.filter((c) => {
        if (c.y > AH - 34 && c.y < AH - 16 && Math.abs(c.x - s.paddle) < s.pw / 2 + 10) {
          s.wideLeft = WIDE_MS;
          s.pw = PADDLE_WIDE;
          sparks.current.burst(s.paddle, AH - 28, '#ffd84d', 14, 3, 4);
          buzz(30);
          return false;
        }
        return c.y < AH + 10;
      });
      sparks.current.step(dt);
      s.shake = Math.max(0, s.shake - dt * 0.5);

      ctx.save();
      if (s.shake) ctx.translate((Math.random() - 0.5) * s.shake, (Math.random() - 0.5) * s.shake);
      ctx.fillStyle = '#10151f';
      ctx.fillRect(-10, -10, AW + 20, AH + 20);
      for (const br of s.bricks) {
        ctx.fillStyle = br.c;
        ctx.globalAlpha = br.hp > 1 ? 1 : 0.85;
        ctx.beginPath();
        ctx.roundRect(br.x, br.y, 35, 14, 4);
        ctx.fill();
        if (br.hp > 1) {
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      // capsules
      for (const c of s.capsules) {
        ctx.fillStyle = '#ffd84d';
        ctx.beginPath();
        ctx.roundRect(c.x - 13, c.y - 7, 26, 14, 7);
        ctx.fill();
        ctx.fillStyle = '#4a3200';
        ctx.font = '700 12px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('↔', c.x, c.y + 4);
      }
      // the paddle glows while it is wide
      ctx.fillStyle = s.wideLeft > 0 ? '#ffd84d' : accent;
      ctx.beginPath();
      ctx.roundRect(s.paddle - s.pw / 2, AH - 28, s.pw, 10, 5);
      ctx.fill();
      // the trail of the ball
      s.trail.forEach((p, i) => {
        ctx.globalAlpha = (i / s.trail.length) * 0.35;
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2 + (i / s.trail.length) * 4, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 6, 0, Math.PI * 2);
      ctx.fill();
      sparks.current.draw(ctx);
      ctx.textAlign = 'center';
      if (s.combo >= 2 && !s.over) {
        ctx.fillStyle = '#ffd84d';
        ctx.font = '800 15px system-ui';
        ctx.textAlign = 'left';
        ctx.fillText(t.games.combo(Math.min(5, s.combo)), 10, 28);
        ctx.textAlign = 'center';
      }
      if (s.stuck || s.over) {
        ctx.fillStyle = '#fff';
        ctx.font = '600 16px system-ui';
        ctx.fillText(s.over ? t.games.gameOver : t.games.tapToStart, AW / 2, AH / 2 + 60);
      }
      ctx.restore();
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      el.removeEventListener('pointermove', pointer);
      el.removeEventListener('pointerdown', down);
    };
  }, [submit]);

  const restart = () => {
    Object.assign(state.current, { stuck: true, score: 0, lives: 3, level: 1, over: false, combo: 0, pw: PADDLE_W, wideLeft: 0, capsules: [], bricks: build(1) });
    sparks.current.clear();
    setScore(0);
    setLives(3);
    setLevel(1);
  };
  return (
    <div className="game">
      <GameBar left={`${t.games.score(score)} · ${'❤️'.repeat(Math.max(0, lives))}`} right={`${t.games.levelShort(level)} · 🏆 ${best}`} onRestart={restart} />
      <canvas ref={canvas} width={AW} height={AH} className="game-canvas" />
    </div>
  );
}

// ---------- Судоку ----------

function solvedGrid(): number[] {
  // a valid pattern, shuffled by digits, rows inside bands, columns inside stacks
  const base = (r: number, c: number) => ((r * 3 + Math.floor(r / 3) + c) % 9) + 1;
  const digits = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const rows = shuffle([0, 1, 2]).flatMap((b) => shuffle([0, 1, 2]).map((r) => b * 3 + r));
  const cols = shuffle([0, 1, 2]).flatMap((b) => shuffle([0, 1, 2]).map((c) => b * 3 + c));
  return Array.from({ length: 81 }, (_, i) => digits[base(rows[Math.floor(i / 9)]!, cols[i % 9]!) - 1]!);
}

export function Sudoku() {
  const make = (holes: number) => {
    const sol = solvedGrid();
    const hide = new Set(shuffle([...Array(81).keys()]).slice(0, holes));
    return { sol, given: sol.map((v, i) => (hide.has(i) ? 0 : v)) };
  };
  const [diff, setDiff] = useState(40);
  const [game, setGame] = useState(() => make(40));
  const [cells, setCells] = useState<number[]>(game.given);
  const [sel, setSel] = useState<number | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const done = cells.every((v, i) => v === game.sol[i]);

  const restart = (holes = diff) => {
    const g = make(holes);
    setGame(g);
    setCells(g.given);
    setSel(null);
    setMistakes(0);
  };
  const put = (n: number) => {
    if (sel === null || game.given[sel] || done) return;
    if (n && n !== game.sol[sel]) setMistakes((m) => m + 1);
    setCells((c) => c.map((v, i) => (i === sel ? n : v)));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^[1-9]$/.test(e.key)) put(Number(e.key));
      if (e.key === 'Backspace' || e.key === '0') put(0);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const same = sel !== null ? cells[sel] : 0;
  return (
    <div className="game">
      <GameBar left={t.games.mistakes(mistakes)} onRestart={() => restart()} />
      <div className="pill-row game-center">
        {[
          [32, t.games.easy],
          [42, t.games.medium],
          [52, t.games.hard],
        ].map(([h, label]) => (
          <button
            key={h}
            className={`pill${diff === h ? ' on' : ''}`}
            onClick={() => {
              setDiff(h as number);
              restart(h as number);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="game-status">{done ? t.games.solved : ''}</div>
      <div className="sudoku">
        {cells.map((v, i) => {
          const r = Math.floor(i / 9);
          const c = i % 9;
          const related = sel !== null && (Math.floor(sel / 9) === r || sel % 9 === c || (Math.floor(Math.floor(sel / 9) / 3) === Math.floor(r / 3) && Math.floor((sel % 9) / 3) === Math.floor(c / 3)));
          const wrong = v && v !== game.sol[i];
          return (
            <button
              key={i}
              className={`sudoku-cell${game.given[i] ? ' given' : ''}${sel === i ? ' sel' : related ? ' rel' : ''}${v && v === same ? ' same' : ''}${wrong ? ' wrong' : ''}${c % 3 === 2 && c < 8 ? ' br' : ''}${r % 3 === 2 && r < 8 ? ' bb' : ''}`}
              onClick={() => setSel(i)}
            >
              {v || ''}
            </button>
          );
        })}
      </div>
      <div className="sudoku-keys">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
          <button key={n} onClick={() => put(n)}>
            {n}
          </button>
        ))}
        <button onClick={() => put(0)}>⌫</button>
      </div>
    </div>
  );
}

// ---------- Морской бой ----------

const SB = 8;
const FLEET = [4, 3, 3, 2, 2, 1, 1];

function placeFleet(): number[] {
  // cell -> ship number + 1, 0 = water; ships never touch
  for (;;) {
    const g = Array(SB * SB).fill(0) as number[];
    let ok = true;
    FLEET.forEach((len, ship) => {
      if (!ok) return;
      for (let tries = 0; tries < 200; tries++) {
        const hor = Math.random() < 0.5;
        const x = rand(hor ? SB - len + 1 : SB);
        const y = rand(hor ? SB : SB - len + 1);
        const cells = Array.from({ length: len }, (_, k) => (hor ? [x + k, y] : [x, y + k]) as [number, number]);
        const free = cells.every(([cx, cy]) => {
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const nx = cx + dx;
              const ny = cy + dy;
              if (nx >= 0 && ny >= 0 && nx < SB && ny < SB && g[ny * SB + nx]) return false;
            }
          return true;
        });
        if (free) {
          for (const [cx, cy] of cells) g[cy * SB + cx] = ship + 1;
          return;
        }
      }
      ok = false;
    });
    if (ok) return g;
  }
}

const sunk = (grid: number[], shots: boolean[], ship: number) => grid.every((v, i) => v !== ship || shots[i]);

export function Battleship() {
  const fresh = () => ({ mine: placeFleet(), enemy: placeFleet(), myShots: Array(SB * SB).fill(false) as boolean[], botShots: Array(SB * SB).fill(false) as boolean[] });
  const [g, setG] = useState(fresh);
  const [turn, setTurn] = useState<'me' | 'bot'>('me');
  const [wins, submit] = useBest('battleship');
  const hits = (grid: number[], shots: boolean[]) => grid.filter((v, i) => v && shots[i]).length;
  const total = FLEET.reduce((a, b) => a + b, 0);
  const iWon = hits(g.enemy, g.myShots) === total;
  const botWon = hits(g.mine, g.botShots) === total;
  const over = iWon || botWon;

  useEffect(() => {
    if (iWon) submit(wins + 1);
  }, [iWon]); // eslint-disable-line react-hooks/exhaustive-deps

  // the bot: finishes a wounded ship first, otherwise shoots on a checkerboard
  useEffect(() => {
    if (turn !== 'bot' || over) return;
    const id = setTimeout(() => {
      setG((cur) => {
        const shots = [...cur.botShots];
        const wounded = shots.map((s, i) => (s && cur.mine[i] && !sunk(cur.mine, shots, cur.mine[i]!) ? i : -1)).filter((i) => i >= 0);
        let target = -1;
        const near = wounded.flatMap((i) => {
          const x = i % SB;
          const y = Math.floor(i / SB);
          return [
            [x + 1, y],
            [x - 1, y],
            [x, y + 1],
            [x, y - 1],
          ]
            .filter(([nx, ny]) => nx! >= 0 && ny! >= 0 && nx! < SB && ny! < SB)
            .map(([nx, ny]) => ny! * SB + nx!)
            .filter((n) => !shots[n]);
        });
        if (near.length) target = near[rand(near.length)]!;
        else {
          const free = shots.map((s, i) => (!s && (i % SB) % 2 === Math.floor(i / SB) % 2 ? i : -1)).filter((i) => i >= 0);
          const any = shots.map((s, i) => (!s ? i : -1)).filter((i) => i >= 0);
          const pool = free.length ? free : any;
          target = pool[rand(pool.length)]!;
        }
        shots[target] = true;
        const hit = !!cur.mine[target];
        setTurn(hit ? 'bot' : 'me');
        return { ...cur, botShots: shots };
      });
    }, 650);
    return () => clearTimeout(id);
  }, [turn, over, g.botShots]);

  const fire = (i: number) => {
    if (turn !== 'me' || over || g.myShots[i]) return;
    const shots = [...g.myShots];
    shots[i] = true;
    setG({ ...g, myShots: shots });
    if (!g.enemy[i]) setTurn('bot');
  };
  const cellClass = (grid: number[], shots: boolean[], i: number, showShips: boolean) => {
    const ship = grid[i]!;
    if (shots[i]) return ship ? (sunk(grid, shots, ship) ? 'sunk' : 'hit') : 'miss';
    return showShips && ship ? 'ship' : '';
  };
  return (
    <div className="game">
      <GameBar
        left={over ? (iWon ? t.games.youWin : t.games.youLose) : turn === 'me' ? t.games.yourTurn : t.games.botTurn}
        right={`🏆 ${wins}`}
        onRestart={() => {
          setG(fresh());
          setTurn('me');
        }}
      />
      <small className="muted-text">{t.games.enemySea}</small>
      <div className="sea enemy">
        {g.enemy.map((_, i) => (
          <button key={i} className={cellClass(g.enemy, g.myShots, i, over)} onClick={() => fire(i)}>
            {g.myShots[i] ? (g.enemy[i] ? '✕' : '•') : ''}
          </button>
        ))}
      </div>
      <small className="muted-text">{t.games.mySea}</small>
      <div className="sea mine">
        {g.mine.map((_, i) => (
          <span key={i} className={cellClass(g.mine, g.botShots, i, true)}>
            {g.botShots[i] ? (g.mine[i] ? '✕' : '•') : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------- Башня ----------

const TW = 300;
const TH = 460;

export function Stack() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [over, setOver] = useState(false);
  const [best, submit] = useBest('stack');
  const fresh = () => ({
    blocks: [{ x: 60, w: 180 }] as { x: number; w: number }[],
    cur: { x: 0, w: 180, dir: 1 },
    speed: 2.2,
    over: false,
    cam: 0,
    falling: [] as { x: number; w: number; y: number; vy: number; hue: number }[],
    /** exact drops in a row: three of them make the tower wider again */
    streak: 0,
    pop: null as { text: string; left: number } | null,
    flash: 0,
  });
  const s = useRef(fresh());
  const sparks = useRef(makeSparks(0.12));

  const drop = () => {
    const st = s.current;
    if (st.over) return;
    const top = st.blocks[st.blocks.length - 1]!;
    const left = Math.max(top.x, st.cur.x);
    const right = Math.min(top.x + top.w, st.cur.x + st.cur.w);
    const w = right - left;
    const hue = (st.blocks.length * 12) % 360;
    const landY = TH - 40 - (st.blocks.length + 1) * 22 + st.cam;
    if (w <= 0) {
      st.over = true;
      st.streak = 0;
      buzz(100);
      sparks.current.burst(st.cur.x + st.cur.w / 2, landY, '#ff5f6d', 14, 3, 4);
      st.falling.push({ x: st.cur.x, w: st.cur.w, y: st.blocks.length, vy: 0, hue });
      setOver(true);
      submit(st.blocks.length - 1);
      return;
    }
    // the part that hangs over falls down; a nearly exact drop keeps the full width
    const perfect = Math.abs(st.cur.x - top.x) < 4;
    if (perfect) {
      st.streak++;
      // three exact drops in a row give some width back
      const grown = st.streak >= 3 ? Math.min(180, top.w + 10) : top.w;
      st.blocks.push({ x: Math.max(0, Math.min(TW - grown, top.x - (grown - top.w) / 2)), w: grown });
      st.pop = { text: st.streak >= 3 ? t.games.stackWider : t.games.stackPerfect(st.streak), left: 50 };
      st.flash = 1;
      buzz(15 + Math.min(st.streak, 5) * 5);
      sparks.current.burst(top.x, landY, '#ffffff', 8, 2.4, 3);
      sparks.current.burst(top.x + top.w, landY, '#ffffff', 8, 2.4, 3);
    } else {
      st.streak = 0;
      st.blocks.push({ x: left, w });
      const cutX = st.cur.x < top.x ? st.cur.x : right;
      st.falling.push({ x: cutX, w: st.cur.w - w, y: st.blocks.length - 1, vy: 0, hue });
      sparks.current.burst(cutX + (st.cur.w - w) / 2, landY, `hsl(${hue},65%,58%)`, 6, 2, 3);
    }
    const last = st.blocks[st.blocks.length - 1]!;
    // the next block comes from alternate sides, starting at the edge of the swing (not far outside)
    st.cur = { x: st.blocks.length % 2 ? -40 : TW - last.w + 40, w: last.w, dir: st.blocks.length % 2 ? 1 : -1 };
    st.speed = Math.min(6, 2.2 + st.blocks.length * 0.12);
    setScore(st.blocks.length - 1);
  };

  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const BH = 22;
    let raf = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ') {
        e.preventDefault();
        drop();
      }
    };
    window.addEventListener('keydown', onKey);
    const draw = () => {
      const st = s.current;
      if (!st.over) {
        st.cur.x += st.cur.dir * st.speed;
        // turn back only when moving outwards: a new block starts outside the field and slides in
        if ((st.cur.x > TW - st.cur.w + 40 && st.cur.dir > 0) || (st.cur.x < -40 && st.cur.dir < 0)) st.cur.dir *= -1;
      }
      const targetCam = Math.max(0, (st.blocks.length - 12) * BH);
      st.cam += (targetCam - st.cam) * 0.1;
      const g = ctx.createLinearGradient(0, 0, 0, TH);
      const h = (st.blocks.length * 6) % 360;
      g.addColorStop(0, `hsl(${h},60%,82%)`);
      g.addColorStop(1, `hsl(${(h + 40) % 360},60%,92%)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, TW, TH);
      const yOf = (i: number) => TH - 40 - (i + 1) * BH + st.cam;
      st.blocks.forEach((b, i) => {
        ctx.fillStyle = `hsl(${(i * 12) % 360},65%,58%)`;
        ctx.fillRect(b.x, yOf(i), b.w, BH - 1);
        ctx.fillStyle = 'rgba(255,255,255,.2)';
        ctx.fillRect(b.x, yOf(i), b.w, 4);
      });
      for (const f of st.falling) {
        f.vy += 0.5;
        f.y -= f.vy / BH;
        ctx.fillStyle = `hsla(${f.hue},65%,58%,.8)`;
        ctx.fillRect(f.x, yOf(f.y), f.w, BH - 1);
      }
      st.falling = st.falling.filter((f) => yOf(f.y) < TH + 40);
      if (!st.over) {
        ctx.fillStyle = `hsl(${(st.blocks.length * 12) % 360},65%,58%)`;
        ctx.fillRect(st.cur.x, yOf(st.blocks.length), st.cur.w, BH - 1);
      }
      sparks.current.step(1);
      sparks.current.draw(ctx);
      if (st.flash) {
        ctx.fillStyle = `rgba(255,255,255,${st.flash * 0.28})`;
        ctx.fillRect(0, 0, TW, TH);
        st.flash = Math.max(0, st.flash - 0.08);
      }
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      ctx.font = '800 40px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(String(st.blocks.length - 1), TW / 2, 60);
      if (st.pop && st.pop.left > 0) {
        st.pop.left--;
        ctx.globalAlpha = Math.min(1, st.pop.left / 25);
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = 'rgba(0,0,0,.35)';
        ctx.lineWidth = 4;
        ctx.font = '800 22px system-ui';
        const dy = (50 - st.pop.left) * 0.6;
        ctx.strokeText(st.pop.text, TW / 2, 100 - dy);
        ctx.fillText(st.pop.text, TW / 2, 100 - dy);
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const restart = () => {
    s.current = fresh();
    sparks.current.clear();
    setScore(0);
    setOver(false);
  };
  return (
    <div className="game">
      <GameBar left={t.games.score(score)} right={`🏆 ${best}`} onRestart={restart} />
      <div className="game-status">{over ? t.games.gameOver : t.games.stackHint}</div>
      <canvas ref={canvas} width={TW} height={TH} className="game-canvas" onPointerDown={() => (over ? restart() : drop())} />
    </div>
  );
}
