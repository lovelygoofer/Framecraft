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

- **The moving set** is `clipId` plus every id in `clipIds`. Unknown ids are ignored.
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

### What the UI must do

1. Pointer down on a clip that **is part of the current selection** (no modifier): **do not change the selection**. Dispatch `{ type: 'moveBegin', clipId, clipIds: doc.selectedClipIds }`.
2. Pointer down on an **unselected** clip (no modifier): dispatch `{ type: 'select', clipId }`, then `{ type: 'moveBegin', clipId }`. This is today's behaviour.
3. Keep the existing 3 px threshold before the first `moveUpdate`. `rawDelta = (pointerX − downX) / zoomPxPerSec`.

   **Capture `zoomPxPerSec` at pointer down:** a zoom change mid-drag must not rescale the delta.
4. On pointer up, dispatch `gestureEnd` **before** any selection change. Example: "click on a selected clip without dragging collapses the selection to it" = `gestureEnd`, then `{ type: 'select', clipId }`.

   Any document action (including `select`) that arrives while a gesture is open **cancels** the drag (see §3).

Current state of the code: `TimelineTrackArea` still calls `props.onMoveBegin(clip.id)` after selecting the clip. The callback already accepts `(clipId, clipIds?)` and `SimulatorView` forwards `clipIds`. Only the pointer-down logic in step 1 needs to change.

---

## 2. Primary clip (Inspector target)

### State

```ts
EditorDocument.primaryClipId: string | null
```

- It is always one of `doc.selectedClipIds`, or `null` when nothing is selected. `validateDocument` enforces this (`primary-not-selected`).
- It is part of the document, so Undo/Redo restore it together with the selection.

### Selector

```ts
import { primaryClip } from 'src/engine/model';
const inspectorClip: TimelineClip | null = primaryClip(doc);
```

Use this instead of `selectedClipIds[0]` or "first selected clip". For legacy documents without a primary, it falls back to the first selected clip.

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

`SimulatorView` already passes `primaryClip(doc)` to `InspectorPanel`.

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
