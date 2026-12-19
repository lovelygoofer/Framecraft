/**
 * Command registry: the single list of editing operations the simulator can perform.
 *
 * A command is software-agnostic ("split at playhead"). Software-specific key bindings live in
 * bindings.ts and MUST point at a command here — the shortcut trainer only teaches bindings whose
 * command exists, so it can never teach something the simulator cannot do (enforced by tests).
 */
import type { EditorDocument, MediaAsset, ShortcutCategory } from '../types/editor';
import { committedDoc, type EditorAction, type EditorStore } from '../engine/editorReducer';
import { editFromSource, type SourceEditMode } from '../engine/operations';
import { clipEnd, EPS, FRAME, quantize, sequenceEnd, TIMELINE_FPS } from '../engine/model';

/** Playback controls the commands need. Implemented by src/media/PlaybackEngine. */
export interface TransportControls {
  getTime(): number;
  getRate(): number;
  play(rate?: number): void;
  pause(): void;
  togglePlay(): void;
  seek(time: number): void;
}

export interface SourceSelection {
  asset: MediaAsset;
  syncAsset?: MediaAsset;
  sourceIn: number;
  sourceOut: number;
}

export interface CommandContext {
  store: EditorStore;
  dispatch(action: EditorAction): void;
  transport: TransportControls;
  /** Clip loaded in the source viewer with its In/Out range, if any. */
  source: SourceSelection | null;
  ui: { zoomToFit(): void };
}

export type ContextRequirement = 'selection' | 'clipUnderPlayhead' | 'sourceRange' | 'undoHistory' | 'redoHistory';

export type CommandId =
  | 'tool.select' | 'tool.blade' | 'tool.trim'
  | 'toggle.snapping' | 'toggle.linkedSelection'
  | 'edit.splitAtPlayhead' | 'edit.splitAllAtPlayhead'
  | 'edit.deleteLift' | 'edit.deleteRipple'
  | 'edit.insert' | 'edit.overwrite' | 'edit.placeOnTop' | 'edit.append'
  | 'edit.addTransition'
  | 'edit.rippleTrimStart' | 'edit.rippleTrimEnd' | 'edit.trimStart' | 'edit.trimEnd'
  | 'edit.nudgeLeft' | 'edit.nudgeRight'
  | 'edit.selectAll' | 'edit.deselectAll'
  | 'history.undo' | 'history.redo'
  | 'transport.playPause' | 'transport.shuttleForward' | 'transport.shuttleStop' | 'transport.shuttleReverse'
  | 'transport.stepBack' | 'transport.stepForward' | 'transport.stepBackSecond' | 'transport.stepForwardSecond'
  | 'transport.prevEdit' | 'transport.nextEdit' | 'transport.goToStart' | 'transport.goToEnd'
  | 'mark.in' | 'mark.out' | 'marker.add'
  | 'view.zoomToFit' | 'view.zoomIn' | 'view.zoomOut';

export interface CommandDefinition {
  id: CommandId;
  label: string;
  description: string;
  category: ShortcutCategory;
  /** What must be true for the command to do anything (shown when it cannot run). */
  requires?: ContextRequirement[];
  /** Keyboard auto-repeat re-triggers the command (frame stepping yes, toggles no). */
  repeatable?: boolean;
  /** What the learner sees in the interface. */
  visualEffect: string;
  /**
   * Execute the command. Return `{ ok: false, reason }` when it is known up front that the command
   * cannot do anything: the caller then shows `reason` as a warning and does not count the command
   * as used. Returning nothing means "dispatched" (the reducer reports its own notices).
   */
  run(ctx: CommandContext): CommandOutcome | void;
}

export type CommandOutcome = { ok: true } | { ok: false; reason: string };

const MAX_SHUTTLE = 4;

function editPoints(doc: EditorDocument): number[] {
  const pts = new Set<number>([0]);
  for (const c of doc.clips) {
    pts.add(c.startTime);
    pts.add(clipEnd(c));
  }
  return [...pts].sort((a, b) => a - b);
}

/**
 * Source edits change the document AND the playhead. The edit is evaluated first, on exactly the
 * document the reducer will use, so a refused edit (locked track, empty range, wrong track kind…)
 * leaves the playhead where it is and reports the engine's reason.
 */
const sourceEdit = (mode: SourceEditMode) => (ctx: CommandContext): CommandOutcome => {
  if (!ctx.source) return { ok: false, reason: REQUIREMENT_MESSAGES.sourceRange };
  const t = ctx.transport.getTime();
  const outcome = editFromSource(committedDoc(ctx.store), ctx.source, mode, t);
  if (!outcome.changed) return { ok: false, reason: outcome.message ?? 'This edit is not possible here' };
  ctx.dispatch({ type: 'sourceEdit', mode, edit: ctx.source, time: t });
  // Playhead goes to the end of the new clip (Resolve behaviour).
  ctx.transport.seek(outcome.endTime);
  return { ok: true };
};

const COMMAND_LIST: CommandDefinition[] = [
  // Tools & modes
  { id: 'tool.select', label: 'Selection Mode', category: 'Tools & Modes', description: 'Switch to the selection pointer to select, move and trim clips.', visualEffect: 'Activates the Arrow tool in the Edit Toolbar.', run: (c) => c.dispatch({ type: 'setTool', tool: 'select' }) },
  { id: 'tool.blade', label: 'Blade Edit Mode', category: 'Tools & Modes', description: 'Turn the pointer into a razor that splits clips where you click.', visualEffect: 'Activates the Blade tool; the timeline shows a cut guide.', run: (c) => c.dispatch({ type: 'setTool', tool: 'blade' }) },
  { id: 'tool.trim', label: 'Trim Edit Mode', category: 'Tools & Modes', description: 'Trim mode: dragging a clip edge ripples the rest of the track.', visualEffect: 'Activates the Trim tool in the Edit Toolbar.', run: (c) => c.dispatch({ type: 'setTool', tool: 'trim' }) },
  { id: 'toggle.snapping', label: 'Toggle Snapping', category: 'Tools & Modes', description: 'Snap clips to edit points, markers and the playhead.', visualEffect: 'Toggles the magnet icon.', run: (c) => c.dispatch({ type: 'toggleSnapping' }) },
  { id: 'toggle.linkedSelection', label: 'Toggle Linked Selection', category: 'Tools & Modes', description: 'Select and edit linked picture and sound together or independently (for J/L cuts).', visualEffect: 'Toggles the chain-link icon.', run: (c) => c.dispatch({ type: 'toggleLinkedSelection' }) },

  // Cutting & trimming
  { id: 'edit.splitAtPlayhead', label: 'Split at Playhead', category: 'Cutting & Trimming', requires: ['clipUnderPlayhead'], description: 'Cut the selected clips (or every clip) under the playhead without changing tools.', visualEffect: 'The clip under the playhead becomes two segments.', run: (c) => c.dispatch({ type: 'split', time: c.transport.getTime() }) },
  { id: 'edit.splitAllAtPlayhead', label: 'Split All Tracks at Playhead', category: 'Cutting & Trimming', requires: ['clipUnderPlayhead'], description: 'Cut every unlocked track under the playhead, ignoring the selection.', visualEffect: 'All clips under the playhead are cut.', run: (c) => c.dispatch({ type: 'split', time: c.transport.getTime(), clipIds: [] }) },
  { id: 'edit.deleteLift', label: 'Delete (Leave Gap)', category: 'Cutting & Trimming', requires: ['selection'], description: 'Remove the selected clips and leave a gap.', visualEffect: 'Selected clips disappear; later clips stay put.', run: (c) => c.dispatch({ type: 'delete', ripple: false }) },
  { id: 'edit.deleteRipple', label: 'Ripple Delete', category: 'Cutting & Trimming', requires: ['selection'], description: 'Remove the selected clips and close the gap.', visualEffect: 'Selected clips disappear and later clips slide left.', run: (c) => c.dispatch({ type: 'delete', ripple: true }) },
  { id: 'edit.insert', label: 'Insert Clip', category: 'Cutting & Trimming', requires: ['sourceRange'], description: 'Insert the source In–Out range at the playhead, pushing later clips right on all tracks.', visualEffect: 'Source clip appears at the playhead; everything after it moves right.', run: sourceEdit('insert') },
  { id: 'edit.overwrite', label: 'Overwrite Clip', category: 'Cutting & Trimming', requires: ['sourceRange'], description: 'Place the source range at the playhead, replacing what was there.', visualEffect: 'Source clip replaces timeline material at the playhead.', run: sourceEdit('overwrite') },
  { id: 'edit.placeOnTop', label: 'Place on Top', category: 'Cutting & Trimming', requires: ['sourceRange'], description: 'Place the source picture on the track above (V2) at the playhead.', visualEffect: 'Source clip appears on V2.', run: sourceEdit('placeOnTop') },
  { id: 'edit.append', label: 'Append at End', category: 'Cutting & Trimming', requires: ['sourceRange'], description: 'Add the source range after the last clip of the timeline.', visualEffect: 'Source clip is added at the end of the timeline.', run: sourceEdit('append') },
  { id: 'edit.addTransition', label: 'Add Transition', category: 'Cutting & Trimming', description: 'Add a cross dissolve to the selected clip, or to the edit point nearest the playhead.', visualEffect: 'A transition handle appears at the clip head.', run: (c) => c.dispatch({ type: 'addTransition', time: c.transport.getTime() }) },
  { id: 'edit.rippleTrimStart', label: 'Ripple Trim Start to Playhead', category: 'Cutting & Trimming', requires: ['clipUnderPlayhead'], description: 'Remove everything from the clip start to the playhead and close the gap.', visualEffect: 'Clip head is trimmed to the playhead; later clips slide left.', run: (c) => c.dispatch({ type: 'trimToTime', edge: 'left', time: c.transport.getTime(), ripple: true }) },
  { id: 'edit.rippleTrimEnd', label: 'Ripple Trim End to Playhead', category: 'Cutting & Trimming', requires: ['clipUnderPlayhead'], description: 'Remove everything from the playhead to the clip end and close the gap.', visualEffect: 'Clip tail is trimmed to the playhead; later clips slide left.', run: (c) => c.dispatch({ type: 'trimToTime', edge: 'right', time: c.transport.getTime(), ripple: true }) },
  { id: 'edit.trimStart', label: 'Trim In Point to Playhead', category: 'Cutting & Trimming', requires: ['clipUnderPlayhead'], description: 'Move the clip/layer In point to the playhead, leaving a gap.', visualEffect: 'Clip head is trimmed to the playhead.', run: (c) => c.dispatch({ type: 'trimToTime', edge: 'left', time: c.transport.getTime(), ripple: false }) },
  { id: 'edit.trimEnd', label: 'Trim Out Point to Playhead', category: 'Cutting & Trimming', requires: ['clipUnderPlayhead'], description: 'Move the clip/layer Out point to the playhead, leaving a gap.', visualEffect: 'Clip tail is trimmed to the playhead.', run: (c) => c.dispatch({ type: 'trimToTime', edge: 'right', time: c.transport.getTime(), ripple: false }) },
  { id: 'edit.nudgeLeft', label: 'Nudge One Frame Left', category: 'Cutting & Trimming', requires: ['selection'], repeatable: true, description: 'Move the selected clips one frame earlier.', visualEffect: 'Selected clips shift by one frame.', run: (c) => c.dispatch({ type: 'nudge', frames: -1 }) },
  { id: 'edit.nudgeRight', label: 'Nudge One Frame Right', category: 'Cutting & Trimming', requires: ['selection'], repeatable: true, description: 'Move the selected clips one frame later.', visualEffect: 'Selected clips shift by one frame.', run: (c) => c.dispatch({ type: 'nudge', frames: 1 }) },
  { id: 'edit.selectAll', label: 'Select All', category: 'Track & View', description: 'Select every clip on unlocked tracks.', visualEffect: 'All clips are highlighted.', run: (c) => c.dispatch({ type: 'selectAll' }) },
  { id: 'edit.deselectAll', label: 'Deselect All', category: 'Track & View', description: 'Clear the clip selection.', visualEffect: 'No clip is highlighted.', run: (c) => c.dispatch({ type: 'select', clipId: null }) },
  { id: 'history.undo', label: 'Undo', category: 'Track & View', requires: ['undoHistory'], repeatable: true, description: 'Step back through the edit history (clips, inspector, markers, tracks).', visualEffect: 'The last change is reverted.', run: (c) => c.dispatch({ type: 'undo' }) },
  { id: 'history.redo', label: 'Redo', category: 'Track & View', requires: ['redoHistory'], repeatable: true, description: 'Re-apply the last undone change.', visualEffect: 'The undone change comes back.', run: (c) => c.dispatch({ type: 'redo' }) },

  // Navigation
  { id: 'transport.playPause', label: 'Play / Pause', category: 'Timeline Navigation', description: 'Start or stop playback from the playhead.', visualEffect: 'Viewer transport toggles between Play and Pause.', run: (c) => c.transport.togglePlay() },
  { id: 'transport.shuttleForward', label: 'Play Forward (L)', category: 'Timeline Navigation', description: 'Play forward; press again for 2× and 4×.', visualEffect: 'Playback runs forward, faster with each press.', run: (c) => { const r = c.transport.getRate(); c.transport.play(r >= 1 ? Math.min(MAX_SHUTTLE, r * 2) : 1); } },
  { id: 'transport.shuttleStop', label: 'Stop (K)', category: 'Timeline Navigation', description: 'Stop J/K/L shuttle playback.', visualEffect: 'Playback halts on the current frame.', run: (c) => c.transport.pause() },
  { id: 'transport.shuttleReverse', label: 'Play Reverse (J)', category: 'Timeline Navigation', description: 'Play in reverse; press again for 2× and 4×.', visualEffect: 'Playback runs backwards.', run: (c) => { const r = c.transport.getRate(); c.transport.play(r <= -1 ? Math.max(-MAX_SHUTTLE, r * 2) : -1); } },
  { id: 'transport.stepBack', label: 'Step One Frame Back', category: 'Timeline Navigation', repeatable: true, description: 'Move the playhead one frame earlier.', visualEffect: 'Playhead moves one frame left.', run: (c) => { c.transport.pause(); c.transport.seek(Math.max(0, c.transport.getTime() - FRAME)); } },
  { id: 'transport.stepForward', label: 'Step One Frame Forward', category: 'Timeline Navigation', repeatable: true, description: 'Move the playhead one frame later.', visualEffect: 'Playhead moves one frame right.', run: (c) => { c.transport.pause(); c.transport.seek(c.transport.getTime() + FRAME); } },
  { id: 'transport.stepBackSecond', label: 'Step One Second Back', category: 'Timeline Navigation', repeatable: true, description: 'Move the playhead one second earlier.', visualEffect: 'Playhead moves one second left.', run: (c) => { c.transport.pause(); c.transport.seek(Math.max(0, c.transport.getTime() - 1)); } },
  { id: 'transport.stepForwardSecond', label: 'Step One Second Forward', category: 'Timeline Navigation', repeatable: true, description: 'Move the playhead one second later.', visualEffect: 'Playhead moves one second right.', run: (c) => { c.transport.pause(); c.transport.seek(c.transport.getTime() + 1); } },
  { id: 'transport.prevEdit', label: 'Previous Edit Point', category: 'Timeline Navigation', repeatable: true, description: 'Jump the playhead to the previous cut.', visualEffect: 'Playhead jumps to the previous edit.', run: (c) => { const t = c.transport.getTime(); const p = editPoints(c.store.doc).filter((x) => x < t - EPS); c.transport.pause(); c.transport.seek(p.length ? p[p.length - 1] : 0); } },
  { id: 'transport.nextEdit', label: 'Next Edit Point', category: 'Timeline Navigation', repeatable: true, description: 'Jump the playhead to the next cut.', visualEffect: 'Playhead jumps to the next edit.', run: (c) => { const t = c.transport.getTime(); const p = editPoints(c.store.doc).find((x) => x > t + EPS); c.transport.pause(); if (p !== undefined) c.transport.seek(p); } },
  { id: 'transport.goToStart', label: 'Go to First Frame', category: 'Timeline Navigation', description: 'Move the playhead to the start of the timeline.', visualEffect: 'Playhead jumps to 00:00.', run: (c) => { c.transport.pause(); c.transport.seek(0); } },
  { id: 'transport.goToEnd', label: 'Go to Last Frame', category: 'Timeline Navigation', description: 'Move the playhead to the end of the timeline.', visualEffect: 'Playhead jumps to the last frame.', run: (c) => { c.transport.pause(); c.transport.seek(Math.max(0, sequenceEnd(c.store.doc) - 1 / TIMELINE_FPS)); } },
  { id: 'mark.in', label: 'Mark In', category: 'Timeline Navigation', description: 'Set the In point at the playhead.', visualEffect: 'An In mark appears on the ruler.', run: (c) => c.dispatch({ type: 'setMark', which: 'in', time: c.transport.getTime() }) },
  { id: 'mark.out', label: 'Mark Out', category: 'Timeline Navigation', description: 'Set the Out point at the playhead.', visualEffect: 'An Out mark appears on the ruler.', run: (c) => c.dispatch({ type: 'setMark', which: 'out', time: c.transport.getTime() }) },
  { id: 'marker.add', label: 'Add Marker', category: 'Timeline Navigation', description: 'Drop a marker at the playhead to flag a beat or note.', visualEffect: 'A marker pin appears on the ruler.', run: (c) => c.dispatch({ type: 'addMarker', time: c.transport.getTime() }) },

  // View
  { id: 'view.zoomToFit', label: 'Zoom to Fit', category: 'Track & View', description: 'Fit the whole timeline in the window.', visualEffect: 'Timeline zoom fits the sequence.', run: (c) => c.ui.zoomToFit() },
  { id: 'view.zoomIn', label: 'Zoom In', category: 'Track & View', repeatable: true, description: 'Zoom into the timeline.', visualEffect: 'Clips get wider.', run: (c) => c.dispatch({ type: 'setZoom', pxPerSec: c.store.view.zoomPxPerSec * 1.25 }) },
  { id: 'view.zoomOut', label: 'Zoom Out', category: 'Track & View', repeatable: true, description: 'Zoom out of the timeline.', visualEffect: 'Clips get narrower.', run: (c) => c.dispatch({ type: 'setZoom', pxPerSec: c.store.view.zoomPxPerSec / 1.25 }) },
];

export const COMMANDS: ReadonlyMap<CommandId, CommandDefinition> = new Map(COMMAND_LIST.map((c) => [c.id, c]));

export function getCommand(id: CommandId): CommandDefinition {
  const c = COMMANDS.get(id);
  if (!c) throw new Error(`Unknown command ${id}`);
  return c;
}

const REQUIREMENT_MESSAGES: Record<ContextRequirement, string> = {
  selection: 'Select a clip first',
  clipUnderPlayhead: 'Move the playhead over a clip first',
  sourceRange: 'Load a clip in the Source Viewer first',
  undoHistory: 'Nothing to undo',
  redoHistory: 'Nothing to redo',
};

const EMPTY_SOURCE_RANGE = 'Source In/Out range is empty — mark an In point before the Out point';

/** Check a command's context requirements. */
export function canRun(cmd: CommandDefinition, ctx: Pick<CommandContext, 'store' | 'transport' | 'source'>): { ok: true } | { ok: false; reason: string } {
  const { doc } = ctx.store;
  const t = ctx.transport.getTime();
  for (const r of cmd.requires ?? []) {
    const ok =
      r === 'selection' ? doc.selectedClipIds.length > 0
      : r === 'clipUnderPlayhead' ? doc.clips.some((c) => t > c.startTime + EPS && t < clipEnd(c) - EPS)
      : r === 'sourceRange' ? Boolean(ctx.source && quantize(ctx.source.sourceOut - ctx.source.sourceIn) >= FRAME - EPS)
      : r === 'undoHistory' ? ctx.store.past.length > 0
      : ctx.store.future.length > 0;
    if (!ok) return { ok: false, reason: r === 'sourceRange' && ctx.source ? EMPTY_SOURCE_RANGE : REQUIREMENT_MESSAGES[r] };
  }
  return { ok: true };
}
