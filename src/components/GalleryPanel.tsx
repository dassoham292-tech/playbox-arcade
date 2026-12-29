import { Download, Palette, Trash2 } from 'lucide-react';
import type { SavedDrawing } from '../types';

interface GalleryPanelProps {
  drawings: SavedDrawing[];
  loading: boolean;
  onDelete: (id: number) => void;
  onOpenPad: () => void;
}

export function GalleryPanel({ drawings, loading, onDelete, onOpenPad }: GalleryPanelProps) {
  const handleDownload = (d: SavedDrawing) => {
    const link = document.createElement('a');
    link.download = `${d.title.toLowerCase().replace(/\s+/g, '-') || 'sketch'}.png`;
    link.href = d.dataUrl;
    link.click();
  };

  return (
    <section id="gallery" className="scroll-mt-24">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827]">
            Drawing Gallery
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Sketches saved from the Drawing Pad to the Python backend.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenPad}
          className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-xs font-medium text-[#111827] hover:bg-slate-50 transition-colors self-start sm:self-auto whitespace-nowrap shrink-0 cursor-pointer"
        >
          Open Drawing Pad
        </button>
      </div>

      {loading ? (
        <div className="p-10 text-center text-sm text-slate-500 bg-white rounded-2xl border border-slate-200/90">
          Loading saved drawings...
        </div>
      ) : drawings.length === 0 ? (
        <div className="p-10 text-center bg-white rounded-2xl border border-slate-200/90">
          <Palette className="w-7 h-7 text-slate-300 mx-auto mb-2.5" />
          <p className="text-sm font-medium text-slate-700">Your gallery is empty</p>
          <p className="text-xs text-slate-500 mt-1">
            Switch to the Drawing Pad tab and click Save to Gallery to store your artwork here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {drawings.map((drawing) => (
            <article
              key={drawing.id}
              className="group bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-xs"
            >
              <div className="aspect-[720/440] bg-slate-100 border-b border-slate-100 overflow-hidden">
                <img
                  src={drawing.dataUrl}
                  alt={drawing.title}
                  className="w-full h-full object-contain bg-white"
                />
              </div>
              <div className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-[#111827] truncate">{drawing.title}</h3>
                  <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                    {new Date(drawing.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDownload(drawing)}
                    title="Download PNG"
                    className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#111827] cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(drawing.id)}
                    title="Delete drawing"
                    className="p-2 rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
