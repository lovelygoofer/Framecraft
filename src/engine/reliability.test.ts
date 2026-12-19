/**
 * P0 reliability: linked-clip integrity on overwrite, multi-clip drags, primary (Inspector) clip
 * tracking and gesture cancellation. Source-edit playhead safety lives in commands.test.ts.
 */
import { describe, expect, it } from 'vitest';
import type { EditorDocument } from '../types/editor';
import { createStore, EditorAction, editorReducer, EditorStore } from './editorReducer';
import { editFromSource, moveClips } from './operations';
import { linkIntegrityViolations } from './invariants';
import { clipEnd, createDocument, FRAME, primaryClip } from './model';
import { byId, clip, expectValid, interviewDoc, lane, montageDoc, near } from '../test/fixtures';
import { getAsset } from '../data/mediaAssets';
import { mulberry32 } from '../commands/practice';

const run = (s: EditorStore, ...actions: EditorAction[]) => actions.reduce(editorReducer, s);

function expectIntact(doc: EditorDocument) {
  expectValid(doc);
  expect(linkIntegrityViolations(doc)).toEqual([]);
}

/** Linked interview V1+A1 0–8 s, a 1 s B-roll clip parked on V1 at 10 s. */
function overwriteDoc(extra: Parameters<typeof clip>[] = []): EditorDocument {
  return createDocument({
    playhead: 0,
    clips: [
      clip('asset-interview', 'V1', 0, 8, { id: 'v', linkId: 'L' }),
      clip('asset-dialogue-a1', 'A1', 0, 8, { id: 'a', linkId: 'L' }),
      clip('asset-city', 'V1', 10, 1, { id: 'b' }),
      ...extra.map((args) => clip(...args)),
    ],
  });
}

/** Drag `id` by `delta` seconds and drop (snapping off). */
const drag = (doc: EditorDocument, id: string, delta: number, view = {}) =>
  run(createStore(doc, { snapping: false, ...view }), { type: 'moveBegin', clipId: id }, { type: 'moveUpdate', rawDelta: delta, playhead: 0 }, { type: 'gestureEnd' });

const linkOf = (doc: EditorDocument, id: string) => byId(doc, id).linkId;

// ---------------------------------------------------------------------------------------------
// Task 1 — linked-clip integrity during overwrites
// ---------------------------------------------------------------------------------------------

describe('overwrite keeps link groups truthful', () => {
  it('two-sided remnant: each picture half stays linked to its own sound', () => {
    const s = drag(overwriteDoc(), 'b', -7); // B-roll lands on 3–4 s, inside the interview
    const doc = s.doc;
    expectIntact(doc);

    const [vLeft, broll, vRight] = lane(doc, 'V1');
    expect([vLeft.id, broll.id]).toEqual(['v', 'b']);
    expect([vLeft.startTime, clipEnd(vLeft), vRight.startTime, clipEnd(vRight)]).toEqual([0, 3, 4, 8]);

    const [aLeft, aRight] = lane(doc, 'A1');
    // Sound is cut once, where the right picture remnant starts; it stays continuous.
    expect([aLeft.startTime, clipEnd(aLeft), aRight.startTime, clipEnd(aRight)]).toEqual([0, 4, 4, 8]);
    expect(near(aRight.sourceIn, aLeft.sourceIn + aLeft.duration)).toBe(true);

    expect(aLeft.linkId).toBe(vLeft.linkId);
    expect(aRight.linkId).toBe(vRight.linkId);
    expect(vRight.linkId).toBeDefined();
    expect(vRight.linkId).not.toBe(vLeft.linkId);
    expect(broll.linkId).toBeUndefined();
    expect(s.past).toHaveLength(1);
  });

  it('two-sided remnant: moving either half afterwards keeps that half in sync', () => {
    const doc = drag(overwriteDoc(), 'b', -7).doc;
    const vRight = lane(doc, 'V1')[2];
    const moved = drag(doc, vRight.id, 2).doc;
    expectIntact(moved);
    const right = moved.clips.filter((c) => c.linkId === byId(moved, vRight.id).linkId);
    expect(right.map((c) => c.trackId).sort()).toEqual(['A1', 'V1']);
    expect(right.every((c) => c.startTime === 6)).toBe(true);
    expect(byId(moved, 'v').startTime).toBe(0);
    expect(byId(moved, 'a').startTime).toBe(0);
  });

  it('left-only remnant (tail overwritten): picture is trimmed and keeps its full-length sound', () => {
    const doc = drag(overwriteDoc(), 'b', -3).doc; // B-roll on 7–8 s
    expectIntact(doc);
    expect(clipEnd(byId(doc, 'v'))).toBe(7);
    expect(lane(doc, 'A1')).toHaveLength(1);
    expect(clipEnd(byId(doc, 'a'))).toBe(8);
    expect(linkOf(doc, 'v')).toBe(linkOf(doc, 'a'));
  });

  it('right-only remnant (head overwritten): picture starts later and keeps its sound', () => {
    const d0 = overwriteDoc();
    const doc = editFromSource(d0, { asset: getAsset('asset-city'), sourceIn: 0, sourceOut: 2 }, 'overwrite', 0).doc;
    expectIntact(doc);
    expect(byId(doc, 'v').startTime).toBe(2);
    expect(byId(doc, 'v').sourceIn).toBe(2);
    expect(lane(doc, 'A1')).toHaveLength(1);
    expect(linkOf(doc, 'v')).toBe(linkOf(doc, 'a'));
  });

  it('Overwrite from the source viewer into the middle (picture only)', () => {
    const doc = editFromSource(overwriteDoc(), { asset: getAsset('asset-city'), sourceIn: 0, sourceOut: 1 }, 'overwrite', 5).doc;
    expectIntact(doc);
    expect(lane(doc, 'V1').map((c) => [c.startTime, clipEnd(c)])).toEqual([[0, 5], [5, 6], [6, 8], [10, 11]]);
    expect(lane(doc, 'A1').map((c) => [c.startTime, clipEnd(c)])).toEqual([[0, 6], [6, 8]]);
  });

  it('Overwrite of a linked picture+sound range into the middle of a linked pair', () => {
    const edit = { asset: getAsset('asset-interview'), syncAsset: getAsset('asset-dialogue-a1'), sourceIn: 5, sourceOut: 6 };
    const doc = editFromSource(overwriteDoc(), edit, 'overwrite', 3).doc;
    expectIntact(doc);
    const v1 = lane(doc, 'V1');
    const a1 = lane(doc, 'A1');
    expect(v1.slice(0, 3).map((c) => [c.startTime, clipEnd(c)])).toEqual([[0, 3], [3, 4], [4, 8]]);
    expect(a1.map((c) => [c.startTime, clipEnd(c)])).toEqual([[0, 3], [3, 4], [4, 8]]);
    // Left halves, new clips and right halves are three separate, complete groups.
    for (let i = 0; i < 3; i++) {
      expect(v1[i].linkId).toBeDefined();
      expect(v1[i].linkId).toBe(a1[i].linkId);
    }
    expect(new Set([v1[0].linkId, v1[1].linkId, v1[2].linkId]).size).toBe(3);
  });

  it('a locked partner cannot be cut, so the group is unlinked instead of left half-linked', () => {
    const s = run(createStore(overwriteDoc(), { snapping: false }), { type: 'toggleTrackFlag', trackId: 'A1', flag: 'locked' });
    const doc = run(s, { type: 'moveBegin', clipId: 'b' }, { type: 'moveUpdate', rawDelta: -7, playhead: 0 }, { type: 'gestureEnd' }).doc;
    expectIntact(doc);
    expect(byId(doc, 'a')).toEqual({ ...byId(overwriteDoc(), 'a'), linkId: undefined }); // untouched apart from the link
    expect(doc.clips.every((c) => c.linkId === undefined)).toBe(true);
  });

  it('two clips dropped into the same linked shot in one drag', () => {
    const d0 = overwriteDoc([['asset-coffee', 'V1', 12, 1, { id: 'b2' }]]);
    const s = run(
      createStore(d0, { snapping: false }),
      { type: 'select', clipId: 'b' },
      { type: 'select', clipId: 'b2', additive: true },
      { type: 'moveBegin', clipId: 'b', clipIds: ['b', 'b2'] },
      { type: 'moveUpdate', rawDelta: -8, playhead: 0 }, // b → 2–3 s, b2 → 4–5 s
      { type: 'gestureEnd' }
    );
    expectIntact(s.doc);
    expect(lane(s.doc, 'V1').map((c) => [c.startTime, clipEnd(c)])).toEqual([[0, 2], [2, 3], [3, 4], [4, 5], [5, 8]]);
    expect(s.past).toHaveLength(1);
  });

  it('keyboard nudge overwrites exactly like a drag drop', () => {
    const d0 = overwriteDoc();
    const nudged = run(createStore(d0), { type: 'select', clipId: 'b' }, { type: 'nudge', frames: -7 * 24 });
    const dragged = run(createStore(d0, { snapping: false }), { type: 'select', clipId: 'b' }, { type: 'moveBegin', clipId: 'b' }, { type: 'moveUpdate', rawDelta: -7, playhead: 0 }, { type: 'gestureEnd' });
    expect(dragged.doc.clips.map((c) => [c.trackId, c.startTime, c.duration, c.sourceIn, Boolean(c.linkId)]).sort()).toEqual(
      nudged.doc.clips.map((c) => [c.trackId, c.startTime, c.duration, c.sourceIn, Boolean(c.linkId)]).sort()
    );
    expectIntact(nudged.doc);
  });

  it('undo restores the original link groups exactly', () => {
    const d0 = overwriteDoc();
    const s = run(drag(d0, 'b', -7), { type: 'undo' });
    expect(s.doc.clips).toEqual(d0.clips);
  });

  // Moves use Linked Selection: moving one member alone deliberately breaks sync (user opt-out).
  it('randomized overwrites never orphan a linked clip', () => {
    const rng = mulberry32(7);
    for (let round = 0; round < 40; round++) {
      let doc = interviewDoc();
      for (let step = 0; step < 12; step++) {
        const r = rng();
        const t = Math.round(rng() * 12 * 24) / 24;
        if (r < 0.4) {
          const edit = rng() < 0.5
            ? { asset: getAsset('asset-city'), sourceIn: 0, sourceOut: 0.5 + rng() * 2 }
            : { asset: getAsset('asset-interview'), syncAsset: getAsset('asset-dialogue-a1'), sourceIn: 1, sourceOut: 1.5 + rng() * 2 };
          doc = editFromSource(doc, edit, rng() < 0.8 ? 'overwrite' : 'placeOnTop', t).doc;
        } else if (r < 0.8 && doc.clips.length) {
          const c = doc.clips[Math.floor(rng() * doc.clips.length)];
          doc = moveClips(doc, [c.id], (rng() - 0.5) * 8, { linked: true, overwrite: true }).doc;
        } else {
          doc = run(createStore(doc), { type: 'split', time: t }).doc;
        }
        expectIntact(doc);
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Task 3 — multi-selection drag
// ---------------------------------------------------------------------------------------------

describe('dragging a selected group', () => {
  const selectC1C3 = (view = {}) => run(createStore(montageDoc(), { snapping: false, ...view }), { type: 'select', clipId: 'c1' }, { type: 'select', clipId: 'c3', additive: true });

  it('moves every requested clip by the same delta as one undo step', () => {
    let s = selectC1C3();
    s = run(s, { type: 'moveBegin', clipId: 'c3', clipIds: s.doc.selectedClipIds }, { type: 'moveUpdate', rawDelta: 1, playhead: 0 }, { type: 'moveUpdate', rawDelta: 2, playhead: 0 }, { type: 'gestureEnd' });
    expect(byId(s.doc, 'c1').startTime).toBe(2);
    expect(byId(s.doc, 'c3').startTime).toBe(10);
    expect(s.past).toHaveLength(1);
    expectIntact(s.doc);
    expect(run(s, { type: 'undo' }).doc.clips).toEqual(montageDoc().clips);
  });

  it('matches keyboard nudging of the same selection', () => {
    let dragged = selectC1C3();
    dragged = run(dragged, { type: 'moveBegin', clipId: 'c1', clipIds: dragged.doc.selectedClipIds }, { type: 'moveUpdate', rawDelta: 1, playhead: 0 }, { type: 'gestureEnd' });
    const nudged = run(selectC1C3(), { type: 'nudge', frames: 24 });
    expect(dragged.doc.clips).toEqual(nudged.doc.clips);
  });

  it('clamps the whole group at 0 and keeps the spacing', () => {
    let s = selectC1C3();
    s = run(s, { type: 'moveBegin', clipId: 'c3', clipIds: ['c1', 'c3'] }, { type: 'moveUpdate', rawDelta: -5, playhead: 0 }, { type: 'gestureEnd' });
    expect(byId(s.doc, 'c1').startTime).toBe(0);
    expect(s.past).toHaveLength(0); // c1 was already at 0: nothing moved
  });

  it('adds link partners only when Linked Selection is on', () => {
    const go = (linkedSelection: boolean) =>
      run(createStore(interviewDoc(), { snapping: false, linkedSelection }), { type: 'moveBegin', clipId: 'v', clipIds: ['v', 't'] }, { type: 'moveUpdate', rawDelta: 1, playhead: 0 }, { type: 'gestureEnd' }).doc;
    const on = go(true);
    expect([byId(on, 'v').startTime, byId(on, 'a').startTime, byId(on, 't').startTime]).toEqual([1, 1, 2]);
    const off = go(false);
    expect(byId(off, 'a').startTime).toBe(0);
    expect(byId(off, 'v').startTime).toBe(1);
  });

  it('never moves clips on locked tracks', () => {
    const s0 = run(createStore(interviewDoc(), { snapping: false }), { type: 'toggleTrackFlag', trackId: 'V2', flag: 'locked' });
    const s = run(s0, { type: 'moveBegin', clipId: 'v', clipIds: ['v', 't'] }, { type: 'moveUpdate', rawDelta: 1, playhead: 0 }, { type: 'gestureEnd' });
    expect(byId(s.doc, 't').startTime).toBe(1);
    expect(byId(s.doc, 'v').startTime).toBe(1);
    const onlyLocked = run(s0, { type: 'moveBegin', clipId: 't', clipIds: ['t'] });
    expect(onlyLocked.gesture).toBeNull();
    expect(onlyLocked.notice?.text).toMatch(/locked/);
  });

  it('a click (or sub-frame jitter, even next to a snap target) creates no undo step', () => {
    const base = createStore(montageDoc()); // snapping ON
    for (const s of [
      run(base, { type: 'moveBegin', clipId: 'c2' }, { type: 'gestureEnd' }),
      run(base, { type: 'moveBegin', clipId: 'c2' }, { type: 'moveUpdate', rawDelta: FRAME / 3, playhead: 4.1 }, { type: 'gestureEnd' }),
      run(base, { type: 'moveBegin', clipId: 'c2' }, { type: 'moveUpdate', rawDelta: 2, playhead: 0 }, { type: 'moveUpdate', rawDelta: 0, playhead: 0 }, { type: 'gestureEnd' }),
    ]) {
      expect(s.past).toHaveLength(0);
      expect(s.gesture).toBeNull();
      expect(s.doc.clips).toBe(base.doc.clips);
    }
  });

  it('unknown ids in clipIds are ignored', () => {
    const s = run(createStore(montageDoc(), { snapping: false }), { type: 'moveBegin', clipId: 'c1', clipIds: ['nope'] }, { type: 'moveUpdate', rawDelta: 20, playhead: 0 }, { type: 'gestureEnd' });
    expect(byId(s.doc, 'c1').startTime).toBe(20);
    expectIntact(s.doc);
  });
});

// ---------------------------------------------------------------------------------------------
// Task 4 — primary (Inspector) clip
// ---------------------------------------------------------------------------------------------

describe('primary clip tracking', () => {
  it('the clicked clip is primary even when Linked Selection selects its partner', () => {
    let s = run(createStore(interviewDoc()), { type: 'select', clipId: 'v' });
    expect(s.doc.selectedClipIds.sort()).toEqual(['a', 'v']);
    expect(s.doc.primaryClipId).toBe('v');
    s = run(s, { type: 'select', clipId: 'a' }); // same selection, different target
    expect(s.doc.selectedClipIds.sort()).toEqual(['a', 'v']);
    expect(s.doc.primaryClipId).toBe('a');
    expect(primaryClip(s.doc)?.id).toBe('a');
    expectValid(s.doc);
  });

  it('additive clicks move the primary; removing it falls back to a remaining selected clip', () => {
    let s = run(createStore(interviewDoc()), { type: 'select', clipId: 'v' }, { type: 'select', clipId: 't', additive: true });
    expect(s.doc.primaryClipId).toBe('t');
    s = run(s, { type: 'select', clipId: 't', additive: true });
    expect(s.doc.selectedClipIds.includes(s.doc.primaryClipId!)).toBe(true);
    expectValid(s.doc);
    s = run(s, { type: 'select', clipId: null });
    expect(s.doc.primaryClipId).toBeNull();
    expect(primaryClip(s.doc)).toBeNull();
  });

  it('stays valid through edits, select all and undo', () => {
    let s = run(createStore(interviewDoc()), { type: 'select', clipId: 'm' }, { type: 'selectAll' });
    expect(s.doc.primaryClipId).toBe('m');
    s = run(s, { type: 'select', clipId: 't' }, { type: 'delete', ripple: false });
    expect(s.doc.primaryClipId).toBeNull();
    expectValid(s.doc);
    s = run(s, { type: 'undo' });
    expect(s.doc.primaryClipId).toBe('t');
    s = run(s, { type: 'sourceEdit', mode: 'overwrite', edit: { asset: getAsset('asset-interview'), syncAsset: getAsset('asset-dialogue-a1'), sourceIn: 0, sourceOut: 1 }, time: 10 });
    expect(primaryClip(s.doc)?.trackId).toBe('V1'); // the picture of the new pair
    expectValid(s.doc);
  });
});

// ---------------------------------------------------------------------------------------------
// Task 5 — gesture cancellation
// ---------------------------------------------------------------------------------------------

describe('gesture cancellation', () => {
  const base = () => createStore(montageDoc(), { snapping: false });

  it('restores the base document, clears the gesture and records nothing (move and trim)', () => {
    for (const begin of [{ type: 'moveBegin', clipId: 'c2' }, { type: 'trimBegin', clipId: 'c2', edge: 'left' }] as EditorAction[]) {
      const s0 = base();
      const update: EditorAction = begin.type === 'moveBegin' ? { type: 'moveUpdate', rawDelta: 3, playhead: 0 } : { type: 'trimUpdate', rawEdgeTime: 5, playhead: 0 };
      const s = run(s0, begin, update, { type: 'gestureCancel' });
      expect(s.doc).toBe(s0.doc);
      expect(s.gesture).toBeNull();
      expect(s.past).toHaveLength(0);
      expect(s.future).toHaveLength(0);
      // The pointer is still down: later updates and the release do nothing.
      const after = run(s, update, { type: 'gestureEnd' });
      expect(after.doc).toBe(s0.doc);
      expect(after.past).toHaveLength(0);
    }
  });

  it('Undo during a drag abandons the drag without touching earlier history or redo', () => {
    const s1 = run(base(), { type: 'addMarker', time: 1 });
    const s = run(s1, { type: 'moveBegin', clipId: 'c2' }, { type: 'moveUpdate', rawDelta: 3, playhead: 0 }, { type: 'undo' });
    expect(s.doc).toBe(s1.doc);
    expect(s.gesture).toBeNull();
    expect(s.past).toBe(s1.past);
    expect(s.future).toHaveLength(0);
  });

  it('beginning a new gesture over a stale one cancels the stale one', () => {
    const s0 = base();
    const s = run(s0, { type: 'moveBegin', clipId: 'c2' }, { type: 'moveUpdate', rawDelta: 3, playhead: 0 }, { type: 'moveBegin', clipId: 'c1' });
    expect(s.gesture?.kind === 'move' && s.gesture.base).toBe(s0.doc);
    expect(s.past).toHaveLength(0);
  });

  it('view toggles during a drag keep the gesture running', () => {
    const s = run(base(), { type: 'moveBegin', clipId: 'c3' }, { type: 'moveUpdate', rawDelta: 1, playhead: 0 }, { type: 'toggleSnapping' }, { type: 'setZoom', pxPerSec: 100 }, { type: 'moveUpdate', rawDelta: 2, playhead: 0 }, { type: 'gestureEnd' });
    expect(byId(s.doc, 'c3').startTime).toBe(10);
    expect(s.past).toHaveLength(1);
  });

  it('a trim keeps the ripple mode and linking it started with', () => {
    const s = run(createStore(montageDoc(), { snapping: false, activeTool: 'trim' }), { type: 'trimBegin', clipId: 'c1', edge: 'right' }, { type: 'setTool', tool: 'select' }, { type: 'trimUpdate', rawEdgeTime: 3, playhead: 0 }, { type: 'gestureEnd' });
    expect(byId(s.doc, 'c2').startTime).toBe(3); // still rippled
    expect(s.past).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------
// Integration with the timeline UI (TimelineTrackArea, GAS 50638fa). These helpers replay the
// exact action sequence its pointer handlers dispatch, so a change on either side that breaks
// multi-clip dragging fails here.
// ---------------------------------------------------------------------------------------------

/** Pointer down on a clip, as TimelineTrackArea dispatches it (no modifier). */
function pointerDown(s: EditorStore, clipId: string): { s: EditorStore; collapseOnClick: boolean } {
  const alreadySelected = s.doc.selectedClipIds.includes(clipId);
  const collapseOnClick = alreadySelected && s.doc.selectedClipIds.length > 1;
  // Already selected: the UI only moves its focus hint (no action). Otherwise it selects first.
  if (!alreadySelected) s = editorReducer(s, { type: 'select', clipId, additive: false });
  s = editorReducer(s, { type: 'moveBegin', clipId });
  return { s, collapseOnClick };
}

/** Pointer up: gestureEnd, then (click without drag on a multi-selection) collapse to the clip. */
function pointerUp(s: EditorStore, clipId: string, moved: boolean, collapseOnClick: boolean): EditorStore {
  s = editorReducer(s, { type: 'gestureEnd' });
  if (!moved && collapseOnClick) s = editorReducer(s, { type: 'select', clipId, additive: false });
  return s;
}

const shiftClick = (s: EditorStore, clipId: string) => editorReducer(s, { type: 'select', clipId, additive: true });
const dragBy = (s: EditorStore, clipId: string, dx: number) => {
  const down = pointerDown(s, clipId);
  const moved = editorReducer(down.s, { type: 'moveUpdate', rawDelta: dx, playhead: 0 });
  return pointerUp(moved, clipId, true, down.collapseOnClick);
};

describe('timeline UI dispatch sequence: multi-selection drag', () => {
  const montage = (view = {}) => createStore(montageDoc(), { snapping: false, ...view });

  it('grabbing any clip of a multi-selection moves every selected clip by the same delta', () => {
    let s = shiftClick(shiftClick(montage(), 'c1'), 'c3');
    s = dragBy(s, 'c3', 1.5);
    expect([byId(s.doc, 'c1').startTime, byId(s.doc, 'c2').startTime, byId(s.doc, 'c3').startTime]).toEqual([1.5, 5.5, 9.5]);
    expect(s.past).toHaveLength(1);
    expect(s.doc.selectedClipIds.sort()).toEqual(['c1', 'c3']); // selection survives the drag
    expectIntact(s.doc);
  });

  it('the whole group move is one undo step and undo restores every clip', () => {
    let s = shiftClick(shiftClick(montage(), 'c1'), 'c3');
    const before = s.doc;
    s = dragBy(s, 'c1', 2);
    s = editorReducer(s, { type: 'undo' });
    expect(s.doc).toBe(before);
    s = editorReducer(s, { type: 'redo' });
    expect(byId(s.doc, 'c1').startTime).toBe(2);
  });

  it('grabbing an unselected clip replaces the selection and moves only that clip', () => {
    let s = shiftClick(shiftClick(montage(), 'c1'), 'c3');
    s = dragBy(s, 'c2', 10);
    expect(byId(s.doc, 'c1').startTime).toBe(0);
    expect(byId(s.doc, 'c3').startTime).toBe(8);
    expect(byId(s.doc, 'c2').startTime).toBe(14);
    expect(s.doc.selectedClipIds).toEqual(['c2']);
  });

  it('a click without movement on a multi-selection creates no undo step and collapses the selection', () => {
    let s = shiftClick(shiftClick(montage(), 'c1'), 'c3');
    const clipsBefore = s.doc.clips;
    const down = pointerDown(s, 'c3');
    s = pointerUp(down.s, 'c3', false, down.collapseOnClick);
    expect(s.past).toHaveLength(0);
    expect(s.doc.clips).toBe(clipsBefore);
    expect(s.doc.selectedClipIds).toEqual(['c3']);
    expect(s.doc.primaryClipId).toBe('c3');
  });

  it('sub-threshold jitter on a multi-selection creates no undo step', () => {
    let s = shiftClick(shiftClick(createStore(montageDoc()), 'c1'), 'c3'); // snapping on
    const down = pointerDown(s, 'c1');
    s = editorReducer(down.s, { type: 'moveUpdate', rawDelta: FRAME / 4, playhead: 0 });
    s = pointerUp(s, 'c1', true, down.collapseOnClick);
    expect(s.past).toHaveLength(0);
    expect(s.doc.clips.map((c) => c.startTime)).toEqual([0, 4, 8]);
  });

  it('Linked Selection on: partners of every selected clip move with the group', () => {
    let s = createStore(interviewDoc(), { snapping: false });
    s = shiftClick(shiftClick(s, 'v'), 't'); // v brings its linked a
    expect(s.doc.selectedClipIds.sort()).toEqual(['a', 't', 'v']);
    s = dragBy(s, 't', 1);
    expect([byId(s.doc, 'v').startTime, byId(s.doc, 'a').startTime, byId(s.doc, 't').startTime, byId(s.doc, 'm').startTime]).toEqual([1, 1, 2, 0]);
    expectIntact(s.doc);
  });

  it('Linked Selection off: only the selected members move, partners stay', () => {
    let s = createStore(interviewDoc(), { snapping: false, linkedSelection: false });
    s = shiftClick(shiftClick(s, 'v'), 't');
    s = dragBy(s, 'v', 1);
    expect([byId(s.doc, 'v').startTime, byId(s.doc, 'a').startTime, byId(s.doc, 't').startTime]).toEqual([1, 0, 2]);
  });

  it('selected clips on a locked track never move; the rest of the group still does', () => {
    let s = createStore(interviewDoc(), { snapping: false });
    s = shiftClick(shiftClick(s, 'v'), 't');
    s = editorReducer(s, { type: 'toggleTrackFlag', trackId: 'V2', flag: 'locked' });
    s = editorReducer(s, { type: 'toggleTrackFlag', trackId: 'A1', flag: 'locked' });
    s = dragBy(s, 'v', 2);
    expect(byId(s.doc, 'v').startTime).toBe(2);
    expect(byId(s.doc, 't').startTime).toBe(1); // locked V2
    expect(byId(s.doc, 'a').startTime).toBe(0); // locked A1 partner
    expect(s.past.length).toBe(3); // two lock toggles + one move
  });

  it('dropping a group resolves overwrites for every moved clip', () => {
    const d0 = createDocument({
      playhead: 0,
      clips: [
        clip('asset-city', 'V1', 0, 4, { id: 'p' }),
        clip('asset-coffee', 'V1', 6, 4, { id: 'q' }),
        clip('asset-title-lower', 'V2', 0, 2, { id: 'r' }),
        clip('asset-title-lower', 'V2', 4, 4, { id: 's2' }),
      ],
    });
    let s = shiftClick(shiftClick(createStore(d0, { snapping: false }), 'p'), 'r');
    s = dragBy(s, 'p', 3); // p → 3–7 over q; r → 3–5 over s2
    expectIntact(s.doc);
    expect(lane(s.doc, 'V1').map((c) => [c.id, c.startTime, clipEnd(c)])).toEqual([['p', 3, 7], ['q', 7, 10]]);
    expect(lane(s.doc, 'V2').map((c) => [c.id, c.startTime, clipEnd(c)])).toEqual([['r', 3, 5], ['s2', 5, 8]]);
    expect(s.past).toHaveLength(1);
    expect(editorReducer(s, { type: 'undo' }).doc.clips).toEqual(d0.clips);
  });

  it('Escape (or window blur) mid-drag cancels the whole group: nothing moved, no undo step', () => {
    let s = shiftClick(shiftClick(montage(), 'c1'), 'c3');
    const before = s.doc;
    const down = pointerDown(s, 'c1');
    s = editorReducer(down.s, { type: 'moveUpdate', rawDelta: 3, playhead: 0 });
    expect(byId(s.doc, 'c3').startTime).toBe(11); // live preview moved both
    s = editorReducer(s, { type: 'gestureCancel' });
    expect(s.doc).toBe(before);
    expect(s.gesture).toBeNull();
    // The UI clears its drag state; any stray events afterwards are no-ops.
    s = run(s, { type: 'moveUpdate', rawDelta: 5, playhead: 0 }, { type: 'gestureEnd' });
    expect(s.doc).toBe(before);
    expect(s.past).toHaveLength(0);
  });

  it('the moving set is fixed at pointer down (toggling Linked Selection mid-drag changes nothing)', () => {
    let s = createStore(interviewDoc(), { snapping: false });
    s = shiftClick(s, 'v');
    const down = pointerDown(s, 'v');
    s = run(down.s, { type: 'toggleLinkedSelection' }, { type: 'moveUpdate', rawDelta: 1, playhead: 0 });
    s = pointerUp(s, 'v', true, down.collapseOnClick);
    expect([byId(s.doc, 'v').startTime, byId(s.doc, 'a').startTime]).toEqual([1, 1]);
  });
});
