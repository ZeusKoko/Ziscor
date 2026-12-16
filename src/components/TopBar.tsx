import { Download, Upload } from 'lucide-react';

interface TopBarProps {
  hasImage: boolean;
  isProcessing: boolean;
  onLogoClick: () => void;
  onNavigateSection: (section: 'studio' | 'upscaler' | 'samples') => void;
  onPrimaryAction: () => void;
}

export function TopBar({
  hasImage,
  isProcessing,
  onLogoClick,
  onNavigateSection,
  onPrimaryAction,
}: TopBarProps) {
  return (
    <header className="w-full max-w-[1360px] mx-auto px-5 sm:px-8 py-5 flex items-center justify-between gap-8">
      {/* Zone 1: Single clean wordmark */}
      <button
        type="button"
        onClick={onLogoClick}
        className="inline-flex items-center gap-2.5 text-[#2B211A] hover:opacity-80 transition-opacity whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#92745B] rounded-lg"
        aria-label="ziscor home"
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="text-[#2B211A] shrink-0"
        >
          <path
            d="M12 2.5V21.5M3.77 7.25L20.23 16.75M20.23 7.25L3.77 16.75"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
        <span className="font-display text-[22px] font-bold tracking-[-0.03em] leading-none">
          ziscor
        </span>
      </button>

      {/* Zone 2: Clean single-line navigation links */}
      <nav
        aria-label="Primary"
        className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5E4B3C]"
      >
        <button
          type="button"
          onClick={() => onNavigateSection('studio')}
          className="hover:text-[#2B211A] transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#92745B] rounded"
        >
          Cutout
        </button>
        <button
          type="button"
          onClick={() => onNavigateSection('upscaler')}
          className="hover:text-[#2B211A] transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#92745B] rounded"
        >
          Upscaler
        </button>
        <button
          type="button"
          onClick={() => onNavigateSection('samples')}
          className="hover:text-[#2B211A] transition-colors whitespace-nowrap shrink-0 py-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#92745B] rounded"
        >
          Samples
        </button>
      </nav>

      {/* Zone 3: Single primary action button */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onPrimaryAction}
          disabled={isProcessing}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#2B211A] text-[#FFFDF9] text-sm font-semibold hover:bg-[#92745B] active:scale-[0.98] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#92745B]"
        >
          {hasImage ? (
            <>
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Download PNG</span>
            </>
          ) : (
            <>
              <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Upload Image</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
