import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brush,
  Circle,
  Download,
  Eraser,
  Minus,
  Pencil,
  Redo2,
  Save,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import { saveDrawing } from '../lib/api';
import { sfx } from '../lib/audio';
import type { GameComponentProps } from '../types';

type Tool = 'brush' | 'pencil' | 'eraser' | 'line' | 'rect' | 'circle';
type PaperTemplate = 'blank' | 'grid' | 'dots' | 'cream';

const CANVAS_W = 720;
const CANVAS_H = 440;

const COLORS = [
  '#111827',
  '#374151',
  '#2563EB',
  '#0D9488',
  '#059669',
  '#D97706',
  '#DC2626',
  '#9333EA',
  '#EC4899',
  '#F59E0B',
];

function paintTemplateBackground(ctx: CanvasRenderingContext2D, template: PaperTemplate) {
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = template === 'cream' ? '#FAF5E8' : '#FFFFFF';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  if (template === 'grid') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    for (let x = 24; x < CANVAS_W; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_H);
      ctx.stroke();
    }
    for (let y = 24; y < CANVAS_H; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(CANVAS_W, y);
      ctx.stroke();
    }
  } else if (template === 'dots') {
    ctx.fillStyle = 'rgba(100, 116, 139, 0.35)';
    for (let y = 24; y < CANVAS_H; y += 24) {
      for (let x = 24; x < CANVAS_W; x += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

export function DrawingPadGame({
  phase,
  soundEnabled,
  onPhaseChange,
  onScoreChange,
  resetSignal,
  onDrawingSaved,
}: GameComponentProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<Tool>('brush');
  const [color, setColor] = useState('#2563EB');
  const [size, setSize] = useState(6);
  const [template, setTemplate] = useState<PaperTemplate>('blank');
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);
  const strokeCountRef = useRef(0);

  const drawingRef = useRef(false);
  const startPtRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const snapshotRef = useRef<ImageData | null>(null);
  const historyRef = useRef<ImageData[]>([]);
  const redoRef = useRef<ImageData[]>([]);
  const prevResetRef = useRef(resetSignal);

  const pushHistory = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    historyRef.current.push(ctx.getImageData(0, 0, CANVAS_W, CANVAS_H));
    if (historyRef.current.length > 25) historyRef.current.shift();
    redoRef.current = [];
  }, []);

  const clearCanvas = useCallback(
    (tmpl: PaperTemplate = template) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      paintTemplateBackground(ctx, tmpl);
      historyRef.current = [ctx.getImageData(0, 0, CANVAS_W, CANVAS_H)];
      redoRef.current = [];
      strokeCountRef.current = 0;
      setStrokeCount(0);
      onScoreChange(0);
      setSaveMessage(null);
    },
    [onScoreChange, template],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    paintTemplateBackground(ctx, 'blank');
    historyRef.current = [ctx.getImageData(0, 0, CANVAS_W, CANVAS_H)];
  }, []);

  useEffect(() => {
    if (prevResetRef.current !== resetSignal) {
      prevResetRef.current = resetSignal;
      clearCanvas(template);
    }
  }, [clearCanvas, resetSignal, template]);

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_W,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_H,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (phase === 'PAUSED') return;
    if (phase === 'IDLE') onPhaseChange('PLAYING');
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.setPointerCapture(e.pointerId);
    const pt = getCoords(e);
    drawingRef.current = true;
    startPtRef.current = pt;
    snapshotRef.current = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);

    if (tool === 'brush' || tool === 'pencil' || tool === 'eraser') {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle =
        tool === 'eraser' ? (template === 'cream' ? '#FAF5E8' : '#FFFFFF') : color;
      ctx.lineWidth = tool === 'pencil' ? Math.max(1.5, size * 0.45) : size;
      ctx.globalAlpha = tool === 'pencil' ? 0.78 : 1;
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(pt.x + 0.1, pt.y + 0.1);
      ctx.stroke();
      ctx.restore();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const pt = getCoords(e);
    if (tool === 'brush' || tool === 'pencil' || tool === 'eraser') {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle =
        tool === 'eraser' ? (template === 'cream' ? '#FAF5E8' : '#FFFFFF') : color;
      ctx.lineWidth = tool === 'pencil' ? Math.max(1.5, size * 0.45) : size;
      ctx.globalAlpha = tool === 'pencil' ? 0.78 : 1;
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      ctx.restore();
    } else if (snapshotRef.current) {
      ctx.putImageData(snapshotRef.current, 0, 0);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const sx = startPtRef.current.x;
      const sy = startPtRef.current.y;
      ctx.beginPath();
      if (tool === 'line') {
        ctx.moveTo(sx, sy);
        ctx.lineTo(pt.x, pt.y);
      } else if (tool === 'rect') {
        ctx.rect(sx, sy, pt.x - sx, pt.y - sy);
      } else if (tool === 'circle') {
        const rx = (pt.x - sx) / 2;
        const ry = (pt.y - sy) / 2;
        ctx.ellipse(sx + rx, sy + ry, Math.abs(rx), Math.abs(ry), 0, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.restore();
    }
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    snapshotRef.current = null;
    pushHistory();
    const next = strokeCountRef.current + 1;
    strokeCountRef.current = next;
    setStrokeCount(next);
    onScoreChange(next);
  };

  const handleUndo = () => {
    const canvas = canvasRef.current;
    if (!canvas || historyRef.current.length <= 1) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const popped = historyRef.current.pop()!;
    redoRef.current.push(popped);
    ctx.putImageData(historyRef.current[historyRef.current.length - 1], 0, 0);
    sfx.click(soundEnabled);
  };

  const handleRedo = () => {
    const canvas = canvasRef.current;
    if (!canvas || redoRef.current.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const next = redoRef.current.pop()!;
    historyRef.current.push(next);
    ctx.putImageData(next, 0, 0);
    sfx.click(soundEnabled);
  };

  const handleTemplateChange = (next: PaperTemplate) => {
    setTemplate(next);
    clearCanvas(next);
    sfx.click(soundEnabled);
  };

  const handleDownload = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `${(title.trim() || 'playbox-sketch').toLowerCase().replace(/\s+/g, '-')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    sfx.score(soundEnabled);
  };

  const handleSave = async () => {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    setSaveMessage(null);
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const saved = await saveDrawing(title.trim() || 'Untitled Sketch', dataUrl);
      setTitle('');
      setSaveMessage('Saved to Gallery');
      sfx.perfect(soundEnabled);
      onDrawingSaved?.(saved);
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const tools: { id: Tool; label: string; icon: typeof Brush }[] = [
    { id: 'brush', label: 'Brush', icon: Brush },
    { id: 'pencil', label: 'Pencil', icon: Pencil },
    { id: 'eraser', label: 'Eraser', icon: Eraser },
    { id: 'line', label: 'Line', icon: Minus },
    { id: 'rect', label: 'Box', icon: Square },
    { id: 'circle', label: 'Oval', icon: Circle },
  ];

  return (
    <div className="flex flex-col w-full h-full bg-[#ECEFF3] text-[#111827] p-4 sm:p-5 select-none">
      {/* Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-slate-300/70">
        <div className="flex flex-wrap items-center gap-1">
          {tools.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTool(id)}
              title={label}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tool === id
                  ? 'bg-[#111827] text-white'
                  : 'bg-white text-slate-700 hover:bg-slate-200/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {(['blank', 'dots', 'grid', 'cream'] as PaperTemplate[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => handleTemplateChange(t)}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                template === t
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Color swatches + size + actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            {COLORS.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => {
                  setColor(swatch);
                  if (tool === 'eraser') setTool('brush');
                }}
                aria-label={`Color ${swatch}`}
                style={{ backgroundColor: swatch }}
                className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                  color === swatch && tool !== 'eraser'
                    ? 'ring-2 ring-offset-2 ring-[#2563EB] scale-110'
                    : 'hover:scale-105'
                }`}
              />
            ))}
          </div>
          <label className="flex items-center gap-2 ml-2 text-xs text-slate-600 font-mono tabular-nums">
            <span>Size {size}px</span>
            <input
              type="range"
              min={2}
              max={28}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="w-20 accent-[#2563EB] cursor-pointer"
            />
          </label>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            title="Undo"
            className="p-2 rounded-lg bg-white text-slate-700 hover:bg-slate-200/80 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            title="Redo"
            className="p-2 rounded-lg bg-white text-slate-700 hover:bg-slate-200/80 cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => clearCanvas(template)}
            title="Clear canvas"
            className="p-2 rounded-lg bg-white text-slate-700 hover:bg-red-50 hover:text-red-600 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-slate-700 text-xs font-medium hover:bg-slate-200/80 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      {/* Canvas Surface */}
      <div className="relative flex-1 flex items-center justify-center min-h-[280px]">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className={`w-full max-w-[720px] aspect-[720/440] rounded-xl bg-white shadow-md border border-slate-300 touch-none ${
            phase === 'PAUSED' ? 'cursor-not-allowed opacity-90' : 'cursor-crosshair'
          }`}
        />
      </div>

      {/* Save to Python SQLite Gallery bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 mt-3 border-t border-slate-300/70">
        <div className="flex items-center gap-2 text-xs text-slate-600 tabular-nums">
          <span>Strokes: <strong className="text-slate-900">{strokeCount}</strong></span>
          {saveMessage && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#0F766E]">{saveMessage}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Sketch title..."
            maxLength={48}
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB] w-44"
          />
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F766E] text-white text-xs font-medium hover:bg-[#115E59] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save to Gallery'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
