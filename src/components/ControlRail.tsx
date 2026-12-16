import {
  Check,
  Copy,
  Crop,
  Download,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react';
import { getStrategyMeta, type CutoutStrategyId } from '../utils/cutoutEngine';
import { computeUpscaledDimensions, type UpscaleFactor } from '../utils/upscaler';
import { formatPixelDimensions } from '../utils/fileValidation';
import {
  OUTLINE_SWATCHES,
  type FrameOptions,
  type FramePreset,
  type ShadowPreset,
  type StyleOptions,
} from '../utils/studioEffects';

export type ControlRailTab = 'cutout' | 'finish';

interface ControlRailProps {
  filename: string;
  framedBaseWidth: number;
  framedBaseHeight: number;
  outputWidth: number;
  outputHeight: number;
  strategy: CutoutStrategyId;
  attemptNumber: number;
  sensitivity: number;
  feather: number;
  onSensitivityChange: (value: number) => void;
  onFeatherChange: (value: number) => void;
  onRetryCutout: () => void;
  onResetManualEdits: () => void;
  hasManualEdits: boolean;
  selectedScale: UpscaleFactor;
  appliedScale: UpscaleFactor;
  onSelectScale: (scale: UpscaleFactor) => void;
  onApplyUpscale: (scale: UpscaleFactor) => void;
  activeTab: ControlRailTab;
  onTabChange: (tab: ControlRailTab) => void;
  frameOptions: FrameOptions;
  onFrameOptionsChange: (next: FrameOptions) => void;
  styleOptions: StyleOptions;
  onStyleOptionsChange: (next: StyleOptions) => void;
  onResetFinish: () => void;
  onCopyPng: () => void;
  copyStatus: 'idle' | 'copied' | 'error';
  onDownloadPng: () => void;
  onReplaceImage: () => void;
  isProcessing: boolean;
  downloadSuccess: boolean;
}

const FRAME_PRESET_OPTIONS: { id: FramePreset; label: string; hint: string }[] = [
  { id: 'original', label: 'Original', hint: 'Keeps the full original canvas size.' },
  { id: 'trim', label: 'Trim', hint: 'Auto-crops empty transparent margins tight around your subject.' },
  { id: '1:1', label: '1:1', hint: 'Centers your subject inside a balanced square PNG frame.' },
  { id: '4:5', label: '4:5', hint: 'Centers your subject inside an editorial portrait frame.' },
];

const SHADOW_PRESET_OPTIONS: { id: ShadowPreset; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'soft', label: 'Soft' },
  { id: 'float', label: 'Float' },
  { id: 'contact', label: 'Contact' },
];

export function ControlRail({
  filename,
  framedBaseWidth,
  framedBaseHeight,
  outputWidth,
  outputHeight,
  strategy,
  attemptNumber,
  sensitivity,
  feather,
  onSensitivityChange,
  onFeatherChange,
  onRetryCutout,
  onResetManualEdits,
  hasManualEdits,
  selectedScale,
  appliedScale,
  onSelectScale,
  onApplyUpscale,
  activeTab,
  onTabChange,
  frameOptions,
  onFrameOptionsChange,
  styleOptions,
  onStyleOptionsChange,
  onResetFinish,
  onCopyPng,
  copyStatus,
  onDownloadPng,
  onReplaceImage,
  isProcessing,
  downloadSuccess,
}: ControlRailProps) {
  const strategyMeta = getStrategyMeta(strategy);
  const previewDims = computeUpscaledDimensions(framedBaseWidth, framedBaseHeight, selectedScale);
  const needsApply = selectedScale !== appliedScale;

  const hasFinishActive =
    frameOptions.preset !== 'original' ||
    styleOptions.outlineWidth > 0 ||
    styleOptions.shadow !== 'none';

  const activeFrameHint =
    FRAME_PRESET_OPTIONS.find((item) => item.id === frameOptions.preset)?.hint ?? '';

  return (
    <aside
      aria-label="Cutout and upscaler controls"
      className="rounded-[28px] bg-[#FFFDF9] border border-[#E6D6C7] p-6 flex flex-col justify-between gap-5"
    >
      <div className="space-y-5">
        {/* File Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#EFE3D7]">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#2B211A] truncate">
              {filename}
            </h2>
            <p className="mt-1 text-xs text-[#7A614C] font-mono tabular-nums">
              Pass {attemptNumber} · {strategyMeta.label}
            </p>
          </div>
          <button
            type="button"
            onClick={onReplaceImage}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#92745B] hover:text-[#2B211A] whitespace-nowrap shrink-0 py-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B] rounded"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New</span>
          </button>
        </div>

        {/* Minimalist 2-Tab Rail Switcher */}
        <div
          role="tablist"
          aria-label="Studio control panels"
          className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#FBEBDA]/85"
        >
          <button
            type="button"
            role="tab"
            id="tab-cutout"
            aria-selected={activeTab === 'cutout'}
            aria-controls="panel-cutout"
            onClick={() => onTabChange('cutout')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'cutout'
                ? 'bg-[#FFFDF9] text-[#2B211A] shadow-xs'
                : 'text-[#5E4B3C] hover:text-[#2B211A]'
            }`}
          >
            <span>Cutout &amp; Upscale</span>
          </button>
          <button
            type="button"
            role="tab"
            id="tab-finish"
            aria-selected={activeTab === 'finish'}
            aria-controls="panel-finish"
            onClick={() => onTabChange('finish')}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'finish'
                ? 'bg-[#FFFDF9] text-[#2B211A] shadow-xs'
                : 'text-[#5E4B3C] hover:text-[#2B211A]'
            }`}
          >
            <Crop className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Frame &amp; Style</span>
            {hasFinishActive && (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-[#C092AD] shrink-0"
              />
            )}
          </button>
        </div>

        {activeTab === 'cutout' ? (
          <div id="panel-cutout" role="tabpanel" aria-labelledby="tab-cutout" className="space-y-6">
            {/* Section 1: Cutout & Retry */}
            <section aria-label="Background cutout controls" className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#2B211A]">
                  Background Removal
                </h3>
                {hasManualEdits && (
                  <button
                    type="button"
                    onClick={onResetManualEdits}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#92745B] hover:text-[#2B211A] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Reset strokes</span>
                  </button>
                )}
              </div>

              <p className="text-xs leading-relaxed text-[#7A614C]">
                {strategyMeta.shortHint}
              </p>

              {/* Prominent Retry Cutout CTA in Attached Blush Accent */}
              <button
                type="button"
                onClick={onRetryCutout}
                disabled={isProcessing}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-2xl bg-[#F8BED7] text-[#2B211A] text-sm font-semibold hover:bg-[#f4accb] active:scale-[0.985] transition-all duration-150 whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B]"
              >
                <RefreshCw
                  className={`w-4 h-4 shrink-0 ${isProcessing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Retry Cutout</span>
              </button>

              {/* Edge Trim & Edge Smoothness Sliders */}
              <div className="space-y-3.5 pt-1">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="cutout-sensitivity" className="font-medium text-[#5E4B3C]">
                      Edge Trim
                    </label>
                    <span className="font-mono text-[#7A614C] tabular-nums">{sensitivity}%</span>
                  </div>
                  <input
                    id="cutout-sensitivity"
                    type="range"
                    min={10}
                    max={90}
                    value={sensitivity}
                    onChange={(e) => onSensitivityChange(Number(e.target.value))}
                    className="ziscor-slider w-full"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="cutout-feather" className="font-medium text-[#5E4B3C]">
                      Edge Smoothness
                    </label>
                    <span className="font-mono text-[#7A614C] tabular-nums">{feather}px</span>
                  </div>
                  <input
                    id="cutout-feather"
                    type="range"
                    min={0}
                    max={8}
                    value={feather}
                    onChange={(e) => onFeatherChange(Number(e.target.value))}
                    className="ziscor-slider w-full"
                  />
                </div>
              </div>
            </section>

            {/* Section 2: Quality Upscaler */}
            <section
              id="studio-upscaler"
              aria-label="Image upscaler"
              className="pt-5 border-t border-[#EFE3D7] space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#2B211A]">
                  Quality Upscaler
                </h3>
                <span className="font-mono text-xs text-[#7A614C] tabular-nums">
                  {appliedScale === 1 ? '1× Active' : `${appliedScale}× Enhanced`}
                </span>
              </div>

              <div
                role="group"
                aria-label="Upscale multiplier"
                className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#FBEBDA]/80"
              >
                {([1, 2, 4] as const).map((factor) => {
                  const isSelected = selectedScale === factor;
                  return (
                    <button
                      key={factor}
                      type="button"
                      onClick={() => onSelectScale(factor)}
                      aria-pressed={isSelected}
                      className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        isSelected
                          ? 'bg-[#FFFDF9] text-[#2B211A] shadow-xs'
                          : 'text-[#5E4B3C] hover:text-[#2B211A]'
                      }`}
                    >
                      {factor === 1 ? '1× Base' : factor === 2 ? '2× Crisp' : '4× Ultra'}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-xs text-[#7A614C]">
                <span>Target size</span>
                <span className="font-mono text-[#2B211A] tabular-nums">
                  {formatPixelDimensions(previewDims.width, previewDims.height)}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onApplyUpscale(selectedScale)}
                disabled={isProcessing || !needsApply}
                className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl text-sm font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B] ${
                  needsApply
                    ? 'bg-[#C092AD] text-[#2B211A] hover:bg-[#b584a1] active:scale-[0.985]'
                    : 'bg-[#EFE3D7] text-[#7A614C] cursor-default'
                }`}
              >
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {needsApply
                    ? selectedScale === 1
                      ? 'Revert to 1× Base'
                      : `Apply ${selectedScale}× Upscale`
                    : appliedScale === 1
                    ? 'Select 2× or 4× to Upscale'
                    : `${appliedScale}× Upscale Applied`}
                </span>
              </button>
            </section>
          </div>
        ) : (
          <div id="panel-finish" role="tabpanel" aria-labelledby="tab-finish" className="space-y-5">
            {/* Section A: Auto-Crop & Aspect Presets */}
            <section aria-label="Auto-crop and aspect ratio" className="space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#2B211A]">
                  Auto-Crop &amp; Frame
                </h3>
                {hasFinishActive && (
                  <button
                    type="button"
                    onClick={onResetFinish}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#92745B] hover:text-[#2B211A] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Reset style</span>
                  </button>
                )}
              </div>

              <div
                role="group"
                aria-label="Frame aspect preset"
                className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#FBEBDA]/80"
              >
                {FRAME_PRESET_OPTIONS.map((opt) => {
                  const isSelected = frameOptions.preset === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onFrameOptionsChange({
                          ...frameOptions,
                          preset: opt.id,
                        })
                      }
                      aria-pressed={isSelected}
                      className={`py-2 px-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        isSelected
                          ? 'bg-[#FFFDF9] text-[#2B211A] shadow-xs'
                          : 'text-[#5E4B3C] hover:text-[#2B211A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <p className="text-xs leading-relaxed text-[#7A614C]">{activeFrameHint}</p>

              {frameOptions.preset !== 'original' && (
                <div className="pt-0.5">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <label htmlFor="frame-padding-slider" className="font-medium text-[#5E4B3C]">
                      Frame Padding
                    </label>
                    <span className="font-mono text-[#7A614C] tabular-nums">
                      {frameOptions.paddingPercent}%
                    </span>
                  </div>
                  <input
                    id="frame-padding-slider"
                    type="range"
                    min={0}
                    max={24}
                    value={frameOptions.paddingPercent}
                    onChange={(e) =>
                      onFrameOptionsChange({
                        ...frameOptions,
                        paddingPercent: Number(e.target.value),
                      })
                    }
                    className="ziscor-slider w-full"
                  />
                </div>
              )}
            </section>

            {/* Section B: Die-Cut Sticker Outline */}
            <section
              aria-label="Sticker outline"
              className="pt-4 border-t border-[#EFE3D7] space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#2B211A]">
                  Sticker Outline
                </h3>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-[#7A614C] tabular-nums">
                    {styleOptions.outlineWidth === 0 ? 'Off' : `${styleOptions.outlineWidth}px`}
                  </span>
                  {styleOptions.outlineWidth > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onStyleOptionsChange({
                          ...styleOptions,
                          outlineWidth: 0,
                        })
                      }
                      className="text-xs font-medium text-[#92745B] hover:text-[#2B211A] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Color Swatches */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#5E4B3C]">Border color</span>
                <div className="flex items-center gap-2" role="group" aria-label="Sticker outline color">
                  {OUTLINE_SWATCHES.map((swatch) => {
                    const isActive =
                      styleOptions.outlineWidth > 0 &&
                      styleOptions.outlineColor.toLowerCase() === swatch.hex.toLowerCase();
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        onClick={() =>
                          onStyleOptionsChange({
                            ...styleOptions,
                            outlineColor: swatch.hex,
                            outlineWidth:
                              styleOptions.outlineWidth === 0 ? 10 : styleOptions.outlineWidth,
                          })
                        }
                        aria-label={`${swatch.label} outline`}
                        aria-pressed={isActive}
                        style={{ backgroundColor: swatch.hex }}
                        className={`w-6 h-6 rounded-full border border-[#D4C2B2] transition-transform cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B] ${
                          isActive
                            ? 'ring-2 ring-[#2B211A] ring-offset-2 scale-105'
                            : 'hover:scale-105'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="sticker-outline-slider" className="font-medium text-[#5E4B3C]">
                    Outline Thickness
                  </label>
                  <span className="font-mono text-[#7A614C] tabular-nums">
                    {styleOptions.outlineWidth}px
                  </span>
                </div>
                <input
                  id="sticker-outline-slider"
                  type="range"
                  min={0}
                  max={24}
                  value={styleOptions.outlineWidth}
                  onChange={(e) =>
                    onStyleOptionsChange({
                      ...styleOptions,
                      outlineWidth: Number(e.target.value),
                    })
                  }
                  className="ziscor-slider w-full"
                />
              </div>
            </section>

            {/* Section C: Studio Shadow */}
            <section
              aria-label="Studio shadow"
              className="pt-4 border-t border-[#EFE3D7] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#2B211A]">
                  Studio Shadow
                </h3>
                <span className="font-mono text-xs text-[#7A614C] capitalize">
                  {styleOptions.shadow}
                </span>
              </div>

              <div
                role="group"
                aria-label="Studio shadow preset"
                className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#FBEBDA]/80"
              >
                {SHADOW_PRESET_OPTIONS.map((opt) => {
                  const isSelected = styleOptions.shadow === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        onStyleOptionsChange({
                          ...styleOptions,
                          shadow: opt.id,
                        })
                      }
                      aria-pressed={isSelected}
                      className={`py-2 px-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        isSelected
                          ? 'bg-[#FFFDF9] text-[#2B211A] shadow-xs'
                          : 'text-[#5E4B3C] hover:text-[#2B211A]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Pinned Export Footer: Copy PNG + Download Transparent PNG */}
      <div className="pt-4 border-t border-[#EFE3D7] space-y-3">
        <div className="flex items-center justify-between text-xs text-[#7A614C]">
          <span>Export format</span>
          <span className="font-mono text-[#2B211A] tabular-nums">
            PNG · {outputWidth} × {outputHeight}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onCopyPng}
            disabled={isProcessing}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-3.5 rounded-full bg-[#FBEBDA] border border-[#DFCDBE] text-[#2B211A] text-sm font-semibold hover:bg-[#F8BED7]/70 active:scale-[0.985] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B]"
          >
            {copyStatus === 'copied' ? (
              <>
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Copy PNG</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onDownloadPng}
            disabled={isProcessing}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-full bg-[#2B211A] text-[#FFFDF9] text-sm font-semibold hover:bg-[#92745B] active:scale-[0.985] transition-all duration-150 whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B]"
          >
            {downloadSuccess ? (
              <>
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>PNG Saved</span>
              </>
            ) : (
              <>
                <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Download PNG</span>
              </>
            )}
          </button>
        </div>

        {copyStatus === 'error' && (
          <p role="status" className="text-[11px] text-[#7A614C] text-center">
            Clipboard write is blocked in this browser view—use Download PNG instead.
          </p>
        )}
      </div>
    </aside>
  );
}
