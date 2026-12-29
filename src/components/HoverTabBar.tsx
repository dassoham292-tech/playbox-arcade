import { useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { GameId, GameMeta, GamePhase } from '../types';

interface HoverTabBarProps {
  games: GameMeta[];
  activeGameId: GameId;
  phase: GamePhase;
  variant: 'landing' | 'compact';
  hoverSwitchEnabled?: boolean;
  onSelectGame: (id: GameId) => void;
}

export function HoverTabBar({
  games,
  activeGameId,
  phase,
  variant,
  hoverSwitchEnabled = false,
  onSelectGame,
}: HoverTabBarProps) {
  const [hoveredId, setHoveredId] = useState<GameId | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearHoverTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleEnter = (id: GameId) => {
    setHoveredId(id);
    clearHoverTimer();

    if (variant === 'compact' && hoverSwitchEnabled && id !== activeGameId && phase !== 'PLAYING') {
      timerRef.current = window.setTimeout(() => {
        onSelectGame(id);
      }, 110);
    }
  };

  const handleLeave = () => {
    clearHoverTimer();
    setHoveredId(null);
  };

  if (variant === 'landing') {
    return (
      <div
        role="tablist"
        aria-label="Choose a game"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5"
      >
        {games.map((game) => (
          <button
            key={game.id}
            type="button"
            role="tab"
            aria-selected={false}
            onClick={() => onSelectGame(game.id)}
            className="hover-tab-card group relative flex flex-col overflow-hidden rounded-2xl bg-white border border-slate-200/90 text-left shadow-xs hover:border-slate-400 hover:shadow-md cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
          >
            <div className="relative w-full aspect-[16/9] overflow-hidden bg-slate-200">
              <img
                src={game.coverImage}
                alt={`${game.title} game preview`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent opacity-60 group-hover:opacity-80 transition-opacity duration-200" />
            </div>

            <div className="p-5 flex-1 flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-display text-lg font-bold text-[#111827] leading-tight">
                  {game.title}
                </h3>
                <ArrowRight
                  className="w-4 h-4 text-slate-400 shrink-0 mt-0.5 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#2563EB]"
                  aria-hidden="true"
                />
              </div>

              <p className="text-sm text-slate-600 mt-1.5 line-clamp-2 flex-1">
                {game.subtitle}
              </p>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500 tabular-nums">
                <span>{game.category}</span>
                <span aria-hidden="true">·</span>
                <span>{game.controls}</span>
                {game.id !== 'drawing-pad' && game.bestScore > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[#111827] font-medium">
                      Best {game.bestScore}
                    </span>
                  </>
                )}
              </div>
            </div>
          </button>
        ))}
      </div>
    );
  }

  const previewGame = hoveredId ? games.find((g) => g.id === hoveredId) : null;

  return (
    <div className="relative" onMouseLeave={handleLeave}>
      <div
        role="tablist"
        aria-label="Switch game"
        className="flex items-center gap-2 overflow-x-auto pb-1.5"
      >
        {games.map((game) => {
          const isActive = game.id === activeGameId;
          return (
            <button
              key={game.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onMouseEnter={() => handleEnter(game.id)}
              onFocus={() => handleEnter(game.id)}
              onBlur={handleLeave}
              onClick={() => {
                clearHoverTimer();
                onSelectGame(game.id);
              }}
              className={`hover-tab-card relative flex items-center gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-xl border text-left whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                isActive
                  ? 'bg-[#111827] border-[#111827] text-white shadow-sm'
                  : 'bg-white border-slate-200/90 text-[#111827] hover:border-slate-400'
              }`}
            >
              <img
                src={game.coverImage}
                alt=""
                referrerPolicy="no-referrer"
                className="w-8 h-6 rounded-md object-cover bg-slate-200 shrink-0"
              />
              <span className="font-display text-xs font-semibold leading-none">{game.title}</span>
            </button>
          );
        })}
      </div>

      {previewGame && previewGame.id !== activeGameId && phase === 'PLAYING' && (
        <div className="mt-2 flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#111827] text-white text-xs">
          <span className="truncate">
            Previewing <strong>{previewGame.title}</strong> — {previewGame.subtitle}
          </span>
          <span className="text-slate-300 shrink-0 ml-3 whitespace-nowrap">
            Click tab to switch
          </span>
        </div>
      )}
    </div>
  );
}
