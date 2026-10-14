import type { LeaderboardDTO } from '@timba/shared';
import { LEADERBOARD_SIZE, ratingPeriodLabel, scoreGame } from '@timba/shared';
import { useEffect, useState } from 'react';
import { get } from '../../lib/api';
import { fullName, plural } from '../../lib/format';
import { toastError, useStore } from '../../store';
import { t } from '../../strings';
import { Avatar, Modal, Spinner } from '../ui';
import { UserName } from '../UserName';

export interface RatedGame {
  id: string;
  icon: string;
  color: string;
}

const MEDALS = ['🥇', '🥈', '🥉'];

/** «1 200», «Ур. 7», «42 с»: a result in the words of its game */
export function formatScore(game: string, n: number): string {
  const g = scoreGame(game);
  const u = t.games.rating.units;
  switch (g?.unit) {
    case 'level':
      return u.level(n);
    case 'seconds':
      return u.seconds(n);
    case 'moves':
      return u.moves(n);
    case 'tries':
      return u.tries(n);
    case 'ms':
      return u.ms(n);
    case 'percent':
      return u.percent(n);
    case 'rebirths':
      return u.rebirths(n);
    default:
      return n.toLocaleString('ru-RU');
  }
}

function timeLeft(ms: number): string {
  const r = t.games.rating;
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const days = Math.floor(minutes / 1440);
  if (days >= 1) return `${days} ${plural(days, ...r.days)}`;
  const hours = Math.floor(minutes / 60);
  if (hours >= 1) return `${hours} ${plural(hours, ...r.hours)}`;
  return `${minutes} ${plural(minutes, ...r.minutes)}`;
}

/** The yellow trophy of the games menu: the top 5 of the month for every game that has a result. */
export function Leaderboard({ games, onClose }: { games: RatedGame[]; onClose: () => void }) {
  const meId = useStore((s) => s.me?.id ?? 0);
  const [game, setGame] = useState(games[0]!.id);
  const [data, setData] = useState<LeaderboardDTO | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    get<LeaderboardDTO>(`/api/games/${game}/leaderboard`)
      .then((d) => live && setData(d))
      .catch((e) => {
        toastError(e);
        if (live) setData({ game, period: '', endsAt: 0, entries: [], me: null, previous: null });
      });
    return () => {
      live = false;
    };
  }, [game]);

  const month = data?.period ? t.games.rating.months[Number(data.period.slice(5)) - 1]!.toLowerCase() : '';
  return (
    <Modal title={`🏆 ${t.games.rating.title}`} onClose={onClose} className="game-modal rating-modal">
      <div className="rating-games">
        {games.map((g) => (
          <button key={g.id} className={`rating-game${g.id === game ? ' on' : ''}`} onClick={() => setGame(g.id)}>
            <span className="rating-game-icon" style={{ background: g.color }}>
              {g.icon}
            </span>
            {t.games.list[g.id]![0]}
          </button>
        ))}
      </div>
      {!data ? (
        <Spinner />
      ) : (
        <div className="rating-body">
          {data.period && <p className="rating-about">{t.games.rating.about(month)}</p>}
          {data.entries.length === 0 && data.period ? (
            <div className="rating-empty">{t.games.rating.empty}</div>
          ) : (
            <ol className="rating-list">
              {data.entries.slice(0, LEADERBOARD_SIZE).map((e) => (
                <li key={e.user.id} className={`rating-row place-${e.rank}${e.user.id === meId ? ' me' : ''}`}>
                  <span className="rating-rank">{MEDALS[e.rank - 1] ?? e.rank}</span>
                  <Avatar id={e.user.id} name={fullName(e.user)} fileId={e.user.avatarFileId} size={36} />
                  <span className="rating-name">
                    <UserName user={e.user} />
                  </span>
                  <b className="rating-score">{formatScore(game, e.score)}</b>
                </li>
              ))}
            </ol>
          )}
          {data.period && (
            <div className="rating-me">{data.me ? t.games.rating.myPlace(data.me.rank, formatScore(game, data.me.score)) : t.games.rating.noPlace}</div>
          )}
          {data.previous && (
            <div className="rating-prev">
              🏅 {t.games.rating.previous(ratingPeriodLabel(data.previous.period))}: <UserName user={data.previous.user} />
            </div>
          )}
          {data.endsAt > 0 && <div className="rating-reset">{t.games.rating.resetIn(timeLeft(data.endsAt - Date.now()))}</div>}
        </div>
      )}
    </Modal>
  );
}
