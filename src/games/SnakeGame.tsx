import { useCallback, useEffect, useRef, useState } from 'react';
import { sfx } from '../lib/audio';
import type { GameComponentProps } from '../types';

interface Point {
  x: number;
  y: number;
}

const GRID_SIZE = 20;

const INITIAL_SNAKE: Point[] = [
  { x: 10, y: 10 },
  { x: 9, y: 10 },
  { x: 8, y: 10 },
];

export function SnakeGame({
  phase,
  soundEnabled,
  onPhaseChange,
  onScoreChange,
  onGameOver,
  resetSignal,
}: GameComponentProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const snakeRef = useRef<Point[]>(INITIAL_SNAKE.map((p) => ({ ...p })));
  const dirRef = useRef<Point>({ x: 1, y: 0 });
  const queueRef = useRef<Point[]>([]);
  const foodRef = useRef<Point>({ x: 15, y: 10 });
  const bonusFoodRef = useRef<{ pos: Point; ttl: number } | null>(null);
  const scoreRef = useRef(0);
  const tickMsRef = useRef(135);
  const accumulatorRef = useRef(0);
  const lastTimeRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const prevResetRef = useRef(resetSignal);
  const [wrapWalls, setWrapWalls] = useState(false);
  const wrapWallsRef = useRef(false);
  const touchStartRef = useRef<Point | null>(null);

  useEffect(() => {
    wrapWallsRef.current = wrapWalls;
  }, [wrapWalls]);

  const spawnFood = useCallback((exclude: Point[]): Point => {
    const occupied = new Set(exclude.map((p) => `${p.x},${p.y}`));
    const free: Point[] = [];
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        if (!occupied.has(`${x},${y}`)) free.push({ x, y });
      }
    }
    if (free.length === 0) return { x: 0, y: 0 };
    return free[Math.floor(Math.random() * free.length)];
  }, []);

  const drawScene = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const cell = size / GRID_SIZE;

    // Deep slate arena
    ctx.fillStyle = '#141A22';
    ctx.fillRect(0, 0, size, size);

    // Subtle checkerboard tiles
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        if ((x + y) % 2 === 0) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
          ctx.fillRect(x * cell, y * cell, cell, cell);
        }
      }
    }

    // Wall frame indicator
    if (!wrapWallsRef.current) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.lineWidth = Math.max(2, cell * 0.12);
      ctx.strokeRect(
        ctx.lineWidth / 2,
        ctx.lineWidth / 2,
        size - ctx.lineWidth,
        size - ctx.lineWidth,
      );
    }

    // Ruby apple
    const fx = (foodRef.current.x + 0.5) * cell;
    const fy = (foodRef.current.y + 0.5) * cell;
    ctx.save();
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(fx, fy + cell * 0.04, cell * 0.36, 0, Math.PI * 2);
    ctx.fill();
    // Highlight
    ctx.fillStyle = 'rgba(255,255,255,0.38)';
    ctx.beginPath();
    ctx.arc(fx - cell * 0.11, fy - cell * 0.06, cell * 0.1, 0, Math.PI * 2);
    ctx.fill();
    // Leaf
    ctx.fillStyle = '#34D399';
    ctx.beginPath();
    ctx.ellipse(fx + cell * 0.1, fy - cell * 0.32, cell * 0.14, cell * 0.07, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Golden bonus fruit
    if (bonusFoodRef.current) {
      const bx = (bonusFoodRef.current.pos.x + 0.5) * cell;
      const by = (bonusFoodRef.current.pos.y + 0.5) * cell;
      ctx.save();
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(bx, by, cell * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FEF3C7';
      ctx.lineWidth = cell * 0.08;
      ctx.stroke();
      ctx.restore();
    }

    // Snake segments
    const snake = snakeRef.current;
    for (let i = snake.length - 1; i >= 0; i--) {
      const seg = snake[i];
      const pad = i === 0 ? cell * 0.06 : cell * 0.11;
      const r = cell * 0.24;
      const px = seg.x * cell + pad;
      const py = seg.y * cell + pad;
      const s = cell - pad * 2;
      const t = snake.length > 1 ? i / (snake.length - 1) : 0;
      const g = Math.round(185 - t * 65);
      ctx.fillStyle = i === 0 ? '#10B981' : `rgb(5, ${g}, 105)`;

      ctx.beginPath();
      ctx.roundRect(px, py, s, s, r);
      ctx.fill();

      // Eyes on head
      if (i === 0) {
        const d = dirRef.current;
        const cx = (seg.x + 0.5) * cell;
        const cy = (seg.y + 0.5) * cell;
        const ox = d.x * cell * 0.16;
        const oy = d.y * cell * 0.16;
        const pxEye = -d.y * cell * 0.15;
        const pyEye = d.x * cell * 0.15;

        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.arc(cx + ox + pxEye, cy + oy + pyEye, cell * 0.075, 0, Math.PI * 2);
        ctx.arc(cx + ox - pxEye, cy + oy - pyEye, cell * 0.075, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, []);

  const resetGame = useCallback(() => {
    snakeRef.current = INITIAL_SNAKE.map((p) => ({ ...p }));
    dirRef.current = { x: 1, y: 0 };
    queueRef.current = [];
    foodRef.current = spawnFood(snakeRef.current);
    bonusFoodRef.current = null;
    scoreRef.current = 0;
    tickMsRef.current = 135;
    accumulatorRef.current = 0;
    onScoreChange(0);
    drawScene();
  }, [drawScene, onScoreChange, spawnFood]);

  useEffect(() => {
    resetGame();
  }, [resetGame]);

  useEffect(() => {
    if (prevResetRef.current !== resetSignal) {
      prevResetRef.current = resetSignal;
      resetGame();
    }
  }, [resetGame, resetSignal]);

  const queueDirection = useCallback(
    (next: Point) => {
      if (phase === 'IDLE') {
        onPhaseChange('PLAYING');
      } else if (phase !== 'PLAYING') {
        return;
      }
      const lastQueued =
        queueRef.current.length > 0 ? queueRef.current[queueRef.current.length - 1] : dirRef.current;
      // Prevent 180-degree reversal
      if (lastQueued.x + next.x === 0 && lastQueued.y + next.y === 0) return;
      if (lastQueued.x === next.x && lastQueued.y === next.y) return;
      if (queueRef.current.length < 3) {
        queueRef.current.push(next);
      }
    },
    [onPhaseChange, phase],
  );

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      switch (e.key) {
        case 'ArrowUp':
        case 'w':
        case 'W':
          e.preventDefault();
          queueDirection({ x: 0, y: -1 });
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          e.preventDefault();
          queueDirection({ x: 0, y: 1 });
          break;
        case 'ArrowLeft':
        case 'a':
        case 'A':
          e.preventDefault();
          queueDirection({ x: -1, y: 0 });
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          e.preventDefault();
          queueDirection({ x: 1, y: 0 });
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [queueDirection]);

  // Game loop
  useEffect(() => {
    if (phase !== 'PLAYING') {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      lastTimeRef.current = 0;
      drawScene();
      return;
    }

    const step = () => {
      if (queueRef.current.length > 0) {
        dirRef.current = queueRef.current.shift()!;
      }
      const head = snakeRef.current[0];
      let nx = head.x + dirRef.current.x;
      let ny = head.y + dirRef.current.y;

      if (wrapWallsRef.current) {
        nx = (nx + GRID_SIZE) % GRID_SIZE;
        ny = (ny + GRID_SIZE) % GRID_SIZE;
      } else if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) {
        sfx.gameOver(soundEnabled);
        onGameOver(scoreRef.current, 'Hit the wall');
        return false;
      }

      // Check self-collision
      if (snakeRef.current.some((s) => s.x === nx && s.y === ny)) {
        sfx.gameOver(soundEnabled);
        onGameOver(scoreRef.current, 'Ran into your tail');
        return false;
      }

      const nextSnake = [{ x: nx, y: ny }, ...snakeRef.current];
      let ate = false;

      if (nx === foodRef.current.x && ny === foodRef.current.y) {
        ate = true;
        scoreRef.current += 10;
        onScoreChange(scoreRef.current);
        sfx.eat(soundEnabled);
        foodRef.current = spawnFood(nextSnake);
        tickMsRef.current = Math.max(68, tickMsRef.current - 2.5);
        // Occasionally spawn golden fruit worth +30
        if (!bonusFoodRef.current && Math.random() < 0.25) {
          bonusFoodRef.current = { pos: spawnFood([...nextSnake, foodRef.current]), ttl: 42 };
        }
      } else if (
        bonusFoodRef.current &&
        nx === bonusFoodRef.current.pos.x &&
        ny === bonusFoodRef.current.pos.y
      ) {
        ate = true;
        scoreRef.current += 30;
        onScoreChange(scoreRef.current);
        sfx.perfect(soundEnabled);
        bonusFoodRef.current = null;
      }

      if (bonusFoodRef.current) {
        bonusFoodRef.current.ttl -= 1;
        if (bonusFoodRef.current.ttl <= 0) bonusFoodRef.current = null;
      }

      if (!ate) nextSnake.pop();
      snakeRef.current = nextSnake;
      return true;
    };

    const loop = (now: number) => {
      if (!lastTimeRef.current) lastTimeRef.current = now;
      const dt = Math.min(100, now - lastTimeRef.current);
      lastTimeRef.current = now;
      accumulatorRef.current += dt;

      while (accumulatorRef.current >= tickMsRef.current) {
        accumulatorRef.current -= tickMsRef.current;
        const alive = step();
        if (!alive) {
          drawScene();
          return;
        }
      }

      drawScene();
      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [drawScene, onGameOver, onScoreChange, phase, soundEnabled, spawnFood]);

  const handleTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) < 16 && Math.abs(dy) < 16) return;
    if (Math.abs(dx) > Math.abs(dy)) {
      queueDirection({ x: dx > 0 ? 1 : -1, y: 0 });
    } else {
      queueDirection({ x: 0, y: dy > 0 ? 1 : -1 });
    }
  };

  return (
    <div className="flex flex-col items-center justify-center w-full h-full bg-[#11161D] p-4 sm:p-6 select-none">
      <div className="w-full max-w-[440px] flex items-center justify-between mb-3 text-xs text-slate-300">
        <span>Use Arrow keys or WASD to steer</span>
        <button
          type="button"
          onClick={() => setWrapWalls((w) => !w)}
          className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
            wrapWalls ? 'bg-[#059669] text-white' : 'bg-white/10 text-slate-300 hover:text-white'
          }`}
        >
          Walls: {wrapWalls ? 'Wrap' : 'Solid'}
        </button>
      </div>

      <canvas
        ref={canvasRef}
        width={480}
        height={480}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className="w-full max-w-[440px] aspect-square rounded-xl border border-white/10 shadow-2xl touch-none"
      />

      {/* Touch D-pad on smaller screens */}
      <div className="grid grid-cols-3 gap-1.5 mt-4 sm:hidden">
        <div />
        <button
          type="button"
          onClick={() => queueDirection({ x: 0, y: -1 })}
          className="w-12 h-11 rounded-lg bg-white/10 text-white font-semibold active:bg-white/20"
          aria-label="Move up"
        >
          ↑
        </button>
        <div />
        <button
          type="button"
          onClick={() => queueDirection({ x: -1, y: 0 })}
          className="w-12 h-11 rounded-lg bg-white/10 text-white font-semibold active:bg-white/20"
          aria-label="Move left"
        >
          ←
        </button>
        <button
          type="button"
          onClick={() => queueDirection({ x: 0, y: 1 })}
          className="w-12 h-11 rounded-lg bg-white/10 text-white font-semibold active:bg-white/20"
          aria-label="Move down"
        >
          ↓
        </button>
        <button
          type="button"
          onClick={() => queueDirection({ x: 1, y: 0 })}
          className="w-12 h-11 rounded-lg bg-white/10 text-white font-semibold active:bg-white/20"
          aria-label="Move right"
        >
          →
        </button>
      </div>
    </div>
  );
}
