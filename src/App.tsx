import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { UploadBento } from './components/UploadBento';
import { CutoutCanvas, type StudioTool } from './components/CutoutCanvas';
import { ControlRail, type ControlRailTab } from './components/ControlRail';
import { UpscalerModal } from './components/UpscalerModal';
import { STUDIO_SAMPLES, type StudioSample } from './data/samples';
import {
  applyBrushStroke,
  composeCutout,
  getNextStrategy,
  getStrategyMeta,
  refineAlphaMatte,
  type BrushStroke,
  type CutoutStrategyId,
  type NeuralModelTier,
} from './utils/cutoutEngine';
import { computeNeuralAlphaMask } from './utils/neuralSegmentation';
import { upscaleRgba, type UpscaleFactor } from './utils/upscaler';
import { buildPngDownloadName, validateImageFile } from './utils/fileValidation';
import {
  applyStickerAndShadow,
  computeFrameLayout,
  DEFAULT_FRAME_OPTIONS,
  DEFAULT_STYLE_OPTIONS,
  renderFramedRgba,
  type FrameLayout,
  type FrameOptions,
  type StyleOptions,
} from './utils/studioEffects';

const MAX_WORKING_EDGE = 1280;
const MAX_HISTORY_STEPS = 20;

interface LoadedImage {
  filename: string;
  width: number;
  height: number;
  sourceImageData: ImageData;
}

function loadBitmapToImageData(img: HTMLImageElement): {
  width: number;
  height: number;
  imageData: ImageData;
} {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const scale = Math.min(1, MAX_WORKING_EDGE / Math.max(1, natW, natH));
  const width = Math.max(1, Math.round(natW * scale));
  const height = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);
  return { width, height, imageData };
}

function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode the selected image.'));
    img.src = url;
  });
}

function imageDataToPngBlob(imageData: ImageData): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = imageData.width;
    exportCanvas.height = imageData.height;
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Could not initialize export canvas.'));
      return;
    }
    ctx.putImageData(imageData, 0, 0);
    exportCanvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode transparent PNG.'));
    }, 'image/png');
  });
}

function makeOriginalLayout(width: number, height: number): FrameLayout {
  return {
    sourceWidth: width,
    sourceHeight: height,
    outputWidth: width,
    outputHeight: height,
    srcX: 0,
    srcY: 0,
    srcWidth: width,
    srcHeight: height,
    destX: 0,
    destY: 0,
  };
}

export default function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loaded, setLoaded] = useState<LoadedImage | null>(null);
  const [resultImageData, setResultImageData] = useState<ImageData | null>(null);
  const [frameLayout, setFrameLayout] = useState<FrameLayout | null>(null);
  const [transparentRatio, setTransparentRatio] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Cutout settings & retry tracking
  const [strategy, setStrategy] = useState<CutoutStrategyId>('ai_fast');
  const [attemptNumber, setAttemptNumber] = useState(1);
  const [sensitivity, setSensitivity] = useState(50);
  const [feather, setFeather] = useState(1);

  // Frame (Auto-Crop / Aspect) & Style (Sticker Outline / Studio Shadow)
  const [activeRailTab, setActiveRailTab] = useState<ControlRailTab>('cutout');
  const [frameOptions, setFrameOptions] = useState<FrameOptions>(DEFAULT_FRAME_OPTIONS);
  const [styleOptions, setStyleOptions] = useState<StyleOptions>(DEFAULT_STYLE_OPTIONS);

  // Manual brush & history state
  const [activeTool, setActiveTool] = useState<StudioTool>('erase');
  const [brushSize, setBrushSize] = useState(28);
  const [brushSoftness, setBrushSoftness] = useState<'hard' | 'soft'>('soft');
  const [hasManualEdits, setHasManualEdits] = useState(false);
  const [historyMeta, setHistoryMeta] = useState({ index: -1, length: 0 });

  // Upscaler state
  const [selectedScale, setSelectedScale] = useState<UpscaleFactor>(1);
  const [appliedScale, setAppliedScale] = useState<UpscaleFactor>(1);

  // Standalone Upscaler Menu state (launched from bento Card 03 or TopBar)
  const [upscalerOpen, setUpscalerOpen] = useState(false);
  const [upscalerInitialFile, setUpscalerInitialFile] = useState<File | null>(null);

  // Async processing & export feedback
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingLabel, setProcessingLabel] = useState('');
  const [processingProgress, setProcessingProgress] = useState<number | undefined>(undefined);
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');

  // Mutable high-speed buffers for zero-lag canvas strokes & cached neural mattes
  const maskRef = useRef<Uint8ClampedArray | null>(null);
  const autoMaskRef = useRef<Uint8ClampedArray | null>(null);
  const aiMaskCacheRef = useRef<Partial<Record<NeuralModelTier, Uint8ClampedArray>>>({});
  const historyRef = useRef<Uint8ClampedArray[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const autoHistoryIndexRef = useRef<number>(-1);
  const jobIdRef = useRef<number>(0);

  // Keep latest frame/style/layout in refs so brush & async callbacks stay fresh
  const frameOptionsRef = useRef<FrameOptions>(frameOptions);
  const styleOptionsRef = useRef<StyleOptions>(styleOptions);
  const frameLayoutRef = useRef<FrameLayout | null>(frameLayout);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    frameOptionsRef.current = frameOptions;
  }, [frameOptions]);

  useEffect(() => {
    styleOptionsRef.current = styleOptions;
  }, [styleOptions]);

  useEffect(() => {
    frameLayoutRef.current = frameLayout;
  }, [frameLayout]);

  const pushHistory = useCallback((maskSnapshot: Uint8ClampedArray) => {
    const nextStack = historyRef.current.slice(0, historyIndexRef.current + 1);
    nextStack.push(new Uint8ClampedArray(maskSnapshot));
    if (nextStack.length > MAX_HISTORY_STEPS) {
      nextStack.shift();
    }
    historyRef.current = nextStack;
    historyIndexRef.current = nextStack.length - 1;
    setHistoryMeta({ index: historyIndexRef.current, length: nextStack.length });
  }, []);

  /**
   * Composes Cutout -> Auto-Crop/Frame -> Sticker Outline & Studio Shadow at 1× preview speed.
   * When `lockLayout` is provided (e.g., mid brush stroke), keeps the frame anchored so the subject
   * never shifts underneath the user's cursor while painting.
   */
  const renderStyledPreview = useCallback(
    (
      source: LoadedImage,
      mask: Uint8ClampedArray,
      nextFrame: FrameOptions,
      nextStyle: StyleOptions,
      lockLayout?: FrameLayout | null
    ) => {
      const base = composeCutout(
        source.sourceImageData.data,
        mask,
        source.width,
        source.height
      );
      const layout =
        lockLayout ??
        computeFrameLayout(base.rgba, source.width, source.height, nextFrame, nextStyle);
      const framed = renderFramedRgba(base.rgba, layout);
      const styled = applyStickerAndShadow(
        framed,
        layout.outputWidth,
        layout.outputHeight,
        nextStyle,
        1
      );

      frameLayoutRef.current = layout;
      setFrameLayout(layout);
      setResultImageData(
        new ImageData(new Uint8ClampedArray(styled.rgba), styled.width, styled.height)
      );
      setTransparentRatio(styled.transparentRatio);
      setAppliedScale(1);
    },
    []
  );

  const applyRefinedMatte = useCallback(
    (
      source: LoadedImage,
      rawAiMask: Uint8ClampedArray,
      nextStrategy: CutoutStrategyId,
      nextSensitivity: number,
      nextFeather: number,
      recordHistory: boolean
    ) => {
      const meta = getStrategyMeta(nextStrategy);
      const refined = refineAlphaMatte(rawAiMask, source.width, source.height, {
        sensitivity: nextSensitivity,
        feather: nextFeather,
        trimEdge: meta.trimEdge,
      });

      maskRef.current = refined;
      autoMaskRef.current = new Uint8ClampedArray(refined);

      if (recordHistory) {
        pushHistory(refined);
        autoHistoryIndexRef.current = historyIndexRef.current;
      }

      renderStyledPreview(
        source,
        refined,
        frameOptionsRef.current,
        styleOptionsRef.current
      );
      setHasManualEdits(false);
      setSelectedScale(1);
    },
    [pushHistory, renderStyledPreview]
  );

  const runNeuralCutoutPass = useCallback(
    async (
      source: LoadedImage,
      nextStrategy: CutoutStrategyId,
      nextSensitivity: number,
      nextFeather: number,
      recordHistory: boolean
    ) => {
      const currentJob = ++jobIdRef.current;
      const meta = getStrategyMeta(nextStrategy);
      const cachedMask = aiMaskCacheRef.current[meta.model];

      // Fast path: reuse already-computed neural matte for this image & model tier
      if (cachedMask) {
        applyRefinedMatte(
          source,
          cachedMask,
          nextStrategy,
          nextSensitivity,
          nextFeather,
          recordHistory
        );
        return;
      }

      setIsProcessing(true);
      setProcessingProgress(8);
      setProcessingLabel(
        meta.model === 'medium'
          ? 'Running HD AI cutout...'
          : 'Removing background with AI...'
      );

      try {
        const rawAiMask = await computeNeuralAlphaMask(
          source.sourceImageData,
          meta.model,
          ({ percent, label }) => {
            if (currentJob !== jobIdRef.current) return;
            setProcessingProgress(percent);
            setProcessingLabel(label);
          }
        );

        if (currentJob !== jobIdRef.current) return;
        aiMaskCacheRef.current[meta.model] = rawAiMask;

        applyRefinedMatte(
          source,
          rawAiMask,
          nextStrategy,
          nextSensitivity,
          nextFeather,
          recordHistory
        );
      } catch (err) {
        if (currentJob !== jobIdRef.current) return;
        setErrorMessage(
          err instanceof Error
            ? `Background removal failed: ${err.message}. Click Retry Cutout to try again.`
            : 'Background removal failed. Please check your connection and retry.'
        );
      } finally {
        if (currentJob === jobIdRef.current) {
          setIsProcessing(false);
          setProcessingProgress(undefined);
        }
      }
    },
    [applyRefinedMatte]
  );

  const ingestImageUrl = useCallback(
    async (url: string, filename: string, revokeAfter = false) => {
      setErrorMessage(null);
      setIsProcessing(true);
      setProcessingProgress(4);
      setProcessingLabel('Loading photo...');
      try {
        const img = await loadImageFromUrl(url);
        const { width, height, imageData } = loadBitmapToImageData(img);
        if (revokeAfter) URL.revokeObjectURL(url);

        const nextLoaded: LoadedImage = {
          filename,
          width,
          height,
          sourceImageData: imageData,
        };
        const initialLayout = makeOriginalLayout(width, height);

        // Reset session state & show original preview immediately while AI segments
        historyRef.current = [];
        historyIndexRef.current = -1;
        autoHistoryIndexRef.current = -1;
        aiMaskCacheRef.current = {};
        frameOptionsRef.current = DEFAULT_FRAME_OPTIONS;
        styleOptionsRef.current = DEFAULT_STYLE_OPTIONS;
        frameLayoutRef.current = initialLayout;

        setHistoryMeta({ index: -1, length: 0 });
        setLoaded(nextLoaded);
        setFrameLayout(initialLayout);
        setResultImageData(
          new ImageData(new Uint8ClampedArray(imageData.data), width, height)
        );
        setTransparentRatio(0);
        setStrategy('ai_fast');
        setAttemptNumber(1);
        setSensitivity(50);
        setFeather(1);
        setFrameOptions(DEFAULT_FRAME_OPTIONS);
        setStyleOptions(DEFAULT_STYLE_OPTIONS);
        setActiveTool('erase');
        setSelectedScale(1);
        setAppliedScale(1);
        setHasManualEdits(false);
        setDownloadSuccess(false);
        setCopyStatus('idle');

        await runNeuralCutoutPass(nextLoaded, 'ai_fast', 50, 1, true);
      } catch (err) {
        if (revokeAfter) URL.revokeObjectURL(url);
        setIsProcessing(false);
        setProcessingProgress(undefined);
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to load the image file.'
        );
      }
    },
    [runNeuralCutoutPass]
  );

  const handleSelectFile = useCallback(
    (file: File) => {
      const check = validateImageFile(file);
      if (!check.valid) {
        setErrorMessage(check.error ?? 'Invalid file selected.');
        return;
      }
      const objectUrl = URL.createObjectURL(file);
      void ingestImageUrl(objectUrl, file.name, true);
    },
    [ingestImageUrl]
  );

  const handleSelectSample = useCallback(
    (sample: StudioSample) => {
      void ingestImageUrl(sample.src, sample.filename, false);
    },
    [ingestImageUrl]
  );

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleSelectFile(file);
    }
    e.target.value = '';
  };

  // Clipboard paste support (Ctrl+V / Cmd+V)
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            handleSelectFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [handleSelectFile]);

  // Retry handler: upgrades from fast model to HD neural model & edge variants
  const handleRetryCutout = useCallback(() => {
    if (!loaded || isProcessing) return;
    setErrorMessage(null);
    const next = getNextStrategy(strategy);
    setStrategy(next.id);
    setAttemptNumber((n) => n + 1);
    setSensitivity(next.defaultSensitivity);
    setFeather(next.defaultFeather);
    void runNeuralCutoutPass(
      loaded,
      next.id,
      next.defaultSensitivity,
      next.defaultFeather,
      true
    );
  }, [loaded, isProcessing, strategy, runNeuralCutoutPass]);

  // Instant matte refinement when dragging Edge Trim or Edge Smoothness sliders
  const sliderTimerRef = useRef<number | null>(null);
  const scheduleSliderRefine = useCallback(
    (nextSens: number, nextFeath: number) => {
      if (!loaded) return;
      if (sliderTimerRef.current !== null) {
        window.clearTimeout(sliderTimerRef.current);
      }
      sliderTimerRef.current = window.setTimeout(() => {
        const meta = getStrategyMeta(strategy);
        const rawMask =
          aiMaskCacheRef.current[meta.model] ??
          aiMaskCacheRef.current.medium ??
          aiMaskCacheRef.current.small;
        if (rawMask) {
          applyRefinedMatte(loaded, rawMask, strategy, nextSens, nextFeath, true);
        }
      }, 90);
    },
    [loaded, strategy, applyRefinedMatte]
  );

  const handleSensitivityChange = (val: number) => {
    setSensitivity(val);
    scheduleSliderRefine(val, feather);
  };

  const handleFeatherChange = (val: number) => {
    setFeather(val);
    scheduleSliderRefine(sensitivity, val);
  };

  // Frame & Style updates (Auto-Crop, Aspect Presets, Sticker Outline, Studio Shadow)
  const finishTimerRef = useRef<number | null>(null);
  const scheduleFinishRender = useCallback(
    (nextFrame: FrameOptions, nextStyle: StyleOptions, immediate = false) => {
      if (!loaded || !maskRef.current) return;
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
      }
      const run = () => {
        if (!maskRef.current) return;
        renderStyledPreview(loaded, maskRef.current, nextFrame, nextStyle);
      };
      if (immediate) {
        run();
      } else {
        finishTimerRef.current = window.setTimeout(run, 40);
      }
    },
    [loaded, renderStyledPreview]
  );

  const handleFrameOptionsChange = (next: FrameOptions) => {
    const presetChanged = next.preset !== frameOptions.preset;
    setFrameOptions(next);
    frameOptionsRef.current = next;
    scheduleFinishRender(next, styleOptionsRef.current, presetChanged);
  };

  const handleStyleOptionsChange = (next: StyleOptions) => {
    const isDiscreteChange =
      next.shadow !== styleOptions.shadow ||
      next.outlineColor !== styleOptions.outlineColor ||
      (next.outlineWidth === 0 && styleOptions.outlineWidth > 0);
    setStyleOptions(next);
    styleOptionsRef.current = next;
    scheduleFinishRender(frameOptionsRef.current, next, isDiscreteChange);
  };

  const handleResetFinish = () => {
    setFrameOptions(DEFAULT_FRAME_OPTIONS);
    setStyleOptions(DEFAULT_STYLE_OPTIONS);
    frameOptionsRef.current = DEFAULT_FRAME_OPTIONS;
    styleOptionsRef.current = DEFAULT_STYLE_OPTIONS;
    scheduleFinishRender(DEFAULT_FRAME_OPTIONS, DEFAULT_STYLE_OPTIONS, true);
  };

  // Manual Erase / Restore brush callbacks
  const handleStrokeStart = useCallback(() => {
    if (!maskRef.current || !loaded) return;
    if (appliedScale > 1) {
      renderStyledPreview(
        loaded,
        maskRef.current,
        frameOptionsRef.current,
        styleOptionsRef.current,
        frameLayoutRef.current
      );
    }
  }, [appliedScale, loaded, renderStyledPreview]);

  const handleStrokeSegment = useCallback(
    (stroke: BrushStroke) => {
      if (!loaded || !maskRef.current) return;
      applyBrushStroke(maskRef.current, loaded.width, loaded.height, stroke);
      // Keep frame anchored during live painting so canvas never shifts under cursor
      renderStyledPreview(
        loaded,
        maskRef.current,
        frameOptionsRef.current,
        styleOptionsRef.current,
        frameLayoutRef.current
      );
      setHasManualEdits(true);
    },
    [loaded, renderStyledPreview]
  );

  const handleStrokeEnd = useCallback(() => {
    if (!maskRef.current || !loaded) return;
    pushHistory(maskRef.current);
    // Recompute auto-crop bounds once stroke completes if framing is active
    if (frameOptionsRef.current.preset !== 'original') {
      renderStyledPreview(
        loaded,
        maskRef.current,
        frameOptionsRef.current,
        styleOptionsRef.current
      );
    }
  }, [loaded, pushHistory, renderStyledPreview]);

  const handleUndo = useCallback(() => {
    if (!loaded || historyIndexRef.current <= 0) return;
    historyIndexRef.current -= 1;
    const prevMask = new Uint8ClampedArray(historyRef.current[historyIndexRef.current]);
    maskRef.current = prevMask;
    setHistoryMeta({
      index: historyIndexRef.current,
      length: historyRef.current.length,
    });
    setHasManualEdits(historyIndexRef.current !== autoHistoryIndexRef.current);
    renderStyledPreview(loaded, prevMask, frameOptionsRef.current, styleOptionsRef.current);
  }, [loaded, renderStyledPreview]);

  const handleRedo = useCallback(() => {
    if (!loaded || historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    const nextMask = new Uint8ClampedArray(historyRef.current[historyIndexRef.current]);
    maskRef.current = nextMask;
    setHistoryMeta({
      index: historyIndexRef.current,
      length: historyRef.current.length,
    });
    setHasManualEdits(historyIndexRef.current !== autoHistoryIndexRef.current);
    renderStyledPreview(loaded, nextMask, frameOptionsRef.current, styleOptionsRef.current);
  }, [loaded, renderStyledPreview]);

  const handleResetManualEdits = useCallback(() => {
    if (!loaded || !autoMaskRef.current) return;
    const fresh = new Uint8ClampedArray(autoMaskRef.current);
    maskRef.current = fresh;
    pushHistory(fresh);
    autoHistoryIndexRef.current = historyIndexRef.current;
    renderStyledPreview(loaded, fresh, frameOptionsRef.current, styleOptionsRef.current);
    setHasManualEdits(false);
  }, [loaded, pushHistory, renderStyledPreview]);

  // Upscaler execution (upscales framed subject cleanly, then renders crisp scaled outline + shadow)
  const handleApplyUpscale = useCallback(
    (targetScale: UpscaleFactor) => {
      if (!loaded || !maskRef.current || isProcessing) return;

      if (targetScale === 1) {
        renderStyledPreview(
          loaded,
          maskRef.current,
          frameOptionsRef.current,
          styleOptionsRef.current
        );
        setSelectedScale(1);
        setAppliedScale(1);
        return;
      }

      const currentJob = ++jobIdRef.current;
      setIsProcessing(true);
      setProcessingProgress(undefined);
      setProcessingLabel(`Upscaling ${targetScale}× with crisp edges...`);

      window.setTimeout(() => {
        if (currentJob !== jobIdRef.current || !maskRef.current) return;
        try {
          const base = composeCutout(
            loaded.sourceImageData.data,
            maskRef.current,
            loaded.width,
            loaded.height
          );
          const layout = computeFrameLayout(
            base.rgba,
            loaded.width,
            loaded.height,
            frameOptionsRef.current,
            styleOptionsRef.current
          );
          const framed = renderFramedRgba(base.rgba, layout);
          const sharpen = targetScale === 4 ? 0.68 : 0.55;
          const up = upscaleRgba(
            framed,
            layout.outputWidth,
            layout.outputHeight,
            targetScale,
            sharpen
          );
          const effectiveScale = up.width / Math.max(1, layout.outputWidth);
          const styled = applyStickerAndShadow(
            up.rgba,
            up.width,
            up.height,
            styleOptionsRef.current,
            effectiveScale
          );

          frameLayoutRef.current = layout;
          setFrameLayout(layout);
          setResultImageData(
            new ImageData(new Uint8ClampedArray(styled.rgba), styled.width, styled.height)
          );
          setTransparentRatio(styled.transparentRatio);
          setAppliedScale(targetScale);
          setSelectedScale(targetScale);
        } catch {
          setErrorMessage('Upscaling failed on this image size. Try 2× instead.');
        } finally {
          if (currentJob === jobIdRef.current) {
            setIsProcessing(false);
          }
        }
      }, 30);
    },
    [loaded, isProcessing, renderStyledPreview]
  );

  // Copy transparent RGBA PNG directly to system clipboard
  const handleCopyPng = useCallback(async () => {
    if (!loaded || !resultImageData || isProcessing) return;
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
        throw new Error('Clipboard image write is not supported in this browser.');
      }
      const blob = await imageDataToPngBlob(resultImageData);
      await Promise.race([
        navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error('Clipboard write timed out.')), 2500)
        ),
      ]);
      setCopyStatus('copied');
      copyTimerRef.current = window.setTimeout(() => setCopyStatus('idle'), 2200);
    } catch {
      setCopyStatus('error');
      copyTimerRef.current = window.setTimeout(() => setCopyStatus('idle'), 3600);
    }
  }, [loaded, resultImageData, isProcessing]);

  // Transparent RGBA PNG export
  const handleDownloadPng = useCallback(() => {
    if (!loaded || !resultImageData) return;
    void imageDataToPngBlob(resultImageData).then((blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildPngDownloadName(loaded.filename, appliedScale, frameOptions.preset);
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      setDownloadSuccess(true);
      window.setTimeout(() => setDownloadSuccess(false), 2200);
    });
  }, [loaded, resultImageData, appliedScale, frameOptions.preset]);

  // Keyboard shortcuts in active studio
  useEffect(() => {
    if (!loaded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (mod && e.key.toLowerCase() === 'c') {
        const selectedText = window.getSelection()?.toString();
        if (!selectedText) {
          e.preventDefault();
          void handleCopyPng();
        }
      } else if (e.key === '[') {
        setBrushSize((s) => Math.max(6, s - 6));
      } else if (e.key === ']') {
        setBrushSize((s) => Math.min(96, s + 6));
      } else if (e.key.toLowerCase() === 'e') {
        setActiveTool('erase');
      } else if (e.key.toLowerCase() === 'r') {
        setActiveTool('restore');
      } else if (e.key.toLowerCase() === 'v') {
        setActiveTool('move');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [loaded, handleUndo, handleRedo, handleCopyPng]);

  const handleNavigateSection = (section: 'studio' | 'upscaler' | 'samples') => {
    if (section === 'studio') {
      if (loaded) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        fileInputRef.current?.click();
      }
    } else if (section === 'upscaler') {
      if (loaded) {
        setActiveRailTab('cutout');
        window.setTimeout(() => {
          document
            .getElementById('studio-upscaler')
            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 40);
      } else {
        setUpscalerInitialFile(null);
        setUpscalerOpen(true);
      }
    } else if (section === 'samples') {
      if (loaded) {
        setLoaded(null);
        setResultImageData(null);
        window.setTimeout(() => {
          document.getElementById('samples-section')?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      } else {
        document.getElementById('samples-section')?.scrollIntoView({ behavior: 'smooth' });
      }
    }
  };

  const handleLogoClick = () => {
    jobIdRef.current++;
    setIsProcessing(false);
    setProcessingProgress(undefined);
    setLoaded(null);
    setResultImageData(null);
    setFrameLayout(null);
    setErrorMessage(null);
  };

  // Frame-aligned source preview so Before/After Compare aligns pixel-for-pixel in Trim/1:1/4:5
  const compareSourceImageData = useMemo(() => {
    if (!loaded) return null;
    const layout = frameLayout ?? makeOriginalLayout(loaded.width, loaded.height);
    if (
      layout.outputWidth === loaded.width &&
      layout.outputHeight === loaded.height &&
      layout.srcX === 0 &&
      layout.srcY === 0 &&
      layout.destX === 0 &&
      layout.destY === 0
    ) {
      return loaded.sourceImageData;
    }
    const framedSource = renderFramedRgba(loaded.sourceImageData.data, layout);
    return new ImageData(
      new Uint8ClampedArray(framedSource),
      layout.outputWidth,
      layout.outputHeight
    );
  }, [loaded, frameLayout]);

  const currentStrategyMeta = getStrategyMeta(strategy);
  const activeFrameLayout =
    frameLayout ?? (loaded ? makeOriginalLayout(loaded.width, loaded.height) : null);
  const frameLabel =
    frameOptions.preset === 'original'
      ? null
      : frameOptions.preset === 'trim'
      ? 'Trim'
      : frameOptions.preset;

  return (
    <div className="min-h-screen flex flex-col bg-[#FBEBDA] text-[#2B211A]">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/avif,image/gif"
        onChange={handleFileInputChange}
        className="sr-only"
        aria-label="Upload image file"
        data-testid="file-upload-input"
      />

      <TopBar
        hasImage={Boolean(loaded && resultImageData)}
        isProcessing={isProcessing}
        onLogoClick={handleLogoClick}
        onNavigateSection={handleNavigateSection}
        onPrimaryAction={() => {
          if (loaded && resultImageData) {
            handleDownloadPng();
          } else {
            fileInputRef.current?.click();
          }
        }}
      />

      {!loaded || !resultImageData || !activeFrameLayout || !compareSourceImageData ? (
        <UploadBento
          onSelectFile={handleSelectFile}
          onSelectSample={handleSelectSample}
          onTriggerFilePicker={() => fileInputRef.current?.click()}
          onOpenUpscaler={() => {
            setUpscalerInitialFile(null);
            setUpscalerOpen(true);
          }}
          onDropUpscaleFile={(file) => {
            setUpscalerInitialFile(file);
            setUpscalerOpen(true);
          }}
          errorMessage={errorMessage}
          onDismissError={() => setErrorMessage(null)}
        />
      ) : (
        <main className="flex-1 w-full max-w-[1360px] mx-auto px-5 sm:px-8 pb-10 pt-1">
          {errorMessage && (
            <div
              role="alert"
              className="mb-4 flex items-center justify-between gap-4 rounded-2xl bg-[#FFFDF9] border border-[#C092AD] px-5 py-3 text-sm text-[#2B211A]"
            >
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                className="text-xs font-semibold text-[#92745B] hover:text-[#2B211A] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-8 flex flex-col">
              <CutoutCanvas
                sourceImageData={loaded.sourceImageData}
                compareSourceImageData={compareSourceImageData}
                resultImageData={resultImageData}
                frameLayout={activeFrameLayout}
                frameLabel={frameLabel}
                activeTool={activeTool}
                onToolChange={setActiveTool}
                brushSize={brushSize}
                onBrushSizeChange={setBrushSize}
                brushSoftness={brushSoftness}
                onBrushSoftnessChange={setBrushSoftness}
                canUndo={historyMeta.index > 0}
                canRedo={historyMeta.index < historyMeta.length - 1}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onStrokeStart={handleStrokeStart}
                onStrokeSegment={handleStrokeSegment}
                onStrokeEnd={handleStrokeEnd}
                isProcessing={isProcessing}
                processingLabel={processingLabel}
                processingProgress={processingProgress}
                transparentRatio={transparentRatio}
                historyDepth={historyMeta.length}
                upscaleLabel={appliedScale === 1 ? '1× Base' : `${appliedScale}× Upscaled`}
                onDropNewFile={handleSelectFile}
              />
            </div>

            <div className="lg:col-span-4 flex flex-col">
              <ControlRail
                filename={loaded.filename}
                framedBaseWidth={activeFrameLayout.outputWidth}
                framedBaseHeight={activeFrameLayout.outputHeight}
                outputWidth={resultImageData.width}
                outputHeight={resultImageData.height}
                strategy={strategy}
                attemptNumber={attemptNumber}
                sensitivity={sensitivity}
                feather={feather}
                onSensitivityChange={handleSensitivityChange}
                onFeatherChange={handleFeatherChange}
                onRetryCutout={handleRetryCutout}
                onResetManualEdits={handleResetManualEdits}
                hasManualEdits={hasManualEdits}
                selectedScale={selectedScale}
                appliedScale={appliedScale}
                onSelectScale={setSelectedScale}
                onApplyUpscale={handleApplyUpscale}
                activeTab={activeRailTab}
                onTabChange={setActiveRailTab}
                frameOptions={frameOptions}
                onFrameOptionsChange={handleFrameOptionsChange}
                styleOptions={styleOptions}
                onStyleOptionsChange={handleStyleOptionsChange}
                onResetFinish={handleResetFinish}
                onCopyPng={() => void handleCopyPng()}
                copyStatus={copyStatus}
                onDownloadPng={handleDownloadPng}
                onReplaceImage={() => fileInputRef.current?.click()}
                isProcessing={isProcessing}
                downloadSuccess={downloadSuccess}
              />
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 px-1 text-xs text-[#7A614C]">
            <div className="flex flex-wrap items-center gap-3">
              <span>Shortcuts:</span>
              <span className="font-mono text-[#5E4B3C]">
                E Erase · R Restore · V Move · [ ] Brush · Ctrl+Z Undo · Ctrl+C Copy PNG
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span>Switch sample:</span>
              {STUDIO_SAMPLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleSelectSample(s)}
                  className={`font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    loaded.filename === s.filename
                      ? 'text-[#2B211A] underline underline-offset-4'
                      : 'text-[#92745B] hover:text-[#2B211A]'
                  }`}
                >
                  {s.title}
                </button>
              ))}
            </div>
          </div>
          <span className="sr-only" aria-live="polite">
            Active cutout pass: {currentStrategyMeta.label}
          </span>
        </main>
      )}

      <UpscalerModal
        isOpen={upscalerOpen}
        initialFile={upscalerInitialFile}
        onClose={() => {
          setUpscalerOpen(false);
          setUpscalerInitialFile(null);
        }}
        onSwitchToCutout={({ file, sample }) => {
          setUpscalerOpen(false);
          setUpscalerInitialFile(null);
          if (file) {
            handleSelectFile(file);
          } else if (sample) {
            handleSelectSample(sample);
          }
        }}
      />
    </div>
  );
}
