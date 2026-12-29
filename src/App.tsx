import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GalleryPanel } from './components/GalleryPanel';
import { HoverTabBar } from './components/HoverTabBar';
import { LeaderboardPanel } from './components/LeaderboardPanel';
import { GAME_CATALOG } from './data/games';
import { BowlingGame } from './games/BowlingGame';
import { CrissCrossGame } from './games/CrissCrossGame';
import { DartsGame } from './games/DartsGame';
import { DrawingPadGame } from './games/DrawingPadGame';
import { FloppyBirdGame } from './games/FloppyBirdGame';
import { HouseBuilderGame } from './games/HouseBuilderGame';
import { SnakeGame } from './games/SnakeGame';
import { StackBoxGame } from './games/StackBoxGame';
import { TempleRunGame } from './games/TempleRunGame';
import {
  deleteDrawing,
  fetchDrawings,
  fetchGames,
  fetchScores,
  recordGamePlay,
  submitScore,
} from './lib/api';
import { sfx } from './lib/audio';
import type { GameId, GameMeta, GamePhase, SavedDrawing, ScoreEntry } from './types';

function parseGameFromHash(): GameId | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.hash.match(/^#\/game\/([a-z0-9-]+)$/);
  if (!match) return null;
  const candidate = match[1] as GameId;
  return GAME_CATALOG.some((g) => g.id === candidate) ? candidate : null;
}

export default function App() {
  const initialHashGame = parseGameFromHash();
  const [view, setView] = useState<'home' | 'game'>(initialHashGame ? 'game' : 'home');
  const [activeGameId, setActiveGameId] = useState<GameId>(initialHashGame ?? 'criss-cross');
  const [phase, setPhase] = useState<GamePhase>('IDLE');
  const [score, setScore] = useState(0);
  const [resetSignal, setResetSignal] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [hoverSwitchEnabled, setHoverSwitchEnabled] = useState(true);
  const [gameOverSummary, setGameOverSummary] = useState<string>('');
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem('playbox_player') || 'Player';
    } catch {
      return 'Player';
    }
  });
  const [scoreSaved, setScoreSaved] = useState(false);

  // Live backend stats, scores, and drawings from Python SQLite API (or fallback)
  const [statsMap, setStatsMap] = useState<Record<string, { plays: number; bestScore: number }>>({});
  const [scores, setScores] = useState<ScoreEntry[]>([]);
  const [scoresLoading, setScoresLoading] = useState(true);
  const [scoresError, setScoresError] = useState<string | null>(null);
  const [drawings, setDrawings] = useState<SavedDrawing[]>([]);
  const [drawingsLoading, setDrawingsLoading] = useState(true);

  const playRecordedRef = useRef<boolean>(false);

  const games: GameMeta[] = useMemo(
    () =>
      GAME_CATALOG.map((item) => ({
        ...item,
        plays: statsMap[item.id]?.plays ?? 0,
        bestScore: statsMap[item.id]?.bestScore ?? 0,
      })),
    [statsMap],
  );

  const activeGame = games.find((g) => g.id === activeGameId) ?? games[0];

  const loadGames = useCallback(async () => {
    try {
      const list = await fetchGames();
      const map: Record<string, { plays: number; bestScore: number }> = {};
      for (const g of list) {
        map[g.id] = { plays: g.plays, bestScore: g.bestScore };
      }
      setStatsMap(map);
    } catch {
      // Backend still warming up
    }
  }, []);

  const loadScores = useCallback(async (gameFilter?: GameId) => {
    setScoresLoading(true);
    setScoresError(null);
    try {
      const list = await fetchScores(gameFilter, 25);
      setScores(list);
    } catch {
      setScoresError('Could not load leaderboard from backend.');
    } finally {
      setScoresLoading(false);
    }
  }, []);

  const loadDrawings = useCallback(async () => {
    setDrawingsLoading(true);
    try {
      const list = await fetchDrawings();
      setDrawings(list);
    } catch {
      setDrawings([]);
    } finally {
      setDrawingsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGames();
    loadScores();
    loadDrawings();
  }, [loadDrawings, loadGames, loadScores]);

  useEffect(() => {
    try {
      localStorage.setItem('playbox_player', playerName);
    } catch {
      // ignore storage quota errors
    }
  }, [playerName]);

  // Sync browser Back/Forward navigation with landing page & game views
  useEffect(() => {
    const onHashChange = () => {
      const id = parseGameFromHash();
      if (id) {
        setActiveGameId(id);
        setView('game');
        setPhase('IDLE');
        setScore(0);
        setGameOverSummary('');
        setScoreSaved(false);
        playRecordedRef.current = false;
        setResetSignal((s) => s + 1);
      } else {
        setView('home');
        setPhase('IDLE');
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const handlePhaseChange = useCallback(
    (next: GamePhase) => {
      if (next === 'PLAYING' && !playRecordedRef.current) {
        playRecordedRef.current = true;
        recordGamePlay(activeGameId)
          .then((res) => {
            setStatsMap((prev) => ({
              ...prev,
              [activeGameId]: { plays: res.plays, bestScore: res.bestScore },
            }));
          })
          .catch(() => {});
      }
      setPhase(next);
    },
    [activeGameId],
  );

  const openGame = useCallback(
    (id: GameId) => {
      sfx.click(soundEnabled);
      setActiveGameId(id);
      setView('game');
      setPhase('IDLE');
      setScore(0);
      setGameOverSummary('');
      setScoreSaved(false);
      playRecordedRef.current = false;
      setResetSignal((s) => s + 1);
      if (window.location.hash !== `#/game/${id}`) {
        window.location.hash = `#/game/${id}`;
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [soundEnabled],
  );

  const goHome = useCallback(
    (sectionId?: string) => {
      sfx.click(soundEnabled);
      setView('home');
      setPhase('IDLE');
      if (sectionId) {
        window.location.hash = `#${sectionId}`;
        requestAnimationFrame(() => {
          document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
        });
      } else {
        window.location.hash = '';
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [soundEnabled],
  );

  const handlePlay = useCallback(() => {
    sfx.click(soundEnabled);
    if (phase === 'GAME_OVER') {
      setScore(0);
      setGameOverSummary('');
      setScoreSaved(false);
      playRecordedRef.current = false;
      setResetSignal((s) => s + 1);
      handlePhaseChange('PLAYING');
    } else {
      handlePhaseChange('PLAYING');
    }
  }, [handlePhaseChange, phase, soundEnabled]);

  const handlePause = useCallback(() => {
    sfx.click(soundEnabled);
    if (phase === 'PLAYING') {
      setPhase('PAUSED');
    }
  }, [phase, soundEnabled]);

  const handleRestart = useCallback(() => {
    sfx.click(soundEnabled);
    setScore(0);
    setGameOverSummary('');
    setScoreSaved(false);
    playRecordedRef.current = false;
    setResetSignal((s) => s + 1);
    handlePhaseChange('PLAYING');
  }, [handlePhaseChange, soundEnabled]);

  const handleGameOver = useCallback(
    (finalScore: number, summary?: string) => {
      setScore(finalScore);
      setGameOverSummary(summary || '');
      setScoreSaved(false);
      setPhase('GAME_OVER');
      if (finalScore > 0 && activeGameId !== 'drawing-pad') {
        const cleanName = playerName.trim() || 'Player';
        submitScore(activeGameId, cleanName, finalScore)
          .then((saved) => {
            setScoreSaved(true);
            setStatsMap((prev) => ({
              ...prev,
              [activeGameId]: { plays: saved.plays, bestScore: saved.bestScore },
            }));
            loadScores();
          })
          .catch(() => {});
      }
    },
    [activeGameId, loadScores, playerName],
  );

  // Global P / R / M shortcuts inside game view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (view !== 'game') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        if (phase === 'PLAYING') handlePause();
        else if (phase === 'PAUSED') handlePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleRestart();
      } else if (e.key === 'm' || e.key === 'M') {
        setSoundEnabled((s) => !s);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePause, handlePlay, handleRestart, phase, view]);

  const handleDeleteDrawing = async (id: number) => {
    try {
      await deleteDrawing(id);
      setDrawings((prev) => prev.filter((d) => d.id !== id));
    } catch {
      // Ignore silently
    }
  };

  const gameProps = {
    phase,
    soundEnabled,
    onPhaseChange: handlePhaseChange,
    onScoreChange: setScore,
    onGameOver: handleGameOver,
    resetSignal,
    bestScore: activeGame.bestScore,
    playerName,
    onDrawingSaved: (drawing: SavedDrawing) => setDrawings((prev) => [drawing, ...prev]),
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F4F6] text-[#111827]">
      {/* Strict 3-zone Top Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200/80">
        <div className="max-w-[1200px] mx-auto px-5 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => goHome()}
            className="font-display text-xl font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Playbox
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => goHome('games')}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Games
            </button>
            <button
              type="button"
              onClick={() => goHome('leaderboard')}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Leaderboard
            </button>
            <button
              type="button"
              onClick={() => goHome('gallery')}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Gallery
            </button>
            <button
              type="button"
              onClick={() => goHome('controls')}
              className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Controls
            </button>
          </nav>

          <button
            type="button"
            onClick={() => {
              if (view === 'home') openGame(activeGameId);
              else if (phase !== 'PLAYING') handlePlay();
            }}
            className="px-4 py-2 rounded-lg bg-[#111827] text-white text-xs font-semibold hover:bg-[#1F2937] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {view === 'home' ? 'Play Now' : phase === 'PLAYING' ? 'Playing' : 'Play'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-5 py-8 sm:py-10 space-y-14">
        {view === 'home' ? (
          <>
            {/* Landing Page with 9 clickable Game Tabs */}
            <section id="games" className="scroll-mt-24 space-y-7">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                  <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#111827]">
                    Pick a game and play
                  </h1>
                  <p className="text-sm sm:text-base text-slate-600 mt-2 max-w-2xl">
                    Nine classic arcade games and a drawing studio. Click any tab below to open its full play view.
                  </p>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap self-start md:self-auto">
                  <span>Player</span>
                  <input
                    type="text"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    maxLength={24}
                    placeholder="Player"
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-[#111827] w-32 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </label>
              </div>

              <HoverTabBar
                games={games}
                activeGameId={activeGameId}
                phase={phase}
                variant="landing"
                onSelectGame={openGame}
              />
            </section>

            {/* Leaderboard from backend */}
            <LeaderboardPanel
              games={games}
              scores={scores}
              loading={scoresLoading}
              error={scoresError}
              onRefresh={loadScores}
            />

            {/* Drawing Gallery from backend */}
            <GalleryPanel
              drawings={drawings}
              loading={drawingsLoading}
              onDelete={handleDeleteDrawing}
              onOpenPad={() => openGame('drawing-pad')}
            />

            {/* Quick Controls Reference */}
            <section id="controls" className="scroll-mt-24">
              <h2 className="font-display text-2xl font-bold tracking-tight text-[#111827] mb-4">
                Controls & Shortcuts
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                <div className="bg-white rounded-xl border border-slate-200/90 p-4">
                  <div className="font-mono text-xs font-semibold text-[#2563EB]">P</div>
                  <div className="font-medium text-[#111827] mt-1">Pause or Resume</div>
                  <p className="text-xs text-slate-500 mt-0.5">Freeze any game or lock the canvas.</p>
                </div>
                <div className="bg-white rounded-xl border border-slate-200/90 p-4">
                  <div className="font-mono text-xs font-semibold text-[#2563EB]">R</div>
                  <div className="font-medium text-[#111827] mt-1">Quick Restart</div>
                  <p className="text-xs text-slate-500 mt-0.5">Reset the active template immediately.</p>
                </div>
                <div className="bg-white rounded-xl border border-slate-200/90 p-4">
                  <div className="font-mono text-xs font-semibold text-[#2563EB]">Space / Click</div>
                  <div className="font-medium text-[#111827] mt-1">Primary Action</div>
                  <p className="text-xs text-slate-500 mt-0.5">Roll, throw, jump, flap, or drop.</p>
                </div>
                <div className="bg-white rounded-xl border border-slate-200/90 p-4">
                  <div className="font-mono text-xs font-semibold text-[#2563EB]">Arrows / WASD · M</div>
                  <div className="font-medium text-[#111827] mt-1">Move & Audio</div>
                  <p className="text-xs text-slate-500 mt-0.5">Steer, dodge lanes, and mute audio.</p>
                </div>
              </div>
            </section>
          </>
        ) : (
          /* Dedicated Game View */
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => goHome()}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-medium text-[#111827] hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>All Games</span>
              </button>

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                <label className="flex items-center gap-2 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={hoverSwitchEnabled}
                    onChange={(e) => setHoverSwitchEnabled(e.target.checked)}
                    className="rounded border-slate-300 accent-[#2563EB] w-3.5 h-3.5 cursor-pointer"
                  />
                  <span>Switch on hover</span>
                </label>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <label className="flex items-center gap-2 whitespace-nowrap">
                  <span>Player</span>
                  <input
                    type="text"
                    value={playerName}
                    onChange={(e) => setPlayerName(e.target.value)}
                    maxLength={24}
                    placeholder="Player"
                    className="px-2.5 py-1 rounded-md bg-white border border-slate-300 text-xs font-medium text-[#111827] w-28 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                </label>
              </div>
            </div>

            {/* Compact horizontal hovering game switcher */}
            <HoverTabBar
              games={games}
              activeGameId={activeGameId}
              phase={phase}
              variant="compact"
              hoverSwitchEnabled={hoverSwitchEnabled}
              onSelectGame={openGame}
            />

            {/* Main Active Game Stage */}
            <div className="rounded-2xl bg-white border border-slate-200/90 shadow-sm overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200/80 bg-white">
                <div className="min-w-0">
                  <h1 className="font-display text-lg font-bold text-[#111827] leading-tight">
                    {activeGame.title}
                  </h1>
                  <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5 tabular-nums">
                    <span>{activeGame.controls}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {activeGameId === 'drawing-pad' ? 'Strokes' : 'Score'}:{' '}
                      <strong className="text-[#111827] font-mono">{score}</strong>
                    </span>
                    {activeGameId !== 'drawing-pad' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Best: <strong className="text-[#111827] font-mono">{activeGame.bestScore}</strong>
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>Plays: <strong className="text-[#111827] font-mono">{activeGame.plays}</strong></span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSoundEnabled((s) => !s)}
                    title={soundEnabled ? 'Mute sound (M)' : 'Unmute sound (M)'}
                    className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-[#111827] transition-colors cursor-pointer"
                    aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
                  >
                    {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  </button>

                  <button
                    type="button"
                    onClick={handlePlay}
                    disabled={phase === 'PLAYING'}
                    className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      phase === 'PLAYING'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                        : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{phase === 'PAUSED' ? 'Resume' : phase === 'PLAYING' ? 'Playing' : 'Play'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePause}
                    disabled={phase !== 'PLAYING'}
                    className={`flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      phase === 'PLAYING'
                        ? 'border-slate-300 bg-white text-[#111827] hover:bg-slate-100 cursor-pointer'
                        : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <Pause className="w-3.5 h-3.5 fill-current" />
                    <span>Pause</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleRestart}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-[#111827] text-xs font-semibold hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{activeGameId === 'drawing-pad' ? 'Clear' : 'Restart'}</span>
                  </button>
                </div>
              </div>

              <div className="relative min-h-[540px] sm:min-h-[600px] flex items-stretch bg-[#11161D]">
                <div className="w-full flex-1 flex">
                  {activeGameId === 'criss-cross' && <CrissCrossGame {...gameProps} />}
                  {activeGameId === 'snake' && <SnakeGame {...gameProps} />}
                  {activeGameId === 'floppy-bird' && <FloppyBirdGame {...gameProps} />}
                  {activeGameId === 'stack-box' && <StackBoxGame {...gameProps} />}
                  {activeGameId === 'house-builder' && <HouseBuilderGame {...gameProps} />}
                  {activeGameId === 'drawing-pad' && <DrawingPadGame {...gameProps} />}
                  {activeGameId === 'bowling' && <BowlingGame {...gameProps} />}
                  {activeGameId === 'darts' && <DartsGame {...gameProps} />}
                  {activeGameId === 'temple-run' && <TempleRunGame {...gameProps} />}
                </div>

                {/* Clean Start Overlay */}
                {phase === 'IDLE' && activeGameId !== 'criss-cross' && activeGameId !== 'drawing-pad' && (
                  <div className="absolute inset-0 bg-slate-950/40 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 px-8 py-6 text-center max-w-sm w-full">
                      <h2 className="font-display text-xl font-bold text-[#111827]">{activeGame.title}</h2>
                      <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{activeGame.subtitle}</p>
                      <button
                        type="button"
                        onClick={handlePlay}
                        className="mt-5 inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] transition-colors cursor-pointer w-full"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>Play</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Paused Overlay */}
                {phase === 'PAUSED' && (
                  <div className="absolute inset-0 bg-slate-950/55 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 px-8 py-6 text-center max-w-xs w-full">
                      <h2 className="font-display text-xl font-bold text-[#111827]">Paused</h2>
                      <p className="text-xs text-slate-500 mt-1">Press P or Resume to continue</p>
                      <div className="mt-5 flex items-center justify-center gap-2.5">
                        <button
                          type="button"
                          onClick={handlePlay}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Resume</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleRestart}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white text-[#111827] text-xs font-semibold hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Restart</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Game Over Overlay */}
                {phase === 'GAME_OVER' && activeGameId !== 'drawing-pad' && (
                  <div className="absolute inset-0 bg-slate-950/55 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 px-8 py-6 text-center max-w-sm w-full">
                      <h2 className="font-display text-xl font-bold text-[#111827]">Round Complete</h2>
                      <p className="text-3xl font-mono font-bold text-[#2563EB] tabular-nums mt-2">{score}</p>
                      {gameOverSummary && (
                        <p className="text-xs text-slate-600 mt-1">{gameOverSummary}</p>
                      )}
                      {scoreSaved && (
                        <p className="text-[11px] text-emerald-700 font-medium mt-2">
                          Saved to leaderboard as {playerName.trim() || 'Player'}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={handleRestart}
                        className="mt-5 inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] transition-colors cursor-pointer w-full"
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span>Play Again</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-10">
        <div className="max-w-[1200px] mx-auto px-5 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>Playbox Arcade</span>
          <span>9 Games · Python 3 + SQLite backend</span>
        </div>
      </footer>
    </div>
  );
}
