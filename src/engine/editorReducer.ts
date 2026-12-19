/**
 * The editor store: a single pure reducer that owns the undoable EditorDocument, non-undoable
 * view state, undo/redo history and in-progress drag gestures.
 *
 * History model
 * - Every committed document-changing action pushes the PREVIOUS document onto `past`.
 *   Documents are immutable, so a snapshot is a reference (structural sharing, no deep copies).
 * - Undo/redo swap whole documents: clips, tracks (mute/solo/lock), markers, In/Out, selection.
 *   View state (tool, snapping, linked selection, zoom) and the playhead are not undoable,
 *   matching Resolve.
 * - Drags are transactions: `*Begin` captures the base document, `*Update` recomputes from the
 *   base (no history), `gestureEnd` commits ONE undo step (and resolves overwrites) — or none if
 *   nothing actually moved. Only `gestureEnd` commits. `gestureCancel`, Undo, or any other
 *   document action arriving mid-gesture CANCELS it (base restored, no history), so an
 *   incomplete drag can never be committed by accident. View actions (zoom, snapping, tool,
 *   linked selection) leave the gesture running; the gesture keeps the options it began with.
 * - Continuous inspector edits carry a `coalesceKey`; consecutive edits with the same key within
 *   COALESCE_MS form one undo step (one slider drag = one undo).
 * - Pure selection changes do not create undo steps (but are restored by undo).
 */
import type { EditorDocument, EditorViewState, EditTool, TimelineClip, TrackId } from '../types/editor';
import {
  addMarker,
  addTransition,
  deleteClips,
  editFromSource,
  moveClips,
  moveSet,
  OpResult,
  removeMarker,
  resolveOverwrites,
  selectAll,
  selectClip,
  setMark,
  SourceEdit,
  SourceEditMode,
  splitAt,
  toggleTrackFlag,
  TrimEdge,
  trimEdge,
  trimToTime,
  updateClip,
} from './operations';
import { collectSnapTargets, SNAP_THRESHOLD_PX, snapMoveDelta, snapValue } from './snapping';
import { FRAME, linkGroup } from './model';

export const HISTORY_LIMIT = 200;
export const COALESCE_MS = 1500;

export type Gesture =
  /** `clipIds`: everything that moves (requested clips + link partners, locked tracks excluded). */
  | { kind: 'move'; base: EditorDocument; clipIds: string[] }
  | { kind: 'trim'; base: EditorDocument; clipId: string; edge: TrimEdge; linked: boolean; ripple: boolean };

export interface EditorStore {
  doc: EditorDocument;
  view: EditorViewState;
  past: EditorDocument[];
  future: EditorDocument[];
  coalesce: { key: string; at: number } | null;
  gesture: Gesture | null;
  /** Last feedback message (e.g. "Track is locked"); `seq` changes on every new notice. */
  notice: { text: string; seq: number } | null;
}

export const DEFAULT_VIEW: EditorViewState = { activeTool: 'select', snapping: true, linkedSelection: true, zoomPxPerSec: 64 };

export function createStore(doc: EditorDocument, view: Partial<EditorViewState> = {}): EditorStore {
  return { doc, view: { ...DEFAULT_VIEW, ...view }, past: [], future: [], coalesce: null, gesture: null, notice: null };
}

export type EditorAction =
  | { type: 'load'; doc: EditorDocument; view?: Partial<EditorViewState> }
  | { type: 'split'; time: number; clipIds?: string[] }
  | { type: 'delete'; ripple: boolean }
  | { type: 'nudge'; frames: number }
  /**
   * Start dragging. `clipId` is the clip under the pointer.
   * - `clipIds` given: exactly those clips (plus `clipId`) are dragged.
   * - otherwise: if `clipId` is selected, the WHOLE selection is dragged (multi-clip drag);
   *   if not, only `clipId`. This is derived from the selection at the time the reducer
   *   processes the action, so a `select` dispatched just before in the same pointer event is
   *   already taken into account (a component's own copy of the selection would be stale).
   * Link partners are added when Linked Selection is on; clips on locked tracks never move.
   */
  | { type: 'moveBegin'; clipId: string; clipIds?: string[] }
  | { type: 'moveUpdate'; rawDelta: number; playhead: number }
  | { type: 'trimBegin'; clipId: string; edge: TrimEdge }
  | { type: 'trimUpdate'; rawEdgeTime: number; playhead: number }
  | { type: 'gestureEnd' }
  | { type: 'gestureCancel' }
  | { type: 'trimToTime'; edge: TrimEdge; time: number; ripple: boolean }
  | { type: 'sourceEdit'; mode: SourceEditMode; edit: SourceEdit; time: number }
  | { type: 'addTransition'; time: number }
  | { type: 'updateClip'; clipId: string; updater: (c: TimelineClip) => TimelineClip; coalesceKey?: string; at?: number }
  | { type: 'addMarker'; time: number }
  | { type: 'removeMarker'; id: string }
  | { type: 'setMark'; which: 'in' | 'out'; time: number | null }
  | { type: 'toggleTrackFlag'; trackId: TrackId; flag: 'muted' | 'solo' | 'locked' }
  | { type: 'select'; clipId: string | null; additive?: boolean }
  | { type: 'selectAll' }
  | { type: 'setTool'; tool: EditTool }
  | { type: 'toggleSnapping' }
  | { type: 'toggleLinkedSelection' }
  | { type: 'setZoom'; pxPerSec: number }
  | { type: 'undo' }
  | { type: 'redo' };

const withNotice = (s: EditorStore, text?: string): EditorStore =>
  text ? { ...s, notice: { text, seq: (s.notice?.seq ?? 0) + 1 } } : s;

/** Record a committed operation as one undo step. */
function record(s: EditorStore, r: OpResult, coalesce?: { key: string; at: number }): EditorStore {
  if (!r.changed) return withNotice(s, r.message);
  const canCoalesce =
    coalesce && s.coalesce && s.coalesce.key === coalesce.key && coalesce.at - s.coalesce.at < COALESCE_MS;
  const past = canCoalesce ? s.past : [...s.past, s.doc].slice(-HISTORY_LIMIT);
  return withNotice({ ...s, doc: r.doc, past, future: [], coalesce: coalesce ?? null }, r.message);
}

/** Actions that may arrive while a gesture is running without ending it. */
const GESTURE_SAFE: ReadonlySet<EditorAction['type']> = new Set([
  'moveUpdate',
  'trimUpdate',
  'gestureEnd',
  'gestureCancel',
  'setZoom',
  'toggleSnapping',
  'setTool',
  'toggleLinkedSelection',
]);

/** Restore the pre-gesture document. Never records history. */
function cancelGesture(s: EditorStore): EditorStore {
  return s.gesture ? { ...s, doc: s.gesture.base, gesture: null } : s;
}

/**
 * The document a document-changing action will operate on: an open gesture is cancelled first,
 * so this is the gesture's base document. Commands use it to pre-check an edit
 * (e.g. whether a source edit will succeed before moving the playhead).
 */
export function committedDoc(store: EditorStore): EditorDocument {
  return store.gesture ? store.gesture.base : store.doc;
}

/** Apply without history (selection changes). */
const apply = (s: EditorStore, r: OpResult): EditorStore => (r.changed ? { ...s, doc: r.doc } : withNotice(s, r.message));

/** Same clip geometry (what a gesture can change). */
const sameGeometry = (a: EditorDocument, b: EditorDocument) =>
  a.clips.length === b.clips.length &&
  a.clips.every((c, i) => {
    const o = b.clips[i];
    return c === o || (c.id === o.id && c.trackId === o.trackId && c.startTime === o.startTime && c.duration === o.duration && c.sourceIn === o.sourceIn);
  });

function endGesture(s: EditorStore): EditorStore {
  const g = s.gesture;
  if (!g) return s;
  // Nothing moved (a click, or dragged away and back): no undo step.
  if (s.doc === g.base || sameGeometry(s.doc, g.base)) return { ...s, doc: g.base, gesture: null };
  let doc = s.doc;
  if (g.kind === 'move') {
    const r = resolveOverwrites(doc, new Set(g.clipIds));
    doc = r.doc;
  }
  return { ...s, gesture: null, doc, past: [...s.past, g.base].slice(-HISTORY_LIMIT), future: [], coalesce: null };
}

const snapThreshold = (s: EditorStore) => SNAP_THRESHOLD_PX / s.view.zoomPxPerSec;

export function editorReducer(state: EditorStore, action: EditorAction): EditorStore {
  if (state.gesture && !GESTURE_SAFE.has(action.type)) {
    // Undo during a drag means "abandon the drag": cancel it and stop there.
    if (action.type === 'undo') return cancelGesture(state);
    // Any other document action cancels the incomplete gesture, then runs on the base document.
    return editorReducer(cancelGesture(state), action);
  }
  const s = state;
  const { doc, view } = s;
  const linked = view.linkedSelection;

  switch (action.type) {
    case 'load':
      return createStore(action.doc, { ...s.view, ...action.view });

    case 'split':
      return record(s, splitAt(doc, action.time, { clipIds: action.clipIds ?? doc.selectedClipIds, linked }));

    case 'delete':
      return record(s, deleteClips(doc, doc.selectedClipIds, { ripple: action.ripple, linked }));

    case 'nudge': {
      if (!doc.selectedClipIds.length) return withNotice(s, 'Select a clip to nudge');
      return record(s, moveClips(doc, doc.selectedClipIds, action.frames * FRAME, { linked, overwrite: true }));
    }

    case 'moveBegin': {
      const group = action.clipIds ?? (doc.selectedClipIds.includes(action.clipId) ? doc.selectedClipIds : []);
      const requested = [...new Set([action.clipId, ...group])].filter((id) => doc.clips.some((c) => c.id === id));
      const ids = [...moveSet(doc, requested, linked)];
      if (!ids.length) return withNotice(s, 'Track is locked');
      return { ...s, gesture: { kind: 'move', base: doc, clipIds: ids } };
    }

    case 'moveUpdate': {
      const g = s.gesture;
      if (!g || g.kind !== 'move') return s;
      // Sub-frame pointer jitter is not a move (and must not snap the clip somewhere).
      if (Math.abs(action.rawDelta) < FRAME / 2) return s.doc === g.base ? s : { ...s, doc: g.base };
      const moving = g.base.clips.filter((c) => g.clipIds.includes(c.id));
      const delta = view.snapping
        ? snapMoveDelta(moving, action.rawDelta, collectSnapTargets(g.base, { playhead: action.playhead, excludeIds: new Set(g.clipIds) }), snapThreshold(s))
        : action.rawDelta;
      const r = moveClips(g.base, g.clipIds, delta, { linked: false, overwrite: false });
      return { ...s, doc: r.doc };
    }

    case 'trimBegin': {
      const clip = doc.clips.find((c) => c.id === action.clipId);
      if (!clip) return s;
      if (doc.tracks.find((t) => t.id === clip.trackId)?.locked) return withNotice(s, 'Track is locked');
      return { ...s, gesture: { kind: 'trim', base: doc, clipId: action.clipId, edge: action.edge, linked, ripple: view.activeTool === 'trim' } };
    }

    case 'trimUpdate': {
      const g = s.gesture;
      if (!g || g.kind !== 'trim') return s;
      const exclude = new Set((g.linked ? linkGroup(g.base, g.clipId) : []).map((c) => c.id).concat(g.clipId));
      const t = view.snapping
        ? snapValue(action.rawEdgeTime, collectSnapTargets(g.base, { playhead: action.playhead, excludeIds: exclude }), snapThreshold(s)).value
        : action.rawEdgeTime;
      const r = trimEdge(g.base, g.clipId, g.edge, t, { linked: g.linked, ripple: g.ripple });
      return { ...s, doc: r.doc };
    }

    case 'gestureEnd':
      return endGesture(s);

    case 'gestureCancel':
      return cancelGesture(s);

    case 'trimToTime':
      return record(s, trimToTime(doc, action.edge, action.time, { linked, ripple: action.ripple, clipIds: doc.selectedClipIds }));

    case 'sourceEdit':
      return record(s, editFromSource(doc, action.edit, action.mode, action.time));

    case 'addTransition':
      return record(s, addTransition(doc, action.time, { clipIds: doc.selectedClipIds }));

    case 'updateClip':
      return record(
        s,
        updateClip(doc, action.clipId, action.updater),
        action.coalesceKey ? { key: action.coalesceKey, at: action.at ?? 0 } : undefined
      );

    case 'addMarker':
      return record(s, addMarker(doc, action.time));

    case 'removeMarker':
      return record(s, removeMarker(doc, action.id));

    case 'setMark':
      return record(s, setMark(doc, action.which, action.time));

    case 'toggleTrackFlag':
      return record(s, toggleTrackFlag(doc, action.trackId, action.flag));

    case 'select':
      return apply(s, selectClip(doc, action.clipId, { additive: Boolean(action.additive), linked }));

    case 'selectAll':
      return apply(s, selectAll(doc));

    case 'setTool':
      return view.activeTool === action.tool ? s : { ...s, view: { ...view, activeTool: action.tool } };

    case 'toggleSnapping':
      return { ...s, view: { ...view, snapping: !view.snapping } };

    case 'toggleLinkedSelection':
      return { ...s, view: { ...view, linkedSelection: !view.linkedSelection } };

    case 'setZoom':
      return { ...s, view: { ...view, zoomPxPerSec: Math.min(200, Math.max(20, action.pxPerSec)) } };

    case 'undo': {
      if (!s.past.length) return withNotice(s, 'Nothing to undo');
      const prev = s.past[s.past.length - 1];
      return { ...s, doc: prev, past: s.past.slice(0, -1), future: [doc, ...s.future], coalesce: null };
    }

    case 'redo': {
      if (!s.future.length) return withNotice(s, 'Nothing to redo');
      const [next, ...rest] = s.future;
      return { ...s, doc: next, past: [...s.past, doc], future: rest, coalesce: null };
    }

    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}
