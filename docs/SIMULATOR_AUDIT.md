# FrameCraft — Simulator Technical Audit

- **Audited revision:** `main` at `ece658f` (merge of PR #5), audited 2026-12-19.
- **Scope:** the editing simulator: timeline, A/V sync, editing state, interaction and architecture.
- **Nature of this document:** read-only findings. No application source, config, dependency or deployment file was changed.

> **Disclosure.** Most of the simulator code audited here (engine, reducer, command registry, media runtime, `SimulatorView`) came from the previous change set (PR #5). Each finding below was checked against the code as it stands, not against what that change set intended.

## Contents

1. [Checks actually performed](#1-checks-actually-performed)
2. [Current implementation overview](#2-current-implementation-overview)
3. [Functionality that works correctly](#3-functionality-that-works-correctly)
4. [Known and suspected weaknesses by area](#4-known-and-suspected-weaknesses-by-area)
5. [Reproducible scenarios](#5-reproducible-scenarios)
6. [Recommended architectural improvements](#6-recommended-architectural-improvements)
7. [Prioritized issue list](#7-prioritized-issue-list)

Classification labels used throughout:

| Label | Meaning |
|---|---|
| **Confirmed bug** | Reproduced by a probe or in the browser during this audit. |
| **Potential bug** | Follows from reading the code but was not reproduced here; requires verification. |
| **Architectural limitation** | Behaves as coded, but the design prevents correct or expected behaviour. |
| **Suggested improvement** | Not a defect. |

---

## 1. Checks actually performed

| # | Check | How | Result |
|---|---|---|---|
| C1 | Type check | `npm run lint` (`tsc --noEmit`) | **Pass.** No errors. |
| C2 | Unit tests | `npm test` (Vitest, 6 files) | **Pass.** 134/134. |
| C3 | Production build | `npm run build` | **Pass.** JS 413 kB (122 kB gzip). `dist/index.html` references `/assets/index-*.js` (root-absolute). |
| C4 | Engine probes | 18 throwaway scenarios driven through the real `editorReducer`, operations and command registry. Bundled with the repo's esbuild and run in Node from the session scratchpad; not committed. | Results are cited as **P1–P18** below. |
| C5 | Browser: GitHub Pages–style subpath | `dist/` served under `/Framecraft/` by a static server; loaded in headless Chromium (Playwright). | **Fail.** `/assets/*.js` and `/assets/*.css` return 404 and the app renders nothing. See I-1. |
| C6 | Browser: section navigation | `vite preview`: split a clip, go to Shortcuts, come back. | Timeline went from 11 clip blocks back to 7 and Undo became disabled, so the edits and history were lost. See I-5. |
| C7 | Browser: blade at a clip edge | Blade tool, click 0.3 px inside the right edge of the V2 title. | **Confirmed.** The title was not cut; V1, A1 and A2 were. See I-2. Clicking at the left edge rounded to a frame inside the title, so only the title was cut, as expected. |
| C8 | Browser: Inspector Video tab on a title | Select the title, click "Video". | The panel stays on "Title Typography", so the tab does nothing. See I-14. |
| C9 | Live GitHub Pages site | `gh api repos/lovelygoofer/Framecraft/pages` | **Not performed.** The API returned 403 to this session, so the live deployment was not inspected. |

Not performed:

- Audio/video drift measurement on real hardware.
- Cross-browser testing (Chromium only).
- Touch input.
- Performance profiling. Performance findings below come from reading the code.

Earlier session (PR #5, before the merge): a Playwright smoke test showed real H.264 playback in sync with the timeline (2.5 s vs 2.51 s), split/undo/redo, drag + undo, and a slider edit recorded as one undo step. Those results are not repeated here.

---

## 2. Current implementation overview

### 2.1 Layers and ownership

```
App.tsx ─ section router, progress persistence (debounced)            src/App.tsx
 └─ SimulatorView ─ owns EditorStore (useReducer), PlaybackEngine,    src/components/SimulatorView.tsx
    │              MediaRuntime, source-viewer selection, challenge state
    ├─ TimelineTrackArea ─ pointer gestures → reducer actions         src/components/simulator/TimelineTrackArea.tsx
    ├─ ProgramViewer ─ <video> layers + runtime.sync() every render   src/components/simulator/ProgramViewer.tsx
    ├─ SourceViewer / MediaPool / InspectorPanel / ChallengeStrip
    └─ useCommandKeyboard ─ keydown → keymap → runCommand             src/hooks/useCommandKeyboard.ts

Pure engine (no React, no DOM):
  model.ts       time base (24 fps, FRAME, EPS=1e-4, quantize), tracks, link groups, ids
  operations.ts  every edit as (doc, args) → {doc, changed, message}
  editorReducer  history, gestures, coalescing, view state
  snapping.ts    snap targets + nearest-target snapping
  invariants.ts  validateDocument(): 14 structural rules

Commands:  src/commands/registry.ts (CommandDefinition.run(ctx) + canRun), keymaps per software
Media:     PlaybackEngine (master clock) → frameResolver (what is visible/audible at t)
           → syncPolicy (seek/rate plan) → MediaRuntime (HTML media elements + Web Audio graph)
```

### 2.2 Document model (`src/types/editor.ts`, `src/engine/model.ts`)

- `EditorDocument` contains:
  - `clips[]` (flat, not nested per track),
  - fixed `tracks` (`DEFAULT_TRACKS` = V2, V1, A1, A2),
  - `markers[]`,
  - `inPoint`/`outPoint`,
  - `selectedClipIds`,
  - `seq` (id allocator).
- A `TimelineClip` holds `startTime`, `duration`, `sourceIn`, `maxDuration` (media length), `kind`, `trackId`, an optional `linkId`, `originClipId` (identity kept across splits), the transform/opacity/volume/fade properties, an optional `transitionIn`, and keyframes.
- **Audio and video are independent clips.** A camera clip with sync sound is two clips (V1 + A1) that share a `linkId`. Linking is a grouping only. Nothing records the *intended* offset between the members, so the engine cannot detect when they drift apart. The only safeguard is that operations move or trim the whole group together.
- Time is in seconds (floats). Every operation output is quantized to 1/24 s.

### 2.3 Editing state and history (`src/engine/editorReducer.ts`)

- `EditorStore = { doc, view, past[], future[], coalesce, gesture, notice }`.
- **Undo history stores whole-document snapshots.** Undo and redo swap `doc` with an entry from `past`/`future`. The stack is capped at `HISTORY_LIMIT` = 200.
- **Gestures.**
  - `moveBegin`/`trimBegin` capture a `base` document.
  - Each `moveUpdate`/`trimUpdate` recomputes the result from `base`, so there is no incremental error.
  - `gestureEnd` pushes `base` onto `past` once. A move also resolves overwrites here, via `resolveOverwrites` → `carveRange`.
  - `gestureCancel` restores `base`.
  - Any action not in `['moveUpdate','trimUpdate','gestureEnd','gestureCancel','setZoom']` first commits an open gesture.
- **Coalescing.** An `updateClip` with the same `coalesceKey` (`${clipId}:slider:${label}`) within `COALESCE_MS` = 1500 ms of the previous one reuses the same undo step. The window slides: each edit restarts it.
- Selection (`select`, `selectAll`) and view changes do not create undo steps.

### 2.4 Edit operations (`src/engine/operations.ts`)

| Operation | Function | Behaviour |
|---|---|---|
| Split / blade | `splitAt` (l.143) | Cuts the explicit or selected clips strictly under `t`. **If none of them is under `t`, it cuts every unlocked clip under `t`.** With linked selection, partners are cut too, and the right halves form a new link group. |
| Delete / ripple delete | `deleteClips` (l.184) | Expands to link partners and skips locked tracks. Ripple closes gaps only on the tracks that lost a clip, using merged intervals. |
| Move (drag, nudge) | `moveClips` (l.267) + `resolveOverwrites` (l.286) | Moves the whole set by one clamped, quantized delta. Overlaps are allowed during the drag and carved on drop. |
| Trim edge | `trimEdge` (l.310) | Bounded by media, 1-frame minimum, and (without ripple) neighbours. Linked partners sharing the same edge get the same delta. The Trim tool ripples only the members' tracks. |
| Trim to playhead | `trimToTime` (l.377) | Trims selected clips under `t`. **If none of them is under `t`, it trims every clip under `t`.** |
| Source edits | `editFromSource` (l.454) | Insert (splits and shifts all unlocked tracks), overwrite, place on top (V2), append. |
| Transition | `addTransition` (l.510) | Sets `transitionIn` on the selected picture clips. With no picture clip selected, it uses the picture clip whose **start** is nearest `t`. |
| Inspector | `updateClip` | Applies an updater function (`sanitizeInspectorEdit` protects structural fields). |

### 2.5 Playback and A/V sync (`src/media/*`)

- **`PlaybackEngine`** is the single clock (`performance.now()` × rate). It supports shuttle rates, including reverse, and stops at either end.
- **`frameResolver`** works out what is on screen and in the speakers at time `t`:
  - `resolveVideoLayers` returns the layers per video track, bottom to top. During a dissolve the outgoing clip plays into its tail handle and holds its last frame if the handle runs out.
  - `resolveAudioVoices` returns one voice per audio track, with gain from `volumeDb` × fade envelope × mute/solo.
- **`syncPolicy.planSync`**:
  - Between 0 and 4× speed the element plays natively at that rate and is re-seeked only when it drifts more than `DRIFT_TOLERANCE` = 0.15 s.
  - At any other rate (reverse, or faster than 4×) the element is paused and seeked whenever it drifts more than half a frame.
- **`MediaRuntime`** creates one `HTMLAudioElement` per audio clip id. The routing is element → GainNode → master → analyser. Video elements are rendered by `ProgramViewer`, kept muted, and registered by clip id. `sync()` runs from a `useEffect` on every `ProgramViewer` render.

### 2.6 Interaction (`TimelineTrackArea.tsx`, `useCommandKeyboard.ts`)

- Pointer capture is used for playhead scrub, clip move (after a 3 px threshold) and edge trim.
- Pixel → time conversion is `(clientX − rect.left + scrollLeft) / zoom`, quantized.
- Zoom ranges from 20 to 200 px/s.
- Keyboard shortcuts go through a window `keydown` listener and the active software's keymap. Escape dispatches `gestureCancel`. Only commands marked repeatable respond to key auto-repeat.

---

## 3. Functionality that works correctly

Each item was verified by the existing test suite (C2) and/or by this audit's probes (C4).

- **Undo/redo is exact.**
  - P12: a sequence of split, drag gesture, ripple delete and transition produced 4 undo steps. Undoing every step and redoing every step reproduced each intermediate `clips` array exactly (JSON-identical).
  - This works because history stores immutable snapshots; no inverse operations have to be computed.
- **Gestures are atomic.**
  - One drag is one undo step. Updates are recomputed from `base`, so moving back and forth cannot accumulate error.
  - Escape restores the pre-drag document, and moves after a cancel are ignored (P15).
- **An undo mid-drag keeps history consistent.** The open gesture is committed, then undone. Later pointer moves are ignored (P14). The drag is silently abandoned, which is acceptable.
- **Linked moves keep their offset.** When a clamp at t = 0 applies, it applies to the whole group (P18): A1 at 2 s and V1 at 1 s moved by −5 s ended at 1 s and 0 s.
- **Linked split** cuts both members and re-links the right halves (P1 lanes show `~link-1001` on both V1 and A1).
- **J/L-cut trims behave correctly.** Trimming V1's out point when A1's out point differs leaves A1 untouched (P13), because only partners sharing the same edge follow.
- **Ripple delete** closes the gap once per track even when the deleted ranges overlap (merged intervals; covered by unit tests).
- **Trim limits** (media bounds, 1-frame minimum, neighbours) are enforced, and the user is told when a trim is clamped.
- **Insert** keeps every unlocked track in sync: they are all split and shifted by the inserted length (P9).
- **Input is frame-quantized.** A raw time such as 2.01 s becomes a frame-exact 2.000 s cut (P17).
- **The invariants hold** across the randomized operation tests in the suite.
- **The real-media pipeline works** (earlier smoke test): the timeline clock and the video element agreed within 10 ms at 2.5 s.

---

## 4. Known and suspected weaknesses by area

The IDs refer to the prioritized list in §7.

### 4.1 Timeline behaviour

- **Fallback targeting in split and trim-to-playhead** (I-2, I-3). `splitAt` and `trimToTime` treat "the requested clip is not under `t`" the same as "nothing was requested", and then act on *every* clip under `t`.
  - This is reachable from the blade tool. Clicking within half a frame of a clip's end rounds `t` to the clip's end, so the clicked clip is not *strictly* inside `t` (C7). At the default zoom (64 px/s) that zone is ~1.3 px wide; at maximum zoom it is ~4 px.
  - It is also reachable from the keyboard: Cmd/Ctrl+B with a clip selected that is not under the playhead (P2).
- **Ripple is per-track and inconsistent with insert** (I-6).
  - Ripple delete and ripple trim shift only the tracks whose clips changed (P8, P10).
  - Insert shifts *all* unlocked tracks (P9).
  - As a result, a ripple delete on V1 leaves V2 titles and A2 music where they were, now over different picture.
  - ARCHITECTURE.md documents this behaviour ("Unaffected/locked tracks do not move"). Whether it matches DaVinci Resolve's default behaviour was not verified here.
- **Markers never move** with insert or ripple operations (I-9, P8, P9).
- **Transitions are not limited by the outgoing clip's tail handle** (I-4, P5).
  - ARCHITECTURE.md says the length is "limited by the clip and the outgoing clip's tail handle". The code limits it only by the incoming clip's own duration.
  - A full-length outgoing clip with no handle still gets a 1 s dissolve; the resolver then holds that clip's last frame.
- **Transition targeting can pick a far-away clip** (I-8). With an audio-only selection, `addTransition` picks the picture clip whose *start* is nearest the playhead. In P6 that was a title starting 5 s from the playhead.
- **Fixed tracks** (I-17). Tracks are hard-coded (`DEFAULT_TRACKS`). There is no cross-track drag (moves are horizontal only) and no multi-clip drag (`moveBegin` takes one clip plus its link partners).
- `defaultTrackFor` hard-codes `asset.id === 'asset-dialogue-a1'` (I-20).

### 4.2 A/V synchronization

- **Sync is not modelled, only grouped** (I-7). No offset is stored, so the engine cannot detect or display a lost sync. Two reachable cases:
  - Moving V1 while A1 is locked: V1 moves 1 s, A1 stays put, and they remain "linked" (P7).
  - Ripple delete with A1 locked: the next V1 clip shifts 3 s earlier while its linked A1 partner stays, with no warning and no invariant violation (P7b).

  Resolve also refuses to move locked tracks, but it shows an out-of-sync indicator. FrameCraft shows nothing.
- **Drift tolerance** (I-10). Each element may drift up to 0.15 s from the clock before it is re-seeked. Audio and video elements are corrected independently, so their *relative* offset can reach about 0.3 s before either is corrected. That is well above what people notice in lip sync (~45 ms lead / ~125 ms lag).
- **Audio gaps at cuts** (I-11). Splitting a clip gives the right half a new clip id, and `MediaRuntime` keys audio elements by clip id. Playing across a split point therefore switches to a *new* `HTMLAudioElement` that must load and seek, which likely causes an audible gap or click. This was not measured (requires real audio output).
- **Source viewer audio** plays from its own element and bypasses the Web Audio mixer, master gain and meter (I-21).
- Without an `AudioContext`, gain above 0 dB is clamped to 1 (`MediaRuntime.ts` l.161). Clip volume boosts are then silent no-ops (I-22).

### 4.3 Editing state

- History is robust. Snapshots make undo/redo exact (P12), and structural sharing keeps memory modest. The cap of 200 steps is silent.
- **Command side effects outside the reducer** (I-12).
  - `sourceEdit` in `registry.ts` (l.83) dispatches the edit, then *unconditionally* seeks the transport to `at + len`. When the edit is refused (e.g. V1 locked), the playhead still jumps (P4: playhead 2 s → 4 s, notice "Track V1 is locked").
  - The same pattern exists in `SimulatorView`'s `onBladeAt`, which records `edit.splitAtPlayhead` in `usedCommands` even when nothing was cut, which can affect challenge scoring.
- **Optimistic `canRun`** (I-18). The `clipUnderPlayhead` requirement in `canRun` ignores track locks, so the command passes the check and then fails with a notice (P11). Harmless, but the HUD briefly shows the command as if it ran.
- **`load` resets history** (`createStore`). Challenge reset is therefore not undoable. This is intended, but worth noting.
- **Actions carry functions** (I-19). `updateClip` takes an `updater` closure, so actions are not serializable. This rules out logging, replay, persistence of history, and time-travel debugging.

### 4.4 Interaction reliability

- **Navigation loses the session** (I-5, C6). `App.tsx` renders sections conditionally, so leaving the Simulator unmounts `SimulatorView`. Its reducer state, undo history, media runtime and source selection are all lost.
- **Zoom during a drag** (I-15). Move and trim compute `dx / zoom` with the *current* zoom. A zoom change mid-drag (`setZoom` deliberately keeps the gesture open) re-scales the accumulated pixel delta, so the clip jumps. Not reproduced.
- **No auto-scroll** while dragging near the viewport edge or while playing. No zoom anchoring: zooming keeps `scrollLeft` instead of keeping the playhead in view (I-16).
- `gestureEnd` is dispatched twice per drag (`onPointerUp` and `onLostPointerCapture` both call `endDrag`, l.103/108). The second call is a harmless no-op today, but this depends on `endGesture` staying idempotent.
- **Video reload during left trims** (I-13). The `<video>` `src` includes a `#t=` media fragment derived from `sourceIn` (`ProgramViewer.tsx` l.84). Every left-trim update changes `src`, so the element likely reloads on each update. Not verified in the browser.
- **StrictMode fragility.** `SimulatorView` creates the engine and runtime in `useState` initializers and destroys them in effect cleanup (l.101–110). Under React StrictMode's dev double-invoke, the cleanup would destroy instances that are then reused. `main.tsx` does not enable StrictMode, so this is latent.

### 4.5 Architecture and complexity

- `SimulatorView.tsx` (476 lines) combines several jobs:
  - store ownership,
  - media lifecycle,
  - command context construction,
  - challenge evaluation and reset,
  - layout,
  - HUD.
- Performance (code reading only; not profiled):
  - `ClipBlock` is `React.memo`'d, but receives fresh inline closures on every render, so the memo never skips.
  - The blade hover guide stores `bladeX` in `TimelineTrackArea` state on every pointermove, re-rendering every clip.
  - `AudioMeter` runs a 20 Hz `setState` rAF loop even when paused.
  - `ProgramViewer`'s `useMemo` dependencies include `t`, so it recomputes every frame anyway.

  These are fine at 6–10 clips and will matter at 100+ (I-23).
- **Two "is a clip under t" definitions.**
  - `clipAt` uses `[start−EPS, end−EPS)`.
  - `strictlyInside` (operations) and `canRun` use `(start+EPS, end−EPS)`.
  - Their disagreement at exact edges is the root cause of I-2 and I-18.

---

## 5. Reproducible scenarios

Each scenario starts in the default Simulator sandbox unless stated otherwise. "P" references can be re-run with a script that dispatches the listed actions into `editorReducer`.

| ID | Steps | Expected | Actual | Evidence |
|---|---|---|---|---|
| S1 | Press **B** (Blade). Click the V2 title within half a frame of its **right** edge (last ~1.3 px at default zoom). | Nothing is cut, or only the title. | The title is untouched; V1, A1 and A2 are each split at the title's end. | C7 (browser), P1b |
| S2 | Select the title (1–5 s). Move the playhead to 7 s. Press Cmd/Ctrl+B. | Nothing is cut ("selected clip not under playhead"), or Resolve's behaviour. | V1, A1 and A2 are all cut at 7 s. | P2 |
| S3 | Select the title. Playhead at 7 s. Trim End to Playhead (Shift+]). | Selected clip only, or a refusal. | V1, A1 and A2 are trimmed to 7 s. | P3 |
| S4 | Lock V1 and A1. Load a source range of 2 s. Playhead at 2 s. Press F10 (Overwrite). | Refused; the playhead stays. | Refused ("Track V1 is locked"), but the playhead jumps to 4 s. | P4 |
| S5 | Put a full-length clip (zero tail handle) before another clip on V1. Add Transition at the cut. | Transition refused, or limited to 0 s per ARCHITECTURE.md. | A 1 s dissolve is created; the outgoing picture freezes on its last frame. | P5 |
| S6 | Select an A2 clip only. Playhead at 6 s. Add Transition. | Applies to the picture edit at or near 6 s. | Applies to the title starting at 1 s. | P6 |
| S7 | Lock A1. Select the V1 interview. Nudge right 24 frames. | A warning, or the move is refused, or a sync indicator appears. | V1 moves 1 s; A1 stays; still linked; no indication. | P7 |
| S8 | Two linked V1/A1 pairs back to back (0–3 s, 3–6 s). Lock A1. Ripple-delete the first V1. | Sync loss is flagged. | The second V1 shifts to 0 s; its A1 partner stays at 3 s; no violation. | P7b |
| S9 | V1 clips c1, c2, c3 (0–12 s), title on V2 at 9 s, marker at 9 s. Ripple-delete c2. | Consistent with insert, or documented. | c3 moves to 4–8 s; the title and marker stay at 9 s (now over empty picture); music stays. | P8 |
| S10 | Marker at 6 s. Insert 2 s at 3 s. | Marker moves to 8 s with the content. | Marker stays at 6 s. | P9 |
| S11 | Split anything. Click **Shortcuts**, then **Simulator**. | Edit and undo history preserved. | The timeline resets and Undo is disabled. | C6 |
| S12 | Select the title. Click the Inspector **Video** tab. | Video (transform/opacity) controls. | Stays on Title Typography. | C8 |
| S13 | Build and serve `dist/` under `/Framecraft/` (as GitHub Pages does). | The app loads. | JS/CSS 404; blank page. | C5 |
| S14 (unverified) | Split the A1 dialogue at 3 s. Play from 2 s with audio on. | Seamless audio. | Suspected short gap or click at 3 s (new audio element). | Code reading |
| S15 (unverified) | Start dragging a clip, then press **=** (zoom in) before releasing. | The clip stays under the cursor. | Suspected jump by a factor of the zoom ratio. | Code reading |
| S16 (unverified) | Drag a clip's left edge slowly while watching the Program viewer. | Smooth preview. | Suspected flicker: `src` changes on every update. | Code reading |

---

## 6. Recommended architectural improvements

Listed in suggested order. None of these was implemented in this audit.

1. **Make targeting explicit in the engine.**
   - Change `SplitOptions` and `trimToTime` options to `{ mode: 'explicit', clipIds } | { mode: 'all' }`.
   - A blade click is always `explicit`, and an explicit target that is not under `t` is refused.
   - Keyboard commands choose `explicit` when there is a selection and `all` when there is none.
   - Unify `clipAt`, `strictlyInside` and `canRun` on a single `clipContains(c, t, {edge})` helper.
   - Fixes I-2, I-3 and I-18.
2. **Move command side effects behind the reducer result.**
   - Commands that pair an edit with a transport change (`sourceEdit`; any future "go to edit") should read the outcome first, for example by returning it from a `dispatchAndRead` helper or by placing a `playheadAfter` field on `OpResult`.
   - Then seek only when `changed`.
   - Record `usedCommands` only for effective edits.
   - Fixes I-12.
3. **Lift the simulator session above the section router.**
   - Keep `EditorStore` (and `PlaybackEngine`/`MediaRuntime`) in a provider mounted by `App` that outlives section switches, or keep `SimulatorView` mounted and hidden.
   - Fixes I-5.
4. **Model sync, not just grouping.**
   - Store, per link group, the reference offset (`startTime − sourceIn` per member) at link time.
   - Derive `syncOffset(clip)` and add a non-fatal `out-of-sync` diagnostic and a timeline badge.
   - Decide policy explicitly for operations touching locked partners: refuse, warn, or allow and badge.
   - Fixes I-7.
5. **Define one ripple policy.**
   - Either ripple all unlocked tracks (sync-preserving, like insert) or only affected tracks (current), and apply the same policy to insert, ripple delete, ripple trim and markers.
   - Document it in ARCHITECTURE.md and verify it against Resolve.
   - Fixes I-6 and I-9.
6. **Key audio voices by media, not clip id.**
   - Reuse the element when a clip continues contiguously from the same `originClipId` and source time (split halves).
   - Correct audio–video *relative* drift with a tighter threshold, and prefer `playbackRate` nudging over seeking for small drift.
   - Addresses I-10 and I-11.
7. **Make actions data.**
   - Replace `updateClip.updater` with a `patch: Partial<ClipProps>` validated by `sanitizeInspectorEdit`.
   - This enables action logs and replay tests, and allows persisting a session.
8. **Split `SimulatorView`.**
   - Extract `useSimulatorSession` (store + engine + runtime lifecycle, StrictMode-safe), `useCommandRunner` (context + canRun + HUD + usage tracking) and a `ChallengeController`.
   - Pass stable callbacks (`useCallback` keyed by clip id) so `ClipBlock`'s memo works, and move the blade guide into its own component.
9. **Interaction polish** (suggested improvements):
   - capture the zoom level at drag start,
   - edge auto-scroll during drags,
   - follow the playhead during playback,
   - zoom anchored on the playhead or cursor,
   - multi-clip and cross-track drag.

---

## 7. Prioritized issue list

Priority guide:

- **P0**: broken for every user, or loses work.
- **P1**: wrong edit result in normal use.
- **P2**: wrong result in edge cases, or a sync risk.
- **P3**: polish, performance or maintainability.

| ID | Pri | Classification | Issue | Location |
|---|---|---|---|---|
| I-1 | P0 | **Confirmed bug** (deployment config) | `vite.config.ts` now has `base: '/'`, but `.github/workflows/deploy.yml` still publishes to GitHub Pages, which serves the project under `/Framecraft/`. The built `index.html` loads `/assets/*`, which 404s under the subpath, so the app renders blank (C5). Media URLs from `assetUrl()` (`src/media/assetUrl.ts`, which uses `BASE_URL`; its comment still says `'/Framecraft/'`) would also resolve against `/`. The live site could not be checked (C9). Fix: restore the subpath base for the Pages build (e.g. a build-time `base` for CI only) or deploy to a root domain. Not changed here, per instructions. | `vite.config.ts`, `.github/workflows/deploy.yml`, `src/media/assetUrl.ts` |
| I-2 | P1 | **Confirmed bug** | A blade click within half a frame of a clip's end cuts *every other* unlocked clip under that time, not the clicked clip (C7, P1b). The same applies at a clip's exact start when the click rounds there (P1). Cause: `splitAt` falls back to "all clips under t" when the explicit target is not strictly inside. | `src/engine/operations.ts` `splitAt` (l.143); `TimelineTrackArea.tsx` blade `onPointerDown` (l.198) |
| I-3 | P1 | **Potential bug** (confirmed in the engine; intended behaviour needs a product decision) | Cmd/Ctrl+B and Trim Start/End to Playhead with a selection *not* under the playhead act on all clips under the playhead (P2, P3). Users expect the selection to scope the operation. | `splitAt`; `trimToTime` (l.377) |
| I-4 | P1 | **Confirmed bug** (code contradicts the documented contract) | `addTransition` ignores the outgoing clip's tail handle. A dissolve on a zero-handle cut is accepted and renders as a frozen frame (P5). `validateDocument` does not check this either. | `operations.ts` `addTransition` (l.510); `invariants.ts` `transition-too-long` |
| I-5 | P1 | **Confirmed bug** | Switching sections unmounts the simulator and discards the timeline, undo history and source selection (C6). | `src/App.tsx` (conditional `activeSection === 'simulator'`, l.103) |
| I-6 | P2 | **Architectural limitation** | Ripple delete and ripple trim shift only affected tracks, while insert shifts all tracks. V2 titles and A2 music drift relative to V1 after ripple edits (P8, P10). | `deleteClips` (l.184); `trimEdge` ripple branch (l.310+) |
| I-7 | P2 | **Architectural limitation** | Linked clips have no stored sync reference. Edits involving a locked partner silently desync linked clips (P7, P7b), and nothing detects or displays the loss. | `model.ts` link groups; `moveSet`, `deleteClips`, `trimEdge` |
| I-8 | P2 | **Potential bug** (behaviour confirmed, P6; whether it is wrong needs a product decision) | With no picture selection, the transition target is the picture clip whose *start* is nearest the playhead, even if it is seconds away, a title, or the first clip. | `addTransition` (l.510) |
| I-9 | P2 | **Architectural limitation** | Markers are not shifted by insert or ripple edits (P8, P9). | `editFromSource`, `deleteClips`, `trimEdge` |
| I-10 | P2 | **Potential bug** | Independent 0.15 s drift tolerance per element allows ~0.3 s of relative A/V offset before correction. Not measured. | `src/media/syncPolicy.ts` `DRIFT_TOLERANCE`, `planSync` |
| I-11 | P2 | **Potential bug** | Audio elements are keyed by clip id, so playback across a split switches to a fresh element. Suspected gap or click at every cut (S14). | `src/media/MediaRuntime.ts` voice creation (l.143), `sync` (l.67) |
| I-12 | P2 | **Confirmed bug** | `sourceEdit` seeks the playhead even when the edit is refused (P4). `onBladeAt` records `edit.splitAtPlayhead` as used even when nothing was cut. | `src/commands/registry.ts` `sourceEdit` (l.83–91); `SimulatorView.tsx` `onBladeAt` (l.461–465) |
| I-13 | P2 | **Potential bug** | The `<video>` `src` contains `#t=${sourceIn}`, so left-trim drags change `src` on every update and likely reload the element (S16). | `src/components/simulator/ProgramViewer.tsx` (l.84) |
| I-14 | P3 | **Confirmed bug** | The Inspector "Video" tab is shown for titles but cannot be selected (`effectiveTab` maps `'video'` → `'title'`) (C8). Title transform/opacity are also not applied in the Program viewer. The Audio tab is shown for titles, which have no audio. | `src/components/simulator/InspectorPanel.tsx` `effectiveTab` (l.29–30); `ProgramViewer.tsx` title layer |
| I-15 | P3 | **Potential bug** | A zoom change during a drag rescales the accumulated pixel delta (S15). | `TimelineTrackArea.tsx` pointer move (`dx / zoom`); `editorReducer` `setZoom` kept inside gestures |
| I-16 | P3 | **Suggested improvement** | No auto-scroll during drag or playback; zoom is not anchored to the playhead. | `TimelineTrackArea.tsx`; `view.zoomIn/zoomOut` in `registry.ts` |
| I-17 | P3 | **Architectural limitation** | Fixed four-track layout; no cross-track or multi-clip drag. | `model.ts` `DEFAULT_TRACKS`; `editorReducer` `moveBegin` |
| I-18 | P3 | **Confirmed bug** (minor) | `canRun('clipUnderPlayhead')` ignores locked tracks, so the command passes the check and then fails with a notice (P11). Three different edge rules exist for "clip under t". | `registry.ts` `canRun` (l.162); `model.ts` `clipAt`; `operations.ts` `strictlyInside` |
| I-19 | P3 | **Architectural limitation** | `updateClip` actions carry a function, so actions cannot be serialized, logged or replayed. | `editorReducer.ts` `EditorAction` |
| I-20 | P3 | **Suggested improvement** | `defaultTrackFor` hard-codes a single asset id. | `operations.ts` `defaultTrackFor` (l.422) |
| I-21 | P3 | **Architectural limitation** | Source-viewer audio bypasses the mixer and meter. | `src/components/simulator/SourceViewer.tsx` |
| I-22 | P3 | **Potential bug** | Without an `AudioContext`, clip gain above 0 dB is clamped to 1, so boosts are silent no-ops. | `MediaRuntime.ts` (l.161) |
| I-23 | P3 | **Suggested improvement** | Re-render costs: ineffective `ClipBlock` memo, blade-hover state on every pointermove, idle meter loop, `useMemo` keyed on `t`. Not profiled. | `TimelineTrackArea.tsx` (l.45–69, l.246); `ProgramViewer.tsx` (l.55, l.114) |
| I-24 | P3 | **Potential bug** (latent) | Engine and runtime are created in `useState` and destroyed in effect cleanup, which breaks if StrictMode is enabled. | `SimulatorView.tsx` (l.101–110) |
| I-25 | P3 | **Suggested improvement** | `gestureEnd` is dispatched twice per drag (pointerup + lostpointercapture). Harmless today. | `TimelineTrackArea.tsx` `endDrag` (l.80, 103, 108) |

### Suggested fix order

1. I-1: deployment, blocks everyone.
2. I-2, I-3, I-18: one targeting refactor.
3. I-5: session lifetime.
4. I-12: command outcome.
5. I-4, I-8: transitions.
6. A product decision on the ripple/sync policy (I-6, I-7, I-9), then implementation.
7. Media sync measurements (I-10, I-11, I-13) on real hardware before changing `syncPolicy`.
