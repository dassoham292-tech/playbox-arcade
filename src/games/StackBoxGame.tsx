import { useCallback, useEffect, useRef } from 'react';
import { sfx } from '../lib/audio';
import type { GameComponentProps } from '../types';

interface Block {
  x: number;
  width: number;
  y: number;
  color: string;
}

interface Scrap {
  x: number;
  y: number;
  width: number;
  vy: number;
  vx: number;
  angle: number;
  vAngle: number;
  color: string;
}

const WIDTH = 560;
const HEIGHT = 480;
const BLOCK_H = 26;
const BASE_WIDTH = 220;
const BASE_Y = HEIGHT - 54;
const PERFECT_TOLERANCE = 5;

const PALETTE = [
  '#3B82F6',
  '#6366F1',
  '#8B5CF6',
  '#EC4899',
  '#F43F5E',
  '#F59E0B',
  '#10B981',
  '#06B6D4',
];

export function StackBoxGame({
  phase,
  soundEnabled,
  onPhaseChange,
  onScoreChange,
  onGameOver,
  resetSignal,
}: GameComponentProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stackRef = useRef<Block[]>([]);
  const activeRef = useRef<{ x: number; width: number; dir: 1 | -1; speed: number; color: string }>({
    x: 40,
    width: BASE_WIDTH,
    dir: 1,
    speed: 195,
    color: PALETTE[1],
  });
  const scrapsRef = useRef<Scrap[]>([]);
  const cameraYRef = useRef(0);
  const targetCameraYRef = useRef(0);
  const scoreRef = useRef(0);
  const comboRef = useRef(0);
  const flashTimerRef = useRef(0);
  const lastFlashBlockRef = useRef<Block | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef(0);
  const prevResetRef = useRef(resetSignal);

  const colorAt = (index: number) => PALETTE[index % PALETTE.length];

  const drawScene = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Deep slate gradient background
    const bg = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    bg.addColorStop(0, '#0F172A');
    bg.addColorStop(1, '#1E293B');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Subtle elevation markers
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.lineWidth = 1;
    const cam = cameraYRef.current;
    for (let y = BASE_Y; y > BASE_Y - 4000; y -= BLOCK_H * 4) {
      const sy = y + cam;
      if (sy < -20 || sy > HEIGHT + 20) continue;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(WIDTH, sy);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(0, cam);

    // Concrete foundation plinth
    ctx.fillStyle = '#334155';
    ctx.fillRect(WIDTH / 2 - BASE_WIDTH / 2 - 22, BASE_Y + BLOCK_H, BASE_WIDTH + 44, 60);
    ctx.fillStyle = '#475569';
    ctx.fillRect(WIDTH / 2 - BASE_WIDTH / 2 - 22, BASE_Y + BLOCK_H, BASE_WIDTH + 44, 6);

    const drawBlock = (x: number, y: number, w: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x, y, w, BLOCK_H, 4);
      ctx.fill();
      // Top bevel highlight
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.fillRect(x + 2, y + 1, Math.max(0, w - 4), 5);
      // Bottom shade
      ctx.fillStyle = 'rgba(0, 0, 0, 0.2)';
      ctx.fillRect(x + 2, y + BLOCK_H - 4, Math.max(0, w - 4), 4);
    };

    // Stacked blocks
    for (const block of stackRef.current) {
      drawBlock(block.x, block.y, block.width, block.color);
    }

    // Perfect alignment glow ring
    if (flashTimerRef.current > 0 && lastFlashBlockRef.current) {
      const fb = lastFlashBlockRef.current;
      const alpha = Math.min(1, flashTimerRef.current * 2);
      ctx.strokeStyle = `rgba(254, 243, 199, ${alpha})`;
      ctx.lineWidth = 3;
      ctx.strokeRect(fb.x - 4, fb.y - 3, fb.width + 8, BLOCK_H + 6);
    }

    // Active sliding block
    const activeY = BASE_Y - stackRef.current.length * BLOCK_H;
    drawBlock(activeRef.current.x, activeY, activeRef.current.width, activeRef.current.color);

    // Falling trimmed scraps
    for (const sc of scrapsRef.current) {
      ctx.save();
      ctx.translate(sc.x + sc.width / 2, sc.y + BLOCK_H / 2);
      ctx.rotate(sc.angle);
      ctx.fillStyle = sc.color;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(-sc.width / 2, -BLOCK_H / 2, sc.width, BLOCK_H);
      ctx.restore();
    }

    ctx.restore();

    // Combo text cue inside top corner
    if (comboRef.current >= 2) {
      ctx.fillStyle = '#FDE68A';
      ctx.font = '600 14px "IBM Plex Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`PERFECT ×${comboRef.current}`, 18, 28);
    }
  }, []);

  const resetGame = useCallback(() => {
    const baseBlock: Block = {
      x: WIDTH / 2 - BASE_WIDTH / 2,
      width: BASE_WIDTH,
      y: BASE_Y,
      color: colorAt(0),
    };
    stackRef.current = [baseBlock];
    activeRef.current = {
      x: 50,
      width: BASE_WIDTH,
      dir: 1,
      speed: 205,
      color: colorAt(1),
    };
    scrapsRef.current = [];
    cameraYRef.current = 0;
    targetCameraYRef.current = 0;
    scoreRef.current = 0;
    comboRef.current = 0;
    flashTimerRef.current = 0;
    lastFlashBlockRef.current = null;
    onScoreChange(0);
    drawScene();
  }, [drawScene, onScoreChange]);

  useEffect(() => {
    resetGame();
  }, [resetGame]);

  useEffect(() => {
    if (prevResetRef.current !== resetSignal) {
      prevResetRef.current = resetSignal;
      resetGame();
    }
  }, [resetGame, resetSignal]);

  const dropBlock = useCallback(() => {
    if (phase === 'IDLE') {
      onPhaseChange('PLAYING');
      return;
    }
    if (phase !== 'PLAYING') return;

    const top = stackRef.current[stackRef.current.length - 1];
    const active = activeRef.current;
    const activeY = BASE_Y - stackRef.current.length * BLOCK_H;

    const diff = active.x - top.x;
    const absDiff = Math.abs(diff);

    // Missed completely
    if (absDiff >= active.width) {
      scrapsRef.current.push({
        x: active.x,
        y: activeY,
        width: active.width,
        vy: -40,
        vx: active.dir * 85,
        angle: 0,
        vAngle: active.dir * 2.2,
        color: active.color,
      });
      sfx.gameOver(soundEnabled);
      onGameOver(scoreRef.current, `Stacked ${stackRef.current.length - 1} boxes`);
      return;
    }

    let placedX = active.x;
    let placedW = active.width;

    if (absDiff <= PERFECT_TOLERANCE) {
      // Perfect drop snaps cleanly and increments combo
      placedX = top.x;
      placedW = top.width;
      comboRef.current += 1;
      scoreRef.current += comboRef.current >= 2 ? 2 : 1;
      flashTimerRef.current = 0.45;
      lastFlashBlockRef.current = { x: placedX, y: activeY, width: placedW, color: active.color };
      sfx.perfect(soundEnabled);
    } else {
      comboRef.current = 0;
      const overlapStart = Math.max(active.x, top.x);
      const overlapEnd = Math.min(active.x + active.width, top.x + top.width);
      placedX = overlapStart;
      placedW = overlapEnd - overlapStart;

      // Spawn falling overhang scrap
      if (diff < 0) {
        scrapsRef.current.push({
          x: active.x,
          y: activeY,
          width: overlapStart - active.x,
          vy: -60,
          vx: -70,
          angle: 0,
          vAngle: -2.4,
          color: active.color,
        });
      } else {
        scrapsRef.current.push({
          x: overlapEnd,
          y: activeY,
          width: active.x + active.width - overlapEnd,
          vy: -60,
          vx: 70,
          angle: 0,
          vAngle: 2.4,
          color: active.color,
        });
      }
      scoreRef.current += 1;
      sfx.place(soundEnabled);
    }

    const newBlock: Block = { x: placedX, y: activeY, width: placedW, color: active.color };
    stackRef.current.push(newBlock);
    onScoreChange(scoreRef.current);

    // Camera pans up smoothly once stack exceeds 6 levels
    const stackLevels = stackRef.current.length;
    if (stackLevels > 6) {
      targetCameraYRef.current = (stackLevels - 6) * BLOCK_H;
    }

    const nextDir: 1 | -1 = stackLevels % 2 === 0 ? 1 : -1;
    const nextSpeed = Math.min(410, 205 + stackLevels * 7.5);
    activeRef.current = {
      x: nextDir === 1 ? 16 : WIDTH - placedW - 16,
      width: placedW,
      dir: nextDir,
      speed: nextSpeed,
      color: colorAt(stackLevels),
    };
  }, [onGameOver, onPhaseChange, onScoreChange, phase, soundEnabled]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space' && (phase === 'PLAYING' || phase === 'IDLE')) {
        e.preventDefault();
        dropBlock();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dropBlock, phase]);

  useEffect(() => {
    if (phase !== 'PLAYING') {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      lastTimeRef.current = 0;
      drawScene();
      return;
    }

    const loop = (now: number) => {
      if (!lastTimeRef.current) lastTimeRef.current = now;
      const dt = Math.min(0.05, (now - lastTimeRef.current) / 1000);
      lastTimeRef.current = now;

      // Slide active block
      const active = activeRef.current;
      active.x += active.dir * active.speed * dt;
      if (active.x <= 14) {
        active.x = 14;
        active.dir = 1;
      } else if (active.x + active.width >= WIDTH - 14) {
        active.x = WIDTH - 14 - active.width;
        active.dir = -1;
      }

      // Smooth camera interpolation
      cameraYRef.current += (targetCameraYRef.current - cameraYRef.current) * Math.min(1, dt * 7);

      if (flashTimerRef.current > 0) {
        flashTimerRef.current = Math.max(0, flashTimerRef.current - dt);
      }

      // Update falling scraps
      for (const sc of scrapsRef.current) {
        sc.vy += 900 * dt;
        sc.x += sc.vx * dt;
        sc.y += sc.vy * dt;
        sc.angle += sc.vAngle * dt;
      }
      scrapsRef.current = scrapsRef.current.filter((sc) => sc.y + cameraYRef.current < HEIGHT + 140);

      drawScene();
      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [drawScene, phase]);

  return (
    <div className="flex flex-col items-center justify-center w-full h-full bg-[#0B1120] p-4 sm:p-6 select-none">
      <div className="w-full max-w-[560px] flex items-center justify-between mb-3 text-xs text-slate-300">
        <span>Click the tower or press Space to drop a slab</span>
        <span>Within 5px = Perfect bonus</span>
      </div>
      <canvas
        ref={canvasRef}
        width={WIDTH}
        height={HEIGHT}
        onPointerDown={dropBlock}
        className="w-full max-w-[560px] aspect-[560/480] rounded-xl border border-white/10 shadow-2xl cursor-pointer touch-none"
      />
    </div>
  );
}
