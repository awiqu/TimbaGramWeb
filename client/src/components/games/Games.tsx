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
import { Tetris } from './Tetris';

// three.js is big: the 3D games load it only when opened
const HelixJump = lazy(() => import('./Helix'));
const PaperIo = lazy(() => import('./Paper'));
const SubwaySurf = lazy(() => import('./Subway'));

const GAMES: { id: string; icon: string; color: string; C: ComponentType }[] = [
  { id: 'subway', icon: '🚇', color: '#ff9500', C: SubwaySurf },
  { id: 'helix', icon: '🌀', color: '#ff5f9e', C: HelixJump },
  { id: 'tetris', icon: '🧱', color: '#3478f6', C: Tetris },
  { id: 'paper', icon: '🟦', color: '#00c7be', C: PaperIo },
  { id: 'tictactoe', icon: '❌', color: '#5b8def', C: TicTacToe },
  { id: 'hangman', icon: '🔤', color: '#8e6cf1', C: Hangman },
  { id: 'clicker', icon: '⭐', color: '#f5a524', C: Clicker },
  { id: 'connect4', icon: '🔴', color: '#ef5a5a', C: Connect4 },
  { id: 'flappy', icon: '🐦', color: '#34b3e4', C: Flappy },
  { id: 'snake', icon: '🐍', color: '#3dbb62', C: Snake },
  { id: 'g2048', icon: '🔢', color: '#e8a33d', C: Game2048 },
  { id: 'minesweeper', icon: '💣', color: '#6b7a8f', C: Minesweeper },
  { id: 'memory', icon: '🧠', color: '#e056a0', C: Memory },
  { id: 'rps', icon: '✌️', color: '#20b2aa', C: Rps },
  { id: 'fifteen', icon: '🧩', color: '#7d64d8', C: Fifteen },
  { id: 'guess', icon: '🎯', color: '#ff7a45', C: Guess },
  { id: 'reaction', icon: '⚡', color: '#2fbf71', C: Reaction },
  { id: 'breakout', icon: '🏓', color: '#ef7d3c', C: Breakout },
  { id: 'sudoku', icon: '9️⃣', color: '#5856d6', C: Sudoku },
  { id: 'battleship', icon: '🚢', color: '#1e88e5', C: Battleship },
  { id: 'stack', icon: '🏗️', color: '#f5a524', C: Stack },
];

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
