import React, { useEffect, useRef, useState } from 'react';
import {
  Columns2,
  Eraser,
  Hand,
  Maximize2,
  Paintbrush,
  Redo2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { BrushStroke } from '../utils/cutoutEngine';
import { mapOutputToSource, type FrameLayout } from '../utils/studioEffects';

export type StudioTool = 'move' | 'erase' | 'restore';
export type BackdropStyle = 'checker' | 'cream' | 'blush' | 'dark';

interface CutoutCanvasProps {
  sourceImageData: ImageData;
  compareSourceImageData: ImageData;
  resultImageData: ImageData;
  frameLayout: FrameLayout;
  frameLabel: string | null;
  activeTool: StudioTool;
  onToolChange: (tool: StudioTool) => void;
  brushSize: number;
  onBrushSizeChange: (size: number) => void;
  brushSoftness: 'hard' | 'soft';
  onBrushSoftnessChange: (softness: 'hard' | 'soft') => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onStrokeStart: () => void;
  onStrokeSegment: (stroke: BrushStroke) => void;
  onStrokeEnd: () => void;
  isProcessing: boolean;
  processingLabel: string;
  processingProgress?: number;
  transparentRatio: number;
  historyDepth: number;
  upscaleLabel: string;
  onDropNewFile: (file: File) => void;
}

export function CutoutCanvas({
  sourceImageData,
  compareSourceImageData,
  resultImageData,
  frameLayout,
  frameLabel,
  activeTool,
  onToolChange,
  brushSize,
  onBrushSizeChange,
  brushSoftness,
  onBrushSoftnessChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onStrokeStart,
  onStrokeSegment,
  onStrokeEnd,
  isProcessing,
  processingLabel,
  processingProgress,
  transparentRatio,
  historyDepth,
  upscaleLabel,
  onDropNewFile,
}: CutoutCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cutoutCanvasRef = useRef<HTMLCanvasElement>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement>(null);

  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [backdrop, setBackdrop] = useState<BackdropStyle>('checker');
  const [compareMode, setCompareMode] = useState(false);
  const [compareSplit, setCompareSplit] = useState(50);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number; visible: boolean }>({
    x: 0,
    y: 0,
    visible: false,
  });

  const isDrawingRef = useRef(false);
  const lastImgPtRef = useRef<{ x: number; y: number } | null>(null);
  const isPanningRef = useRef(false);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number }>({
    x: 0,
    y: 0,
    panX: 0,
    panY: 0,
  });

  // Paint result cutout onto main canvas whenever resultImageData updates
  useEffect(() => {
    const canvas = cutoutCanvasRef.current;
    if (!canvas) return;
    if (canvas.width !== resultImageData.width || canvas.height !== resultImageData.height) {
      canvas.width = resultImageData.width;
      canvas.height = resultImageData.height;
    }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.putImageData(resultImageData, 0, 0);
    }
  }, [resultImageData]);

  // Paint frame-aligned original image onto compare layer when compareMode is toggled on
  useEffect(() => {
    if (!compareMode) return;
    const canvas = sourceCanvasRef.current;
    if (!canvas) return;
    if (
      canvas.width !== compareSourceImageData.width ||
      canvas.height !== compareSourceImageData.height
    ) {
      canvas.width = compareSourceImageData.width;
      canvas.height = compareSourceImageData.height;
    }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.putImageData(compareSourceImageData, 0, 0);
    }
  }, [compareMode, compareSourceImageData]);

  // Reset pan/zoom when a new image loads
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [sourceImageData.width, sourceImageData.height]);

  const getImageCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const canvas = cutoutCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    // Map CSS pointer position -> framed output space -> original working mask coordinates
    const outX = ((clientX - rect.left) / rect.width) * frameLayout.outputWidth;
    const outY = ((clientY - rect.top) / rect.height) * frameLayout.outputHeight;
    return mapOutputToSource(outX, outY, frameLayout);
  };

  const getVisualBrushDiameter = (): number => {
    const canvas = cutoutCanvasRef.current;
    if (!canvas) return brushSize;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return brushSize;
    const scaleRatio = rect.width / Math.max(1, frameLayout.outputWidth);
    return Math.max(8, brushSize * 2 * scaleRatio);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isProcessing || compareMode) return;
    if ((e.target as HTMLElement).closest('button, input, label')) return;

    e.currentTarget.setPointerCapture(e.pointerId);

    if (activeTool === 'move') {
      isPanningRef.current = true;
      panStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: pan.x,
        panY: pan.y,
      };
      return;
    }

    const pt = getImageCoords(e.clientX, e.clientY);
    if (!pt) return;
    isDrawingRef.current = true;
    lastImgPtRef.current = pt;
    onStrokeStart();
    onStrokeSegment({
      x0: pt.x,
      y0: pt.y,
      x1: pt.x,
      y1: pt.y,
      radius: brushSize,
      softness: brushSoftness,
      mode: activeTool,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const stageRect = containerRef.current?.getBoundingClientRect();
    if (stageRect) {
      setCursorPos({
        x: e.clientX - stageRect.left,
        y: e.clientY - stageRect.top,
        visible: activeTool !== 'move' && !compareMode,
      });
    }

    if (isPanningRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      setPan({ x: panStartRef.current.panX + dx, y: panStartRef.current.panY + dy });
      return;
    }

    if (!isDrawingRef.current || activeTool === 'move') return;
    const pt = getImageCoords(e.clientX, e.clientY);
    if (!pt || !lastImgPtRef.current) return;

    onStrokeSegment({
      x0: lastImgPtRef.current.x,
      y0: lastImgPtRef.current.y,
      x1: pt.x,
      y1: pt.y,
      radius: brushSize,
      softness: brushSoftness,
      mode: activeTool,
    });
    lastImgPtRef.current = pt;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (isPanningRef.current) {
      isPanningRef.current = false;
    }
    if (isDrawingRef.current) {
      isDrawingRef.current = false;
      lastImgPtRef.current = null;
      onStrokeEnd();
    }
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const backdropClass =
    backdrop === 'checker'
      ? 'checker-board'
      : backdrop === 'cream'
      ? 'bg-[#FBEBDA]'
      : backdrop === 'blush'
      ? 'bg-[#F8BED7]'
      : 'bg-[#2B211A]';

  const brushDiameterPx = getVisualBrushDiameter();

  return (
    <div
      className="relative flex flex-col rounded-[28px] bg-[#FFFDF9] border border-[#E6D6C7] overflow-hidden min-h-[540px] lg:min-h-[680px]"
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file) onDropNewFile(file);
      }}
    >
      {/* Top Subtle Canvas Bar: Backdrop Swatches + Output Dimensions */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#EFE3D7] bg-[#FFFDF9]">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-[#7A614C] mr-1">Preview</span>
          {(
            [
              { id: 'checker', label: 'Transparent checkerboard', style: 'checker-board border-[#C092AD]' },
              { id: 'cream', label: 'Cream backdrop', style: 'bg-[#FBEBDA] border-[#D7C3B0]' },
              { id: 'blush', label: 'Blush backdrop', style: 'bg-[#F8BED7] border-[#C092AD]' },
              { id: 'dark', label: 'Dark ink backdrop', style: 'bg-[#2B211A] border-[#2B211A]' },
            ] as const
          ).map((swatch) => (
            <button
              key={swatch.id}
              type="button"
              onClick={() => setBackdrop(swatch.id)}
              aria-label={swatch.label}
              aria-pressed={backdrop === swatch.id}
              className={`w-6 h-6 rounded-full border transition-transform cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B] ${
                swatch.style
              } ${backdrop === swatch.id ? 'ring-2 ring-[#2B211A] ring-offset-2 scale-105' : 'opacity-80 hover:opacity-100'}`}
            />
          ))}
        </div>

        <div className="flex items-center gap-2.5 text-xs text-[#7A614C] font-mono tabular-nums">
          <span>
            {resultImageData.width} × {resultImageData.height} px
          </span>
          {frameLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span>{frameLabel}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>{upscaleLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{Math.round(transparentRatio * 100)}% cleared</span>
        </div>
      </div>

      {/* Interactive Viewport Stage */}
      <div
        ref={containerRef}
        data-testid="cutout-stage"
        data-active-tool={activeTool}
        data-transparent-ratio={transparentRatio.toFixed(4)}
        data-output-width={resultImageData.width}
        data-output-height={resultImageData.height}
        data-history-depth={historyDepth}
        data-frame-label={frameLabel ?? 'Original'}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => setCursorPos((p) => ({ ...p, visible: false }))}
        className={`relative flex-1 flex items-center justify-center overflow-hidden select-none touch-none p-6 pb-24 ${backdropClass} ${
          activeTool === 'move' ? 'cursor-grab active:cursor-grabbing' : 'cursor-none'
        }`}
      >
        <div
          className="relative flex items-center justify-center"
          style={
            zoom !== 1 || pan.x !== 0 || pan.y !== 0
              ? {
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  transformOrigin: 'center center',
                  transition: isPanningRef.current
                    ? 'none'
                    : 'transform 120ms cubic-bezier(0.16, 1, 0.3, 1)',
                }
              : undefined
          }
        >
          {/* Main Cutout Canvas */}
          <canvas
            ref={cutoutCanvasRef}
            data-testid="cutout-canvas"
            className="max-w-full max-h-[460px] lg:max-h-[520px] w-auto h-auto object-contain block"
          />

          {/* Before/After Compare Overlay */}
          {compareMode && (
            <>
              <div
                className="absolute inset-0 overflow-hidden pointer-events-none"
                style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
              >
                <canvas
                  ref={sourceCanvasRef}
                  className="w-full h-full object-contain block"
                />
              </div>
              <div
                className="absolute top-0 bottom-0 w-[2px] bg-[#2B211A] pointer-events-none"
                style={{ left: `${compareSplit}%` }}
              >
                <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 px-2 py-1 rounded-full bg-[#2B211A] text-[#FFFDF9] text-[10px] font-mono whitespace-nowrap">
                  Before | After
                </div>
              </div>
            </>
          )}
        </div>

        {/* Compare Split Slider (accessible keyboard + mouse control when Compare is active) */}
        {compareMode && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-3 rounded-full bg-[#FFFDF9]/95 border border-[#E6D6C7] px-4 py-1.5 shadow-sm">
            <label htmlFor="compare-split-range" className="text-xs font-medium text-[#5E4B3C] whitespace-nowrap">
              Original
            </label>
            <input
              id="compare-split-range"
              type="range"
              min={0}
              max={100}
              value={compareSplit}
              onChange={(e) => setCompareSplit(Number(e.target.value))}
              aria-label="Compare before and after split"
              className="ziscor-slider w-32"
            />
            <span className="text-xs font-medium text-[#5E4B3C] whitespace-nowrap">Cutout</span>
          </div>
        )}

        {/* Custom Live Brush Cursor Ring */}
        {cursorPos.visible && !isProcessing && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute rounded-full border-2 z-20"
            style={{
              width: `${brushDiameterPx}px`,
              height: `${brushDiameterPx}px`,
              left: `${cursorPos.x - brushDiameterPx / 2}px`,
              top: `${cursorPos.y - brushDiameterPx / 2}px`,
              borderColor: activeTool === 'erase' ? '#2B211A' : '#92745B',
              backgroundColor:
                activeTool === 'erase'
                  ? 'rgba(248, 190, 215, 0.32)'
                  : 'rgba(192, 146, 173, 0.30)',
            }}
          />
        )}

        {/* Processing Overlay */}
        {isProcessing && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-30 bg-[#FBEBDA]/78 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <div className="rounded-2xl bg-[#FFFDF9] border border-[#E6D6C7] px-6 py-4 min-w-[240px] max-w-xs shadow-sm space-y-2.5">
              <div className="flex items-center gap-3">
                <span className="w-4 h-4 rounded-full border-2 border-[#C092AD] border-t-[#2B211A] animate-spin shrink-0" />
                <span className="text-sm font-medium text-[#2B211A]">{processingLabel}</span>
              </div>
              {typeof processingProgress === 'number' && processingProgress > 0 && (
                <div className="w-full h-1.5 rounded-full bg-[#EFE3D7] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#92745B] transition-all duration-200"
                    style={{ width: `${Math.min(100, Math.max(4, processingProgress))}%` }}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Floating Bottom Studio Dock (single-row on desktop, compact wrap on mobile) */}
        <div
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)] rounded-2xl bg-[#FFFDF9]/96 border border-[#E2D1C1] shadow-[0_8px_28px_rgba(43,33,26,0.09)] px-2 py-1.5 flex flex-wrap md:flex-nowrap items-center justify-center gap-1.5"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {/* Tool Mode Segmented Group */}
          <div className="flex items-center gap-0.5 bg-[#FBEBDA]/80 p-0.5 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => {
                setCompareMode(false);
                onToolChange('move');
              }}
              aria-pressed={activeTool === 'move' && !compareMode}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTool === 'move' && !compareMode
                  ? 'bg-[#2B211A] text-[#FFFDF9]'
                  : 'text-[#5E4B3C] hover:text-[#2B211A]'
              }`}
            >
              <Hand className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Move</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCompareMode(false);
                onToolChange('erase');
              }}
              aria-pressed={activeTool === 'erase' && !compareMode}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTool === 'erase' && !compareMode
                  ? 'bg-[#F8BED7] text-[#2B211A]'
                  : 'text-[#5E4B3C] hover:text-[#2B211A]'
              }`}
            >
              <Eraser className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Erase</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCompareMode(false);
                onToolChange('restore');
              }}
              aria-pressed={activeTool === 'restore' && !compareMode}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTool === 'restore' && !compareMode
                  ? 'bg-[#C092AD] text-[#2B211A]'
                  : 'text-[#5E4B3C] hover:text-[#2B211A]'
              }`}
            >
              <Paintbrush className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Restore</span>
            </button>
          </div>

          {/* Inline Brush Controls when Erase or Restore is active */}
          {activeTool !== 'move' && !compareMode && (
            <div className="flex items-center gap-2 px-2 border-l border-[#EFE3D7] shrink-0">
              <label htmlFor="brush-size-slider" className="text-[11px] font-medium text-[#7A614C] whitespace-nowrap">
                Size
              </label>
              <input
                id="brush-size-slider"
                type="range"
                min={6}
                max={96}
                value={brushSize}
                onChange={(e) => onBrushSizeChange(Number(e.target.value))}
                aria-label="Brush size"
                className="ziscor-slider w-16 lg:w-20"
              />
              <span className="font-mono text-[11px] text-[#5E4B3C] w-6 text-right tabular-nums">
                {brushSize}
              </span>
              <button
                type="button"
                onClick={() => onBrushSoftnessChange(brushSoftness === 'soft' ? 'hard' : 'soft')}
                className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-[#FBEBDA] text-[#2B211A] hover:bg-[#F8BED7]/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                aria-label="Toggle brush edge softness"
              >
                {brushSoftness === 'soft' ? 'Soft' : 'Hard'}
              </button>
            </div>
          )}

          {/* Undo / Redo */}
          <div className="flex items-center gap-0.5 pl-1.5 border-l border-[#EFE3D7] shrink-0">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Undo last edit"
              className="p-1.5 rounded-lg text-[#2B211A] hover:bg-[#FBEBDA] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Undo2 className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="Redo edit"
              className="p-1.5 rounded-lg text-[#2B211A] hover:bg-[#FBEBDA] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Redo2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Zoom */}
          <div className="hidden lg:flex items-center gap-0.5 pl-1.5 border-l border-[#EFE3D7] shrink-0">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              aria-label="Zoom out"
              className="p-1.5 rounded-lg text-[#2B211A] hover:bg-[#FBEBDA] transition-colors cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              aria-label="Reset zoom to 100%"
              className="px-1 py-1 rounded-lg font-mono text-[11px] text-[#5E4B3C] hover:bg-[#FBEBDA] tabular-nums whitespace-nowrap cursor-pointer"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              aria-label="Zoom in"
              className="p-1.5 rounded-lg text-[#2B211A] hover:bg-[#FBEBDA] transition-colors cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleResetView}
              aria-label="Fit canvas to view"
              className="p-1.5 rounded-lg text-[#2B211A] hover:bg-[#FBEBDA] transition-colors cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Compare */}
          <div className="pl-1.5 border-l border-[#EFE3D7] shrink-0">
            <button
              type="button"
              onClick={() => setCompareMode((c) => !c)}
              aria-pressed={compareMode}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                compareMode
                  ? 'bg-[#2B211A] text-[#FFFDF9]'
                  : 'text-[#5E4B3C] hover:bg-[#FBEBDA] hover:text-[#2B211A]'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Compare</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
