# Design System: LlamaDeck — Architectural Local AI Workstation

## 1. Visual Theme & Atmosphere
A restrained **Zero-VRAM Lightweight Glassmorphism** desktop workstation inspired by macOS Sonoma, Windows 11 Mica, and Raycast. Density is calibrated at **Daily App Balanced (6/10)** across a **4-layer translucent depth stack** engineered to use **0 MB of GPU VRAM** (preserving 100% of VRAM for `llama.cpp` models & KV Cache) with zero `backdrop-filter` software-blur overhead:
1. **Layer 0 · Ambient Mesh Canvas** — Soft dual-point radial ambient wash calibrated to each of the 5 themes (`teal` 青岚, `blue` 晴空, `amber` 暖砂, `violet` 暮紫, `rose` 绯樱).
2. **Layer 1 · Translucent Navigation Rail & Sticky Header** — High-clarity tinted glass surfaces (`86%`–`94%` opacity) with hairline structural edges.
3. **Layer 2 · Specular Glass Cards** — Crisp translucent panels (`84%` Light / `82%` Dark) with `1px` specular top-edge glass highlights (`inset 0 1px 0 var(--glass-highlight)`) and diffused depth shadows.
4. **Layer 3 · Crisp Floating Overlays** — Elevated high-opacity popovers, modals, and command palette (`96%`–`97%` opacity) with diffused shadows.

Electron runs with `app.disableHardwareAcceleration()` so the UI consumes zero GPU VRAM and never contends with LLM inference.

## 2. Color Palette & Roles
Strict pure **Zinc Neutral** foundation — zero warm/cool gray drift, zero pure black (`#000000`), and zero AI purple/neon gradients.

### Light Mode (Atelier Paper)
- **Studio Canvas** (`#F7F7F8`) — Primary application backdrop
- **Sidebar Surface** (`#F3F3F5`) — Quiet recessed navigation rail
- **Pure Surface** (`#FFFFFF`) — Primary cards, dialogs, and input fields
- **Recessed Well** (`#F4F4F5`) — Secondary grouped containers and segmented tracks
- **Hover Wash** (`#ECECEF`) — Interactive hover surface
- **Zinc Charcoal** (`#18181B`) — Primary headings and body ink
- **Slate Graphite** (`#3F3F46`) — Secondary labels and form text
- **Muted Zinc** (`#71717A`) — Metadata, flags, and helper captions
- **Whisper Hairline** (`rgba(24, 24, 27, 0.08)`) — Structural 1px borders
- **Defined Hairline** (`rgba(24, 24, 27, 0.15)`) — Interactive control borders on hover

### Dark Mode (Obsidian Zinc)
- **Obsidian Canvas** (`#09090B`) — Deep Zinc-950 backdrop (never `#000000`)
- **Rail Charcoal** (`#0D0D10`) — Recessed navigation rail
- **Elevated Carbon** (`#131316`) — Primary card surface with subtle top hairline sheen
- **Recessed Carbon** (`#0F0F12`) — Secondary inner containers and code wells
- **Hover Carbon** (`#1C1C21`) — Interactive hover surface
- **Alabaster Ink** (`#F4F4F5`) — Primary text
- **Silver Ink** (`#D4D4D8`) — Secondary text
- **Muted Pewter** (`#8E8E96`) — Metadata and captions
- **Dark Hairline** (`rgba(255, 255, 255, 0.08)`) — Structural 1px borders
- **Dark Strong Hairline** (`rgba(255, 255, 255, 0.16)`) — Interactive hover borders

### Singular Calibrated Accent & Semantic Status
- **Signal Teal (Default Accent)** (`#0F766E` Light / `#14B8A6` Dark) — Primary CTA, active tab indicator, focus rings (saturation < 80%, zero neon outer glow)
- **Semantic Success** (`#15803D` / `#22C55E`) — Ready state, optimal GPU fit
- **Semantic Warning** (`#B45309` / `#F59E0B`) — Hybrid offload, unsaved changes, high temperature
- **Semantic Error** (`#B91C1C` / `#EF4444`) — Failures, broken paths, OOM alerts

## 3. Typography Rules
- **UI Sans:** `"Segoe UI Variable Text", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif` — Clean, legible CJK + Latin pairing. `Inter` and generic serif fonts are BANNED.
- **Headlines:** Track-tight (`-0.02em`), controlled scale (`20px` page title, `14px` section title), weight-driven hierarchy (`650`–`700`).
- **Body:** `13.5px` with relaxed `1.55` line-height.
- **Mono / Telemetry:** `"Cascadia Code", "Cascadia Mono", Consolas, monospace` with `font-variant-numeric: tabular-nums` enforced on all ports, token counts, VRAM/RAM metrics, temperatures, and speeds.

## 4. Component Stylings
- **Buttons:** Unified `8px` radius, `36px` standard / `30px` compact height, crisp `1px` border, zero outer glow, tactile `scale(0.985)` press response. Maximum one solid primary CTA per view header.
- **Cards:** Unified `14px` radius, `20px` padding, `1px solid var(--line)` border, whisper-quiet elevation (`0 1px 2px rgba(24,24,27,0.04)`). Avoid stacking heavy cards inside cards — use `1px` dividers or subtle recessed wells (`10px` radius).
- **Inputs & Selects:** Label above (`12.5px`, medium weight), optional monospace `--flag` aligned right, `36px` height, `8px` radius, crisp `2px` accent focus ring on `:focus-visible`.
- **Segmented Controls:** Recessed pill track (`var(--panel-muted)`) with clean elevated active segment (`var(--panel)` + subtle shadow).
- **Badges & Tags:** Restrained low-saturation neutral pills (`6px` radius, `11px`–`11.5px`) with semantic color reserved strictly for status/fit/model-type signaling.
- **Modals:** Frosted subtle backdrop (`blur(6px)`), `16px` radius, smooth `160ms` spring-out entrance (`cubic-bezier(0.22, 1, 0.36, 1)`).

## 5. Layout Principles
- **App Shell:** Fixed `236px` collapsible Zinc rail + fluid main stage with `max-width: 1260px` centered content container so wide displays stay balanced and scannable.
- **Unified Top Header:** Single clean `60px` bar aligned to the stage width, showing page title + concise subtitle on the left and a single clean action cluster on the right.
- **Asymmetric Two-Column Launch Workspace:** `minmax(0, 1.45fr) minmax(300px, 0.85fr)` CSS Grid pairing Core Model/Engine config with Network/Endpoint summary — collapses cleanly to single column below `1040px`.
- **Zero Overlapping Elements:** Every status indicator, badge, and control occupies its own clear spatial zone.

## 6. Motion & Interaction
- **Easing:** Spring-inspired `cubic-bezier(0.22, 1, 0.36, 1)` for sidebar collapse, view transitions, and modal reveals.
- **GPU-Accelerated Only:** Animate `transform` and `opacity` exclusively; respect `prefers-reduced-motion: reduce`.
- **Perpetual Micro-States:** Subtle pulsing indicator dot only on live running service / active inference slots.

## 7. Anti-Patterns (Banned)
- No AI purple/indigo neon glows (`#6366f1` outer shadows banned)
- No pure `#000000` black backgrounds
- No muddy sidebar gradients or rainbow card borders
- No `Inter` font or generic serif fonts
- No `!important` overrides in `design-system.css`
- No emojis in UI chrome — use unified `UiIcon` SVG glyphs exclusively
- No fabricated metrics or filler text
