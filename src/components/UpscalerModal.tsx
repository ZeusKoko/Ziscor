import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  Columns2,
  Copy,
  Download,
  Sparkles,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { STUDIO_SAMPLES, type StudioSample } from '../data/samples';
import {
  buildUpscaledDownloadName,
  formatPixelDimensions,
  validateImageFile,
  type UpscaleExportFormat,
} from '../utils/fileValidation';
import {
  computeServerUpscaleDims,
  formatFileSize,
  UPSCALER_PRESETS,
  type UpscalePresetId,
} from '../utils/upscalePresets';

interface UpscaleSource {
  filename: string;
  blob: Blob;
  mimeType: string;
  previewUrl: string;
  width: number;
  height: number;
  file?: File;
  sample?: StudioSample;
}

interface UpscaleOutput {
  blob: Blob;
  previewUrl: string;
  width: number;
  height: number;
  bytes: number;
  scale: 2 | 4;
  format: UpscaleExportFormat;
  processingMs: number;
}

interface UpscalerModalProps {
  isOpen: boolean;
  initialFile: File | null;
  onClose: () => void;
  onSwitchToCutout: (payload: { file?: File; sample?: StudioSample }) => void;
}

function readImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () =>
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
      });
    img.onerror = () => reject(new Error('Could not decode the selected image.'));
    img.src = url;
  });
}

async function blobToPngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image for clipboard copy.'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize canvas for clipboard copy.');
    ctx.drawImage(img, 0, 0);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((out) => {
        if (out) resolve(out);
        else reject(new Error('Failed to encode PNG for clipboard.'));
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function UpscalerModal({
  isOpen,
  initialFile,
  onClose,
  onSwitchToCutout,
}: UpscalerModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageBoxRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const handledInitialRef = useRef<File | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const isScrubbingCompareRef = useRef(false);

  const sourceRef = useRef<UpscaleSource | null>(null);
  const outputRef = useRef<UpscaleOutput | null>(null);

  const [source, setSource] = useState<UpscaleSource | null>(null);
  const [output, setOutput] = useState<UpscaleOutput | null>(null);

  const [scale, setScale] = useState<2 | 4>(2);
  const [preset, setPreset] = useState<UpscalePresetId>('photo');
  const [sharpen, setSharpen] = useState<number>(65);
  const [clarity, setClarity] = useState<number>(35);
  const [exportFormat, setExportFormat] = useState<UpscaleExportFormat>('png');

  const [isProcessing, setIsProcessing] = useState(false);
  const [processingLabel, setProcessingLabel] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Interactive before/after split curtain ON by default so enhancement is immediately visible
  const [compareMode, setCompareMode] = useState(true);
  const [compareSplit, setCompareSplit] = useState(50);
  const [zoom, setZoom] = useState(1);

  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [downloadSuccess, setDownloadSuccess] = useState(false);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (sourceRef.current?.previewUrl) URL.revokeObjectURL(sourceRef.current.previewUrl);
      if (outputRef.current?.previewUrl) URL.revokeObjectURL(outputRef.current.previewUrl);
    };
  }, []);

  const runServerUpscale = useCallback(
    async (
      src: UpscaleSource,
      opts: {
        scale: 2 | 4;
        preset: UpscalePresetId;
        sharpen: number;
        clarity: number;
        format: UpscaleExportFormat;
      }
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const estDims = computeServerUpscaleDims(src.width, src.height, opts.scale);
      setIsProcessing(true);
      setErrorMessage(null);
      setProcessingLabel(
        `Upscaling ${opts.scale}× to ${formatPixelDimensions(estDims.width, estDims.height)}...`
      );

      try {
        const qs = new URLSearchParams({
          scale: String(opts.scale),
          preset: opts.preset,
          sharpen: String(opts.sharpen),
          clarity: String(opts.clarity),
          format: opts.format,
        });

        const response = await fetch(`/api/upscale?${qs.toString()}`, {
          method: 'POST',
          headers: {
            'Content-Type': src.mimeType || 'image/png',
          },
          body: src.blob,
          signal: controller.signal,
        });

        if (!response.ok) {
          let errMsg = `Upscaling failed (${response.status})`;
          try {
            const data = (await response.json()) as { error?: string };
            if (data?.error) errMsg = data.error;
          } catch {
            // Keep fallback error
          }
          throw new Error(errMsg);
        }

        const outBlob = await response.blob();
        if (controller.signal.aborted) return;

        const outUrl = URL.createObjectURL(outBlob);
        const headerW = Number(response.headers.get('X-Output-Width'));
        const headerH = Number(response.headers.get('X-Output-Height'));
        const headerMs = Number(response.headers.get('X-Processing-Ms')) || 0;

        let outW = headerW;
        let outH = headerH;
        if (!outW || !outH) {
          const measured = await readImageDimensions(outUrl);
          outW = measured.width;
          outH = measured.height;
        }

        if (outputRef.current?.previewUrl) {
          URL.revokeObjectURL(outputRef.current.previewUrl);
        }

        const nextOutput: UpscaleOutput = {
          blob: outBlob,
          previewUrl: outUrl,
          width: outW,
          height: outH,
          bytes: outBlob.size,
          scale: opts.scale,
          format: opts.format,
          processingMs: headerMs,
        };
        outputRef.current = nextOutput;
        setOutput(nextOutput);
      } catch (err) {
        if (controller.signal.aborted) return;
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to upscale image. Please try again.'
        );
      } finally {
        if (abortRef.current === controller) {
          setIsProcessing(false);
        }
      }
    },
    []
  );

  const loadBlobSource = useCallback(
    async (
      blob: Blob,
      filename: string,
      meta: { file?: File; sample?: StudioSample }
    ) => {
      setErrorMessage(null);
      setIsProcessing(true);
      setProcessingLabel('Reading full-resolution photo...');

      try {
        const previewUrl = URL.createObjectURL(blob);
        const dims = await readImageDimensions(previewUrl);

        if (sourceRef.current?.previewUrl) {
          URL.revokeObjectURL(sourceRef.current.previewUrl);
        }
        if (outputRef.current?.previewUrl) {
          URL.revokeObjectURL(outputRef.current.previewUrl);
          outputRef.current = null;
          setOutput(null);
        }

        const mimeType =
          blob.type && blob.type.startsWith('image/')
            ? blob.type
            : filename.toLowerCase().endsWith('.png')
            ? 'image/png'
            : filename.toLowerCase().endsWith('.webp')
            ? 'image/webp'
            : 'image/jpeg';

        const nextSource: UpscaleSource = {
          filename,
          blob,
          mimeType,
          previewUrl,
          width: dims.width,
          height: dims.height,
          file: meta.file,
          sample: meta.sample,
        };
        sourceRef.current = nextSource;
        setSource(nextSource);

        // Reset defaults cleanly and run real 2x Photo Crisp upscale immediately
        setScale(2);
        setPreset('photo');
        setSharpen(65);
        setClarity(35);
        setCompareMode(true);
        setCompareSplit(50);
        setZoom(1);
        setCopyStatus('idle');
        setDownloadSuccess(false);

        await runServerUpscale(nextSource, {
          scale: 2,
          preset: 'photo',
          sharpen: 65,
          clarity: 35,
          format: exportFormat,
        });
      } catch (err) {
        setIsProcessing(false);
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load the selected image.'
        );
      }
    },
    [exportFormat, runServerUpscale]
  );

  const handleSelectFile = useCallback(
    (file: File) => {
      const check = validateImageFile(file);
      if (!check.valid) {
        setErrorMessage(check.error ?? 'Unsupported file.');
        return;
      }
      void loadBlobSource(file, file.name, { file });
    },
    [loadBlobSource]
  );

  const handleSelectSample = useCallback(
    async (sample: StudioSample) => {
      setErrorMessage(null);
      setIsProcessing(true);
      setProcessingLabel('Loading studio sample...');
      try {
        const res = await fetch(sample.src);
        if (!res.ok) throw new Error('Could not load studio sample.');
        const blob = await res.blob();
        await loadBlobSource(blob, sample.filename, { sample });
      } catch (err) {
        setIsProcessing(false);
        setErrorMessage(
          err instanceof Error ? err.message : 'Could not load studio sample.'
        );
      }
    },
    [loadBlobSource]
  );

  // Auto-load file dropped directly onto the #upscaler-info bento card
  useEffect(() => {
    if (isOpen && initialFile && initialFile !== handledInitialRef.current) {
      handledInitialRef.current = initialFile;
      handleSelectFile(initialFile);
    }
    if (!isOpen) {
      handledInitialRef.current = null;
    }
  }, [isOpen, initialFile, handleSelectFile]);

  // Escape key & clipboard paste support while modal is open
  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            e.stopImmediatePropagation();
            handleSelectFile(file);
            return;
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste, true);
    };
  }, [isOpen, onClose, handleSelectFile]);

  const triggerEnhancement = useCallback(
    (
      next: {
        scale: 2 | 4;
        preset: UpscalePresetId;
        sharpen: number;
        clarity: number;
        format: UpscaleExportFormat;
      },
      debounced = false
    ) => {
      if (!sourceRef.current) return;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      const src = sourceRef.current;
      if (debounced) {
        debounceTimerRef.current = window.setTimeout(() => {
          void runServerUpscale(src, next);
        }, 180);
      } else {
        void runServerUpscale(src, next);
      }
    },
    [runServerUpscale]
  );

  const handleScaleChange = (nextScale: 2 | 4) => {
    setScale(nextScale);
    triggerEnhancement({
      scale: nextScale,
      preset,
      sharpen,
      clarity,
      format: exportFormat,
    });
  };

  const handlePresetChange = (nextPresetId: UpscalePresetId) => {
    const meta =
      UPSCALER_PRESETS.find((p) => p.id === nextPresetId) ?? UPSCALER_PRESETS[0];
    setPreset(meta.id);
    setSharpen(meta.defaultSharpen);
    setClarity(meta.defaultClarity);
    triggerEnhancement({
      scale,
      preset: meta.id,
      sharpen: meta.defaultSharpen,
      clarity: meta.defaultClarity,
      format: exportFormat,
    });
  };

  const handleSharpenChange = (val: number) => {
    setSharpen(val);
    triggerEnhancement(
      { scale, preset, sharpen: val, clarity, format: exportFormat },
      true
    );
  };

  const handleClarityChange = (val: number) => {
    setClarity(val);
    triggerEnhancement(
      { scale, preset, sharpen, clarity: val, format: exportFormat },
      true
    );
  };

  const handleFormatChange = (nextFormat: UpscaleExportFormat) => {
    setExportFormat(nextFormat);
    triggerEnhancement({
      scale,
      preset,
      sharpen,
      clarity,
      format: nextFormat,
    });
  };

  const updateCompareFromPointer = (clientX: number) => {
    const box = stageBoxRef.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return;
    const pct = ((clientX - box.left) / box.width) * 100;
    setCompareSplit(Math.max(0, Math.min(100, Math.round(pct))));
  };

  const handleCopyUpscaled = async () => {
    if (!output || isProcessing) return;
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.write !== 'function' ||
        typeof ClipboardItem === 'undefined'
      ) {
        throw new Error('Clipboard write unavailable.');
      }
      const pngBlob = await blobToPngBlob(output.blob);
      await Promise.race([
        navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('Clipboard timeout')), 3000)
        ),
      ]);
      setCopyStatus('copied');
      copyTimerRef.current = window.setTimeout(() => setCopyStatus('idle'), 2200);
    } catch {
      setCopyStatus('error');
      copyTimerRef.current = window.setTimeout(() => setCopyStatus('idle'), 3200);
    }
  };

  const handleDownloadUpscaled = () => {
    if (!source || !output || isProcessing) return;
    const a = document.createElement('a');
    a.href = output.previewUrl;
    a.download = buildUpscaledDownloadName(
      source.filename,
      output.scale,
      output.format
    );
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    setDownloadSuccess(true);
    window.setTimeout(() => setDownloadSuccess(false), 2200);
  };

  if (!isOpen) return null;

  const activePresetMeta =
    UPSCALER_PRESETS.find((p) => p.id === preset) ?? UPSCALER_PRESETS[0];
  const targetDims = source
    ? computeServerUpscaleDims(source.width, source.height, scale)
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="upscaler-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#2B211A]/48"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleSelectFile(f);
          e.target.value = '';
        }}
        className="sr-only"
        aria-label="Upload image to upscale"
        data-testid="upscaler-file-input"
      />

      <div
        className="w-full max-w-[1080px] max-h-[92vh] overflow-y-auto rounded-[28px] bg-[#FFFDF9] border border-[#E6D6C7] shadow-[0_24px_64px_rgba(43,33,26,0.22)] flex flex-col"
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          if (e.currentTarget === e.target) setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const f = e.dataTransfer.files?.[0];
          if (f) handleSelectFile(f);
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#EFE3D7]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#C092AD] text-[#2B211A] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="upscaler-modal-title"
                className="font-display text-lg font-semibold tracking-[-0.02em] text-[#2B211A] truncate"
              >
                Image Upscaler Studio
              </h2>
              <p className="text-xs text-[#7A614C]">
                Multi-stage Lanczos3 super-sampling, denoise, and optical sharpening up to 4096 px
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close upscaler menu"
            className="w-9 h-9 rounded-full bg-[#FBEBDA] text-[#2B211A] hover:bg-[#F8BED7] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mx-6 mt-4 flex items-center justify-between gap-4 rounded-2xl bg-[#FBEBDA]/80 border border-[#C092AD] px-4 py-2.5 text-xs text-[#2B211A]"
          >
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="font-semibold text-[#92745B] hover:text-[#2B211A] cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Body: Empty Dropzone State vs Active Upscale Studio */}
        {!source ? (
          <div className="p-6 sm:p-8 space-y-6">
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              aria-label="Select or drop an image to upscale"
              className={`rounded-[24px] border border-dashed p-8 sm:p-12 text-center transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B] ${
                isDragging
                  ? 'border-[#92745B] bg-[#C092AD]/20'
                  : 'border-[#C092AD] bg-[#FBEBDA]/50 hover:bg-[#FBEBDA]/80'
              }`}
            >
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#C092AD] text-[#2B211A] flex items-center justify-center">
                <Upload className="w-6 h-6" aria-hidden="true" />
              </div>
              <h3 className="mt-5 font-display text-2xl font-semibold text-[#2B211A]">
                {isDragging
                  ? 'Release to upscale immediately'
                  : 'Drop an image here, or click to upload'}
              </h3>
              <p className="mt-2 text-sm text-[#5E4B3C] max-w-md mx-auto">
                Preserves full original quality with server-side Lanczos3 upscaling,
                artifact cleanup, and optical detail sharpening up to 4096 px.
              </p>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#2B211A] text-[#FFFDF9] text-sm font-semibold hover:bg-[#92745B] active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>Select Image</span>
                </button>
                <span className="text-xs text-[#7A614C]">
                  or press <span className="font-mono text-[#5E4B3C]">Ctrl+V</span> to paste
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs font-medium text-[#7A614C]">
                Or test immediately with a studio photo:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {STUDIO_SAMPLES.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => void handleSelectSample(sample)}
                    className="inline-flex items-center gap-2 pl-1.5 pr-3.5 py-1.5 rounded-full bg-[#FBEBDA] border border-[#E6D6C7] hover:border-[#92745B] text-xs font-semibold text-[#2B211A] transition-colors cursor-pointer"
                  >
                    <img
                      src={sample.src}
                      alt=""
                      className="w-6 h-6 rounded-full object-cover"
                    />
                    <span>{sample.title}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-0 flex-1">
            {/* Left Interactive Before/After Preview Stage */}
            <div className="lg:col-span-7 flex flex-col border-b lg:border-b-0 lg:border-r border-[#EFE3D7]">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-[#EFE3D7] bg-[#FFFDF9] text-xs text-[#7A614C]">
                <span className="font-semibold text-[#2B211A] truncate max-w-[200px]">
                  {source.filename}
                </span>
                <span
                  data-testid="upscaler-dims-readout"
                  className="font-mono tabular-nums text-[#5E4B3C]"
                >
                  {source.width}×{source.height} →{' '}
                  <strong className="text-[#2B211A]">
                    {output
                      ? `${output.width}×${output.height} px · ${formatFileSize(output.bytes)}`
                      : 'Processing...'}
                  </strong>
                </span>
              </div>

              <div
                data-testid="upscaler-stage"
                data-output-width={output?.width ?? source.width}
                data-output-height={output?.height ?? source.height}
                data-applied-scale={output?.scale ?? 1}
                data-output-bytes={output?.bytes ?? 0}
                data-processing={isProcessing ? 'true' : 'false'}
                data-compare-mode={compareMode ? 'true' : 'false'}
                data-compare-split={compareSplit}
                className="relative flex-1 min-h-[360px] sm:min-h-[450px] checker-board flex items-center justify-center overflow-hidden p-5 pb-16 select-none"
              >
                <div
                  ref={stageBoxRef}
                  onPointerDown={(e) => {
                    if (!compareMode || isProcessing) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    isScrubbingCompareRef.current = true;
                    updateCompareFromPointer(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if (!isScrubbingCompareRef.current) return;
                    updateCompareFromPointer(e.clientX);
                  }}
                  onPointerUp={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                    isScrubbingCompareRef.current = false;
                  }}
                  className={`relative flex items-center justify-center rounded-lg overflow-hidden shadow-xs ${
                    compareMode ? 'cursor-ew-resize' : ''
                  }`}
                  style={
                    zoom !== 1
                      ? {
                          transform: `scale(${zoom})`,
                          transformOrigin: 'center center',
                          transition: 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)',
                        }
                      : undefined
                  }
                >
                  {/* Upscaled High-Res Result Layer */}
                  <img
                    src={output?.previewUrl ?? source.previewUrl}
                    alt="Upscaled image preview"
                    draggable={false}
                    data-testid="upscaler-preview-img"
                    className="max-w-full max-h-[380px] w-auto h-auto object-contain block"
                  />

                  {/* Before/After Original Layer */}
                  {compareMode && output && (
                    <>
                      <div
                        className="absolute inset-0 overflow-hidden pointer-events-none"
                        style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
                      >
                        <img
                          src={source.previewUrl}
                          alt=""
                          draggable={false}
                          className="w-full h-full object-contain block"
                        />
                      </div>
                      <div
                        className="absolute top-0 bottom-0 w-[2px] bg-[#2B211A] pointer-events-none"
                        style={{ left: `${compareSplit}%` }}
                      >
                        <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-[#2B211A] text-[#FFFDF9] text-[10px] font-mono whitespace-nowrap shadow-xs">
                          1× | {output.scale}×
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {compareMode && output && (
                  <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 rounded-full bg-[#FFFDF9]/95 border border-[#E6D6C7] px-3.5 py-1.5 shadow-sm">
                    <label
                      htmlFor="upscaler-compare-range"
                      className="text-[11px] font-medium text-[#5E4B3C]"
                    >
                      Original
                    </label>
                    <input
                      id="upscaler-compare-range"
                      type="range"
                      min={0}
                      max={100}
                      value={compareSplit}
                      onChange={(e) => setCompareSplit(Number(e.target.value))}
                      aria-label="Compare original and upscaled detail"
                      className="ziscor-slider w-28"
                    />
                    <span className="text-[11px] font-medium text-[#5E4B3C]">
                      {output.scale}×
                    </span>
                  </div>
                )}

                {isProcessing && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="absolute inset-0 z-30 bg-[#FBEBDA]/80 backdrop-blur-[2px] flex items-center justify-center p-4"
                  >
                    <div className="rounded-2xl bg-[#FFFDF9] border border-[#E6D6C7] px-5 py-3.5 shadow-sm flex items-center gap-3">
                      <span className="w-4 h-4 rounded-full border-2 border-[#C092AD] border-t-[#2B211A] animate-spin shrink-0" />
                      <span className="text-xs font-semibold text-[#2B211A]">
                        {processingLabel}
                      </span>
                    </div>
                  </div>
                )}

                {/* Compact Floating Bottom Stage Controls */}
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 rounded-2xl bg-[#FFFDF9]/96 border border-[#E2D1C1] shadow-sm px-2 py-1.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                    disabled={zoom <= 1}
                    aria-label="Zoom out preview"
                    className="p-1.5 rounded-lg text-[#2B211A] hover:bg-[#FBEBDA] disabled:opacity-35 cursor-pointer"
                  >
                    <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(zoom === 1 ? 2 : 1)}
                    aria-label="Toggle 100% or 200% detail zoom"
                    className="px-1.5 py-1 rounded-lg font-mono text-[11px] text-[#5E4B3C] hover:bg-[#FBEBDA] tabular-nums cursor-pointer"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                    disabled={zoom >= 3}
                    aria-label="Zoom in preview"
                    className="p-1.5 rounded-lg text-[#2B211A] hover:bg-[#FBEBDA] disabled:opacity-35 cursor-pointer"
                  >
                    <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <div className="h-4 w-px bg-[#EFE3D7] mx-0.5" aria-hidden="true" />

                  <button
                    type="button"
                    onClick={() => setCompareMode((c) => !c)}
                    aria-pressed={compareMode}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      compareMode
                        ? 'bg-[#2B211A] text-[#FFFDF9]'
                        : 'text-[#5E4B3C] hover:bg-[#FBEBDA] hover:text-[#2B211A]'
                    }`}
                  >
                    <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Compare</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Right Upscaling & Enhancement Controls */}
            <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-display text-sm font-semibold text-[#2B211A]">
                    Scale &amp; Enhancement
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#92745B] hover:text-[#2B211A] cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Replace photo</span>
                  </button>
                </div>

                {/* 2x / 4x Segmented Selector */}
                <div
                  role="group"
                  aria-label="Standalone upscale multiplier"
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FBEBDA]/85"
                >
                  {([2, 4] as const).map((factor) => {
                    const isActive = scale === factor;
                    return (
                      <button
                        key={factor}
                        type="button"
                        onClick={() => handleScaleChange(factor)}
                        aria-pressed={isActive}
                        className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#FFFDF9] text-[#2B211A] shadow-xs'
                            : 'text-[#5E4B3C] hover:text-[#2B211A]'
                        }`}
                      >
                        {factor === 2 ? '2× Crisp' : '4× Ultra'}
                      </button>
                    );
                  })}
                </div>

                {/* Enhancement Mode Presets */}
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[#5E4B3C] block">
                    Enhancement mode
                  </span>
                  <div
                    role="group"
                    aria-label="Enhancement preset"
                    className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#FBEBDA]/80"
                  >
                    {UPSCALER_PRESETS.map((p) => {
                      const isActive = preset === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handlePresetChange(p.id)}
                          aria-pressed={isActive}
                          className={`py-2 px-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            isActive
                              ? 'bg-[#FFFDF9] text-[#2B211A] shadow-xs'
                              : 'text-[#5E4B3C] hover:text-[#2B211A]'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#7A614C]">
                    {activePresetMeta.hint}
                  </p>
                </div>

                {/* Sharpening & Clarity Sliders */}
                <div className="space-y-3 pt-0.5">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <label
                        htmlFor="upscaler-sharpen-slider"
                        className="font-medium text-[#5E4B3C]"
                      >
                        Detail Sharpening
                      </label>
                      <span className="font-mono text-[#7A614C] tabular-nums">
                        {sharpen}%
                      </span>
                    </div>
                    <input
                      id="upscaler-sharpen-slider"
                      type="range"
                      min={0}
                      max={100}
                      value={sharpen}
                      onChange={(e) => handleSharpenChange(Number(e.target.value))}
                      className="ziscor-slider w-full"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <label
                        htmlFor="upscaler-clarity-slider"
                        className="font-medium text-[#5E4B3C]"
                      >
                        Clarity &amp; Contrast
                      </label>
                      <span className="font-mono text-[#7A614C] tabular-nums">
                        {clarity}%
                      </span>
                    </div>
                    <input
                      id="upscaler-clarity-slider"
                      type="range"
                      min={0}
                      max={100}
                      value={clarity}
                      onChange={(e) => handleClarityChange(Number(e.target.value))}
                      className="ziscor-slider w-full"
                    />
                  </div>
                </div>

                {/* Output Format + Live File Size */}
                <div className="space-y-2 pt-0.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#5E4B3C]">Export format</span>
                    {targetDims && (
                      <span className="font-mono text-[#7A614C] tabular-nums">
                        {output
                          ? `${output.width}×${output.height} · ${formatFileSize(output.bytes)}`
                          : `${targetDims.width}×${targetDims.height}`}
                      </span>
                    )}
                  </div>
                  <div
                    role="group"
                    aria-label="Upscale output format"
                    className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#FBEBDA]/80"
                  >
                    {(
                      [
                        { id: 'png', label: 'PNG' },
                        { id: 'jpeg', label: 'JPG' },
                        { id: 'webp', label: 'WebP' },
                      ] as const
                    ).map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => handleFormatChange(fmt.id)}
                        aria-pressed={exportFormat === fmt.id}
                        className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          exportFormat === fmt.id
                            ? 'bg-[#FFFDF9] text-[#2B211A] shadow-xs'
                            : 'text-[#5E4B3C] hover:text-[#2B211A]'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Export Actions */}
              <div className="pt-4 border-t border-[#EFE3D7] space-y-3">
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyUpscaled()}
                    disabled={isProcessing || !output}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-full bg-[#FBEBDA] border border-[#DFCDBE] text-[#2B211A] text-sm font-semibold hover:bg-[#F8BED7]/70 active:scale-[0.985] transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {copyStatus === 'copied' ? (
                      <>
                        <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadUpscaled}
                    disabled={isProcessing || !output}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-full bg-[#2B211A] text-[#FFFDF9] text-sm font-semibold hover:bg-[#92745B] active:scale-[0.985] transition-all whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {downloadSuccess ? (
                      <>
                        <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>Saved!</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>
                          Download{' '}
                          {output
                            ? `${output.scale}× ${output.format === 'jpeg' ? 'JPG' : output.format.toUpperCase()}`
                            : `${scale}×`}
                        </span>
                      </>
                    )}
                  </button>
                </div>

                {copyStatus === 'error' && (
                  <p role="status" className="text-[11px] text-[#7A614C] text-center">
                    Clipboard blocked here—use Download instead.
                  </p>
                )}

                {(source.file || source.sample) && (
                  <button
                    type="button"
                    onClick={() =>
                      onSwitchToCutout({ file: source.file, sample: source.sample })
                    }
                    className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold text-[#92745B] hover:text-[#2B211A] transition-colors cursor-pointer"
                  >
                    <span>Need background removed too? Open in Cutout Studio</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
