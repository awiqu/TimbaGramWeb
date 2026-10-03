import { useEffect, useRef, useState } from 'react';
import { t } from '../../strings';
import { GameBar, load, rand, save, useBest } from './common';

// ---------- Виселица ----------

const WORDS = [
  'МЕССЕНДЖЕР', 'ТЕЛЕФОН', 'КЛАВИАТУРА', 'ПРОГРАММА', 'СООБЩЕНИЕ', 'ПОДАРОК', 'ШОКОЛАД', 'КОСМОНАВТ',
  'ВЕЛОСИПЕД', 'БИБЛИОТЕКА', 'ХОЛОДИЛЬНИК', 'ЧЕРЕПАХА', 'МАРМЕЛАД', 'КАРАНДАШ', 'ПАРОВОЗ', 'ЗВЕЗДА',
  'ПИНГВИН', 'АПЕЛЬСИН', 'ФУТБОЛ', 'ЛАБИРИНТ', 'ПРИКЛЮЧЕНИЕ', 'КОМПЬЮТЕР', 'ВЕРТОЛЁТ', 'СНЕГОВИК',
  'ПЕЛЬМЕНИ', 'ЖИРАФ', 'ТЕЛЕВИЗОР', 'ОБЛАКО', 'БАРАБАН', 'КРОКОДИЛ', 'ФОНАРИК', 'ПОДСОЛНУХ',
];
const ALPHABET = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'.split('');
const MAX_MISS = 6;

export function Hangman() {
  const [word, setWord] = useState(() => WORDS[rand(WORDS.length)]!);
  const [used, setUsed] = useState<string[]>([]);
  const misses = used.filter((l) => !word.includes(l)).length;
  const won = [...word].every((l) => used.includes(l));
  const lost = misses >= MAX_MISS;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const l = e.key.toUpperCase();
      if (ALPHABET.includes(l) && !won && !lost) setUsed((u) => (u.includes(l) ? u : [...u, l]));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [won, lost]);

  const restart = () => {
    setWord(WORDS[rand(WORDS.length)]!);
    setUsed([]);
  };
  const parts = [
    <circle key="h" cx="140" cy="62" r="14" />,
    <line key="b" x1="140" y1="76" x2="140" y2="122" />,
    <line key="la" x1="140" y1="88" x2="122" y2="106" />,
    <line key="ra" x1="140" y1="88" x2="158" y2="106" />,
    <line key="ll" x1="140" y1="122" x2="124" y2="148" />,
    <line key="rl" x1="140" y1="122" x2="156" y2="148" />,
  ];
  return (
    <div className="game">
      <GameBar left={t.games.hangmanLeft(MAX_MISS - misses)} onRestart={restart} />
      <svg viewBox="0 0 200 170" className="hangman-pic">
        <g stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none">
          <line x1="30" y1="160" x2="110" y2="160" />
          <line x1="60" y1="160" x2="60" y2="20" />
          <line x1="60" y1="20" x2="140" y2="20" />
          <line x1="140" y1="20" x2="140" y2="48" />
          <line x1="60" y1="46" x2="84" y2="20" />
        </g>
        <g stroke="#e53935" strokeWidth="4" strokeLinecap="round" fill="none">
          {parts.slice(0, misses)}
        </g>
      </svg>
      <div className="hangman-word">
        {[...word].map((l, i) => (
          <span key={i} className={used.includes(l) || lost ? (used.includes(l) ? 'ok' : 'miss') : ''}>
            {used.includes(l) || lost ? l : ''}
          </span>
        ))}
      </div>
      <div className="game-status">{won ? t.games.youWin : lost ? t.games.hangmanWord(word) : ''}</div>
      <div className="hangman-keys">
        {ALPHABET.map((l) => (
          <button
            key={l}
            className={used.includes(l) ? (word.includes(l) ? 'ok' : 'miss') : ''}
            disabled={used.includes(l) || won || lost}
            onClick={() => setUsed((u) => [...u, l])}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Кликер ----------

const UPGRADES: { id: string; price: number; click?: number; sec?: number; icon: string }[] = [
  { id: 'finger', price: 15, click: 1, icon: '👆' },
  { id: 'cursor', price: 50, sec: 1, icon: '🖱️' },
  { id: 'cat', price: 250, sec: 5, icon: '🐈' },
  { id: 'glove', price: 800, click: 10, icon: '🧤' },
  { id: 'farm', price: 1500, sec: 25, icon: '🌾' },
  { id: 'factory', price: 9000, sec: 120, icon: '🏭' },
  { id: 'lucky', price: 25000, click: 60, icon: '🍀' },
  { id: 'rocket', price: 50000, sec: 600, icon: '🚀' },
  { id: 'robot', price: 250_000, sec: 3000, icon: '🤖' },
  { id: 'magnet', price: 600_000, click: 400, icon: '🧲' },
  { id: 'portal', price: 1_500_000, sec: 16_000, icon: '🌀' },
  { id: 'bank', price: 9_000_000, sec: 90_000, icon: '🏦' },
  { id: 'hand', price: 25_000_000, click: 5000, icon: '🦾' },
  { id: 'galaxy', price: 80_000_000, sec: 600_000, icon: '🌌' },
  { id: 'timba', price: 750_000_000, sec: 5_000_000, icon: '👑' },
];

/** 1 234, 12,3 тыс., 4,5 млн, 7,8 млрд */
const big = (n: number) => {
  const v = Math.floor(n);
  if (v < 100_000) return v.toLocaleString('ru-RU');
  for (const [d, s] of [
    [1e12, 'трлн'],
    [1e9, 'млрд'],
    [1e6, 'млн'],
    [1e3, 'тыс.'],
  ] as const) {
    if (v >= d) return `${(v / d).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} ${s}`;
  }
  return String(v);
};
const priceOf = (base: number, owned: number) => Math.round(base * 1.15 ** owned);

interface ClickerState {
  points: number;
  owned: Record<string, number>;
  savedAt: number;
  /** everything earned all-time; the save with more of it is the one to keep */
  total: number;
  /** set by «Сбросить прогресс»: a reset beats the progress made before it, on every device */
  epoch?: number;
}

/** What the owned upgrades cost: with the points in hand this is all that was earned (for saves made before `total`). */
const spentOn = (owned: Record<string, number>) =>
  UPGRADES.reduce((a, u) => {
    let sum = 0;
    for (let i = 0; i < (owned[u.id] ?? 0); i++) sum += priceOf(u.price, i);
    return a + sum;
  }, 0);

export function Clicker() {
  const [st, setSt] = useState<ClickerState>(() => {
    const s = load<ClickerState>('clicker', { points: 0, owned: {}, savedAt: Date.now(), total: 0 });
    // income while away, up to 8 hours
    const perSec = UPGRADES.reduce((a, u) => a + (u.sec ?? 0) * (s.owned[u.id] ?? 0), 0);
    const away = Math.min(8 * 3600, Math.max(0, (Date.now() - s.savedAt) / 1000));
    const earned = Math.floor(perSec * away);
    return { ...s, points: s.points + earned, total: (s.total ?? s.points + spentOn(s.owned)) + earned };
  });
  const stRef = useRef(st);
  stRef.current = st;
  const [pops, setPops] = useState<{ id: number; x: number; y: number; n: number }[]>([]);
  const perClick = 1 + UPGRADES.reduce((a, u) => a + (u.click ?? 0) * (st.owned[u.id] ?? 0), 0);
  const perSec = UPGRADES.reduce((a, u) => a + (u.sec ?? 0) * (st.owned[u.id] ?? 0), 0);

  useEffect(() => {
    if (!perSec) return;
    const id = setInterval(() => setSt((s) => ({ ...s, points: s.points + perSec / 10, total: s.total + perSec / 10 })), 100);
    return () => clearInterval(id);
  }, [perSec]);
  // Saved on a timer, on every purchase and when the game closes. (A save that waits for 400 quiet
  // milliseconds never happens while the income ticks ten times a second: the progress was lost.)
  useEffect(() => {
    const persist = () => save('clicker', { ...stRef.current, savedAt: Date.now() });
    const id = setInterval(persist, 2000);
    window.addEventListener('pagehide', persist);
    return () => {
      clearInterval(id);
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, []);

  const click = (e: React.PointerEvent) => {
    setSt((s) => ({ ...s, points: s.points + perClick, total: s.total + perClick }));
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const pop = { id: Math.random(), x: e.clientX - r.left, y: e.clientY - r.top, n: perClick };
    setPops((p) => [...p.slice(-12), pop]);
    setTimeout(() => setPops((p) => p.filter((q) => q.id !== pop.id)), 800);
  };
  // a golden star shows up now and then: catch it for a minute of income (or a pile of clicks)
  const [golden, setGolden] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const id = setInterval(() => {
      if (Math.random() < 0.35) {
        setGolden({ x: 10 + Math.random() * 75, y: 10 + Math.random() * 60 });
        setTimeout(() => setGolden(null), 6000);
      }
    }, 20_000);
    return () => clearInterval(id);
  }, []);
  const catchGolden = () => {
    const bonus = Math.max(perSec * 60, perClick * 50);
    setSt((s) => ({ ...s, points: s.points + bonus, total: s.total + bonus }));
    setGolden(null);
    setPops((p) => [...p, { id: Math.random(), x: 75, y: 20, n: bonus }]);
  };

  const buy = (id: string, price: number) =>
    setSt((s) => (s.points < price ? s : { ...s, points: s.points - price, owned: { ...s.owned, [id]: (s.owned[id] ?? 0) + 1 } }));

  return (
    <div className="game clicker">
      <div className="clicker-score">
        <b>{big(st.points)}</b>
        <span className="muted-text">
          {t.games.clickerPoints} · {t.games.clickerPerClick(big(perClick))} · {t.games.clickerPerSec(big(perSec))}
        </span>
      </div>
      <button className="clicker-button" onPointerDown={click}>
        <span>⭐</span>
        {pops.map((p) => (
          <i key={p.id} className="clicker-pop" style={{ left: p.x, top: p.y }}>
            +{big(p.n)}
          </i>
        ))}
      </button>
      {golden && (
        <button className="clicker-golden" style={{ left: `${golden.x}%`, top: `${golden.y}%` }} onClick={catchGolden}>
          🌟
        </button>
      )}
      <div className="clicker-shop">
        {UPGRADES.map((u) => {
          const owned = st.owned[u.id] ?? 0;
          const price = priceOf(u.price, owned);
          const [name, desc] = t.games.upgrades[u.id]!;
          return (
            <button key={u.id} className="clicker-item" disabled={st.points < price} onClick={() => buy(u.id, price)}>
              <span className="clicker-icon">{u.icon}</span>
              <span className="clicker-item-body">
                <b>{name}</b>
                <small>
                  {desc} · {t.games.clickerOwned(owned)}
                </small>
              </span>
              <span className="clicker-price">⭐ {big(price)}</span>
            </button>
          );
        })}
      </div>
      <button className="btn text small danger game-center" onClick={() => setSt({ points: 0, owned: {}, savedAt: Date.now(), total: 0, epoch: Date.now() })}>
        {t.games.clickerReset}
      </button>
    </div>
  );
}

// ---------- Камень, ножницы, бумага ----------

const RPS = ['rock', 'scissors', 'paper'] as const;
const RPS_ICON = { rock: '✊', scissors: '✌️', paper: '✋' };
const beats = (a: (typeof RPS)[number], b: (typeof RPS)[number]) =>
  (a === 'rock' && b === 'scissors') || (a === 'scissors' && b === 'paper') || (a === 'paper' && b === 'rock');

export function Rps() {
  const [score, setScore] = useState({ me: 0, bot: 0 });
  const [last, setLast] = useState<{ me: (typeof RPS)[number]; bot: (typeof RPS)[number] } | null>(null);
  const over = score.me >= 3 || score.bot >= 3;
  const pick = (me: (typeof RPS)[number]) => {
    if (over) return;
    const bot = RPS[rand(3)]!;
    setLast({ me, bot });
    if (beats(me, bot)) setScore((s) => ({ ...s, me: s.me + 1 }));
    else if (beats(bot, me)) setScore((s) => ({ ...s, bot: s.bot + 1 }));
  };
  const result = !last ? t.games.rpsPick : beats(last.me, last.bot) ? '👍' : beats(last.bot, last.me) ? '👎' : t.games.draw;
  return (
    <div className="game">
      <GameBar
        left={`${t.games.you} ${t.games.rpsRound(score.me, score.bot)} ${t.games.bot}`}
        onRestart={() => {
          setScore({ me: 0, bot: 0 });
          setLast(null);
        }}
      />
      <div className="rps-arena">
        <div>
          <span className="rps-big">{last ? RPS_ICON[last.me] : '❔'}</span>
          <small>{t.games.you}</small>
        </div>
        <b>VS</b>
        <div>
          <span className="rps-big">{last ? RPS_ICON[last.bot] : '❔'}</span>
          <small>{t.games.bot}</small>
        </div>
      </div>
      <div className="game-status">{over ? (score.me > score.bot ? t.games.youWin : t.games.youLose) : result}</div>
      <div className="rps-buttons">
        {RPS.map((r) => (
          <button key={r} disabled={over} onClick={() => pick(r)}>
            <span>{RPS_ICON[r]}</span>
            <small>{t.games.rpsNames[r]}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Угадай число ----------

export function Guess() {
  const [secret, setSecret] = useState(() => 1 + rand(100));
  const [value, setValue] = useState('');
  const [tries, setTries] = useState<{ n: number; hint: string }[]>([]);
  const [best, submit] = useBest('guess', true);
  const won = tries.some((x) => x.n === secret);
  const lost = !won && tries.length >= 7;
  const guess = () => {
    const n = Number(value);
    if (!n || n < 1 || n > 100 || won || lost) return;
    const hint = n === secret ? '✅' : n < secret ? t.games.guessMore : t.games.guessLess;
    const next = [...tries, { n, hint }];
    setTries(next);
    setValue('');
    if (n === secret) submit(next.length);
  };
  return (
    <div className="game">
      <GameBar
        left={t.games.guessLeft(7 - tries.length)}
        right={best ? `🏆 ${best}` : undefined}
        onRestart={() => {
          setSecret(1 + rand(100));
          setTries([]);
        }}
      />
      <div className="game-status">{won ? t.games.guessRight(secret, tries.length) : lost ? t.games.guessFail(secret) : t.games.guessPrompt}</div>
      <div className="guess-row">
        <input
          className="guess-input"
          inputMode="numeric"
          value={value}
          placeholder="50"
          disabled={won || lost}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 3))}
          onKeyDown={(e) => e.key === 'Enter' && guess()}
        />
        <button className="btn primary" disabled={!value || won || lost} onClick={guess}>
          {t.games.guessTry}
        </button>
      </div>
      <div className="guess-list">
        {[...tries].reverse().map((x, i) => (
          <div key={i}>
            <b>{x.n}</b> <span>{x.hint}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Реакция ----------

export function Reaction() {
  const [phase, setPhase] = useState<'idle' | 'wait' | 'go' | 'early' | 'done'>('idle');
  const [ms, setMs] = useState(0);
  const [best, submit] = useBest('reaction', true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const goAt = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const tap = () => {
    if (phase === 'wait') {
      clearTimeout(timer.current);
      setPhase('early');
      return;
    }
    if (phase === 'go') {
      const r = Math.round(performance.now() - goAt.current);
      setMs(r);
      submit(r);
      setPhase('done');
      return;
    }
    setPhase('wait');
    timer.current = setTimeout(() => {
      goAt.current = performance.now();
      setPhase('go');
    }, 1200 + rand(2800));
  };
  const text =
    phase === 'idle'
      ? t.games.tapToStart
      : phase === 'wait'
        ? t.games.reactionWait
        : phase === 'go'
          ? t.games.reactionGo
          : phase === 'early'
            ? t.games.reactionEarly
            : t.games.reactionResult(ms);
  return (
    <div className="game">
      <GameBar left={best ? `🏆 ${best} мс` : ''} />
      <button className={`reaction-pad ${phase}`} onPointerDown={tap}>
        {text}
      </button>
    </div>
  );
}
