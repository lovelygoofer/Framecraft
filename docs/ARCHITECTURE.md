# FrameCraft architecture

This document is the contract between everyone (people and agents) working on FrameCraft.
Read it before adding features so that new work extends the shared modules instead of
duplicating them. Anything listed under **Shared interfaces** is a stable contract: change it
only together with its tests and this document.

```
src/
  types/editor.ts          Domain types (documents, clips, challenges, progress)
  engine/                  Pure editing engine — no React, no DOM
    model.ts               Time base, tracks, link groups, createDocument()
    operations.ts          Timeline operations (split, delete, move, trim, source edits, …)
    snapping.ts            Snap targets and snapping maths
    invariants.ts          validateDocument(): the rules every document must satisfy
    clipFactory.ts         createClipFromAsset(), inspector defaults and ranges
    editorReducer.ts       EditorStore + EditorAction: the ONLY way to change editor state; undo/redo
  commands/                What the user can do, and which keys do it
    registry.ts            CommandDefinition list (software-agnostic operations)
    software.ts            SoftwareConfig per product (versions, support level, terminology)
    bindings.ts            ShortcutBinding data per product/version (+ verification source)
    keys.ts                Chord parsing, OS modifiers, KeyboardEvent → chord, reserved chords
    keymap.ts              Effective keymap (defaults + custom), validation, search
    practice.ts            Trainer queue selection + session reducer
  media/                   Real playback
    PlaybackEngine.ts      Master clock (TransportControls)
    frameResolver.ts       Which video layers / audio voices are live at time t
    syncPolicy.ts          How far a media element may drift before it is corrected
    MediaRuntime.ts        Drives <video>/<audio> + Web Audio mixer and meter
    usePlayback.ts         React subscription helpers
    assetUrl.ts            BASE_URL-aware URLs (GitHub Pages lives under /Framecraft/)
  challenges/evaluator.ts  Challenge criteria helpers and evaluateChallenge()
  persistence/             Progress storage
    schema.ts              Current schema, defaults, field-wise validation
    migrations.ts          v1 → v2 … migrations
    repository.ts          ProgressRepository interface + localStorage implementation
    progress.ts            Pure progress transitions
    practiceTime.ts        Active practice time measurement
    proficiency.ts         Proficiency levels (separate from completion)
  hooks/useCommandKeyboard.ts   Keyboard → command dispatch for the simulator
  components/              React views (presentational + wiring only)
  data/                    Media assets, demonstrations, challenges
```

## Design decisions

### 1. One editing engine, DaVinci Resolve semantics
There is one engine. DaVinci Resolve is the fully supported product. After Effects and CapCut
are **preview** modes: they get their own keyboard bindings and terminology, but timeline
behaviour is Resolve's. Adding a product means adding a `SoftwareConfig` and bindings, not a new
engine. Behaviour that differs per product must be added as an explicit option on an operation
(e.g. `ripple: boolean`), never as a fork.

### 2. Pure reducer, immutable documents
`EditorDocument` holds everything an edit can change: clips, tracks (mute/solo/lock), markers,
In/Out marks and selection. `editorReducer(store, action)` is pure. Components never mutate
state, never call `setState` inside another updater, and never perform side effects in
reducers. Side effects (media sync, persistence, timers) happen in effects that react to state.

### 3. Undo/redo = whole-document snapshots
Every committed operation pushes the previous `EditorDocument` onto `past` (limit 200). Because
documents are immutable and structurally shared, snapshots are cheap and restoration is exact
(clips, splits, trims, inspector values, keyframes, transitions, markers, marks, track flags,
selection). Rules:
- Pointer gestures (`moveBegin/moveUpdate/gestureEnd`, `trimBegin/trimUpdate/gestureEnd`) are
  one undo step. Updates are always computed from the gesture's base document, so dragging is
  reversible and never accumulates rounding error.
- Only `gestureEnd` commits a gesture, and only if the clips actually changed (a click, sub-frame
  jitter or dragging back to the start records nothing). `gestureCancel` (Esc), Undo, or any
  other document action arriving mid-gesture cancels it: the base is restored and no history is
  written. View actions (zoom, snapping, tool, linked selection) keep the gesture running; a
  gesture keeps the linked/ripple options it started with. See `docs/EDITOR_STORE_CONTRACT.md`.
- Inspector edits with the same `coalesceKey` within 1.5 s form one undo step (one slider drag).
- Selection changes alone, tool/snapping/zoom (`EditorViewState`) and the playhead are not undo
  steps (as in Resolve). Undo restores the selection that belonged to the restored document.

### 4. Time is frame-quantised
`TIMELINE_FPS = 24`. All positions are snapped to frames (`quantize`) inside operations, and
comparisons use `EPS`. Never store an unquantised time in a document.

### 5. Clip identity and links
- `linkId` groups clips that are edited together (picture + sync sound). Splitting a linked
  group gives the right-hand halves a new shared `linkId`; groups with one clip left are pruned.
  `linkedClipId` is legacy and converted by `normalizeClips()`.
- `originClipId` survives splits/overwrites, so challenges can identify "the interview clip"
  regardless of how many pieces it was cut into.
- With **linked selection** on (default), selecting, splitting, deleting, moving, nudging and
  trimming act on the whole link group; trims apply the same delta to all partners.
- **Overwrites keep links truthful** (`carveRange` → `relinkCarvedGroups` in `operations.ts`).
  When an overwrite removes the head or tail of a linked clip, the remnant keeps its link and its
  partners keep their full length (they now run under the new material, like an L/J-cut). When
  it removes the middle, the two remnants each stay linked to their own sound/picture: partners
  are cut (seamlessly) where the right remnant starts, and the right pieces form a new group. If
  a partner that must be cut is on a locked track, the group is unlinked rather than left
  half-linked. `linkIntegrityViolations()` (invariants.ts) checks the result in tests.
- **Primary clip.** `doc.primaryClipId` is the clip the user clicked last (the Inspector target);
  it is always selected (or null). Read it with `primaryClip(doc)`.

### 6. Editing semantics (Resolve)
| Operation | Behaviour |
|---|---|
| Split at playhead | Selected clips under the playhead (+ linked partners); with no selection, every unlocked clip under the playhead. Cuts exactly on an edit point are no-ops. |
| Blade click | Splits the clicked clip (+ linked partners) at the clicked frame. |
| Delete (lift) | Removes clips, leaves a gap. |
| Ripple delete | Removes clips and closes the gap on every affected track (merged intervals, so deleting overlapping ranges on V1 and A1 shifts each once). Unaffected/locked tracks do not move. |
| Move (drag/nudge) | Moves the requested clips (grabbing a selected clip drags the whole selection) plus their link partners when Linked Selection is on; locked tracks never move. All clips move by one delta, clamped so none goes before 0. When dropped, the moved clips overwrite what they land on (see §5 for links). Drag and nudge of the same set give identical results. |
| Trim | Limited by the media's source range (`sourceIn ≥ 0`, `sourceIn + duration ≤ maxDuration`), the minimum length (1 frame) and — without ripple — the neighbouring clip. Titles are not source-bounded. Trim tool = ripple trim. |
| Insert (F9) | Splits all unlocked tracks at the playhead and pushes everything right (keeps sync). |
| Overwrite (F10) | Replaces the range on the target track(s); links are repaired as in §5. A refused edit (locked track, empty range, wrong track kind) changes nothing and does not move the playhead. |
| Place on top (F12) | Puts picture on V2. |
| Append (Shift+F12) | Adds after the end of the timeline. |
| Add transition | Cross dissolve at the head of the selected clip, else at the picture edit nearest the playhead; length limited by the clip and the outgoing clip's tail handle. |

`validateDocument()` lists every invariant (no overlaps per track, track kind matches clip kind,
link groups on distinct tracks, source bounds, fades/transitions ≤ duration, …). The test suite
runs thousands of random operations and asserts no violations.

### 7. Commands and bindings are separate
- A **command** (`commands/registry.ts`) is an operation the simulator can perform. It has an
  id, label, description, category, context requirements (`selection`, `clipUnderPlayhead`,
  `sourceRange`, `undoHistory`, `redoHistory`), a `repeatable` flag for key auto-repeat and a
  `run(ctx)` that dispatches actions / drives the transport.
- A **binding** (`commands/bindings.ts`) maps keys to a command for one product (and optionally
  specific versions), with separate macOS and Windows chords and a `verification` record.
- The simulator, toolbar buttons and the shortcut trainer all use the same registry and keymap.
  The trainer only shows bindings returned by `bindingsFor(software, version)`, and tests assert
  every binding targets a registered command — so the trainer cannot teach something the
  simulator cannot do.

**Binding verification.** DaVinci Resolve bindings were checked against Blackmagic Design's
keyboard-shortcut guide (macOS notation; Windows uses Ctrl for Cmd and Alt for Opt). CapCut
bindings were checked against CapCut's desktop tutorial site. After Effects bindings are marked
`community` because Adobe's help pages could not be fetched from the build environment — verify
them against Adobe's current shortcut reference before marking them `vendor-doc`. The trainer
shows each binding's verification status and source link.

### 8. Keyboard handling
`keys.ts` turns a `KeyboardEvent` into a canonical chord such as `Cmd+Shift+L`:
- macOS modifiers are `Cmd` (meta), `Ctrl`, `Opt`, `Shift`; Windows uses `Ctrl`, `Alt`,
  `Shift`, `Win`. Cmd and Ctrl are **different** on macOS; a Windows chord containing `Cmd` is
  invalid.
- Punctuation uses `KeyboardEvent.code` (physical key), letters use `key` unless Alt/Opt is held
  (Opt+letter produces symbols on macOS).
- Chords the browser/OS will not deliver (`Cmd/Ctrl+T`, `Cmd/Ctrl+W`, `Cmd/Ctrl+N`, any
  Windows-key chord, …) are listed in `RESERVED`. Custom mappings may not use them; built-in
  bindings that use them (Resolve's Cmd+T *Add Transition*) are flagged in the UI and remain
  available through toolbar buttons and the trainer's on-screen keyboard.
- `useCommandKeyboard` ignores text inputs and IME composition, prevents the browser default for
  every bound chord and for disruptive unbound keys (Space, arrows, Backspace, Page keys, `/`, `'`),
  and only lets key auto-repeat re-run commands marked `repeatable`.

Custom mappings are per binding **and per OS** (`{ mac?: 'Cmd+K', win?: 'Ctrl+K' }`) and replace
the defaults on that OS. `validateCustomMapping()` rejects modifier-only input, foreign
modifiers, reserved chords and conflicts with other bindings of the same product/version.

### 9. Real media playback
Media files live in `public/media/` (H.264/AAC, 640×360, 24 fps, with burned-in source timecode
and frame numbers so sync can be checked by eye). Regenerate them with
`scripts/generate-media.sh` (requires ffmpeg).

- `PlaybackEngine` is the master clock (monotonic `performance.now()`), with J/K/L rates
  including reverse. The playhead never follows a media element.
- `frameResolver` answers "what is visible/audible at t": video layers bottom→top with
  dissolve opacity (the outgoing clip keeps playing into its tail handle), audio voices with gain
  = clip dB × fades × clip mute × track mute/solo.
- `MediaRuntime` positions real `<video>` elements (registered by `ProgramViewer`) and owns one
  `HTMLAudioElement` per audio clip routed through Web Audio
  (`element → clip gain → master → analyser → speakers`), so overlapping tracks really mix and
  the meter shows the real output level. `syncPolicy.planSync()` corrects drift > 150 ms by
  seeking, uses native playback rates up to 4×, and steps by seeking for reverse playback.
- Video elements for clips starting within 1.5 s are pre-mounted (hidden) so cuts don't flash.

### 10. Challenges
Criteria are functions of `ChallengeEvaluationContext { doc, initial, usedCommands }` returning a
boolean or `{ passed, detail }`. Write criteria with the helpers in `challenges/evaluator.ts`
(`sourceRanges`, `contiguous`, `linkedInSync`, `onlyOrigins`, `timingUnchanged`, …). They identify
clips by `originClipId` and track, check positions/durations with a 2-frame tolerance, and fail
on unrelated extra clips, so an unrelated edit cannot satisfy a criterion. `evaluateChallenge()`
adds a failing "Timeline is valid" result if any invariant is broken, and returns a partial score.
Every challenge has tests for: initial state fails, a reference solution passes, and plausible
wrong solutions fail.

### 11. Persistence
- Stored under `framecraft.progress` as `{ schemaVersion, savedAt, data }`. Legacy v1 data
  (`framecraft_progress_v1`) is migrated on first load and left in place for rollback.
- `validateProgress()` checks each field/entry and drops only invalid entries. Corrupt payloads
  are backed up under `framecraft.progress.corrupt-<time>`. Data written by a **newer** schema is
  loaded read-only and never overwritten.
- `App` holds `UserProgress` in state, updates it only through the pure functions in
  `persistence/progress.ts`, and saves through `ProgressRepository` in a debounced effect
  (flushed on `pagehide`).
- Practice time is measured, not estimated: `PracticeTimeAccumulator` counts time only while the
  tab is visible and with input in the last 60 s, per area (simulator, shortcuts,
  demonstrations, challenges).
- Completion (`completedChallenges`, `completedDemos`) is separate from proficiency
  (`challengeAttempts`, `shortcutStats` → `proficiency.ts`).

To move to a cloud backend, implement `ProgressRepository` (`load`, `save`, `clear`) and swap
the instance in `App.tsx`. Keep `schemaVersion` in the payload and reuse `migrate()` and
`validateProgress()` server-side or client-side.

## Shared interfaces

These are the contracts other components and agents (including UI work in Google AI Studio)
should build against.

| Interface | File | Purpose |
|---|---|---|
| `EditorDocument`, `EditorViewState`, `TimelineClip`, `TrackState`, `TimelinePreset` | `types/editor.ts` | Editor data |
| `EditorAction`, `editorReducer`, `createStore` | `engine/editorReducer.ts` | All state changes |
| `CommandDefinition` (`run` may return `CommandOutcome`), `CommandContext`, `TransportControls`, `canRun` | `commands/registry.ts` | Operations |
| `primaryClip`, `committedDoc`, multi-clip `moveBegin`, gesture rules | `engine/model.ts`, `engine/editorReducer.ts` | UI ↔ store contract (`docs/EDITOR_STORE_CONTRACT.md`) |
| `ShortcutBinding`, `bindingsFor` | `commands/bindings.ts` | Key data |
| `buildKeymap`, `resolveChord`, `validateCustomMapping`, `searchBindings` | `commands/keymap.ts` | Keymaps |
| `PlaybackEngine` (`TransportControls` + `subscribe/getSnapshot`) | `media/PlaybackEngine.ts` | Clock |
| `resolveVideoLayers`, `resolveAudioVoices` | `media/frameResolver.ts` | What plays at t |
| `MediaRuntime` (`registerVideo`, `sync`, `levelDb`, `unlockAudio`) | `media/MediaRuntime.ts` | Media elements |
| `evaluateChallenge`, criteria helpers | `challenges/evaluator.ts` | Challenges |
| `ProgressRepository`, progress transitions | `persistence/` | Progress |

### Media-player contract (for UI work)
A player component receives `doc`, a `PlaybackEngine` and a `MediaRuntime`:
1. Subscribe to the clock with `usePlaybackSelector(engine, selectFrame)` (re-render per frame,
   not per animation tick).
2. Render `resolveVideoLayers(doc, t)` in order; mount one `<video muted playsInline>` per video
   clip id and pass it to `runtime.registerVideo(clipId, el)` in the ref callback.
3. After each render call `runtime.sync(doc, engine.getTime(), engine.getRate())`.
4. Never set `currentTime`/`play()` on those elements yourself, and never move the playhead from
   a media event — call `engine.seek()` / `engine.play()` instead.
5. Call `runtime.unlockAudio()` from a user gesture before expecting sound.

### Adding things
- **A command:** add the id to `CommandId` and a definition in `registry.ts`, implement any new
  editing logic as a pure function in `engine/operations.ts` + a reducer action, and add tests.
- **A shortcut:** add a `ShortcutBinding` with mac/win chords, versions if it is
  version-specific, and an honest `verification` record. Tests reject bindings to unknown
  commands and duplicate chords.
- **A product/version:** add or extend a `SoftwareConfig`; scope bindings with `versions`.
- **A challenge:** add it to `data/challenges.ts` using evaluator helpers, plus tests for the
  initial state, a solution and false positives in `challenges/challenges.test.ts`.
- **A schema change:** bump `CURRENT_SCHEMA_VERSION`, add `MIGRATIONS[previous]`, update
  `validateProgress()`, and add a fixture of the old shape to `persistence.test.ts`.

## Checks
`npm run lint` (TypeScript), `npm test` (Vitest), `npm run build`. CI
(`.github/workflows/ci.yml`) runs all three on every push and pull request; the Pages deploy runs
them before publishing.

## Known limitations
- Dragging clips between tracks is not supported yet (moves are horizontal).
- In After Effects/CapCut preview modes, timeline behaviour follows Resolve.
- The source viewer's In/Out are set with its buttons; the I/O keys mark the timeline.
- Browsers without H.264/AAC support cannot play the sample media (all current desktop browsers can).
