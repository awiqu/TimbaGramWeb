import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../../strings';
import { GameBar, HoldButton, buzz, makeSparks, rand, useBest } from './common';

const W = 10;
const H = 20;
const SHAPES: { cells: number[][]; color: string }[] = [
  { cells: [[0, 1], [1, 1], [2, 1], [3, 1]], color: '#32c5e6' }, // I
  { cells: [[0, 0], [1, 0], [0, 1], [1, 1]], color: '#f7d038' }, // O
  { cells: [[1, 0], [0, 1], [1, 1], [2, 1]], color: '#a05ce6' }, // T
  { cells: [[1, 0], [2, 0], [0, 1], [1, 1]], color: '#4cd964' }, // S
  { cells: [[0, 0], [1, 0], [1, 1], [2, 1]], color: '#ff3b30' }, // Z
  { cells: [[0, 0], [0, 1], [1, 1], [2, 1]], color: '#3478f6' }, // J
  { cells: [[2, 0], [0, 1], [1, 1], [2, 1]], color: '#ff9500' }, // L
];

interface Piece {
  kind: number;
  cells: number[][];
  x: number;
  y: number;
}

const spawn = (kind = rand(SHAPES.length)): Piece => ({ kind, cells: SHAPES[kind]!.cells.map((c) => [...c]), x: 3, y: -1 });
const rotate = (cells: number[][]) => {
  const size = Math.max(...cells.flat()) + 1;
  return cells.map(([x, y]) => [size - 1 - y!, x!]);
};

export function Tetris() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const nextCanvas = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [lines, setLines] = useState(0);
  const [over, setOver] = useState(false);
  const [paused, setPaused] = useState(false);
  const [best, submit] = useBest('tetris');
  const g = useRef({ board: Array.from({ length: H }, () => Array<string | null>(W).fill(null)), piece: spawn(), next: rand(7), score: 0, lines: 0, over: false });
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
      const px = 26;
      for (const y of rows) {
        s.board[y]!.forEach((color, x) => sparks.current.burst(x * px + px / 2, y * px + px / 2, color!, 2, 3.2, 4));
      }
      fx.current = { rows, flash: 1, text: [' ', '', 'Дубль!', 'Тройка!', 'ТЕТРИС!'][cleared]!, textLeft: cleared >= 2 ? 60 : 0, shake: cleared === 4 ? 9 : cleared * 1.5 };
      buzz(cleared === 4 ? 80 : 25);
      s.board = [...Array.from({ length: cleared }, () => Array<string | null>(W).fill(null)), ...kept];
      s.lines += cleared;
      s.score += [0, 100, 300, 500, 800][cleared]! * (1 + Math.floor(s.lines / 10));
      setScore(s.score);
      setLines(s.lines);
    }
    s.piece = spawn(s.next);
    s.next = rand(7);
    if (!fits(s.piece)) {
      s.over = true;
      setOver(true);
      submit(s.score);
    }
  }, [submit]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = useCallback(
    (a: 'left' | 'right' | 'down' | 'rotate' | 'drop') => {
      const s = g.current;
      if (s.over) return;
      const p = s.piece;
      if (a === 'left' && fits(p, p.cells, -1)) p.x--;
      else if (a === 'right' && fits(p, p.cells, 1)) p.x++;
      else if (a === 'down') {
        if (fits(p, p.cells, 0, 1)) p.y++;
        else lock();
      } else if (a === 'rotate') {
        const r = rotate(p.cells);
        for (const kick of [0, -1, 1, -2, 2]) {
          if (fits(p, r, kick)) {
            p.cells = r;
            p.x += kick;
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
        lock();
      }
    },
    [lock], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // gravity
  useEffect(() => {
    if (over || paused) return;
    const speed = Math.max(90, 700 - Math.floor(lines / 10) * 60);
    const id = setInterval(() => act('down'), speed);
    return () => clearInterval(id);
  }, [act, over, paused, lines]);

  // keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const map: Record<string, Parameters<typeof act>[0]> = {
        ArrowLeft: 'left',
        ArrowRight: 'right',
        ArrowDown: 'down',
        ArrowUp: 'rotate',
        ' ': 'drop',
      };
      const a = map[e.key];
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
      // ghost
      let gy = 0;
      while (fits(p, p.cells, 0, gy + 1)) gy++;
      for (const [cx, cy] of p.cells) if (p.y + cy! + gy >= 0) cell(ctx, p.x + cx!, p.y + cy! + gy, SHAPES[p.kind]!.color, px, 0.2);
      for (const [cx, cy] of p.cells) if (p.y + cy! >= 0) cell(ctx, p.x + cx!, p.y + cy!, SHAPES[p.kind]!.color, px);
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
      nctx.clearRect(0, 0, 80, 80);
      for (const [cx, cy] of SHAPES[s.next]!.cells) cell(nctx, cx! + 0.5, cy! + 1, SHAPES[s.next]!.color, 18);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // swipes on the field: left/right move, down drops, tap rotates
  const touch = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const restart = () => {
    g.current = { board: Array.from({ length: H }, () => Array<string | null>(W).fill(null)), piece: spawn(), next: rand(7), score: 0, lines: 0, over: false };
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
          width={W * 26}
          height={H * 26}
          className="game-canvas tetris-canvas"
          onPointerDown={(e) => (touch.current = { x: e.clientX, y: e.clientY, moved: false })}
          onPointerMove={(e) => {
            const tc = touch.current;
            if (!tc) return;
            const dx = e.clientX - tc.x;
            const dy = e.clientY - tc.y;
            if (Math.abs(dx) > 22) {
              act(dx > 0 ? 'right' : 'left');
              tc.x = e.clientX;
              tc.moved = true;
            } else if (dy > 70 && !tc.moved) {
              act('drop');
              touch.current = null;
            }
          }}
          onPointerUp={() => {
            if (touch.current && !touch.current.moved) act('rotate');
            touch.current = null;
          }}
        />
        <div className="tetris-side">
          <small className="muted-text">{t.games.next}</small>
          <canvas ref={nextCanvas} width={80} height={80} />
          <button className="btn small" onClick={() => setPaused((p) => !p)} disabled={over}>
            {paused ? '▶' : '⏸'}
          </button>
        </div>
      </div>
      <div className="game-status">{over ? t.games.gameOver : paused ? t.games.paused : ''}</div>
      <div className="tetris-pad">
        <HoldButton onFire={() => act('left')}>◀</HoldButton>
        <button onClick={() => act('rotate')}>⟳</button>
        <HoldButton onFire={() => act('down')}>▼</HoldButton>
        <button onClick={() => act('drop')}>⤓</button>
        <HoldButton onFire={() => act('right')}>▶</HoldButton>
      </div>
    </div>
  );
}
