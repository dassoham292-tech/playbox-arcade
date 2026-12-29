import { useCallback, useEffect, useRef, useState } from 'react';
import { computeCrissCrossMove } from '../lib/api';
import { sfx } from '../lib/audio';
import type { GameComponentProps } from '../types';

type Cell = '' | 'X' | 'O';
type Mode = 'ai' | 'pvp';
type Difficulty = 'easy' | 'medium' | 'hard';

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

function evaluateWinner(board: Cell[]): { winner: Cell | 'DRAW' | null; line: number[] } {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line };
    }
  }
  if (board.every((cell) => cell !== '')) {
    return { winner: 'DRAW', line: [] };
  }
  return { winner: null, line: [] };
}

function localFallbackMove(board: Cell[]): number {
  const empties = board.map((v, i) => (v === '' ? i : -1)).filter((i) => i !== -1);
  if (empties.length === 0) return -1;
  return empties[Math.floor(Math.random() * empties.length)];
}

export function CrissCrossGame({
  phase,
  soundEnabled,
  onPhaseChange,
  onScoreChange,
  onGameOver,
  resetSignal,
}: GameComponentProps) {
  const [board, setBoard] = useState<Cell[]>(Array(9).fill(''));
  const [turn, setTurn] = useState<'X' | 'O'>('X');
  const [mode, setMode] = useState<Mode>('ai');
  const [difficulty, setDifficulty] = useState<Difficulty>('hard');
  const [winLine, setWinLine] = useState<number[]>([]);
  const [statusText, setStatusText] = useState<string>('Your turn (X)');
  const [thinking, setThinking] = useState(false);
  const [seriesScore, setSeriesScore] = useState({ x: 0, o: 0, draw: 0, points: 0 });
  const prevResetRef = useRef(resetSignal);
  const aiTimerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
      aiTimerRef.current = null;
    }
  };

  const resetBoard = useCallback(() => {
    clearTimer();
    setBoard(Array(9).fill(''));
    setTurn('X');
    setWinLine([]);
    setThinking(false);
    setStatusText(mode === 'ai' ? 'Your turn (X)' : 'Player X turn');
  }, [mode]);

  useEffect(() => {
    if (prevResetRef.current !== resetSignal) {
      prevResetRef.current = resetSignal;
      resetBoard();
    }
  }, [resetSignal, resetBoard]);

  useEffect(() => {
    return () => clearTimer();
  }, []);

  const seriesScoreRef = useRef(seriesScore);
  seriesScoreRef.current = seriesScore;

  const finishRound = useCallback(
    (winner: Cell | 'DRAW', line: number[]) => {
      setWinLine(line);
      setThinking(false);
      const prev = seriesScoreRef.current;

      if (winner === 'X') {
        sfx.win(soundEnabled);
        const bonus = mode === 'ai' ? (difficulty === 'hard' ? 50 : difficulty === 'medium' ? 25 : 10) : 10;
        const next = { ...prev, x: prev.x + 1, points: prev.points + bonus };
        seriesScoreRef.current = next;
        setSeriesScore(next);
        onScoreChange(next.points);
        onGameOver(next.points, mode === 'ai' ? 'You won this round' : 'Player X won');
        setStatusText(mode === 'ai' ? 'You win!' : 'Player X wins!');
      } else if (winner === 'O') {
        sfx.gameOver(soundEnabled);
        const next = { ...prev, o: prev.o + 1 };
        seriesScoreRef.current = next;
        setSeriesScore(next);
        onGameOver(next.points, mode === 'ai' ? 'Computer won this round' : 'Player O won');
        setStatusText(mode === 'ai' ? 'Computer wins' : 'Player O wins!');
      } else {
        sfx.place(soundEnabled);
        const next = { ...prev, draw: prev.draw + 1, points: prev.points + 5 };
        seriesScoreRef.current = next;
        setSeriesScore(next);
        onScoreChange(next.points);
        onGameOver(next.points, 'Match ended in a draw');
        setStatusText('Draw game');
      }
    },
    [difficulty, mode, onGameOver, onScoreChange, soundEnabled],
  );

  // Trigger Python Minimax AI turn
  useEffect(() => {
    if (phase !== 'PLAYING' || mode !== 'ai' || turn !== 'O' || winLine.length > 0) return;
    const { winner } = evaluateWinner(board);
    if (winner) return;

    let cancelled = false;
    setThinking(true);
    setStatusText('Computer is thinking...');

    aiTimerRef.current = window.setTimeout(async () => {
      try {
        const move = await computeCrissCrossMove(board, difficulty, 'O');
        if (cancelled) return;
        const target = move >= 0 && board[move] === '' ? move : localFallbackMove(board);
        if (target < 0) {
          setThinking(false);
          return;
        }
        const nextBoard = [...board];
        nextBoard[target] = 'O';
        setBoard(nextBoard);
        sfx.place(soundEnabled);
        const result = evaluateWinner(nextBoard);
        if (result.winner) {
          finishRound(result.winner, result.line);
        } else {
          setTurn('X');
          setThinking(false);
          setStatusText('Your turn (X)');
        }
      } catch {
        if (cancelled) return;
        const target = localFallbackMove(board);
        if (target >= 0) {
          const nextBoard = [...board];
          nextBoard[target] = 'O';
          setBoard(nextBoard);
          sfx.place(soundEnabled);
          const result = evaluateWinner(nextBoard);
          if (result.winner) {
            finishRound(result.winner, result.line);
          } else {
            setTurn('X');
            setThinking(false);
            setStatusText('Your turn (X)');
          }
        }
      }
    }, 360);

    return () => {
      cancelled = true;
      clearTimer();
    };
  }, [board, difficulty, finishRound, mode, phase, soundEnabled, turn, winLine.length]);

  const handleCellClick = (index: number) => {
    if (thinking) return;
    if (phase === 'IDLE') {
      onPhaseChange('PLAYING');
    } else if (phase !== 'PLAYING') {
      return;
    }
    if (board[index] !== '') return;

    const nextBoard = [...board];
    nextBoard[index] = turn;
    setBoard(nextBoard);
    sfx.click(soundEnabled);

    const result = evaluateWinner(nextBoard);
    if (result.winner) {
      finishRound(result.winner, result.line);
      return;
    }

    const nextTurn = turn === 'X' ? 'O' : 'X';
    setTurn(nextTurn);
    if (mode === 'pvp') {
      setStatusText(`Player ${nextTurn} turn`);
    }
  };

  const handleModeSwitch = (nextMode: Mode) => {
    setMode(nextMode);
    clearTimer();
    setBoard(Array(9).fill(''));
    setTurn('X');
    setWinLine([]);
    setThinking(false);
    setStatusText(nextMode === 'ai' ? 'Your turn (X)' : 'Player X turn');
    if (phase === 'GAME_OVER') onPhaseChange('IDLE');
  };

  const handleDifficultySwitch = (nextDiff: Difficulty) => {
    setDifficulty(nextDiff);
    if (phase === 'GAME_OVER' || board.some((c) => c !== '')) {
      resetBoard();
      if (phase === 'GAME_OVER') onPhaseChange('IDLE');
    }
  };

  return (
    <div className="flex flex-col items-center justify-center w-full h-full bg-[#1C2128] text-[#F3F4F6] p-6 select-none">
      {/* Compact inline game options */}
      <div className="w-full max-w-[420px] flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-white/8">
          <button
            type="button"
            onClick={() => handleModeSwitch('ai')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'ai' ? 'bg-white text-[#111827] shadow-xs' : 'text-slate-300 hover:text-white'
            }`}
          >
            Vs Computer
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch('pvp')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'pvp' ? 'bg-white text-[#111827] shadow-xs' : 'text-slate-300 hover:text-white'
            }`}
          >
            2 Players
          </button>
        </div>

        {mode === 'ai' && (
          <div className="flex items-center gap-1 p-1 rounded-lg bg-white/8">
            {(['easy', 'medium', 'hard'] as Difficulty[]).map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => handleDifficultySwitch(level)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  difficulty === level
                    ? 'bg-[#D97706] text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {level}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Turn and series tally */}
      <div className="w-full max-w-[420px] flex items-center justify-between mb-4 text-sm">
        <span className="font-medium text-slate-200">{statusText}</span>
        <div className="flex items-center gap-3 font-mono text-xs text-slate-400 tabular-nums">
          <span>X: <strong className="text-[#F59E0B]">{seriesScore.x}</strong></span>
          <span>·</span>
          <span>Draw: <strong className="text-slate-200">{seriesScore.draw}</strong></span>
          <span>·</span>
          <span>O: <strong className="text-[#93C5FD]">{seriesScore.o}</strong></span>
        </div>
      </div>

      {/* Tactile wooden/slate 3x3 board */}
      <div className="relative w-full max-w-[360px] aspect-square rounded-2xl bg-[#E8D5B7] p-4 shadow-xl border border-[#C9B08A]">
        <div className="grid grid-cols-3 grid-rows-3 gap-3 w-full h-full">
          {board.map((cell, idx) => {
            const isWinCell = winLine.includes(idx);
            const canClick = cell === '' && !thinking && (phase === 'PLAYING' || phase === 'IDLE');
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handleCellClick(idx)}
                disabled={phase === 'PAUSED' || phase === 'GAME_OVER' || thinking || cell !== ''}
                aria-label={`Cell ${idx + 1}${cell ? `, ${cell}` : ', empty'}`}
                className={`relative rounded-xl flex items-center justify-center transition-all duration-150 ${
                  isWinCell
                    ? 'bg-[#FEF3C7] ring-2 ring-[#B45309] scale-[1.03]'
                    : 'bg-[#DFC9A6] hover:bg-[#D8BF98]'
                } ${canClick ? 'cursor-pointer active:scale-95' : 'cursor-default'}`}
              >
                {cell === 'X' && (
                  <svg viewBox="0 0 64 64" className="w-14 h-14 drop-shadow-sm" aria-hidden="true">
                    <path
                      d="M16 16 L48 48 M48 16 L16 48"
                      stroke="#92400E"
                      strokeWidth="11"
                      strokeLinecap="round"
                    />
                    <path
                      d="M16 16 L48 48 M48 16 L16 48"
                      stroke="#D97706"
                      strokeWidth="7"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
                {cell === 'O' && (
                  <svg viewBox="0 0 64 64" className="w-14 h-14 drop-shadow-sm" aria-hidden="true">
                    <circle
                      cx="32"
                      cy="32"
                      r="18"
                      fill="none"
                      stroke="#334155"
                      strokeWidth="11"
                    />
                    <circle
                      cx="32"
                      cy="32"
                      r="18"
                      fill="none"
                      stroke="#F8FAFC"
                      strokeWidth="7"
                    />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <p className="mt-5 text-xs text-slate-400">
        {mode === 'ai'
          ? `Computer moves computed live by Python Minimax (${difficulty}).`
          : 'Take turns clicking any open square on the board.'}
      </p>
    </div>
  );
}
