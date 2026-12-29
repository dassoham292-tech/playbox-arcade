import type { GameId, SavedDrawing, ScoreEntry } from '../types';

export interface BackendGameStats {
  id: GameId;
  title: string;
  subtitle: string;
  category: string;
  controls: string;
  plays: number;
  bestScore: number;
}

export async function fetchGames(): Promise<BackendGameStats[]> {
  const res = await fetch('/api/games');
  if (!res.ok) throw new Error('Failed to load game catalog');
  const data = (await res.json()) as { games: BackendGameStats[] };
  return data.games;
}

export async function recordGamePlay(gameId: GameId): Promise<{ plays: number; bestScore: number }> {
  const res = await fetch(`/api/games/${gameId}/play`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!res.ok) throw new Error('Failed to record play');
  return (await res.json()) as { plays: number; bestScore: number };
}

export async function fetchScores(gameId?: GameId, limit = 25): Promise<ScoreEntry[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (gameId) params.set('game', gameId);
  const res = await fetch(`/api/scores?${params.toString()}`);
  if (!res.ok) throw new Error('Failed to load scores');
  const data = (await res.json()) as { scores: ScoreEntry[] };
  return data.scores;
}

export async function submitScore(
  game: GameId,
  player: string,
  score: number,
): Promise<ScoreEntry & { bestScore: number; plays: number }> {
  const res = await fetch('/api/scores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ game, player, score }),
  });
  if (!res.ok) throw new Error('Failed to save score');
  return (await res.json()) as ScoreEntry & { bestScore: number; plays: number };
}

export async function computeCrissCrossMove(
  board: ('' | 'X' | 'O')[],
  difficulty: 'easy' | 'medium' | 'hard',
  mark: 'X' | 'O',
): Promise<number> {
  const res = await fetch('/api/criss-cross/move', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ board, difficulty, mark }),
  });
  if (!res.ok) throw new Error('Failed to calculate AI move');
  const data = (await res.json()) as { move: number };
  return data.move;
}

export async function fetchDrawings(): Promise<SavedDrawing[]> {
  const res = await fetch('/api/drawings');
  if (!res.ok) throw new Error('Failed to load drawings');
  const data = (await res.json()) as { drawings: SavedDrawing[] };
  return data.drawings;
}

export async function saveDrawing(title: string, dataUrl: string): Promise<SavedDrawing> {
  const res = await fetch('/api/drawings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, dataUrl }),
  });
  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || 'Failed to save drawing');
  }
  return (await res.json()) as SavedDrawing;
}

export async function deleteDrawing(id: number): Promise<void> {
  const res = await fetch(`/api/drawings/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete drawing');
}
