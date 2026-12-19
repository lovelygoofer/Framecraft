import { describe, expect, it } from 'vitest';
import { createStore, EditorAction, editorReducer, EditorStore } from './editorReducer';
import { byId, expectValid, interviewDoc, lane, montageDoc } from '../test/fixtures';
import { getAsset } from '../data/mediaAssets';
import { snapMoveDelta, snapValue } from './snapping';

const run = (s: EditorStore, ...actions: EditorAction[]) => actions.reduce(editorReducer, s);

describe('undo / redo restores the exact document', () => {
  it('undoes and redoes every kind of document change', () => {
    const s0 = createStore(interviewDoc());
    const steps: EditorAction[] = [
      { type: 'select', clipId: 'v' },
      { type: 'split', time: 3 },
      { type: 'updateClip', clipId: 'm', updater: (c) => ({ ...c, volumeDb: -20 }) },
      { type: 'addMarker', time: 2 },
      { type: 'toggleTrackFlag', trackId: 'A2', flag: 'muted' },
      { type: 'setMark', which: 'in', time: 1 },
      { type: 'addTransition', time: 3 },
      { type: 'select', clipId: 't' },
      { type: 'delete', ripple: true },
      { type: 'sourceEdit', mode: 'insert', edit: { asset: getAsset('asset-runner'), sourceIn: 0, sourceOut: 2 }, time: 1 },
      { type: 'trimToTime', edge: 'right', time: 8, ripple: true },
    ];
    const snapshots = [s0.doc];
    let s = s0;
    for (const a of steps) {
      s = editorReducer(s, a);
      expectValid(s.doc);
      if (s.doc !== snapshots[snapshots.length - 1] && a.type !== 'select') snapshots.push(s.doc);
    }
    const committed = snapshots.length - 1;
    expect(s.past).toHaveLength(committed);

    // Walk all the way back; every intermediate state must match exactly (deep equality).
    const finalDoc = s.doc;
    for (let i = snapshots.length - 2; i >= 0; i--) {
      s = editorReducer(s, { type: 'undo' });
      expect(s.doc.clips).toEqual(snapshots[i].clips);
      expect(s.doc.markers).toEqual(snapshots[i].markers);
      expect(s.doc.tracks).toEqual(snapshots[i].tracks);
    }
    // Fully undone: identical to the start, except the (non-undoable) selection made in step 1.
    expect({ ...s.doc, selectedClipIds: [], primaryClipId: null }).toEqual(s0.doc);
    expect(s.doc.selectedClipIds.sort()).toEqual(['a', 'v']);
    expect(s.doc.primaryClipId).toBe('v');
    expect(editorReducer(s, { type: 'undo' }).notice?.text).toMatch(/Nothing to undo/);

    for (let i = 0; i < committed; i++) s = editorReducer(s, { type: 'redo' });
    expect(s.doc).toEqual(finalDoc);
  });

  it('a new edit after undo clears the redo stack', () => {
    let s = run(createStore(montageDoc()), { type: 'addMarker', time: 1 }, { type: 'undo' });
    expect(s.future).toHaveLength(1);
    s = editorReducer(s, { type: 'addMarker', time: 2 });
    expect(s.future).toHaveLength(0);
  });

  it('selection changes are not undo steps but are restored by undo', () => {
    let s = run(createStore(montageDoc()), { type: 'select', clipId: 'c2' });
    expect(s.past).toHaveLength(0);
    s = run(s, { type: 'delete', ripple: false }, { type: 'undo' });
    expect(s.doc.selectedClipIds).toEqual(['c2']);
  });

  it('view state (tool, snapping, zoom) is not undoable', () => {
    const s = run(createStore(montageDoc()), { type: 'setTool', tool: 'blade' }, { type: 'toggleSnapping' });
    expect(s.past).toHaveLength(0);
  });

  it('no-op actions do not create undo steps', () => {
    const s = run(createStore(montageDoc()), { type: 'split', time: 50 }, { type: 'delete', ripple: true });
    expect(s.past).toHaveLength(0);
    expect(s.notice?.text).toMatch(/Nothing selected/);
  });
});

describe('gestures and coalescing', () => {
  it('a whole drag is one undo step and overwrites on drop', () => {
    let s = createStore(montageDoc(), { snapping: false });
    s = run(s, { type: 'moveBegin', clipId: 'c3' });
    for (let d = -1; d >= -6; d -= 0.5) s = editorReducer(s, { type: 'moveUpdate', rawDelta: d, playhead: 0 });
    // While dragging there may be a transient overlap; nothing is in history yet.
    expect(s.past).toHaveLength(0);
    s = editorReducer(s, { type: 'gestureEnd' });
    expectValid(s.doc);
    expect(s.past).toHaveLength(1);
    expect(lane(s.doc, 'V1').map((c) => c.originClipId)).toEqual(['c1', 'c3', 'c2']);
    s = editorReducer(s, { type: 'undo' });
    expect(s.doc).toEqual(montageDoc());
  });

  it('cancelled gestures leave no trace', () => {
    const s = run(createStore(montageDoc()), { type: 'trimBegin', clipId: 'c1', edge: 'right' }, { type: 'trimUpdate', rawEdgeTime: 2, playhead: 0 }, { type: 'gestureCancel' });
    expect(s.doc).toEqual(montageDoc());
    expect(s.past).toHaveLength(0);
  });

  it('trim tool ripples, selection tool does not', () => {
    const sel = run(createStore(montageDoc(), { snapping: false }), { type: 'trimBegin', clipId: 'c1', edge: 'right' }, { type: 'trimUpdate', rawEdgeTime: 3, playhead: 0 }, { type: 'gestureEnd' });
    expect(lane(sel.doc, 'V1').map((c) => c.startTime)).toEqual([0, 4, 8]);
    const trim = run(createStore(montageDoc(), { snapping: false, activeTool: 'trim' }), { type: 'trimBegin', clipId: 'c1', edge: 'right' }, { type: 'trimUpdate', rawEdgeTime: 3, playhead: 0 }, { type: 'gestureEnd' });
    expect(lane(trim.doc, 'V1').map((c) => c.startTime)).toEqual([0, 3, 7]);
  });

  it('a continuous slider drag is one undo step; a pause starts a new one', () => {
    let s = createStore(montageDoc());
    for (let i = 0; i < 10; i++) s = editorReducer(s, { type: 'updateClip', clipId: 'c1', coalesceKey: 'c1:exposure', at: i * 50, updater: (c) => ({ ...c, grade: { ...c.grade, exposure: i } }) });
    expect(s.past).toHaveLength(1);
    s = editorReducer(s, { type: 'updateClip', clipId: 'c1', coalesceKey: 'c1:exposure', at: 10_000, updater: (c) => ({ ...c, grade: { ...c.grade, exposure: 30 } }) });
    expect(s.past).toHaveLength(2);
    s = editorReducer(s, { type: 'undo' });
    expect(byId(s.doc, 'c1').grade.exposure).toBe(9);
    s = editorReducer(s, { type: 'undo' });
    expect(byId(s.doc, 'c1').grade.exposure).toBe(0);
  });

  it('another document action mid-gesture cancels the gesture instead of committing it', () => {
    const base = montageDoc();
    const s = run(createStore(base, { snapping: false }), { type: 'moveBegin', clipId: 'c1' }, { type: 'moveUpdate', rawDelta: 20, playhead: 0 }, { type: 'addMarker', time: 1 });
    expect(s.gesture).toBeNull();
    expect(s.doc.clips).toBe(base.clips); // the drag left no trace
    expect(s.past).toHaveLength(1); // only the marker
    expect(s.doc.markers).toHaveLength(1);
    expectValid(s.doc);
  });
});

describe('snapping', () => {
  it('chooses the nearest target, not the first within threshold', () => {
    expect(snapValue(5.0, [4.8, 5.05], 0.3).value).toBe(5.05);
  });

  it('snaps whichever clip edge is closest to a target', () => {
    const doc = montageDoc();
    const c1 = doc.clips[0]; // 0..4
    // Raw delta puts start at 2.9 (3.2 is out of range) and end at 6.9 (0.1 from 7) -> end snaps.
    expect(snapMoveDelta([c1], 2.9, [3.2, 7], 0.2)).toBeCloseTo(3.0);
    // Start at 2.95 is 0.05 from 3.0; end at 6.95 is 0.15 from 7.1 -> start wins.
    expect(snapMoveDelta([c1], 2.95, [3.0, 7.1], 0.2)).toBeCloseTo(3.0);
    expect(snapMoveDelta([c1], 1, [10], 0.2)).toBe(1);
  });
});
