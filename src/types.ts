export type GameId =
  | 'criss-cross'
  | 'snake'
  | 'floppy-bird'
  | 'stack-box'
  | 'house-builder'
  | 'drawing-pad'
  | 'bowling'
  | 'darts'
  | 'temple-run';

export type GamePhase = 'IDLE' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';

export interface GameMeta {
  id: GameId;
  title: string;
  subtitle: string;
  category: string;
  controls: string;
  coverImage: string;
  accent: string;
  accentSoft: string;
  bestScore: number;
  plays: number;
}

export interface ScoreEntry {
  id: number;
  game: GameId;
  player: string;
  score: number;
  createdAt: number;
}

export interface SavedDrawing {
  id: number;
  title: string;
  dataUrl: string;
  createdAt: number;
}

export interface GameComponentProps {
  phase: GamePhase;
  soundEnabled: boolean;
  onPhaseChange: (phase: GamePhase) => void;
  onScoreChange: (score: number) => void;
  onGameOver: (finalScore: number, summary?: string) => void;
  resetSignal: number;
  bestScore: number;
  playerName: string;
  onDrawingSaved?: (drawing: SavedDrawing) => void;
}
