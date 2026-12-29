import { useCallback, useEffect, useRef, useState } from 'react';
import { sfx } from '../lib/audio';
import type { GameComponentProps } from '../types';

interface Floor {
  x: number; // offset relative to tower center or world x
  y: number;
  w: number;
  h: number;
  palette: FloorStyle;
  isGround?: boolean;
  isRoof?: boolean;
  swayOffset: number;
}

interface FloorStyle {
  wall: string;
  trim: string;
  window: string;
  awning: string;
}

const WIDTH = 600;
const HEIGHT = 480;
const FLOOR_W = 112;
const FLOOR_H = 56;
const GROUND_Y = HEIGHT - 48;
const MAX_LIVES = 3;

const STYLES: FloorStyle[] = [
  { wall: '#E5B58B', trim: '#9A5B32', window: '#FEF08A', awning: '#B91C1C' },
  { wall: '#D6CEB8', trim: '#6B6352', window: '#FDE68A', awning: '#047857' },
  { wall: '#C78A71', trim: '#7A432D', window: '#FEF3C7', awning: '#1D4ED8' },
  { wall: '#A8BFA8', trim: '#4F664F', window: '#FEF08A', awning: '#B45309' },
  { wall: '#DFC092', trim: '#8B622D', window: '#FFFBEB', awning: '#0F766E' },
];

export function HouseBuilderGame({
  phase,
  soundEnabled,
  onPhaseChange,
  onScoreChange,
  onGameOver,
  resetSignal,
}: GameComponentProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const floorsRef = useRef<Floor[]>([]);
  const livesRef = useRef(MAX_LIVES);
  const [livesUi, setLivesUi] = useState(MAX_LIVES);
  const [floorsUi, setFloorsUi] = useState(0);
  const scoreRef = useRef(0);
  const cameraYRef = useRef(0);
  const targetCameraYRef = useRef(0);
  const swingAngleRef = useRef(0);
  const swingTimeRef = useRef(0);
  const fallingRef = useRef<{
    x: number;
    y: number;
    vy: number;
    vx: number;
    angle: number;
    style: FloorStyle;
    isRoof: boolean;
    missed?: boolean;
  } | null>(null);
  const dustRef = useRef<{ x: number; y: number; vx: number; vy: number; life: number }[]>([]);
  const towerSwayRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef(0);
  const prevResetRef = useRef(resetSignal);

  const drawFloor = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      cx: number,
      topY: number,
      w: number,
      h: number,
      style: FloorStyle,
      isGround?: boolean,
      isRoof?: boolean,
      angle = 0,
    ) => {
      ctx.save();
      ctx.translate(cx, topY + h / 2);
      ctx.rotate(angle);
      const x = -w / 2;
      const y = -h / 2;

      if (isRoof) {
        // Cozy terracotta pitched roof cap
        ctx.fillStyle = '#B45309';
        ctx.beginPath();
        ctx.moveTo(x - 10, y + h);
        ctx.lineTo(0, y + 6);
        ctx.lineTo(x + w + 10, y + h);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // Chimney
        ctx.fillStyle = '#7C2D12';
        ctx.fillRect(w * 0.2, y + 8, 16, 26);
        ctx.fillStyle = '#57534E';
        ctx.fillRect(w * 0.2 - 3, y + 5, 22, 6);

        // Attic round window
        ctx.fillStyle = '#FEF08A';
        ctx.beginPath();
        ctx.arc(0, y + h * 0.64, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#78350F';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.restore();
        return;
      }

      // Main wall body
      ctx.fillStyle = style.wall;
      ctx.fillRect(x, y, w, h);

      // Cornice trim top & bottom
      ctx.fillStyle = style.trim;
      ctx.fillRect(x - 3, y, w + 6, 7);
      ctx.fillRect(x - 2, y + h - 6, w + 4, 6);

      if (isGround) {
        // Arched wooden entry door
        ctx.fillStyle = '#78350F';
        ctx.beginPath();
        ctx.roundRect(-16, y + 18, 32, h - 24, [16, 16, 0, 0]);
        ctx.fill();
        // Door knob
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(9, y + h - 18, 2.5, 0, Math.PI * 2);
        ctx.fill();
        // Side cozy lanterns/windows
        ctx.fillStyle = style.window;
        ctx.fillRect(x + 12, y + 20, 18, 22);
        ctx.fillRect(x + w - 30, y + 20, 18, 22);
        ctx.strokeStyle = style.trim;
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 12, y + 20, 18, 22);
        ctx.strokeRect(x + w - 30, y + 20, 18, 22);
      } else {
        // Twin glowing apartment windows + balcony railing
        const winPositions = [x + 16, x + w - 42];
        for (const wx of winPositions) {
          ctx.fillStyle = style.window;
          ctx.fillRect(wx, y + 15, 26, 26);
          ctx.strokeStyle = style.trim;
          ctx.lineWidth = 2;
          ctx.strokeRect(wx, y + 15, 26, 26);
          // Window mullions
          ctx.beginPath();
          ctx.moveTo(wx + 13, y + 15);
          ctx.lineTo(wx + 13, y + 41);
          ctx.moveTo(wx, y + 28);
          ctx.lineTo(wx + 26, y + 28);
          ctx.stroke();
          // Tiny window awning
          ctx.fillStyle = style.awning;
          ctx.fillRect(wx - 2, y + 12, 30, 6);
        }
        // Plant pot on sill
        ctx.fillStyle = '#15803D';
        ctx.beginPath();
        ctx.arc(x + w / 2, y + 36, 7, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#B45309';
        ctx.fillRect(x + w / 2 - 6, y + 36, 12, 7);
      }

      ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, y, w, h);

      ctx.restore();
    },
    [],
  );

  const drawScene = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Twilight indigo sky gradient matching cover art
    const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    sky.addColorStop(0, '#13213C');
    sky.addColorStop(0.6, '#264470');
    sky.addColorStop(1, '#4C6E91');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Stars
    ctx.fillStyle = 'rgba(254, 249, 195, 0.65)';
    const stars = [
      [60, 42], [140, 88], [230, 36], [350, 74], [470, 48], [540, 102],
      [92, 134], [412, 126], [510, 165], [185, 160],
    ];
    for (const [sx, sy] of stars) {
      ctx.beginPath();
      ctx.arc(sx, sy, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft clouds
    ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.beginPath();
    ctx.arc(105, 195, 36, 0, Math.PI * 2);
    ctx.arc(140, 185, 42, 0, Math.PI * 2);
    ctx.arc(180, 198, 30, 0, Math.PI * 2);
    ctx.arc(470, 210, 38, 0, Math.PI * 2);
    ctx.arc(510, 198, 44, 0, Math.PI * 2);
    ctx.fill();

    // Distant silhouette skyline
    ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
    const buildings = [
      [0, 315, 65, 170], [65, 345, 55, 140], [120, 295, 48, 190],
      [425, 305, 58, 180], [483, 338, 60, 145], [543, 288, 60, 195],
    ];
    for (const [bx, by, bw, bh] of buildings) {
      ctx.fillRect(bx, by, bw, bh);
    }

    const cam = cameraYRef.current;

    ctx.save();
    ctx.translate(0, cam);

    // Cobblestone foundation street
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, GROUND_Y, WIDTH, 90);
    ctx.fillStyle = '#64748B';
    ctx.fillRect(0, GROUND_Y, WIDTH, 8);

    // Stacked townhouse floors
    const swayAmp = Math.sin(towerSwayRef.current) * Math.min(8, Math.max(0, floorsRef.current.length - 2) * 0.9);
    floorsRef.current.forEach((f, idx) => {
      const sway = (idx / Math.max(1, floorsRef.current.length)) * swayAmp;
      drawFloor(ctx, f.x + sway, f.y, f.w, f.h, f.palette, f.isGround, f.isRoof);
    });

    // Dust puffs
    for (const p of dustRef.current) {
      ctx.fillStyle = `rgba(241, 245, 249, ${p.life})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4 + (1 - p.life) * 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Falling floor
    if (fallingRef.current) {
      const f = fallingRef.current;
      drawFloor(ctx, f.x, f.y, FLOOR_W, FLOOR_H, f.style, false, f.isRoof, f.angle);
    }

    ctx.restore();

    // Overhead crane arm (fixed to viewport top!)
    const pivotX = WIDTH / 2;
    const pivotY = 20;
    const cableLen = 78;
    const nextIsRoof = floorsRef.current.length > 0 && floorsRef.current.length % 7 === 0;
    const nextStyle = STYLES[floorsRef.current.length % STYLES.length];

    // Yellow crane mast
    ctx.fillStyle = '#EAB308';
    ctx.fillRect(WIDTH - 48, 22, 16, HEIGHT);
    ctx.fillRect(pivotX - 10, 14, WIDTH - pivotX - 24, 12);
    ctx.strokeStyle = '#713F12';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pivotX - 10, 14, WIDTH - pivotX - 24, 12);

    if (!fallingRef.current) {
      const hookX = pivotX + Math.sin(swingAngleRef.current) * 145;
      const hookY = pivotY + cableLen;

      // Cable
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(pivotX, 26);
      ctx.lineTo(hookX, hookY);
      ctx.stroke();

      // Hook block
      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(hookX - 10, hookY - 4, 20, 10);

      // Suspended floor
      drawFloor(
        ctx,
        hookX,
        hookY + 6,
        FLOOR_W,
        FLOOR_H,
        nextStyle,
        floorsRef.current.length === 0,
        nextIsRoof,
        swingAngleRef.current * 0.22,
      );
    }
  }, [drawFloor]);

  const resetGame = useCallback(() => {
    floorsRef.current = [];
    livesRef.current = MAX_LIVES;
    setLivesUi(MAX_LIVES);
    setFloorsUi(0);
    scoreRef.current = 0;
    cameraYRef.current = 0;
    targetCameraYRef.current = 0;
    swingAngleRef.current = 0;
    swingTimeRef.current = 0;
    fallingRef.current = null;
    dustRef.current = [];
    towerSwayRef.current = 0;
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

  const releaseFloor = useCallback(() => {
    if (phase === 'IDLE') {
      onPhaseChange('PLAYING');
      return;
    }
    if (phase !== 'PLAYING' || fallingRef.current) return;

    const pivotX = WIDTH / 2;
    const hookX = pivotX + Math.sin(swingAngleRef.current) * 145;
    const worldY = 104 - cameraYRef.current;
    const isRoof = floorsRef.current.length > 0 && floorsRef.current.length % 7 === 0;
    const style = STYLES[floorsRef.current.length % STYLES.length];

    fallingRef.current = {
      x: hookX,
      y: worldY,
      vy: 40,
      vx: Math.cos(swingAngleRef.current) * 35,
      angle: swingAngleRef.current * 0.2,
      style,
      isRoof,
    };
    sfx.click(soundEnabled);
  }, [onPhaseChange, phase, soundEnabled]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space' && (phase === 'PLAYING' || phase === 'IDLE')) {
        e.preventDefault();
        releaseFloor();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, releaseFloor]);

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

      const speed = 1.65 + Math.min(1.4, floorsRef.current.length * 0.08);
      swingTimeRef.current += dt * speed;
      swingAngleRef.current = Math.sin(swingTimeRef.current) * 0.92;
      towerSwayRef.current += dt * 1.9;

      // Update dust puffs
      for (const p of dustRef.current) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt * 1.9;
      }
      dustRef.current = dustRef.current.filter((p) => p.life > 0);

      // Update falling block
      const f = fallingRef.current;
      if (f) {
        f.vy += 860 * dt;
        f.y += f.vy * dt;
        if (f.missed) {
          f.x += f.vx * dt;
          f.angle += dt * 2.5;
          if (f.y + cameraYRef.current > HEIGHT + 140) {
            fallingRef.current = null;
            if (livesRef.current <= 0) {
              sfx.gameOver(soundEnabled);
              onGameOver(scoreRef.current, `Built ${floorsRef.current.length} townhouse floors`);
              drawScene();
              return;
            }
          }
        } else {
          f.angle *= 0.88;
          const prevFloor = floorsRef.current[floorsRef.current.length - 1];
          const landY = prevFloor ? prevFloor.y - FLOOR_H : GROUND_Y - FLOOR_H;

          if (f.y >= landY) {
            const targetX = prevFloor ? prevFloor.x : WIDTH / 2;
            const offset = Math.abs(f.x - targetX);

            if (prevFloor && offset > FLOOR_W * 0.62) {
              // Missed tower — topple off
              f.missed = true;
              f.vx = f.x < targetX ? -130 : 130;
              f.vy = -120;
              livesRef.current = Math.max(0, livesRef.current - 1);
              setLivesUi(livesRef.current);
              sfx.thud(soundEnabled);
            } else {
              // Landed cleanly!
              const isPerfect = offset <= 10;
              const snappedX = isPerfect ? targetX : f.x;
              floorsRef.current.push({
                x: snappedX,
                y: landY,
                w: FLOOR_W,
                h: FLOOR_H,
                palette: f.style,
                isGround: !prevFloor,
                isRoof: f.isRoof,
                swayOffset: 0,
              });
              setFloorsUi(floorsRef.current.length);
              fallingRef.current = null;

              const pts = isPerfect ? 25 : 10;
              scoreRef.current += pts;
              onScoreChange(scoreRef.current);

              if (isPerfect) {
                sfx.perfect(soundEnabled);
              } else {
                sfx.thud(soundEnabled);
              }

              // Dust burst at seam
              for (let i = 0; i < 8; i++) {
                dustRef.current.push({
                  x: snappedX + (Math.random() - 0.5) * FLOOR_W,
                  y: landY + FLOOR_H,
                  vx: (Math.random() - 0.5) * 90,
                  vy: -20 - Math.random() * 45,
                  life: 0.85,
                });
              }

              // Smooth camera lift after 3 floors
              if (floorsRef.current.length >= 3) {
                targetCameraYRef.current = (floorsRef.current.length - 2) * FLOOR_H;
              }
            }
          }
        }
      }

      cameraYRef.current += (targetCameraYRef.current - cameraYRef.current) * Math.min(1, dt * 4.5);

      drawScene();
      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [drawScene, onGameOver, onScoreChange, phase, soundEnabled]);

  return (
    <div className="flex flex-col items-center justify-center w-full h-full bg-[#0F172A] p-4 sm:p-6 select-none">
      <div className="w-full max-w-[600px] flex items-center justify-between mb-3 text-xs text-slate-300">
        <span>Click or press Space to drop floor from the crane</span>
        <span className="font-mono tabular-nums">
          Floors: <strong className="text-white">{floorsUi}</strong> · Lives:{' '}
          <strong className="text-[#F59E0B]">{livesUi}/{MAX_LIVES}</strong>
        </span>
      </div>
      <canvas
        ref={canvasRef}
        width={WIDTH}
        height={HEIGHT}
        onPointerDown={releaseFloor}
        className="w-full max-w-[600px] aspect-[600/480] rounded-xl border border-white/10 shadow-2xl cursor-pointer touch-none"
      />
    </div>
  );
}
