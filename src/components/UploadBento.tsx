import React, { useState } from 'react';
import { ArrowUpRight, Eraser, RefreshCw, Sparkles, Upload } from 'lucide-react';
import { STUDIO_SAMPLES, type StudioSample } from '../data/samples';

interface UploadBentoProps {
  onSelectFile: (file: File) => void;
  onSelectSample: (sample: StudioSample) => void;
  onTriggerFilePicker: () => void;
  onOpenUpscaler: () => void;
  onDropUpscaleFile: (file: File) => void;
  errorMessage: string | null;
  onDismissError: () => void;
}

export function UploadBento({
  onSelectFile,
  onSelectSample,
  onTriggerFilePicker,
  onOpenUpscaler,
  onDropUpscaleFile,
  errorMessage,
  onDismissError,
}: UploadBentoProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [isUpscalerDragging, setIsUpscalerDragging] = useState(false);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onSelectFile(file);
    }
  };

  const handleUpscalerDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isUpscalerDragging) setIsUpscalerDragging(true);
  };

  const handleUpscalerDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsUpscalerDragging(false);
    }
  };

  const handleUpscalerDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsUpscalerDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onDropUpscaleFile(file);
    }
  };

  return (
    <main className="w-full max-w-[1360px] mx-auto px-5 sm:px-8 pb-12 pt-2">
      {errorMessage && (
        <div
          role="alert"
          className="mb-6 flex items-center justify-between gap-4 rounded-2xl bg-[#FFFDF9] border border-[#C092AD] px-5 py-3.5 text-sm text-[#2B211A]"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={onDismissError}
            className="text-xs font-semibold text-[#92745B] hover:text-[#2B211A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Primary Asymmetric Editorial Bento Grid */}
      <section
        aria-label="Upload workspace"
        className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch"
      >
        {/* Left Dominant Focal Card: Dropzone & Headline */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`lg:col-span-8 rounded-[28px] bg-[#FFFDF9] p-7 sm:p-10 flex flex-col justify-between transition-all duration-200 border ${
            isDragging
              ? 'border-[#92745B] ring-4 ring-[#F8BED7]/70 scale-[0.995]'
              : 'border-[#E6D6C7]'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <p className="text-xs font-medium tracking-[0.04em] text-[#7A614C]">
              Transparent PNG Studio · Instant Local Cutout
            </p>
            <span className="font-mono text-xs text-[#92745B] tabular-nums shrink-0">
              (01)
            </span>
          </div>

          <div className="my-8 sm:my-10 max-w-xl">
            <h1
              className="font-display text-4xl sm:text-[52px] font-semibold leading-[1.04] tracking-[-0.03em] text-[#2B211A]"
              style={{ textWrap: 'balance' }}
            >
              Remove any background. Export a crisp PNG.
            </h1>
            <p className="mt-4 text-[15px] leading-relaxed text-[#5E4B3C] max-w-lg">
              Upload a photo for immediate cutout extraction. Retry alternate passes,
              erase stray edges by hand, and upscale up to 4× before downloading.
            </p>
          </div>

          {/* Interactive Drop Target */}
          <div
            className={`rounded-2xl border border-dashed p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5 transition-colors duration-150 ${
              isDragging
                ? 'border-[#92745B] bg-[#F8BED7]/25'
                : 'border-[#C092AD] bg-[#FBEBDA]/45'
            }`}
          >
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-[#F8BED7] text-[#2B211A] flex items-center justify-center shrink-0">
                <Upload className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#2B211A]">
                  {isDragging ? 'Release to remove background' : 'Drop an image here, or paste from clipboard'}
                </p>
                <p className="mt-1 text-xs text-[#7A614C]">
                  PNG · JPG · WebP · Up to 15 MB
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onTriggerFilePicker}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-[#2B211A] text-[#FFFDF9] text-sm font-semibold hover:bg-[#92745B] active:scale-[0.98] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B]"
            >
              <span>Select Photo</span>
              <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Right Palette-Driven Editorial Stack */}
        <div className="lg:col-span-4 flex flex-col gap-5">
          {/* Card A: Blush Pink (#F8BED7) — Retry + Manual Erase */}
          <div className="flex-1 rounded-[28px] bg-[#F8BED7] p-7 flex flex-col justify-between text-[#2B211A]">
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 rounded-full bg-[#FFFDF9]/85 flex items-center justify-center text-[#2B211A]">
                <Eraser className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="font-mono text-xs text-[#2B211A]/70 tabular-nums">(02)</span>
            </div>

            <div className="mt-8">
              <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] leading-tight">
                Retry passes &amp; manual erase
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[#2B211A]/80">
                Not happy with the first cut? Cycle through four extraction strategies or
                brush away edges manually with undo and restore.
              </p>
            </div>

            <div className="mt-6 pt-4 border-t border-[#2B211A]/12 flex items-center gap-4 text-xs font-medium text-[#2B211A]/85">
              <span className="inline-flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                4 Cutout Passes
              </span>
              <span aria-hidden="true">·</span>
              <span>Soft &amp; Hard Brush</span>
            </div>
          </div>

          {/* Card B: Dusty Mauve (#C092AD) — Interactive 2x / 4x Upscaler Dropzone & Launcher */}
          <div
            id="upscaler-info"
            role="button"
            tabIndex={0}
            onClick={onOpenUpscaler}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onOpenUpscaler();
              }
            }}
            onDragOver={handleUpscalerDragOver}
            onDragLeave={handleUpscalerDragLeave}
            onDrop={handleUpscalerDrop}
            aria-label="Open 2× and 4× image upscaler menu, or drop an image here to upscale"
            className={`group flex-1 text-left rounded-[28px] bg-[#C092AD] p-7 flex flex-col justify-between text-[#2B211A] transition-all duration-200 cursor-pointer border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2B211A] ${
              isUpscalerDragging
                ? 'border-dashed border-[#2B211A] ring-4 ring-[#F8BED7]/80 bg-[#b886a3] scale-[0.99]'
                : 'border-transparent hover:bg-[#b886a3] hover:-translate-y-0.5 hover:shadow-[0_14px_32px_rgba(43,33,26,0.10)] active:scale-[0.99]'
            }`}
          >
            <div className="w-full flex items-center justify-between pointer-events-none">
              <div className="w-10 h-10 rounded-full bg-[#FFFDF9]/90 flex items-center justify-center text-[#2B211A] group-hover:scale-105 transition-transform">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </div>
              <span className="font-mono text-xs text-[#2B211A]/75 tabular-nums">(03)</span>
            </div>

            <div className="mt-8 pointer-events-none">
              <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] leading-tight">
                {isUpscalerDragging
                  ? 'Drop to upscale image'
                  : '2× & 4× quality upscaler'}
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[#2B211A]/85">
                {isUpscalerDragging
                  ? 'Release your photo here to open the upscaler menu at 2× or 4× resolution.'
                  : 'Click or drop any photo here to open the upscaler menu and sharpen detail up to 4096 px.'}
              </p>
            </div>

            <div className="w-full mt-6 pt-4 border-t border-[#2B211A]/15 flex items-center justify-between gap-3 text-xs font-semibold text-[#2B211A] pointer-events-none">
              <div className="flex items-center gap-3">
                <span className="font-mono tabular-nums">Up to 4096 px</span>
                <span aria-hidden="true" className="opacity-50">·</span>
                <span>Click or drop image</span>
              </div>
              <ArrowUpRight
                className="w-4 h-4 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Studio Samples Strip */}
      <section id="samples-section" aria-label="Studio samples" className="mt-8">
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <h2 className="font-display text-lg font-semibold tracking-[-0.01em] text-[#2B211A]">
            Try with a studio sample
          </h2>
          <p className="text-xs text-[#7A614C]">
            One click to test cutout, manual erase &amp; upscaling
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
          {STUDIO_SAMPLES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => onSelectSample(sample)}
              className="group text-left rounded-[24px] bg-[#FFFDF9] border border-[#E6D6C7] p-3.5 flex items-center gap-4 hover:border-[#92745B] transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B]"
            >
              <div
                className="w-20 h-20 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center"
                style={{ backgroundColor: sample.accentBg }}
              >
                <img
                  src={sample.src}
                  alt={sample.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-display text-base font-semibold text-[#2B211A] truncate">
                  {sample.title}
                </p>
                <p className="mt-0.5 text-xs text-[#7A614C] truncate">
                  {sample.subtitle}
                </p>
                <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#92745B] group-hover:text-[#2B211A] transition-colors">
                  Open in Studio
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
