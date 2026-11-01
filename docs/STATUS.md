# Project status

## Livestream improvements — implementation in progress (2026-11-01)
- Phase 1 active: Luna implements a compact upper HUD and removes panels from the disciple floor. Primary agent owns visual acceptance and integration.
- Next: verify empty/sparse/40-disciple portrait and mobile scenes, then implement participant feedback (Phase 2), followed by Terra's Windows Edge TTS provider (Phase 3).
- Agreed contracts: preserve artwork/gameplay/40 disciples; persistent bounded nameplates; Windows Edge MP3 through `/api/narration/:id/audio`, macOS offline Linh WAV and legacy WAV route.
- Current environment: default Node is v26 rather than required Node 24; Bun is not on PATH. Locating compatible runtimes before validation. Actual Windows voice playback and TikTok/OBS remain external verification.

**Waves 1–3 are fully complete on branch `tu-tien-online` for Tu Tiên Online LIVE — Đỉnh Linh Sơn Vân Hải.** All unit, integration, visual QA, Playwright E2E, 60-second hardware benchmark, and documentation deliverables pass cleanly. Actual TikTok reception and OBS/broadcast verification remain external live broadcast setup tasks.

## Wave 3: Integration, Visual QA, E2E Suite, Benchmark & Release Documentation (Complete)
- **Cross-module contract audit:**
  - `packages/shared`, `apps/server`, `apps/web`, `public/assets` audited and aligned.
  - Sizing & aspect ratio: `tu-linh-dinh.webp` display size corrected to `590, 585` (exact 880×873 ~1.008:1 aspect ratio), grounded on circular jade dais at `y=1065` with `origin (0.5, 1)`.
  - Admin & Overlay UX: Removed legacy `"Lễ Phật !le"` labels, verified `!tu` / `!dan` / `!phapbao` / `!dokiep` action labels and ARIA attributes. Fixed simulator subscriber lifecycle in `admin.tsx` using `mappingsRef` and `giftIdRef` to prevent arriving snapshots from aborting disciple spawning.
  - Tribulation overlay: Updated `TempleView.tsx` with `tribulationCeremony` guard ensuring breakthrough banners ("Đột phá Luyện Khí!", "Hộ trận cản lôi") are never masked by concurrent gift announcements.
- **In-process Playwright E2E harness (`tests/e2e/fixture.ts`):**
  - Resolved macOS sandbox network/IPC constraints (`MachPortRendezvousServer: Permission denied`, `connect EPERM 127.0.0.1`) without requiring unsandboxed execution.
  - Created zero-socket in-process HTTP routing via Node `Duplex` pairs (`createPair()`) feeding `temple.server.emit('connection')`, and in-process WebSocket synchronization via Playwright `routeWebSocket()` dispatching `engine.snapshot()` directly.
  - Launched Chromium with `--single-process --no-sandbox --autoplay-policy=no-user-gesture-required` with test-scoped browser lifecycle management.
- **Deterministic E2E Verification:**
  - **14/14 Playwright E2E tests pass cleanly** (55.5s) without `--update-snapshots`:
    - `operator.spec.ts`: wide/close camera framing, admin desktop/mobile responsiveness, action/gift/vow flows, breakthrough synchronization (`!tu` → `!dokiep`), settings durability.
    - `engagement.spec.ts`: `!phapbao` gift requirement, instant Trúc Cơ Hộ Pháp breakthrough, session reset preserving lifetime progress and realms, 1080×1920 portrait and 390×844 mobile layouts.
    - `narration.spec.ts`: Tiên Âm Linh synthesis, streak grouping, audio ducking, OBS auto-audio, bootstrap suppression.
    - `audience.spec.ts`: 100/1000/2000 milestone celebrations, dip immunity, share invitations.
    - `audio.spec.ts`: explicit game audio activation, muted admin preview.
- **Native Visual QA & Asset Replacement:**
  - Inspected generated snapshots at native scale (`view_file`): `admin-desktop-darwin.png`, `admin-mobile-darwin.png`, `temple-wide-darwin.png`, `temple-close-darwin.png`, `audience-1000.png`, `engagement-portrait.png`, `engagement-mobile.png`.
  - Replaced all legacy pagoda screenshots in `.impeccable/review/` (`temple-wide.png`, `temple-close.png`, `desktop.png`, `mobile.png`) and `screenshots/` (`game.png`, `admin-dashboard.png`, `admin-setting.png`) with authentic Tu Tiên Online LIVE captures.
- **60-Second Hardware Benchmark:**
  - Executed sequentially (`npm run benchmark`) on Apple M5 (10 cores, 24 GiB RAM, macOS arm64, ANGLE Metal WebGL):
    - **Mean FPS:** `117.70 FPS` (requirement: >= 30 FPS).
    - **Minimum 60-frame window:** `47.76 FPS` (requirement: >= 30 FPS).
    - **P95 frame time:** `9.8ms`.
    - **Total frames:** `7,058` frames over 60.051 seconds.
    - **Visitors (Disciples):** `40` (requirement: === 40).
    - **Max active effects:** `180` (capped at particle pool limit).
    - **Phaser update CPU time:** `~0.1ms`.
  - Verified and recorded in `docs/qa/benchmark.json`, `docs/qa/PERFORMANCE.md`, `docs/qa/VISUAL_REVIEW.md`, and `docs/qa/ENGAGEMENT_REVIEW.md`.
- **Release Documentation:**
  - Updated `AGENTS.md`, `README.md`, `PRODUCT.md`, `docs/IMPLEMENTATION_PLAN.md`, and `docs/STATUS.md` reflecting **Tu Tiên Online LIVE — Đỉnh Linh Sơn Vân Hải** (`PORT=3001`, `data/tutien.sqlite`, commands `!tu`, `!dan`, `!dokiep`, `!daotam`, `!phapbao`, 10 Cảnh Giới, OBS `1080×1920`, exact verification metrics, external TikTok/OBS live setup limits).

## Wave 2: 10 Cảnh Giới & Gameplay Mechanics (Delivered)
- 10 Cảnh Giới progression: Phàm Nhân → Luyện Khí → Trúc Cơ → Kim Đan → Nguyên Anh → Hóa Thần → Luyện Hư → Hợp Thể → Đại Thừa → Độ Kiếp.
- Free commands: `!tu` (vận công tu tập), `!dan` (luyện đan), `!dokiep` (đột phá cảnh giới), moderated `!daotam <lời thề>` (bia đạo tâm).
- High-tier gifts bestow instant Hộ Pháp breakthrough to Trúc Cơ.
- Ranking boards: Thiên Bảng (Công huân · linh bảo), Tinh tấn · tu luyện, Bảng Phong Thần Cảnh Giới.
- Port changed to `PORT=3001`, database changed to `data/tutien.sqlite`.
- 26/26 unit tests passing.

## Wave 1: Xianxia Re-Skin & Visual Assets (Delivered)
- Asset replacement: Đỉnh Linh Sơn Vân Hải background (`linh-son-hall.webp`), Tứ Linh Đỉnh bronze-jade cauldron (`tu-linh-dinh.webp`), 40 disciples in robes (`cultivators.png`), circular jade dais, spiritual qi flames, flying jade swords.
- Visual theme: Celadon & Gold (**Vân Ngọc & Kim Quang**) palette, deep jade (#0b1d19), misty celadon (#1b3b35, #2e5950), golden highlights (#f6d365, #fda085, #e5b869).
- Xianxia soundtrack: `music.mp3` guzheng / flute / chime meditation audio.

## Verification Summary
- `npm run check`: 0 errors.
- `npm test`: 26/26 unit tests pass.
- `npm run build`: production build succeeds.
- `npm run test:e2e`: 14/14 tests pass cleanly without `--update-snapshots` (1 skipped benchmark).
- `npm run benchmark`: 117.70 FPS mean, 47.76 FPS min window, 40 disciples, 180 max effects.

## Limits and Next Steps
- Real TikTok LIVE event ingestion and actual OBS broadcasting remain external live broadcast setup tasks requiring a live TikTok broadcast session and OBS Studio setup on the host machine.
- Local server is configured to bind `PORT=3001` (SQLite `data/tutien.sqlite`).

