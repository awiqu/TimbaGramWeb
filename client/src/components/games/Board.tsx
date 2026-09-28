import { useEffect, useState } from 'react';
import { t } from '../../strings';
import { GameBar, rand, shuffle, useBest } from './common';

// ---------- Крестики-нолики ----------

type Cell = 'X' | 'O' | null;
const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function tttWinner(b: Cell[]): { who: Cell; line: number[] } | null {
  for (const l of LINES) {
    const [a, c, d] = l as [number, number, number];
    if (b[a] && b[a] === b[c] && b[a] === b[d]) return { who: b[a], line: l };
  }
  return null;
}

/** Minimax; the bot sometimes plays a random move so it can be beaten. */
function tttBest(b: Cell[]): number {
  const free = b.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
  if (Math.random() < 0.18) return free[rand(free.length)]!;
  const score = (bb: Cell[], turn: 'X' | 'O', depth: number): number => {
    const w = tttWinner(bb);
    if (w) return w.who === 'O' ? 10 - depth : depth - 10;
    if (bb.every(Boolean)) return 0;
    const vals = bb.map((c, i) => {
      if (c) return null;
      const n = [...bb];
      n[i] = turn;
      return score(n, turn === 'O' ? 'X' : 'O', depth + 1);
    });
    const list = vals.filter((v): v is number => v !== null);
    return turn === 'O' ? Math.max(...list) : Math.min(...list);
  };
  let best = -Infinity;
  let move = free[0]!;
  for (const i of shuffle(free)) {
    const n = [...b];
    n[i] = 'O';
    const s = score(n, 'X', 1);
    if (s > best) {
      best = s;
      move = i;
    }
  }
  return move;
}

export function TicTacToe() {
  const [b, setB] = useState<Cell[]>(Array(9).fill(null));
  const [wins, setWins] = useState({ me: 0, bot: 0 });
  const win = tttWinner(b);
  const full = b.every(Boolean);
  const xTurn = b.filter(Boolean).length % 2 === 0;
  const over = !!win || full;

  useEffect(() => {
    if (over || xTurn) return;
    const id = setTimeout(() => setB((cur) => {
      const n = [...cur];
      n[tttBest(cur)] = 'O';
      return n;
    }), 350);
    return () => clearTimeout(id);
  }, [b, over, xTurn]);

  useEffect(() => {
    if (win) setWins((w) => (win.who === 'X' ? { ...w, me: w.me + 1 } : { ...w, bot: w.bot + 1 }));
  }, [win?.who, win?.line.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const status = win ? (win.who === 'X' ? t.games.youWin : t.games.youLose) : full ? t.games.draw : xTurn ? t.games.yourTurn : t.games.botTurn;
  return (
    <div className="game">
      <GameBar left={`${t.games.you} ${wins.me} : ${wins.bot} ${t.games.bot}`} onRestart={() => setB(Array(9).fill(null))} />
      <div className="game-status">{status}</div>
      <div className="ttt">
        {b.map((c, i) => (
          <button
            key={i}
            className={`ttt-cell${c ? ` ${c.toLowerCase()}` : ''}${win?.line.includes(i) ? ' win' : ''}`}
            disabled={!!c || over || !xTurn}
            onClick={() => setB((cur) => cur.map((v, j) => (j === i ? 'X' : v)))}
          >
            {c === 'X' ? '✕' : c === 'O' ? '◯' : ''}
          </button>
        ))}
      </div>
      {over && (
        <button className="btn primary block" onClick={() => setB(Array(9).fill(null))}>
          {t.games.restart}
        </button>
      )}
    </div>
  );
}

// ---------- 4 в ряд ----------

const COLS = 7;
const ROWS = 6;
type C4 = (0 | 1 | 2)[]; // 0 empty, 1 player, 2 bot; index = row * COLS + col, row 0 on top

function drop(b: C4, col: number, who: 1 | 2): C4 | null {
  for (let r = ROWS - 1; r >= 0; r--) {
    if (!b[r * COLS + col]) {
      const n = [...b];
      n[r * COLS + col] = who;
      return n;
    }
  }
  return null;
}

function c4Winner(b: C4): { who: 1 | 2; cells: number[] } | null {
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const who = b[r * COLS + c];
      if (!who) continue;
      for (const [dr, dc] of dirs) {
        const cells = [0, 1, 2, 3].map((k) => [r + dr! * k, c + dc! * k] as const);
        if (cells.every(([rr, cc]) => rr >= 0 && rr < ROWS && cc >= 0 && cc < COLS && b[rr * COLS + cc] === who)) {
          return { who, cells: cells.map(([rr, cc]) => rr * COLS + cc) };
        }
      }
    }
  }
  return null;
}

/** Win if possible, block the player's win, avoid handing a win, prefer the centre. */
function c4Bot(b: C4): number {
  const cols = [...Array(COLS).keys()].filter((c) => !b[c]);
  for (const c of cols) if (c4Winner(drop(b, c, 2)!)?.who === 2) return c;
  for (const c of cols) if (c4Winner(drop(b, c, 1)!)?.who === 1) return c;
  const safe = cols.filter((c) => {
    const after = drop(b, c, 2)!;
    return !cols.some((c2) => {
      const n = drop(after, c2, 1);
      return n && c4Winner(n)?.who === 1;
    });
  });
  const pool = safe.length ? safe : cols;
  const weighted = pool.flatMap((c) => Array(4 - Math.abs(3 - c)).fill(c) as number[]);
  return weighted[rand(weighted.length)]!;
}

export function Connect4() {
  const empty = () => Array(ROWS * COLS).fill(0) as C4;
  const [b, setB] = useState<C4>(empty);
  const [botTurn, setBotTurn] = useState(false);
  const win = c4Winner(b);
  const full = b.every(Boolean);
  const over = !!win || full;

  useEffect(() => {
    if (!botTurn || over) return;
    const id = setTimeout(() => {
      setB((cur) => drop(cur, c4Bot(cur), 2) ?? cur);
      setBotTurn(false);
    }, 450);
    return () => clearTimeout(id);
  }, [botTurn, over]);

  const play = (col: number) => {
    if (botTurn || over) return;
    const n = drop(b, col, 1);
    if (!n) return;
    setB(n);
    setBotTurn(true);
  };
  const status = win ? (win.who === 1 ? t.games.youWin : t.games.youLose) : full ? t.games.draw : botTurn ? t.games.botTurn : t.games.yourTurn;
  return (
    <div className="game">
      <GameBar
        left={status}
        onRestart={() => {
          setB(empty());
          setBotTurn(false);
        }}
      />
      <div className="c4">
        {b.map((v, i) => (
          <button key={i} className="c4-cell" onClick={() => play(i % COLS)} disabled={over || botTurn}>
            <i className={`c4-disc${v === 1 ? ' p' : v === 2 ? ' b' : ''}${win?.cells.includes(i) ? ' win' : ''}`} />
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Сапёр ----------

const MS = 9;
const MINES = 10;
interface MCell {
  mine: boolean;
  open: boolean;
  flag: boolean;
  n: number;
}

const neighbours = (i: number) => {
  const r = Math.floor(i / MS);
  const c = i % MS;
  const out: number[] = [];
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      const rr = r + dr;
      const cc = c + dc;
      if (rr >= 0 && rr < MS && cc >= 0 && cc < MS) out.push(rr * MS + cc);
    }
  return out;
};

function newField(safe: number): MCell[] {
  const forbidden = new Set([safe, ...neighbours(safe)]);
  const spots = shuffle([...Array(MS * MS).keys()].filter((i) => !forbidden.has(i))).slice(0, MINES);
  const cells: MCell[] = Array.from({ length: MS * MS }, (_, i) => ({ mine: spots.includes(i), open: false, flag: false, n: 0 }));
  cells.forEach((c, i) => (c.n = neighbours(i).filter((j) => cells[j]!.mine).length));
  return cells;
}

export function Minesweeper() {
  const [cells, setCells] = useState<MCell[] | null>(null);
  const [flagMode, setFlagMode] = useState(false);
  const [state, setState] = useState<'play' | 'won' | 'lost'>('play');
  const [started, setStarted] = useState(0);
  const [time, setTime] = useState(0);
  const [best, submit] = useBest('minesweeper', true);

  useEffect(() => {
    if (!started || state !== 'play') return;
    const id = setInterval(() => setTime(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(id);
  }, [started, state]);

  const restart = () => {
    setCells(null);
    setState('play');
    setStarted(0);
    setTime(0);
  };

  const open = (i: number, flag: boolean) => {
    if (state !== 'play') return;
    let f = cells;
    if (!f) {
      if (flag) return;
      f = newField(i);
      setStarted(Date.now());
    }
    const n = f.map((c) => ({ ...c }));
    const cell = n[i]!;
    if (cell.open) return;
    if (flag) {
      cell.flag = !cell.flag;
      setCells(n);
      return;
    }
    if (cell.flag) return;
    if (cell.mine) {
      n.forEach((c) => c.mine && (c.open = true));
      setCells(n);
      setState('lost');
      return;
    }
    const stack = [i];
    while (stack.length) {
      const j = stack.pop()!;
      const c = n[j]!;
      if (c.open || c.flag) continue;
      c.open = true;
      if (!c.n) stack.push(...neighbours(j));
    }
    setCells(n);
    if (n.every((c) => c.mine || c.open)) {
      setState('won');
      const secs = Math.max(1, Math.round((Date.now() - (started || Date.now())) / 1000));
      setTime(secs);
      submit(secs);
    }
  };

  const flags = cells?.filter((c) => c.flag).length ?? 0;
  const view = cells ?? Array.from({ length: MS * MS }, () => ({ mine: false, open: false, flag: false, n: 0 }));
  return (
    <div className="game">
      <GameBar left={`${t.games.minesLeft(MINES - flags)} · ⏱ ${time}`} right={best ? `🏆 ${best} с` : undefined} onRestart={restart} />
      <div className="game-status">{state === 'won' ? t.games.youWin : state === 'lost' ? `💥 ${t.games.gameOver}` : ''}</div>
      <div className="mines">
        {view.map((c, i) => (
          <button
            key={i}
            className={`mine-cell${c.open ? ' open' : ''}${c.open && c.mine ? ' boom' : ''} n${c.n}`}
            onClick={() => open(i, flagMode)}
            onContextMenu={(e) => {
              e.preventDefault();
              open(i, true);
            }}
          >
            {c.open ? (c.mine ? '💣' : c.n || '') : c.flag ? '🚩' : ''}
          </button>
        ))}
      </div>
      <div className="pill-row game-center">
        <button className={`pill${!flagMode ? ' on' : ''}`} onClick={() => setFlagMode(false)}>
          ⛏ {t.games.minesDig}
        </button>
        <button className={`pill${flagMode ? ' on' : ''}`} onClick={() => setFlagMode(true)}>
          🚩 {t.games.minesFlag}
        </button>
      </div>
    </div>
  );
}

// ---------- Найди пару ----------

const EMOJI = ['🐱', '🦊', '🐼', '🐸', '🦄', '🐙', '🍓', '🚀'];

export function Memory() {
  const deal = () => shuffle([...EMOJI, ...EMOJI]).map((e, i) => ({ id: i, e, done: false }));
  const [cards, setCards] = useState(deal);
  const [open, setOpen] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [best, submit] = useBest('memory', true);
  const won = cards.every((c) => c.done);

  const flip = (i: number) => {
    if (open.length === 2 || open.includes(i) || cards[i]!.done) return;
    const next = [...open, i];
    setOpen(next);
    if (next.length < 2) return;
    const m = moves + 1;
    setMoves(m);
    const [a, b] = next as [number, number];
    if (cards[a]!.e === cards[b]!.e) {
      const n = cards.map((c, j) => (j === a || j === b ? { ...c, done: true } : c));
      setCards(n);
      setOpen([]);
      if (n.every((c) => c.done)) submit(m);
    } else {
      setTimeout(() => setOpen([]), 700);
    }
  };
  return (
    <div className="game">
      <GameBar
        left={t.games.moves(moves)}
        right={best ? `🏆 ${best}` : undefined}
        onRestart={() => {
          setCards(deal());
          setOpen([]);
          setMoves(0);
        }}
      />
      <div className="game-status">{won ? t.games.youWin : ''}</div>
      <div className="memory">
        {cards.map((c, i) => (
          <button key={c.id} className={`memory-card${open.includes(i) || c.done ? ' up' : ''}${c.done ? ' done' : ''}`} onClick={() => flip(i)}>
            <span className="memory-inner">
              <span className="memory-back">?</span>
              <span className="memory-face">{c.e}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Пятнашки ----------

export function Fifteen() {
  const solved = [...Array(15).keys()].map((i) => i + 1).concat(0);
  const mix = () => {
    // random legal moves from the solved state: always solvable
    const b = [...solved];
    let empty = 15;
    let prev = -1;
    for (let k = 0; k < 220; k++) {
      const r = Math.floor(empty / 4);
      const c = empty % 4;
      const opts = [r > 0 && empty - 4, r < 3 && empty + 4, c > 0 && empty - 1, c < 3 && empty + 1].filter(
        (x): x is number => x !== false && x !== prev,
      );
      const pick = opts[rand(opts.length)]!;
      [b[empty], b[pick]] = [b[pick]!, b[empty]!];
      prev = empty;
      empty = pick;
    }
    return b;
  };
  const [b, setB] = useState(mix);
  const [moves, setMoves] = useState(0);
  const [best, submit] = useBest('fifteen', true);
  const done = b.every((v, i) => v === solved[i]);

  const move = (i: number) => {
    if (done) return;
    const e = b.indexOf(0);
    const adj = (Math.abs(e - i) === 1 && Math.floor(e / 4) === Math.floor(i / 4)) || Math.abs(e - i) === 4;
    if (!adj) return;
    const n = [...b];
    [n[e], n[i]] = [n[i]!, n[e]!];
    setB(n);
    const m = moves + 1;
    setMoves(m);
    if (n.every((v, k) => v === solved[k])) submit(m);
  };
  return (
    <div className="game">
      <GameBar
        left={t.games.moves(moves)}
        right={best ? `🏆 ${best}` : undefined}
        onRestart={() => {
          setB(mix());
          setMoves(0);
        }}
      />
      <div className="game-status">{done ? t.games.solved : ''}</div>
      <div className="fifteen">
        {b.map((v, i) => (
          <button key={i} className={`fifteen-tile${v ? '' : ' empty'}`} onClick={() => move(i)} disabled={!v}>
            {v || ''}
          </button>
        ))}
      </div>
    </div>
  );
}
