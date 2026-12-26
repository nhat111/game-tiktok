# Project status

## Livestream improvements — complete (2026-11-01)
- Phases 1–3 delivered: Luna's upper HUD, primary integration/recognizable disciples, and Terra's Windows narration. Existing artwork, gameplay, cooldowns, gift streaks, moderation, wide/no-auto defaults and 40-disciple/180-particle limits retained.
- Stream HUD stays above native y=480; top-three boards/help rotate without resetting after event banners. A single bounded slot prioritizes breakthroughs/gifts/milestones. Approved vows use two-line excerpts. Persistent measured nameplates, entrance/settle states, immediate reconnect seating and participant-targeted effects pass native/mobile review.
- New contract: persisted `narratorVoice` (Nam Minh default, Hoài My optional); `/api/narration/:id/audio` returns Windows Edge MP3 or macOS Linh WAV. Mac legacy `.wav` remains supported; MP3 providers return 406 for that alias. Windows voice preference does not change macOS Linh.
- Narration: 15-second synthesis deadline, at most three attempts for premature service closure, partial audio discarded, per-listener cancellation, bounded queue/cache, recoverable status, separate load/playback deadlines, serialized voice and music ducking.
- Final checks: Node 24.22.2 typecheck/build passed; **61/61 unit/integration tests** (including **22 narration tests**) and **25/25 browser tests** passed. One benchmark case is intentionally skipped in the browser suite and passed separately. Four inspected visual baselines reproduced without updates; all final source inputs stayed unchanged during verification.
- Benchmark: 60.048s, 40 disciples, 180 max particles, **59.55 FPS mean**, **46.75 FPS minimum 60-frame window**, **17.6ms p95** on Apple M1/Metal. No GC instrumentation. Evidence: `docs/qa/benchmark.json` and `PERFORMANCE.md`.
- Bun 1.4.4 compiled macOS arm64/x64 and Windows x64 executables in `release/`; final arm64 executable passed temporary-database startup smoke. Actual Windows/Intel executable execution remains unverified; Windows CI now includes mocked narration-provider tests.
- Actual Edge requests on macOS produced Vietnamese speech through Node 24 and both voices through Bun. Saved complete 4.344-second MP3 sample. Intermittent Hoài My failure still occurred after retries; captions/gameplay continue and later announcements may retry. Actual Windows-host speech and TikTok/OBS broadcasting remain unverified.
- Resolved validation issues: missing test browser installed in temporary storage; native speech sandbox output was incomplete, so the real Linh check ran successfully outside the sandbox; intentional HUD/scene differences were inspected before baseline replacement; a rotating-board assertion was made deterministic. Detailed evidence is in `docs/qa/ENGAGEMENT_REVIEW.md` and `VISUAL_REVIEW.md`.
- Local preview runs at `http://127.0.0.1:3001/admin` using explicit `PORT=3001`; inherited port 3000 conflicted with the reference app, which was left running. Health check passed; existing `.env` and credentials were preserved.
- Next concrete action: operator verification of Windows speech/executable and real TikTok/OBS when those environments are available. No requested local implementation remains.

## Celestial Crane & Orbiting Sword Array Integration (2026-11-01) — Complete
- **Celestial Crane (Tiên Hạc Đan Đỉnh) system (`apps/web/src/cranes.ts`) integrated into `game.ts` & `audio.ts`:**
  - 4-frame procedural spritesheet generated at runtime (`generateCraneTextures(this)`), with `crane-fly` animation registered.
  - Pre-warmed fixed pool of 8 Crane sprites with zero memory allocations in the render loop.
  - Celestial sky corridor traversal (Y: 180 to 460) with sinusoidal gliding bob (disabled deterministically under capture or `prefers-reduced-motion`).
  - Milestone reactive V-formation flocking (`craneManager.triggerFlock(5)`) triggered on `audience-milestone` and `milestone` ceremonies.
  - Ambient spawner with solitary or paired cranes gliding across mist clouds.
  - WebAudio pentatonic crane call (`playCraneCall`) with high reed/flute timbre (A5 -> D6) and mountain echo resonance.
- **Orbiting Sword Array (Bát Quái Ngự Kiếm Trận) system (`apps/web/src/swords.ts`) integrated into `game.ts` & `audio.ts`:**
  - Procedural texture generation for `flying-sword`, `sword-trail`, and `bagua-array` (`generateSwordTextures(this)`).
  - 3 concentric orbital rings around the Tứ Linh Đỉnh cauldron (Ring 1: 8 swords clockwise, Ring 2: 8 swords counter-clockwise, Reserve: 8 swords dormant).
  - True 2.5D depth sorting around the cauldron (back arc depth 1.8, front arc depth 2.4).
  - Burst reaction (`triggerBurst(intensity)`) on `action === "sword"`, expanding radii and accelerating orbits.
  - Tribulation reaction (`triggerTribulation()`) forming a protective canopy dome vibrating with celestial energy above the cauldron for 4 seconds on `tribulation-success` and `tribulation-fail`.
  - Pooled afterimage trails (32 sprites) with zero runtime allocations.
  - Crystalline sword shimmer resonance (`playSwordShimmer`) synthesized with dual harmonics.
- **Verification Evidence:**
  - `npm run check`: 0 errors.
  - `npm test`: 61/61 unit tests pass cleanly (1.6s).
  - `npm run test:e2e`: 23/23 tests pass cleanly (1 skipped benchmark, 3.5m), including visual snapshot baselines.
  - `npm run benchmark`: 60-second hardware benchmark passed with 40 disciples, 3,566 frames, 59.43 mean FPS, 0.20ms CPU update time per frame. Recorded in `docs/qa/benchmark.json`.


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
- Xianxia soundtrack: soft plucked strings synthesized in the browser (replaced the first looped track).

## Verification Summary
- `npm run check`: 0 errors.
- `npm test`: 26/26 unit tests pass.
- `npm run build`: production build succeeds.
- `npm run test:e2e`: 14/14 tests pass cleanly without `--update-snapshots` (1 skipped benchmark).
- `npm run benchmark`: 117.70 FPS mean, 47.76 FPS min window, 40 disciples, 180 max effects.

## Limits and Next Steps
- Real TikTok LIVE event ingestion and actual OBS broadcasting remain external live broadcast setup tasks requiring a live TikTok broadcast session and OBS Studio setup on the host machine.
- Local server is configured to bind `PORT=3001` (SQLite `data/tutien.sqlite`).

