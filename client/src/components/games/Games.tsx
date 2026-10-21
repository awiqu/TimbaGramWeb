import { scoreGame } from '@timba/shared';
import { type ComponentType, Suspense, lazy, useEffect, useState } from 'react';
import { ui, useIsPremium } from '../../store';
import { t } from '../../strings';
import { PremiumStar } from '../Premium';
import { PvpBanner, PvpInvited } from '../Pvp';
import { Modal, Spinner } from '../ui';
import { Flappy, Game2048, Snake } from './Arcade';
import { Connect4, Fifteen, Memory, Minesweeper, TicTacToe } from './Board';
import { Guess, Hangman, Reaction, Rps } from './Casual';
import { Clicker } from './Clicker';
import { Battleship, Breakout, Stack, Sudoku } from './Extra';
import { syncGames } from './common';
import { Leaderboard } from './Leaderboard';
import { GAME_META, type GameId } from './meta';
import { Tetris } from './Tetris';

// three.js is big: the 3D games load it only when opened
const HelixJump = lazy(() => import('./Helix'));
const PaperIo = lazy(() => import('./Paper'));
const SubwaySurf = lazy(() => import('./Subway'));

const COMPONENTS: Record<GameId, ComponentType> = {
  subway: SubwaySurf,
  helix: HelixJump,
  tetris: Tetris,
  paper: PaperIo,
  tictactoe: TicTacToe,
  hangman: Hangman,
  clicker: Clicker,
  connect4: Connect4,
  flappy: Flappy,
  snake: Snake,
  g2048: Game2048,
  minesweeper: Minesweeper,
  memory: Memory,
  rps: Rps,
  fifteen: Fifteen,
  guess: Guess,
  reaction: Reaction,
  breakout: Breakout,
  sudoku: Sudoku,
  battleship: Battleship,
  stack: Stack,
};

const GAMES: { id: GameId; icon: string; color: string; C: ComponentType }[] = GAME_META.map((g) => ({ ...g, C: COMPONENTS[g.id] }));

const RATED = GAMES.filter((g) => scoreGame(g.id));

/** Profile → Игры: the list of mini-games; they are part of TimbaGram Premium. */
export function GamesHome() {
  const premium = useIsPremium();
  const [open, setOpen] = useState<string | null>(null);
  const [rating, setRating] = useState(false);
  // a game reads its progress when it opens: first bring this device and the server together
  const [synced, setSynced] = useState(false);
  useEffect(() => {
    void syncGames().finally(() => setSynced(true));
  }, []);
  const game = GAMES.find((g) => g.id === open);
  // without Премиум the list of games is not shown at all: only the way to get it, and the multiplayer games a
  // Премиум player has invited this one to (they can be played without it)
  if (!premium) {
    return (
      <div className="form-pad games-home">
        <button className="games-locked" onClick={() => ui.setSidebar('premium')}>
          <PremiumStar size={40} />
          <span>
            <b>{t.premium.locked}</b>
            <small>{t.premium.lockedText}</small>
          </span>
          <span className="btn small prem-pay-btn">{t.premium.getPremium}</span>
        </button>
        <PvpInvited />
      </div>
    );
  }
  return (
    <div className="form-pad games-home">
      <button className="games-rating-btn" onClick={() => setRating(true)}>
        <span>🏆</span>
        {t.games.rating.button}
      </button>
      <PvpBanner />
      <div className="games-grid">
        {GAMES.map((g) => {
          const [name, desc] = t.games.list[g.id]!;
          return (
            <button key={g.id} className="game-tile" onClick={() => setOpen(g.id)}>
              <span className="game-tile-icon" style={{ background: g.color }}>
                {g.icon}
              </span>
              <b>{name}</b>
              <small>{desc}</small>
            </button>
          );
        })}
      </div>
      {rating && <Leaderboard games={RATED} onClose={() => setRating(false)} />}
      {game && synced && (
        <Modal title={t.games.list[game.id]![0]} onClose={() => setOpen(null)} className="game-modal">
          <Suspense fallback={<Spinner />}>
            <game.C />
          </Suspense>
        </Modal>
      )}
    </div>
  );
}
