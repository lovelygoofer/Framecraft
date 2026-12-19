# Editor store contract (UI ↔ engine)

This is the interface between the timeline/Inspector UI (owned by Google AI Studio) and the
editing engine and reducer (owned by Claude). It covers the P0 reliability work:

- multi-clip drag,
- primary clip tracking,
- gesture cancellation,
- safe source edits.

The engine side is implemented and tested. The UI side lists what the UI must do.

All names below are exported from `src/engine/editorReducer.ts`, `src/engine/model.ts`,
`src/commands/registry.ts` or `src/types/editor.ts`.

---

## 1. Dragging clips (single or multi-selection)

### Actions

```ts
{ type: 'moveBegin'; clipId: string; clipIds?: string[] }  // pointer down on a clip, before moving
{ type: 'moveUpdate'; rawDelta: number; playhead: number }  // seconds since pointer down (unsnapped), current playhead
{ type: 'gestureEnd' }                                      // pointer up / lost pointer capture
{ type: 'gestureCancel' }                                   // Esc
```

### What the reducer guarantees

- **The moving set:**
  - with `clipIds`: `clipId` plus every id in `clipIds` (unknown ids are ignored);
  - without `clipIds`: the **whole selection** if `clipId` is selected, otherwise just `clipId`.

    This is evaluated when the reducer processes `moveBegin`, after any `select` dispatched earlier in the same pointer event. A component's own copy of `selectedClipIds` would be stale in that case, so the UI should **not** pass the selection itself.
  - When `view.linkedSelection` is on, link partners are added.
  - Clips on locked tracks are removed from the set and never move.
  - If nothing is left, no gesture starts and `store.notice` says "Track is locked".
- **Every clip in the set moves by the same delta.** The delta is snapped (if snapping is on) using all moving clips' edges, quantized to frames, and clamped so the earliest clip stops at 0.
- **`gestureEnd` commits exactly one undo step,** resolving overwrites (with link repair). Results are identical to a keyboard nudge of the same set by the same amount.
- **No undo step is created when nothing moved:**
  - a click (no `moveUpdate`),
  - pointer jitter below half a frame,
  - dragging back to the start.
- **The gesture records the move set at `moveBegin`.** Toggling Linked Selection mid-drag does not change it.

### What the UI does (implemented in `TimelineTrackArea`, GAS 50638fa)

1. Pointer down on a clip that **is part of the current selection** (no modifier): the selection is not changed, only the UI focus hint moves (`onFocusClip`). The UI then dispatches `{ type: 'moveBegin', clipId }`, and the reducer drags the whole selection.
2. Pointer down on an **unselected** clip (no modifier): `{ type: 'select', clipId }`, then `{ type: 'moveBegin', clipId }`. Only that clip (plus partners) moves.
3. Shift/Cmd/Ctrl-click: `{ type: 'select', clipId, additive: true }`. No drag starts.
4. A 3 px threshold applies before the first `moveUpdate`. `rawDelta = (pointerX − downX) / zoomPxPerSec`.
5. Pointer up / lost capture: `gestureEnd`. Then, for a click without drag on a multi-selection, `{ type: 'select', clipId }` collapses the selection. This order matters: a `select` arriving while the gesture is open would cancel it (see §3).
6. Escape (capture-phase listener), window blur and `pointercancel`: `gestureCancel`, and pointer capture is released.

`src/engine/reliability.test.ts` › "timeline UI dispatch sequence" replays exactly this sequence. If the pointer handling changes, update those helpers.

Open item for the UI: `rawDelta` divides by the *current* zoom. A zoom change mid-drag (allowed; `setZoom` keeps the gesture) rescales the delta. Capture `zoomPxPerSec` at pointer down to avoid that.

---

## 2. Primary clip (Inspector target)

### State

```ts
EditorDocument.primaryClipId: string | null
```

- It is always one of `doc.selectedClipIds`, or `null` when nothing is selected. `validateDocument` enforces this (`primary-not-selected`).
- It is part of the document, so Undo/Redo restore it together with the selection.

### Selector and the UI focus hint

```ts
import { primaryClip } from 'src/engine/model';
primaryClip(doc): TimelineClip | null   // engine primary; falls back to the first selected clip
```

`SimulatorView` layers the UI's ephemeral focus hint (`focusedClipId`, GAS 50638fa) on top:

```ts
const primaryClipId =
  focusedClipId && doc.selectedClipIds.includes(focusedClipId)
    ? focusedClipId                 // UI: clicked an already-selected clip, or "Edit Audio" jump
    : (primaryClip(doc)?.id ?? null); // engine: last clicked clip, restored by undo/redo
```

- The focus hint covers focus changes that must not change the selection: pressing on an already-selected clip, and the Inspector's "Edit Audio" jump to a linked partner.
- `doc.primaryClipId` covers everything the reducer does: clicks, additive toggles, deletes, source edits and undo/redo.

The result is passed to `InspectorPanel` (`clip`) and `TimelineTrackArea` (`primaryClipId`).

### How it changes

All of these are automatic; there is no separate action.

| Action | `selectedClipIds` | `primaryClipId` |
|---|---|---|
| `{ type: 'select', clipId }` | clip (+ partners if Linked Selection) | `clipId` |
| clicking A1 when V1+A1 are already selected | unchanged | the A1 clip |
| `{ type: 'select', clipId, additive: true }`, clip not selected | adds clip (+ partners) | `clipId` |
| same, clip already selected | removes clip (+ partners) | unchanged, or the first remaining selected clip if the primary was removed |
| `{ type: 'select', clipId: null }` | `[]` | `null` |
| `selectAll` | all unlocked clips | unchanged if still selected, else the first |
| delete / overwrite removing the primary | pruned | first remaining selected clip, or `null` |
| source edit (insert/overwrite/…) | the new clip(s) | the new picture clip (or the audio clip if audio only) |



---

## 3. Gestures: commit and cancel rules

- **Only `gestureEnd` commits** a move or trim, and only if clips changed.
- **`gestureCancel`** restores the pre-gesture document, writes no history and clears `store.gesture`. After it, further `moveUpdate`/`trimUpdate`/`gestureEnd` from the same pointer are ignored (no-ops).
- **Undo during a drag** = cancel the drag (and nothing else): earlier history and the redo stack are untouched.
- **Any other document action during a drag** cancels the drag first, then runs on the original document. This covers `select`, `split`, `delete`, `nudge`, a new `moveBegin`/`trimBegin`, source edits, and so on. An incomplete drag is therefore never committed by accident, including when a stale gesture was never ended.
- **These actions keep the gesture running:** `setZoom`, `toggleSnapping`, `setTool`, `toggleLinkedSelection`.
- **A trim keeps the options it began with.** The ripple mode (`activeTool === 'trim'` at `trimBegin`) and Linked Selection at `trimBegin` stay fixed for the whole trim.
- `store.gesture` is non-null exactly while a drag is open. The UI may use it for cursors or overlays.
- `committedDoc(store)` returns the document an edit action will operate on (the gesture's base while a drag is open).

What the UI must do:

- Esc → `gestureCancel`. This already happens in `useCommandKeyboard`.
- Pointer up **and** lost pointer capture → `gestureEnd`. A second `gestureEnd` is a harmless no-op.
- After a cancel, ignore the rest of that pointer's movement (or keep sending updates; they are ignored).

---

## 4. Commands that can refuse (source edits)

```ts
interface CommandDefinition { run(ctx: CommandContext): CommandOutcome | void }
type CommandOutcome = { ok: true } | { ok: false; reason: string };
```

- `edit.insert`, `edit.overwrite`, `edit.placeOnTop` and `edit.append` evaluate the edit first (on `committedDoc(store)`).
- If the edit is refused (locked track, empty or reversed In/Out range, source range beyond the media, wrong track kind), they return `{ ok: false, reason }`. They dispatch nothing and **do not move the playhead**.
- On success they dispatch the edit and move the playhead to the end of the new clip.
- `canRun` also reports an empty range specifically: "Source In/Out range is empty — mark an In point before the Out point".

`SimulatorView.runCommand` shows `reason` in the HUD as a warning and does not count the command as used. Other UIs that call `cmd.run` should do the same.

---

## 5. Narrow clips and trimming (review of GAS 50638fa)

`ClipBlock` hides the trim handles when the clip is narrower than 20 px. The tooltip then says "Zoom in to trim edges". Zoom ranges from 20 to 200 px/s.

| Clip length | Handles at default zoom (64 px/s) | Handles at max zoom (200 px/s) | Keyboard Trim Start/End to Playhead |
|---|---|---|---|
| ≥ 8 frames | yes | yes | yes |
| 3–7 frames | no — zoom in | yes | yes |
| 2 frames | no | **never** (16.7 px) | yes (playhead on the middle frame) |
| 1 frame | no | **never** (8.3 px) | **no** (no frame strictly inside the clip) |

**Decision.** The zoom-in requirement is acceptable for clips of 3+ frames. Hiding handles keeps narrow clips grabbable for moving, and zooming in always reveals the handles.

It is not acceptable as the only path for 1–2 frame clips:
- The "Zoom in" hint is misleading for them.
- A 1-frame clip cannot be trimmed or extended at all from the UI; it can only be moved or deleted.

The engine handles these trims fine (`trimEdge` extends a 1-frame clip), so this is a UI-only fix. Suggested fix (UI-owned), either option works:
- show the handles of the **primary** clip regardless of width, drawn just outside its edges;
- show handles at maximum zoom even below 20 px.
