<div align="center">

# ✳ ziscor

**Minimalist, fast transparent PNG studio — neural background removal, manual brush cleanup, die-cut stickers, studio shadows, and 4× upscaling.**

![Warm Cream](https://img.shields.io/badge/Canvas-%23FBEBDA-FBEBDA?style=flat-square&labelColor=2B211A)
![Studio Blush](https://img.shields.io/badge/Accent-%23F8BED7-F8BED7?style=flat-square&labelColor=2B211A)
![Dusty Mauve](https://img.shields.io/badge/Secondary-%23C092AD-C092AD?style=flat-square&labelColor=2B211A)
![Warm Umber](https://img.shields.io/badge/Umber-%2392745B-92745B?style=flat-square&labelColor=2B211A)
![Zero API Key](https://img.shields.io/badge/API%20Keys-None%20Required-2B211A?style=flat-square)

</div>

---

**ziscor** turns any uploaded or pasted photo into a clean, transparent RGBA PNG in seconds. Built around a calm, Swiss-editorial interface, it runs neural subject segmentation locally on its Express backend with zero external API keys required—then lets you retry cutout passes, erase or restore fine edges by hand, frame and style your subject, upscale up to 4×, and copy or download the finished PNG.

---

## (01) Core Capabilities

| Studio Tool | What It Does |
| :--- | :--- |
| **Neural Background Removal** | Local server-side ISNet segmentation (`@imgly/background-removal-node`) that cleanly preserves hair, clothing, eyewear, and fine silhouettes with no paid API keys. |
| **4-Pass Retry Cutout** | Cycle through **AI Studio Cutout**, **AI Alternate Cut**, **AI Tight Edge**, and **AI Soft Recovery**—paired with live **Edge Trim** and **Edge Smoothness** sliders. |
| **Manual Erase & Restore** | Paint directly on the alpha mask with **Soft** or **Hard** brushes, live scaled brush ring, zoom/pan, before-and-after compare slider, and 20-step Undo/Redo. |
| **Auto-Crop & Aspect Frames** | Trim empty transparent margins tight around the subject (`Trim`) or center cleanly inside `1:1` square and `4:5` editorial frames with adjustable padding. |
| **Sticker Outline & Studio Shadows** | Add smooth, anti-aliased die-cut borders (via exact 2D Euclidean distance transform) in curated palette colors, plus **Soft**, **Float**, and grounded **Contact** shadows. |
| **2× & 4× Quality Upscaler** | Premultiplied-alpha Catmull-Rom bicubic resampling with contrast-adaptive luminance sharpening up to `4096 px`, keeping transparent edges halo-free. |
| **Instant Copy & Download** | Copy transparent PNGs straight to your clipboard for Figma, Canva, or Docs—or export lossless RGBA PNG files with automatic naming. |

---

## (02) Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+V` / `Cmd+V` | Paste an image directly from clipboard |
| `E` | Switch to **Erase** brush |
| `R` | Switch to **Restore** brush |
| `V` | Switch to **Move / Pan** tool |
| `[` / `]` | Decrease / increase brush size |
| `Ctrl+Z` / `Cmd+Z` | Undo last stroke or cutout pass |
| `Ctrl+Shift+Z` / `Cmd+Shift+Z` | Redo |
| `Ctrl+C` / `Cmd+C` | Copy transparent PNG to clipboard |

---

## (03) Visual Language & Palette

ziscor pairs warm studio paper surfaces with quiet editorial typography and restrained blush/mauve controls so the subject cutout stays front and center.

| Token | Hex | Usage |
| :--- | :--- | :--- |
| **Warm Cream** | `#FBEBDA` | Primary workspace canvas & soft control tracks |
| **Studio Paper** | `#FFFDF9` | Elevated bento cards, canvas stage frame & floating dock |
| **Studio Blush** | `#F8BED7` | Retry Cutout CTA, active Erase mode & preview swatch |
| **Dusty Mauve** | `#C092AD` | Upscale CTA, active Restore mode & active style indicator |
| **Warm Umber** | `#92745B` | Interactive hover states & subtle editorial accents |
| **Espresso Ink** | `#2B211A` | Primary typography, dark Download PNG CTA & warm shadows |

**Typography:** `Bricolage Grotesque` (display) · `Plus Jakarta Sans` (interface) · `JetBrains Mono` (dimensions, percentages & shortcuts)

---

## (04) Architecture & Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide icons
- **Backend:** Express (`server.ts`) serving the Vite SPA and `POST /api/remove-bg`
- **Segmentation Engine:** `@imgly/background-removal-node` (native ONNX Runtime, zero external API dependencies)
- **Client Image Pipeline:**
  - `src/utils/cutoutEngine.ts` — Matte refinement, 4-pass retry presets, brush engine & RGBA composition
  - `src/utils/studioEffects.ts` — Auto-crop bounding box, aspect framing, coordinate mapping, 2D EDT sticker outline & separable Gaussian/contact shadows
  - `src/utils/upscaler.ts` — Premultiplied-alpha bicubic 2×/4× upscaler with luminance sharpening
  - `src/utils/fileValidation.ts` — Upload format/size validation (15 MB cap) & export filename formatting

---

## (05) Getting Started

### Prerequisites

- **Node.js** `20+`
- **npm** `10+`

### Install & Run Locally

```bash
# 1. Install dependencies
npm install

# 2. Start the Express + Vite development server on http://localhost:3000
npm run dev
```

Open **`http://localhost:3000`** in your browser. Drop, paste, or select any `PNG`, `JPG`, `WebP`, `AVIF`, or `GIF` up to `15 MB`—or launch one of the built-in studio samples in one click.

> **Note:** On the very first cutout run, `@imgly/background-removal-node` fetches and caches its local ONNX weights automatically. Subsequent runs execute directly from cache with no API keys required.

---

## (06) Scripts & Testing

```bash
# Development server (Express + Vite middleware on port 3000)
npm run dev

# Type-check with TypeScript
npm run lint

# Build production frontend bundle
npm run build

# Run production server
NODE_ENV=production npm start

# Run pure image-engine unit tests (node:test via tsx)
npx tsx --test src/utils/cutoutEngine.test.ts src/utils/studioEffects.test.ts src/utils/upscaler.test.ts
```

---

<div align="center">
  <sub>Built with craft for fast, distraction-free cutouts — ✳ ziscor</sub>
</div>
