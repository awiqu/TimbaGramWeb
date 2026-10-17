import type { DuelAction, PvpGame, PvpMatchDTO, PvpMove, RpsPick, SearchResult, UserDTO } from '@timba/shared';
import {
  C4_COLS,
  C4_ROWS,
  CASINO_MAX_BET,
  DUEL_AIM_STEP,
  DUEL_BASE_CHANCE,
  DUEL_MAX_CHANCE,
  NIM_MAX_ADD,
  NIM_TARGET,
  PVP_TURN_MS,
  RPS_PICKS,
  RPS_WINS,
  c4Result,
  pvpMyMove,
  tttResult,
} from '@timba/shared';
import { Coins, Crosshair, Flag, Search, Target, Wind, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { get, post } from '../lib/api';
import { fullName, timeLeft } from '../lib/format';
import { isOver, loadPvp, openMatch, upsertMatch, usePvp, usePvpWaiting } from '../lib/pvp';
import { loadBank, toast, toastError, ui, useIsPremium, useStore } from '../store';
import { t } from '../strings';
import { PremiumStar } from './Premium';
import { Avatar, Confirm, Spinner } from './ui';
import { UserName } from './UserName';

const CHIPS = [5, 10, 50, 100, 500];
const coins = (n: number) => (n === -1 ? '∞' : n.toLocaleString('ru-RU'));

/** A ticking clock for timers. */
function useNow(active = true) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

const meId = () => useStore.getState().me?.id ?? 0;
const peerOf = (m: PvpMatchDTO, me: number) => (m.creator.id === me ? m.opponent : m.creator);

async function act(path: string, body?: unknown) {
  try {
    const m = await post<PvpMatchDTO>(path, body);
    upsertMatch(m);
    return m;
  } catch (e) {
    toastError(e);
    // the match may have changed meanwhile (expired, the other side moved)
    void loadPvp().catch(() => {});
    return null;
  }
}

// ---------- the lobby ----------

/** Игры → Дуэль и кости: new games, invites and the history. */
export function PvpHome() {
  const premium = useIsPremium();
  const me = useStore((s) => s.me?.id ?? 0);
  const matches = usePvp((s) => s.matches);
  const loaded = usePvp((s) => s.loaded);
  useEffect(() => {
    loadPvp().catch(toastError);
    void loadBank();
  }, []);

  const list = Object.values(matches).sort((a, b) => b.updatedAt - a.updatedAt);
  const incoming = list.filter((m) => m.status === 'pending' && m.opponent.id === me);
  const outgoing = list.filter((m) => m.status === 'pending' && m.creator.id === me);
  const active = list.filter((m) => m.status === 'active');
  const done = list.filter(isOver).slice(0, 20);

  return (
    <div className="form-pad pvp">
      {incoming.length > 0 && <Section title={t.pvp.incoming} items={incoming} me={me} />}
      {active.length > 0 && <Section title={t.pvp.active} items={active} me={me} />}
      {premium ? (
        <NewGame />
      ) : (
        <button className="games-locked" onClick={() => ui.setSidebar('premium')}>
          <PremiumStar size={40} />
          <span>
            <b>{t.pvp.premiumToInvite}</b>
            <small>{t.pvp.premiumToInviteText}</small>
          </span>
          <span className="btn small prem-pay-btn">{t.premium.getPremium}</span>
        </button>
      )}
      {outgoing.length > 0 && <Section title={t.pvp.outgoing} items={outgoing} me={me} />}
      {done.length > 0 && <Section title={t.pvp.history} items={done} me={me} />}
      {!loaded && <Spinner />}
      {loaded && !list.length && <p className="muted-text pvp-empty">{premium ? t.pvp.empty : t.pvp.emptyInvited}</p>}
    </div>
  );
}

/**
 * The games screen of a player without Премиум: no list of games and no new invites, only the matches a Премиум player
 * has called them to (to answer, to go on with, to see the result): the invite is accepted and played as usual.
 */
export function PvpInvited() {
  const me = useStore((s) => s.me?.id ?? 0);
  const matches = usePvp((s) => s.matches);
  useEffect(() => {
    loadPvp().catch(() => {});
  }, []);

  const list = Object.values(matches).sort((a, b) => b.updatedAt - a.updatedAt);
  const incoming = list.filter((m) => m.status === 'pending' && m.opponent.id === me);
  const active = list.filter((m) => m.status === 'active');
  const outgoing = list.filter((m) => m.status === 'pending' && m.creator.id === me);
  const done = list.filter(isOver).slice(0, 20);

  return (
    <div className="pvp">
      <p className="muted-text pvp-invited-hint">{t.pvp.premiumToInviteText}</p>
      {incoming.length > 0 && <Section title={t.pvp.incoming} items={incoming} me={me} />}
      {active.length > 0 && <Section title={t.pvp.active} items={active} me={me} />}
      {outgoing.length > 0 && <Section title={t.pvp.outgoing} items={outgoing} me={me} />}
      {done.length > 0 && <Section title={t.pvp.history} items={done} me={me} />}
    </div>
  );
}

function Section({ title, items, me }: { title: string; items: PvpMatchDTO[]; me: number }) {
  return (
    <>
      <div className="settings-caption">{title}</div>
      <div className="pvp-list">
        {items.map((m) => (
          <MatchRow key={m.id} m={m} me={me} />
        ))}
      </div>
    </>
  );
}

function MatchRow({ m, me }: { m: PvpMatchDTO; me: number }) {
  const peer = peerOf(m, me);
  const [name] = t.pvp.games[m.game]!;
  let side: React.ReactNode = null;
  if (m.status === 'pending' && m.opponent.id === me) {
    side = (
      <span className="pvp-row-actions">
        <button className="btn small" onClick={(e) => (e.stopPropagation(), void act(`/api/pvp/${m.id}/accept`).then((r) => r && openMatch(r.id)))}>
          {t.pvp.accept(m.stake)}
        </button>
        <button className="icon-btn" aria-label={t.pvp.decline} onClick={(e) => (e.stopPropagation(), void act(`/api/pvp/${m.id}/decline`))}>
          <X size={18} />
        </button>
      </span>
    );
  } else if (m.status === 'pending') {
    side = (
      <button className="btn small text" onClick={(e) => (e.stopPropagation(), void act(`/api/pvp/${m.id}/decline`))}>
        {t.pvp.cancel}
      </button>
    );
  } else if (m.status === 'active') {
    const myMove = pvpMyMove(m, me);
    side = <span className={`pvp-badge${myMove ? ' on' : ''}`}>{myMove ? t.pvp.yourTurn : '…'}</span>;
  } else if (m.status === 'finished') {
    const won = m.winnerId === me;
    side =
      m.winnerId === null ? (
        <span className="pvp-result">{t.pvp.draw}</span>
      ) : (
        <span className={`pvp-result ${won ? 'win' : 'lose'}`}>{won ? t.pvp.won(m.stake) : t.pvp.lost(m.stake)}</span>
      );
  } else {
    side = <span className="muted-text">{t.pvp.status[m.status]}</span>;
  }
  return (
    <div className="pvp-row" role="button" tabIndex={0} onClick={() => openMatch(m.id)}>
      <span className="pvp-row-icon">{t.pvp.icons[m.game]}</span>
      <Avatar id={peer.id} name={fullName(peer)} fileId={peer.avatarFileId} size={36} />
      <span className="pvp-row-body">
        <b>
          {name} {t.pvp.vs(fullName(peer))}
        </b>
        <small>{m.stake} ТК</small>
      </span>
      {side}
    </div>
  );
}

function NewGame({ preset }: { preset?: { game: PvpGame; to: UserDTO; stake: number } }) {
  const bank = useStore((s) => s.bank);
  const me = useStore((s) => s.me?.id);
  const [game, setGame] = useState<PvpGame>(preset?.game ?? 'duel');
  const [to, setTo] = useState<UserDTO | null>(preset?.to ?? null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<UserDTO[] | null>(null);
  const [stake, setStake] = useState(preset?.stake ?? 10);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (to) return;
    const query = q.trim();
    if (!query) return setFound(null);
    const timer = setTimeout(() => {
      get<SearchResult>(`/api/search?q=${encodeURIComponent(query)}`)
        .then((r) => setFound(r.users.filter((u) => u.id !== me)))
        .catch(toastError);
    }, 250);
    return () => clearTimeout(timer);
  }, [q, to, me]);

  async function invite() {
    if (!to) return;
    setBusy(true);
    try {
      const m = await post<PvpMatchDTO>('/api/pvp', { game, userId: to.id, stake });
      upsertMatch(m);
      toast(t.pvp.inviteSent);
      openMatch(m.id);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pvp-new">
      <div className="settings-caption">{t.pvp.newGame}</div>
      <div className="pvp-games">
        {(Object.keys(t.pvp.games) as PvpGame[]).map((g) => (
          <button key={g} className={`pvp-game${game === g ? ' on' : ''}`} onClick={() => setGame(g)}>
            <span>{t.pvp.icons[g]}</span>
            <b>{t.pvp.games[g]![0]}</b>
            <small>{t.pvp.games[g]![1]}</small>
          </button>
        ))}
      </div>
      <div className="settings-caption">{t.pvp.opponent}</div>
      {to ? (
        <div className="bank-recipient">
          <Avatar id={to.id} name={fullName(to)} fileId={to.avatarFileId} size={42} />
          <div className="admin-row-body">
            <b><UserName user={to} /></b>
            <small>@{to.username}</small>
          </div>
          <button className="icon-btn" onClick={() => setTo(null)} aria-label={t.pvp.change}>
            <X size={18} />
          </button>
        </div>
      ) : (
        <>
          <div className="search-box inline">
            <Search size={18} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.pvp.search} />
          </div>
          {!!found?.length && (
            <div className="admin-list pvp-found">
              {found.slice(0, 6).map((u) => (
                <button key={u.id} className="admin-row clickable" onClick={() => setTo(u)}>
                  <Avatar id={u.id} name={fullName(u)} fileId={u.avatarFileId} size={38} />
                  <div className="admin-row-body">
                    <b><UserName user={u} /></b>
                    <small>@{u.username}</small>
                  </div>
                </button>
              ))}
            </div>
          )}
        </>
      )}
      <div className="casino-bet">
        <div className="casino-bet-head">
          <span>{t.pvp.stake}</span>
          <input
            inputMode="numeric"
            value={stake || ''}
            onChange={(e) => setStake(Math.min(CASINO_MAX_BET, Number(e.target.value.replace(/\D/g, '').slice(0, 5)) || 0))}
          />
          <span className="muted-text">ТК</span>
        </div>
        <div className="casino-chips">
          {CHIPS.map((c) => (
            <button key={c} className={`casino-chip${stake === c ? ' on' : ''}`} onClick={() => setStake(c)}>
              {c}
            </button>
          ))}
        </div>
        {bank && <small className="muted-text">{t.pvp.balance(coins(bank.balance))}</small>}
      </div>
      <button className="btn block pvp-invite" disabled={!to || stake < 1 || busy} onClick={() => void invite()}>
        {t.pvp.icons[game]} {t.pvp.invite(stake)}
      </button>
    </div>
  );
}

// ---------- a match ----------

/** The game screen of one match: the invite, the duel or the dice, and the result. */
export function PvpMatch() {
  const id = usePvp((s) => s.openId);
  const m = usePvp((s) => (id ? s.matches[id] : undefined));
  const me = useStore((s) => s.me?.id ?? 0);
  const premium = useIsPremium();
  const [surrender, setSurrender] = useState(false);
  const [rematch, setRematch] = useState(false);
  const now = useNow(!!m && !isOver(m));

  useEffect(() => {
    if (!id) return;
    get<PvpMatchDTO>(`/api/pvp/${id}`)
      .then(upsertMatch)
      .catch((e) => {
        toastError(e);
        ui.setSidebar('pvp');
      });
  }, [id]);

  if (!m) return <Spinner />;
  const peer = peerOf(m, me);
  const left = m.deadline ? Math.max(0, Math.ceil((m.deadline - now) / 1000)) : 0;

  if (rematch) return <NewGame preset={{ game: m.game, to: peer, stake: m.stake }} />;

  return (
    <div className="form-pad pvp-match">
      <div className="pvp-head">
        <span className="pvp-head-icon">{t.pvp.icons[m.game]}</span>
        <div>
          <b>
            {t.pvp.games[m.game]![0]} {t.pvp.vs(fullName(peer))}
          </b>
          <small className="muted-text">
            <Coins size={13} /> {t.pvp.stakeLine(m.stake)}
          </small>
        </div>
      </div>

      {m.status === 'pending' && <Pending m={m} me={me} left={m.deadline ? m.deadline - now : 0} />}
      {m.status !== 'pending' && m.game === 'duel' && <Duel m={m} me={me} left={left} />}
      {m.status !== 'pending' && m.game === 'dice' && <Dice m={m} me={me} left={left} />}
      {m.status !== 'pending' && m.game === 'tictactoe' && <TicTacToe m={m} me={me} left={left} />}
      {m.status !== 'pending' && m.game === 'connect4' && <Connect4 m={m} me={me} left={left} />}
      {m.status !== 'pending' && m.game === 'nim' && <Nim m={m} me={me} left={left} />}
      {m.status !== 'pending' && m.game === 'rps' && <Rps m={m} me={me} left={left} />}

      {m.status === 'finished' && (
        <div className={`pvp-final${m.winnerId === null ? '' : m.winnerId === me ? ' win' : ' lose'}`}>
          <b>{m.winnerId === null ? t.pvp.drawText(m.stake) : m.winnerId === me ? t.pvp.youWon(m.stake * 2) : t.pvp.youLost(m.stake)}</b>
          {m.forfeit && <small>{m.winnerId === me ? t.pvp.forfeitWin : t.pvp.forfeitLose}</small>}
        </div>
      )}
      {m.status !== 'pending' && m.status !== 'active' && m.status !== 'finished' && (
        <div className="pvp-final">
          <b>{t.pvp.status[m.status]}</b>
        </div>
      )}
      {isOver(m) &&
        (premium ? (
          <button className="btn block" onClick={() => setRematch(true)}>
            {t.pvp.rematch}
          </button>
        ) : null)}
      {m.status === 'active' && (
        <button className="btn text danger pvp-surrender" onClick={() => setSurrender(true)}>
          <Flag size={16} /> {t.pvp.surrender}
        </button>
      )}
      <p className="muted-text casino-note">{rulesOf(m.game)}</p>
      {m.moves.length > 0 && <MoveLog m={m} me={me} />}
      {surrender && (
        <Confirm
          title={t.pvp.surrenderTitle}
          text={t.pvp.surrenderText(m.stake)}
          confirmLabel={t.pvp.surrender}
          danger
          onConfirm={() => void act(`/api/pvp/${m.id}/surrender`)}
          onClose={() => setSurrender(false)}
        />
      )}
    </div>
  );
}

const rulesOf = (game: PvpGame) => {
  const min = PVP_TURN_MS / 60_000;
  switch (game) {
    case 'duel':
      return t.pvp.duelRules(DUEL_BASE_CHANCE, DUEL_AIM_STEP, DUEL_MAX_CHANCE, min);
    case 'dice':
      return t.pvp.diceRules(min);
    case 'tictactoe':
      return t.pvp.tictactoeRules(min);
    case 'connect4':
      return t.pvp.connect4Rules(min);
    case 'rps':
      return t.pvp.rpsRules(RPS_WINS, min);
    case 'nim':
      return t.pvp.nimRules(NIM_TARGET, NIM_MAX_ADD, min);
  }
};

function Pending({ m, me, left }: { m: PvpMatchDTO; me: number; left: number }) {
  const peer = peerOf(m, me);
  const mine = m.creator.id === me;
  return (
    <div className="pvp-pending">
      <Avatar id={peer.id} name={fullName(peer)} fileId={peer.avatarFileId} size={72} />
      <b>{mine ? t.pvp.waitingAnswer(fullName(peer)) : t.pvp.inviteFrom(fullName(peer), m.game)}</b>
      <small className="muted-text">{t.pvp.expiresIn(timeLeft(left))}</small>
      {mine ? (
        <button className="btn text" onClick={() => void act(`/api/pvp/${m.id}/decline`)}>
          {t.pvp.cancel}
        </button>
      ) : (
        <div className="pvp-pending-actions">
          <button className="btn" onClick={() => void act(`/api/pvp/${m.id}/accept`)}>
            {t.pvp.accept(m.stake)}
          </button>
          <button className="btn text" onClick={() => void act(`/api/pvp/${m.id}/decline`)}>
            {t.pvp.decline}
          </button>
        </div>
      )}
    </div>
  );
}

function TurnLine({ mine, peer, left, active }: { mine: boolean; peer: UserDTO; left: number; active: boolean }) {
  if (!active) return null;
  return (
    <div className={`pvp-turn${mine ? ' mine' : ''}${left <= 30 ? ' hurry' : ''}`}>
      <span>{mine ? t.pvp.yourTurn : t.pvp.theirTurn(fullName(peer))}</span>
      <span className="pvp-timer">{t.pvp.timer(left)}</span>
    </div>
  );
}

// ---------- the duel ----------

function Duel({ m, me, left }: { m: PvpMatchDTO; me: number; left: number }) {
  const peer = peerOf(m, me);
  const [busy, setBusy] = useState(false);
  const active = m.status === 'active';
  const mine = active && m.turn === me;
  const myAim = m.aim[me] ?? DUEL_BASE_CHANCE;
  const peerAim = m.aim[peer.id] ?? DUEL_BASE_CHANCE;
  // the newest shot flashes on the shooter's side
  const last = m.moves[m.moves.length - 1];
  const shot = last?.action === 'shoot' ? last : null;
  const dead = m.status === 'finished' && !m.forfeit ? (m.winnerId === me ? peer.id : me) : null;

  async function move(action: DuelAction) {
    setBusy(true);
    await act(`/api/pvp/${m.id}/move`, { action });
    setBusy(false);
  }

  return (
    <div className="duel">
      <TurnLine mine={mine} peer={peer} left={left} active={active} />
      <div className="duel-field">
        <Gunslinger user={peer} aim={peerAim} flip turn={active && m.turn === peer.id} dead={dead === peer.id} shot={shot?.by === peer.id ? shot : null} />
        <div className="duel-sand" />
        <Gunslinger user={null} aim={myAim} turn={mine} dead={dead === me} shot={shot?.by === me ? shot : null} />
      </div>
      {active && (
        <div className="duel-actions">
          <button className="duel-btn shoot" disabled={!mine || busy} onClick={() => void move('shoot')}>
            <Crosshair size={22} />
            <b>{t.pvp.shoot}</b>
            <small>{t.pvp.shootHint(myAim)}</small>
          </button>
          <button className="duel-btn aim" disabled={!mine || busy || myAim >= DUEL_MAX_CHANCE} onClick={() => void move('aim')}>
            <Target size={22} />
            <b>{t.pvp.aim}</b>
            <small>{t.pvp.aimHint(Math.min(DUEL_AIM_STEP, DUEL_MAX_CHANCE - myAim))}</small>
          </button>
          <button className="duel-btn knock" disabled={!mine || busy || peerAim <= DUEL_BASE_CHANCE} onClick={() => void move('knock')}>
            <Wind size={22} />
            <b>{t.pvp.knock}</b>
            <small>{t.pvp.knockHint}</small>
          </button>
        </div>
      )}
    </div>
  );
}

function Gunslinger({
  user,
  aim,
  flip,
  turn,
  dead,
  shot,
}: {
  user: UserDTO | null;
  aim: number;
  flip?: boolean;
  turn: boolean;
  dead: boolean;
  shot: PvpMove | null;
}) {
  const me = useStore((s) => s.me);
  const who = user ?? me;
  return (
    <div className={`duel-side${flip ? ' top' : ''}${turn ? ' turn' : ''}${dead ? ' dead' : ''}`}>
      <div className="duel-who">
        {who && <Avatar id={who.id} name={fullName(who)} fileId={who.avatarFileId} size={28} />}
        <b>{user ? <UserName user={user} /> : t.pvp.you}</b>
      </div>
      <div className="duel-man">
        <span className="duel-emoji">{dead ? '😵' : '🤠'}</span>
        {shot && (
          <span key={shot.at} className={`duel-shot ${shot.hit ? 'hit' : 'miss'}`}>
            💥 {shot.hit ? t.pvp.hit : t.pvp.miss}
          </span>
        )}
      </div>
      <div className="duel-aim" title={t.pvp.chance(aim)}>
        <i style={{ width: `${aim}%` }} />
        <span>{t.pvp.chance(aim)}</span>
      </div>
    </div>
  );
}

// ---------- the dice ----------

const PIPS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

/** A die: rolls for a moment whenever a new value comes, then shows it. */
function Die({ value, label, waiting }: { value: number | undefined; label: string; waiting: boolean }) {
  const [shown, setShown] = useState<number | undefined>(value);
  const [rolling, setRolling] = useState(false);
  const prev = useRef(value);
  useEffect(() => {
    if (value === prev.current) return;
    prev.current = value;
    if (value === undefined) return setShown(undefined);
    setRolling(true);
    let n = 0;
    const timer = setInterval(() => {
      n += 1;
      setShown(1 + Math.floor(Math.random() * 6));
      if (n >= 8) {
        clearInterval(timer);
        setShown(value);
        setRolling(false);
      }
    }, 90);
    return () => clearInterval(timer);
  }, [value]);
  const pips = shown ? PIPS[shown]! : [];
  return (
    <div className="dice-slot">
      <div className={`die${rolling ? ' rolling' : ''}${shown === undefined ? ' empty' : ''}${waiting ? ' waiting' : ''}`}>
        {shown === undefined ? '?' : Array.from({ length: 9 }, (_, i) => <i key={i} className={pips.includes(i) ? 'pip' : ''} />)}
      </div>
      <b>{label}</b>
    </div>
  );
}

function Dice({ m, me, left }: { m: PvpMatchDTO; me: number; left: number }) {
  const peer = peerOf(m, me);
  const [busy, setBusy] = useState(false);
  const active = m.status === 'active';
  // after the game (or a tie) show the last rolls of the round that decided it
  const shown = useMemo(() => {
    if (active && Object.keys(m.rolls).length) return m.rolls;
    // a finished game or a tie: the rolls of the last round stay on the table
    const lastRound = m.moves.filter((x) => x.action === 'roll').at(-1)?.round;
    if (lastRound) {
      const r: Record<number, number> = {};
      for (const x of m.moves) if (x.action === 'roll' && x.round === lastRound) r[x.by] = x.roll!;
      return r;
    }
    return m.rolls;
  }, [m, active]);
  const tie = active && m.round > 1 && !Object.keys(m.rolls).length;
  const rolled = m.rolls[me] !== undefined;

  async function roll() {
    setBusy(true);
    await act(`/api/pvp/${m.id}/move`, { action: 'roll' });
    setBusy(false);
  }

  return (
    <div className="dice">
      {active && (
        <div className={`pvp-turn${!rolled ? ' mine' : ''}${left <= 30 ? ' hurry' : ''}`}>
          <span>{t.pvp.round(m.round)}</span>
          <span className="pvp-timer">{t.pvp.timer(left)}</span>
        </div>
      )}
      <div className="dice-table">
        <Die value={shown[peer.id]} label={fullName(peer)} waiting={active && m.rolls[peer.id] === undefined} />
        <span className="dice-vs">VS</span>
        <Die value={shown[me]} label={t.pvp.you} waiting={active && !rolled} />
      </div>
      {tie && <div className="casino-result">{t.pvp.tie}</div>}
      {active &&
        (rolled ? (
          <div className="casino-result">{t.pvp.rolled}</div>
        ) : (
          <button className="btn block casino-spin" disabled={busy} onClick={() => void roll()}>
            🎲 {t.pvp.roll}
          </button>
        ))}
    </div>
  );
}

// ---------- boards, the counter, rock-paper-scissors ----------

/** Sends a move; `busy` blocks a second tap until the answer comes. */
function useMove(m: PvpMatchDTO) {
  const [busy, setBusy] = useState(false);
  const send = async (action: string, value?: number | string) => {
    setBusy(true);
    await act(`/api/pvp/${m.id}/move`, { action, value });
    setBusy(false);
  };
  return [busy, send] as const;
}

const lastMove = (m: PvpMatchDTO) => m.moves[m.moves.length - 1];

function TicTacToe({ m, me, left }: { m: PvpMatchDTO; me: number; left: number }) {
  const peer = peerOf(m, me);
  const [busy, send] = useMove(m);
  const active = m.status === 'active';
  const mine = active && m.turn === me;
  const side = m.creator.id === me ? 1 : 2;
  const res = tttResult(m.board);
  const line = res && 'line' in res ? res.line : [];
  const last = lastMove(m)?.cell;
  const board = m.board.length ? m.board : Array<number>(9).fill(0);
  return (
    <div className="ttt-wrap">
      <TurnLine mine={mine} peer={peer} left={left} active={active} />
      <small className="muted-text pvp-center">{t.pvp.youAre(side === 1)}</small>
      <div className="ttt">
        {board.map((v, i) => (
          <button
            key={i}
            className={`ttt-cell${v ? ` v${v}` : ''}${line.includes(i) ? ' win' : ''}${last === i ? ' last' : ''}`}
            disabled={!mine || !!v || busy}
            onClick={() => void send('mark', i)}
          >
            {v ? t.pvp.mark(v === 1) : ''}
          </button>
        ))}
      </div>
    </div>
  );
}

function Connect4({ m, me, left }: { m: PvpMatchDTO; me: number; left: number }) {
  const peer = peerOf(m, me);
  const [busy, send] = useMove(m);
  const active = m.status === 'active';
  const mine = active && m.turn === me;
  const side = m.creator.id === me ? 1 : 2;
  const res = c4Result(m.board);
  const line = res && 'line' in res ? res.line : [];
  const board = m.board.length ? m.board : Array<number>(C4_COLS * C4_ROWS).fill(0);
  const last = lastMove(m);
  // the disc that fell last: the top disc of its column
  const lastAt = last?.action === 'drop' && last.cell !== undefined ? board.findIndex((_, i) => i % C4_COLS === last.cell && board[i]) : -1;
  return (
    <div className="c4-wrap">
      <TurnLine mine={mine} peer={peer} left={left} active={active} />
      <small className="muted-text pvp-center">{t.pvp.youAreDisc(side === 1)}</small>
      <div className="c4">
        {Array.from({ length: C4_COLS }, (_, col) => (
          <button key={col} className="c4-col" aria-label={t.pvp.column(col + 1)} disabled={!mine || busy || !!board[col]} onClick={() => void send('drop', col)}>
            {Array.from({ length: C4_ROWS }, (_, row) => {
              const i = row * C4_COLS + col;
              return <i key={row} className={`c4-disc${board[i] ? ` v${board[i]}` : ''}${line.includes(i) ? ' win' : ''}${lastAt === i ? ' last' : ''}`} />;
            })}
          </button>
        ))}
      </div>
    </div>
  );
}

function Nim({ m, me, left }: { m: PvpMatchDTO; me: number; left: number }) {
  const peer = peerOf(m, me);
  const [busy, send] = useMove(m);
  const active = m.status === 'active';
  const mine = active && m.turn === me;
  return (
    <div className="nim">
      <TurnLine mine={mine} peer={peer} left={left} active={active} />
      <div className="nim-total">
        <b>{m.total}</b>
        <small>{t.pvp.counter(m.total, NIM_TARGET)}</small>
      </div>
      <div className="nim-bar">
        <i style={{ width: `${Math.min(100, (m.total / NIM_TARGET) * 100)}%` }} />
      </div>
      {active && (
        <div className="nim-actions">
          {Array.from({ length: NIM_MAX_ADD }, (_, k) => k + 1).map((n) => (
            <button key={n} className="duel-btn" disabled={!mine || busy || m.total + n > NIM_TARGET} onClick={() => void send('add', n)}>
              <b>{t.pvp.add(n)}</b>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Rps({ m, me, left }: { m: PvpMatchDTO; me: number; left: number }) {
  const peer = peerOf(m, me);
  const [busy, send] = useMove(m);
  const active = m.status === 'active';
  const chosen = m.picked.includes(me);
  // the picks of the round that was decided last
  const lastRound = m.moves.filter((x) => x.action === 'pick').at(-1)?.round;
  const shown = m.moves.filter((x) => x.action === 'pick' && x.round === lastRound);
  const pickOf = (id: number): RpsPick | undefined => shown.find((x) => x.by === id)?.pick;
  return (
    <div className="rps">
      {active && (
        <div className={`pvp-turn${!chosen ? ' mine' : ''}${left <= 30 ? ' hurry' : ''}`}>
          <span>{t.pvp.round(m.round)}</span>
          <span className="pvp-timer">{t.pvp.timer(left)}</span>
        </div>
      )}
      <div className="rps-score">
        <span>{fullName(peer)}</span>
        <b>{t.pvp.rpsScore(m.wins[peer.id] ?? 0, m.wins[me] ?? 0)}</b>
        <span>{t.pvp.you}</span>
      </div>
      {shown.length === 2 && (
        <div className="rps-last">
          <small className="muted-text">{t.pvp.rpsLast}</small>
          <div className="rps-hands">
            <span>{t.pvp.rpsIcons[pickOf(peer.id) ?? 'rock']}</span>
            <span className="dice-vs">VS</span>
            <span>{t.pvp.rpsIcons[pickOf(me) ?? 'rock']}</span>
          </div>
        </div>
      )}
      {active &&
        (chosen ? (
          <div className="casino-result">{t.pvp.rpsChosen}</div>
        ) : (
          <>
            {m.picked.includes(peer.id) && <div className="casino-result">{t.pvp.rpsPeerChosen(fullName(peer))}</div>}
            <div className="rps-actions">
              {RPS_PICKS.map((p) => (
                <button key={p} className="duel-btn" disabled={busy} onClick={() => void send('pick', p)}>
                  <span className="rps-icon">{t.pvp.rpsIcons[p]}</span>
                  <b>{t.pvp.rpsNames[p]}</b>
                </button>
              ))}
            </div>
          </>
        ))}
    </div>
  );
}

function MoveLog({ m, me }: { m: PvpMatchDTO; me: number }) {
  const name = (id: number) => (id === me ? t.pvp.you : fullName(peerOf(m, me)));
  const line = (x: PvpMove) => {
    const who = name(x.by);
    const text =
      x.action === 'shoot'
        ? t.pvp.moveShoot(who, x.chance ?? 0, !!x.hit)
        : x.action === 'aim'
          ? t.pvp.moveAim(who)
          : x.action === 'knock'
            ? t.pvp.moveKnock(who)
            : x.action === 'mark'
              ? t.pvp.moveMark(who, x.cell ?? 0)
              : x.action === 'drop'
                ? t.pvp.moveDrop(who, x.cell ?? 0)
                : x.action === 'add'
                  ? t.pvp.moveAdd(who, x.n ?? 0)
                  : x.action === 'pick'
                    ? t.pvp.movePick(who, x.pick ?? 'rock')
                    : t.pvp.moveRoll(who, x.roll ?? 0);
    return x.auto ? text + t.pvp.auto : text;
  };
  return (
    <>
      <div className="settings-caption">{t.pvp.log}</div>
      <ol className="pvp-log">
        {[...m.moves].reverse().map((x, i) => (
          <li key={`${x.at}-${i}`} className={x.by === me ? 'mine' : ''}>
            {(x.action === 'roll' || x.action === 'pick') && <span className="pvp-log-round">{t.pvp.round(x.round ?? 1)}</span>}
            {line(x)}
          </li>
        ))}
      </ol>
    </>
  );
}

// ---------- the invite over the app ----------

/** An invite that came while the app is open: accept it right here or open the game. */
export function PvpInvitePopup() {
  const invite = usePvp((s) => s.invite);
  if (!invite) return null;
  const from = invite.creator;
  const close = () => usePvp.setState({ invite: null });
  return (
    <div className="pvp-popup" role="dialog">
      <span className="pvp-popup-icon">{t.pvp.icons[invite.game]}</span>
      <Avatar id={from.id} name={fullName(from)} fileId={from.avatarFileId} size={40} />
      <div className="pvp-popup-body">
        <b>{t.pvp.inviteFrom(fullName(from), invite.game)}</b>
        <small>{t.pvp.stakeLine(invite.stake)}</small>
        <div className="pvp-popup-actions">
          <button
            className="btn small"
            onClick={() => {
              close();
              void act(`/api/pvp/${invite.id}/accept`).then((r) => r && openMatch(r.id));
            }}
          >
            {t.pvp.accept(invite.stake)}
          </button>
          <button className="btn small text" onClick={() => openMatch(invite.id)}>
            {t.pvp.popupOpen}
          </button>
          <button
            className="btn small text danger"
            onClick={() => {
              close();
              void act(`/api/pvp/${invite.id}/decline`);
            }}
          >
            {t.pvp.decline}
          </button>
        </div>
      </div>
      <button className="icon-btn" onClick={close} aria-label={t.common.close}>
        <X size={18} />
      </button>
    </div>
  );
}

/** The entry on the games screen. */
export function PvpBanner() {
  const waiting = usePvpWaiting();
  return (
    <button className="pvp-banner" onClick={() => ui.setSidebar('pvp')}>
      <span className="pvp-banner-icons">🤠🎲</span>
      <span>
        <b>{t.pvp.banner}</b>
        <small>{t.pvp.bannerText}</small>
      </span>
      {waiting > 0 && <span className="pvp-count">{waiting}</span>}
    </button>
  );
}
