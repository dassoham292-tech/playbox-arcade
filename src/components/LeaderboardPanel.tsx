import { useState } from 'react';
import { Trophy } from 'lucide-react';
import { GAME_MAP } from '../data/games';
import type { GameId, GameMeta, ScoreEntry } from '../types';

interface LeaderboardPanelProps {
  games: GameMeta[];
  scores: ScoreEntry[];
  loading: boolean;
  error: string | null;
  onRefresh: (gameId?: GameId) => void;
}

export function LeaderboardPanel({
  games,
  scores,
  loading,
  error,
  onRefresh,
}: LeaderboardPanelProps) {
  const [filter, setFilter] = useState<'all' | GameId>('all');

  const handleFilter = (next: 'all' | GameId) => {
    setFilter(next);
    onRefresh(next === 'all' ? undefined : next);
  };

  const playableGames = games.filter((g) => g.id !== 'drawing-pad');

  return (
    <section id="leaderboard" className="scroll-mt-24">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]">
            Leaderboard
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            High scores persisted in the Python SQLite database.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70">
          <button
            type="button"
            onClick={() => handleFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === 'all'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-slate-600 hover:text-[#111827]'
            }`}
          >
            All Games
          </button>
          {playableGames.map((game) => (
            <button
              key={game.id}
              type="button"
              onClick={() => handleFilter(game.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === game.id
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-slate-600 hover:text-[#111827]'
              }`}
            >
              {game.title}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs">
        {error ? (
          <div className="p-8 text-center text-sm text-red-600">{error}</div>
        ) : loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading leaderboard...</div>
        ) : scores.length === 0 ? (
          <div className="p-10 text-center">
            <Trophy className="w-7 h-7 text-slate-300 mx-auto mb-2.5" />
            <p className="text-sm font-medium text-slate-700">No scores recorded yet</p>
            <p className="text-xs text-slate-500 mt-1">
              Finish a round in any game above to claim the top spot.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-5 w-16">Rank</th>
                  <th className="py-3 px-5">Player</th>
                  <th className="py-3 px-5">Game</th>
                  <th className="py-3 px-5 text-right">Score</th>
                  <th className="py-3 px-5 text-right hidden sm:table-cell">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {scores.map((entry, idx) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-5 font-mono text-xs text-slate-500 tabular-nums">
                      #{idx + 1}
                    </td>
                    <td className="py-3 px-5 font-medium text-[#111827]">{entry.player}</td>
                    <td className="py-3 px-5 text-slate-600">
                      {GAME_MAP[entry.game]?.title ?? entry.game}
                    </td>
                    <td className="py-3 px-5 text-right font-mono font-semibold text-[#111827] tabular-nums">
                      {entry.score}
                    </td>
                    <td className="py-3 px-5 text-right text-xs text-slate-500 hidden sm:table-cell tabular-nums">
                      {new Date(entry.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
