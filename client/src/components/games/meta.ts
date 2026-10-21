/** The mini-games in the order of the games menu: what a tile and the admin panel show for each. */
export const GAME_META = [
  { id: 'subway', icon: '🚇', color: '#ff9500' },
  { id: 'helix', icon: '🌀', color: '#ff5f9e' },
  { id: 'tetris', icon: '🧱', color: '#3478f6' },
  { id: 'paper', icon: '🟦', color: '#00c7be' },
  { id: 'tictactoe', icon: '❌', color: '#5b8def' },
  { id: 'hangman', icon: '🔤', color: '#8e6cf1' },
  { id: 'clicker', icon: '⭐', color: '#f5a524' },
  { id: 'connect4', icon: '🔴', color: '#ef5a5a' },
  { id: 'flappy', icon: '🐦', color: '#34b3e4' },
  { id: 'snake', icon: '🐍', color: '#3dbb62' },
  { id: 'g2048', icon: '🔢', color: '#e8a33d' },
  { id: 'minesweeper', icon: '💣', color: '#6b7a8f' },
  { id: 'memory', icon: '🧠', color: '#e056a0' },
  { id: 'rps', icon: '✌️', color: '#20b2aa' },
  { id: 'fifteen', icon: '🧩', color: '#7d64d8' },
  { id: 'guess', icon: '🎯', color: '#ff7a45' },
  { id: 'reaction', icon: '⚡', color: '#2fbf71' },
  { id: 'breakout', icon: '🏓', color: '#ef7d3c' },
  { id: 'sudoku', icon: '9️⃣', color: '#5856d6' },
  { id: 'battleship', icon: '🚢', color: '#1e88e5' },
  { id: 'stack', icon: '🏗️', color: '#f5a524' },
] as const;

export type GameId = (typeof GAME_META)[number]['id'];

export const gameMeta = (id: string) => GAME_META.find((g) => g.id === id);
