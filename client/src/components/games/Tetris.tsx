import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../strings';
import { GameBar, HoldButton, buzz, makeSparks, rand, useBest } from './common';

const W = 10;
const H = 20;
const CELL = 26;
const SHAPES: { cells: number[][]; color: string }[] = [
  { cells: [[0, 1], [1, 1], [2, 1], [3, 1]], color: '#32c5e6' }, // I
  { cells: [[0, 0], [1, 0], [0, 1], [1, 1]], color: '#f7d038' }, // O
  { cells: [[1, 0], [0, 1], [1, 1], [2, 1]], color: '#a05ce6' }, // T
  { cells: [[1, 0], [2, 0], [0, 1], [1, 1]], color: '#4cd964' }, // S
  { cells: [[0, 0], [1, 0], [1, 1], [2, 1]], color: '#ff3b30' }, // Z
  { cells: [[0, 0], [0, 1], [1, 1], [2, 1]], color: '#3478f6' }, // J
  { cells: [[2, 0], [0, 1], [1, 1], [2, 1]], color: '#ff9500' }, // L
];

/** a piece that landed may still be slid or turned for this long (every move gives it more, a few times) */
const LOCK_DELAY = 500;
const LOCK_RESETS = 12;

interface Piece {
  kind: number;
  cells: number[][];
  x: number;
  y: number;
}

type Action = 'left' | 'right' | 'down' | 'soft' | 'rotate' | 'rotateBack' | 'drop' | 'hold';

const spawn = (kind = rand(SHAPES.length)): Piece => ({ kind, cells: SHAPES[kind]!.cells.map((c) => [...c]), x: 3, y: -1 });
const sizeOf = (cells: number[][]) => Math.max(...cells.flat()) + 1;
const rotateCW = (cells: number[][]) => {
  const size = sizeOf(cells);
  return cells.map(([x, y]) => [size - 1 - y!, x!]);
};
const rotateCCW = (cells: number[][]) => {
  const size = sizeOf(cells);
  return cells.map(([x, y]) => [y!, size - 1 - x!]);
};

const emptyBoard = () => Array.from({ length: H }, () => Array<string | null>(W).fill(null));
const freshGame = () => ({
  board: emptyBoard(),
  piece: spawn(),
  next: rand(7),
  hold: null as number | null,
  /** one swap per piece */
  canHold: true,
  score: 0,
  lines: 0,
  over: false,
  /** time the piece may still stay on the floor, ms since epoch; 0 = it is in the air */
  lockAt: 0,
  lockResets: 0,
});

/**
 * Tetris with the usual controls. Keyboard: ←/→ move, ↓ faster, ↑ or X turn, Z turn back, Space drop,
 * C or Shift hold, P pause. Touch: drag sideways (the piece follows the finger cell by cell), drag
 * down for a soft drop, flick down for a hard drop, flick up to hold, tap to turn; there are
 * buttons too. A landed piece may still be moved for half a second.
 */
export function Tetris() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const nextCanvas = useRef<HTMLCanvasElement>(null);
  const holdCanvas = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [lines, setLines] = useState(0);
  const [over, setOver] = useState(false);
  const [paused, setPaused] = useState(false);
  const [best, submit] = useBest('tetris');
  const g = useRef(freshGame());
  const pausedRef = useRef(false);
  pausedRef.current = paused;
  // effects: the rows that were just cleared flash, sparks fly, a word shows for a moment
  const fx = useRef({ rows: [] as number[], flash: 0, text: '', textLeft: 0, shake: 0 });
  const sparks = useRef(makeSparks(0.1));

  const fits = (p: Piece, cells = p.cells, dx = 0, dy = 0) =>
    cells.every(([cx, cy]) => {
      const x = p.x + cx! + dx;
      const y = p.y + cy! + dy;
      return x >= 0 && x < W && y < H && (y < 0 || !g.current.board[y]![x]);
    });

  const lock = useCallback(() => {
    const s = g.current;
    const p = s.piece;
    for (const [cx, cy] of p.cells) {
      const y = p.y + cy!;
      if (y < 0) {
        s.over = true;
        setOver(true);
        submit(s.score);
        return;
      }
      s.board[y]![p.x + cx!] = SHAPES[p.kind]!.color;
    }
    const kept = s.board.filter((row) => row.some((c) => !c));
    const cleared = H - kept.length;
    if (cleared) {
      const rows = s.board.map((row, y) => (row.every(Boolean) ? y : -1)).filter((y) => y >= 0);
      for (const y of rows) {
        s.board[y]!.forEach((color, x) => sparks.current.burst(x * CELL + CELL / 2, y * CELL + CELL / 2, color!, 2, 3.2, 4));
      }
      fx.current = { rows, flash: 1, text: ['', '', 'Дубль!', 'Тройка!', 'ТЕТРИС!'][cleared]!, textLeft: cleared >= 2 ? 60 : 0, shake: cleared === 4 ? 9 : cleared * 1.5 };
      buzz(cleared === 4 ? 80 : 25);
      s.board = [...Array.from({ length: cleared }, () => Array<string | null>(W).fill(null)), ...kept];
      s.lines += cleared;
      s.score += [0, 100, 300, 500, 800][cleared]! * (1 + Math.floor(s.lines / 10));
      setScore(s.score);
      setLines(s.lines);
    }
    s.piece = spawn(s.next);
    s.next = rand(7);
    s.canHold = true;
    s.lockAt = 0;
    s.lockResets = 0;
    if (!fits(s.piece)) {
      s.over = true;
      setOver(true);
      submit(s.score);
    }
  }, [submit]); // eslint-disable-line react-hooks/exhaustive-deps

  /** after a slide or a turn: a piece on the floor gets more time (a few times), a piece in the air none */
  const touched = () => {
    const s = g.current;
    const grounded = !fits(s.piece, s.piece.cells, 0, 1);
    if (!grounded) s.lockAt = 0;
    else if (s.lockAt && s.lockResets < LOCK_RESETS) {
      s.lockAt = Date.now() + LOCK_DELAY;
      s.lockResets++;
    }
  };

  const act = useCallback(
    (a: Action) => {
      const s = g.current;
      if (s.over || pausedRef.current) return;
      const p = s.piece;
      if (a === 'left' && fits(p, p.cells, -1)) {
        p.x--;
        touched();
      } else if (a === 'right' && fits(p, p.cells, 1)) {
        p.x++;
        touched();
      } else if (a === 'soft') {
        // faster, a point per cell; on the floor the piece waits out its lock delay
        if (fits(p, p.cells, 0, 1)) {
          p.y++;
          s.score++;
          setScore(s.score);
          s.lockAt = 0;
        }
      } else if (a === 'down') {
        // gravity
        if (fits(p, p.cells, 0, 1)) {
          p.y++;
          s.lockAt = 0;
        } else if (!s.lockAt) s.lockAt = Date.now() + LOCK_DELAY;
        else if (Date.now() >= s.lockAt) lock();
      } else if (a === 'rotate' || a === 'rotateBack') {
        const r = a === 'rotate' ? rotateCW(p.cells) : rotateCCW(p.cells);
        for (const kick of [0, -1, 1, -2, 2]) {
          if (fits(p, r, kick)) {
            p.cells = r;
            p.x += kick;
            touched();
            break;
          }
        }
      } else if (a === 'drop') {
        let d = 0;
        while (fits(p, p.cells, 0, 1)) {
          p.y++;
          d++;
        }
        s.score += d * 2;
        setScore(s.score);
        buzz(10);
        lock();
      } else if (a === 'hold' && s.canHold) {
        const held = s.hold;
        s.hold = p.kind;
        if (held === null) {
          s.piece = spawn(s.next);
          s.next = rand(7);
        } else s.piece = spawn(held);
        s.canHold = false;
        s.lockAt = 0;
        s.lockResets = 0;
        if (!fits(s.piece)) {
          s.over = true;
          setOver(true);
          submit(s.score);
        }
      }
    },
    [lock], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // gravity: faster with the level; the tick also watches the lock delay
  useEffect(() => {
    if (over || paused) return;
    const speed = Math.max(90, 700 - Math.floor(lines / 10) * 60);
    const id = setInterval(() => act('down'), speed);
    // the lock delay is checked more often than a slow gravity tick
    const watch = setInterval(() => {
      const s = g.current;
      if (s.lockAt && Date.now() >= s.lockAt && !s.over && !pausedRef.current) act('down');
    }, 60);
    return () => {
      clearInterval(id);
      clearInterval(watch);
    };
  }, [act, over, paused, lines]);

  // keys: by the physical key, so the Russian layout works too
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyP') {
        e.preventDefault();
        if (!g.current.over) setPaused((p) => !p);
        return;
      }
      const map: Record<string, Action> = {
        ArrowLeft: 'left',
        KeyA: 'left',
        ArrowRight: 'right',
        KeyD: 'right',
        ArrowDown: 'soft',
        KeyS: 'soft',
        ArrowUp: 'rotate',
        KeyW: 'rotate',
        KeyX: 'rotate',
        KeyZ: 'rotateBack',
        Space: 'drop',
        KeyC: 'hold',
        ShiftLeft: 'hold',
        ShiftRight: 'hold',
      };
      const a = map[e.code];
      if (!a) return;
      e.preventDefault();
      act(a);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act]);

  // drawing
  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const nctx = nextCanvas.current!.getContext('2d')!;
    const hctx = holdCanvas.current!.getContext('2d')!;
    const px = canvas.current!.width / W;
    let raf = 0;
    const cell = (c: CanvasRenderingContext2D, x: number, y: number, color: string, size: number, alpha = 1) => {
      c.globalAlpha = alpha;
      c.fillStyle = color;
      c.beginPath();
      c.roundRect(x * size + 1, y * size + 1, size - 2, size - 2, 4);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,.25)';
      c.fillRect(x * size + 3, y * size + 3, size - 6, 3);
      c.globalAlpha = 1;
    };
    const mini = (c: CanvasRenderingContext2D, kind: number | null, dim = false) => {
      c.clearRect(0, 0, 80, 80);
      if (kind === null) return;
      const cells = SHAPES[kind]!.cells;
      const w = Math.max(...cells.map(([x]) => x!)) + 1;
      const h = Math.max(...cells.map(([, y]) => y!)) + 1;
      const size = 16;
      for (const [cx, cy] of cells) cell(c, cx! + (4 - w) / 2 + 0.5, cy! + (4 - h) / 2 + 0.5, SHAPES[kind]!.color, size, dim ? 0.35 : 1);
    };
    const draw = () => {
      const s = g.current;
      ctx.fillStyle = '#121a26';
      ctx.fillRect(0, 0, W * px, H * px);
      ctx.strokeStyle = 'rgba(255,255,255,.04)';
      for (let x = 0; x <= W; x++) {
        ctx.beginPath();
        ctx.moveTo(x * px, 0);
        ctx.lineTo(x * px, H * px);
        ctx.stroke();
      }
      s.board.forEach((row, y) => row.forEach((c, x) => c && cell(ctx, x, y, c, px)));
      const p = s.piece;
      // ghost: where the piece will land
      let gy = 0;
      while (fits(p, p.cells, 0, gy + 1)) gy++;
      for (const [cx, cy] of p.cells) if (p.y + cy! + gy >= 0) cell(ctx, p.x + cx!, p.y + cy! + gy, SHAPES[p.kind]!.color, px, 0.2);
      // a piece on the floor blinks slowly while its lock delay runs out
      const waiting = s.lockAt > 0;
      const blink = waiting ? 0.65 + 0.35 * Math.sin(Date.now() / 60) : 1;
      for (const [cx, cy] of p.cells) if (p.y + cy! >= 0) cell(ctx, p.x + cx!, p.y + cy!, SHAPES[p.kind]!.color, px, blink);
      // the cleared rows flash white and the field shakes a little
      const f = fx.current;
      sparks.current.step(1);
      sparks.current.draw(ctx);
      if (f.flash > 0) {
        ctx.fillStyle = `rgba(255,255,255,${f.flash * 0.7})`;
        for (const y of f.rows) ctx.fillRect(0, y * px, W * px, px);
        f.flash = Math.max(0, f.flash - 0.07);
      }
      if (f.textLeft > 0) {
        f.textLeft--;
        ctx.globalAlpha = Math.min(1, f.textLeft / 25);
        ctx.fillStyle = '#ffd84d';
        ctx.strokeStyle = 'rgba(0,0,0,.5)';
        ctx.lineWidth = 4;
        ctx.font = '800 26px system-ui';
        ctx.textAlign = 'center';
        ctx.strokeText(f.text, (W * px) / 2, 120 - (60 - f.textLeft) * 0.5);
        ctx.fillText(f.text, (W * px) / 2, 120 - (60 - f.textLeft) * 0.5);
        ctx.globalAlpha = 1;
      }
      if (f.shake > 0) {
        canvas.current!.style.transform = `translate(${(Math.random() - 0.5) * f.shake}px, ${(Math.random() - 0.5) * f.shake}px)`;
        f.shake = Math.max(0, f.shake - 0.5);
        if (!f.shake) canvas.current!.style.transform = '';
      }
      mini(nctx, s.next);
      mini(hctx, s.hold, !s.canHold);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // touch on the field. The piece follows the finger: a cell of the field is a step of the finger, so
  // there is no distance to learn. A quick flick down drops, a quick flick up holds, a tap turns.
  const touch = useRef<{ x: number; y: number; t: number; steps: number; rows: number; moved: boolean } | null>(null);
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    touch.current = { x: e.clientX, y: e.clientY, t: Date.now(), steps: 0, rows: 0, moved: false };
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tc = touch.current;
    if (!tc) return;
    const cellPx = e.currentTarget.getBoundingClientRect().width / W;
    const dx = e.clientX - tc.x;
    const dy = e.clientY - tc.y;
    if (Math.abs(dx) > cellPx * 0.6 || Math.abs(dy) > cellPx * 0.6) tc.moved = true;
    if (Math.abs(dx) >= Math.abs(dy) * 0.8) {
      const want = Math.trunc(dx / cellPx);
      while (tc.steps < want) {
        act('right');
        tc.steps++;
      }
      while (tc.steps > want) {
        act('left');
        tc.steps--;
      }
    } else if (dy > 0) {
      const want = Math.trunc(dy / cellPx);
      while (tc.rows < want) {
        act('soft');
        tc.rows++;
      }
    }
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tc = touch.current;
    touch.current = null;
    if (!tc) return;
    const cellPx = e.currentTarget.getBoundingClientRect().width / W;
    const dx = e.clientX - tc.x;
    const dy = e.clientY - tc.y;
    const ms = Date.now() - tc.t;
    if (!tc.moved && ms < 400) act('rotate');
    else if (ms < 280 && Math.abs(dy) > cellPx * 2.5 && Math.abs(dy) > Math.abs(dx) * 1.5) act(dy > 0 ? 'drop' : 'hold');
  };

  const restart = () => {
    g.current = freshGame();
    fx.current = { rows: [], flash: 0, text: '', textLeft: 0, shake: 0 };
    sparks.current.clear();
    setScore(0);
    setLines(0);
    setOver(false);
    setPaused(false);
  };
  return (
    <div className="game">
      <GameBar left={`${t.games.score(score)} · ${t.games.lines(lines)} · ${t.games.levelShort(1 + Math.floor(lines / 10))}`} right={`🏆 ${best}`} onRestart={restart} />
      <div className="tetris-wrap">
        <canvas
          ref={canvas}
          width={W * CELL}
          height={H * CELL}
          className="game-canvas tetris-canvas"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => (touch.current = null)}
        />
        <div className="tetris-side">
          <small className="muted-text">{t.games.next}</small>
          <canvas ref={nextCanvas} width={80} height={80} />
          <small className="muted-text">{t.games.hold}</small>
          <button className="tetris-hold" onClick={() => act('hold')} aria-label={t.games.hold}>
            <canvas ref={holdCanvas} width={80} height={80} />
          </button>
          <button className="btn small" onClick={() => setPaused((p) => !p)} disabled={over} aria-label={t.games.paused}>
            {paused ? '▶' : '⏸'}
          </button>
        </div>
      </div>
      <div className="game-status">{over ? t.games.gameOver : paused ? t.games.paused : ''}</div>
      <div className="tetris-pad">
        <div className="tetris-pad-group">
          <HoldButton onFire={() => act('left')}>◀</HoldButton>
          <HoldButton onFire={() => act('soft')}>▼</HoldButton>
          <HoldButton onFire={() => act('right')}>▶</HoldButton>
        </div>
        <div className="tetris-pad-group">
          <button onClick={() => act('rotateBack')} aria-label={t.games.rotateBack}>
            ↺
          </button>
          <button onClick={() => act('rotate')} aria-label={t.games.rotate}>
            ↻
          </button>
          <button className="drop" onClick={() => act('drop')} aria-label={t.games.drop}>
            ⤓
          </button>
        </div>
      </div>
      <small className="muted-text game-center tetris-help">{t.games.tetrisHelp}</small>
    </div>
  );
}
