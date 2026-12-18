import { describe, expect, it } from 'vitest';
import {
  addTransition,
  deleteClips,
  editFromSource,
  moveClips,
  setMark,
  splitAt,
  trimEdge,
  trimToTime,
  updateClip,
} from './operations';
import { FRAME, quantize } from './model';
import { byId, clip, expectValid, interviewDoc, lane, montageDoc, near } from '../test/fixtures';
import { getAsset } from '../data/mediaAssets';
import { createDocument } from './model';
import { validateDocument } from './invariants';

describe('split', () => {
  it('splits linked picture and sound and keeps the right halves linked to each other', () => {
    const doc = interviewDoc();
    const r = splitAt(doc, 3.5, { clipIds: ['v'], linked: true });
    expect(r.changed).toBe(true);
    expectValid(r.doc);
    const v1 = lane(r.doc, 'V1');
    const a1 = lane(r.doc, 'A1');
    expect(v1.map((c) => [c.startTime, c.duration, c.sourceIn])).toEqual([[0, 3.5, 0], [3.5, 6, 3.5]]);
    expect(a1.map((c) => [c.startTime, c.duration, c.sourceIn])).toEqual([[0, 3.5, 0], [3.5, 6, 3.5]]);
    // Left halves keep the original group; right halves form a NEW group together.
    expect(v1[0].linkId).toBe(a1[0].linkId);
    expect(v1[1].linkId).toBeDefined();
    expect(v1[1].linkId).toBe(a1[1].linkId);
    expect(v1[1].linkId).not.toBe(v1[0].linkId);
    // Identity is preserved for evaluation.
    expect(v1[1].originClipId).toBe('v');
    expect(a1[1].originClipId).toBe('a');
    // Music on A2 was not selected and is untouched.
    expect(lane(r.doc, 'A2')).toHaveLength(1);
  });

  it('with no selection cuts every unlocked track under the playhead', () => {
    const doc = { ...interviewDoc(), tracks: interviewDoc().tracks.map((t) => (t.id === 'A2' ? { ...t, locked: true } : t)) };
    const r = splitAt(doc, 2, { linked: true });
    expectValid(r.doc);
    expect(lane(r.doc, 'V1')).toHaveLength(2);
    expect(lane(r.doc, 'A1')).toHaveLength(2);
    expect(lane(r.doc, 'V2')).toHaveLength(2);
    expect(lane(r.doc, 'A2')).toHaveLength(1); // locked
  });

  it('with linked selection off only cuts the target; partner keeps a link to the left piece only', () => {
    const r = splitAt(interviewDoc(), 4, { clipIds: ['v'], linked: false });
    expectValid(r.doc);
    expect(lane(r.doc, 'A1')).toHaveLength(1);
    const [left, right] = lane(r.doc, 'V1');
    expect(left.linkId).toBe(byId(r.doc, 'a').linkId);
    expect(right.linkId).toBeUndefined();
  });

  it('refuses to split at a clip edge or outside any clip', () => {
    expect(splitAt(interviewDoc(), 0, { linked: true }).changed).toBe(false);
    expect(splitAt(montageDoc(), 4, { clipIds: ['c1'], linked: true }).changed).toBe(false); // 4 is an edit point
    const r = splitAt(montageDoc(), 20, { linked: true });
    expect(r.changed).toBe(false);
    expect(r.message).toMatch(/No clip/);
  });

  it('quantizes the cut to whole frames and moves fades / transitions to the right piece', () => {
    const doc = createDocument({
      playhead: 0,
      clips: [clip('asset-city', 'V1', 0, 6, { id: 'x', fadeIn: 1, fadeOut: 1, transitionIn: { type: 'cross-dissolve', duration: 1 } })],
    });
    const r = splitAt(doc, 3.01, { linked: true });
    const [l, rr] = lane(r.doc, 'V1');
    expect(near(l.duration, quantize(3.01))).toBe(true);
    expect(l.fadeIn).toBe(1);
    expect(l.fadeOut).toBe(0);
    expect(l.transitionIn?.duration).toBe(1);
    expect(rr.fadeIn).toBe(0);
    expect(rr.fadeOut).toBe(1);
    expect(rr.transitionIn).toBeUndefined();
  });

  it('re-bases keyframed motion so the cut is visually continuous', () => {
    const doc = createDocument({
      playhead: 0,
      clips: [clip('asset-mountain', 'V1', 0, 6, { id: 'k', keyframes: { enabled: true, startZoom: 1, endZoom: 1.6, startPosY: 0, endPosY: 60 } })],
    });
    const [l, r] = lane(splitAt(doc, 3, { linked: true }).doc, 'V1');
    expect(near(l.keyframes.endZoom, 1.3)).toBe(true);
    expect(near(r.keyframes.startZoom, 1.3)).toBe(true);
    expect(near(r.keyframes.endZoom, 1.6)).toBe(true);
    expect(near(l.keyframes.endPosY, 30)).toBe(true);
  });
});

describe('delete', () => {
  it('lift leaves a gap; linked deletion removes exactly the corresponding segments', () => {
    let doc = splitAt(interviewDoc(), 3.5, { clipIds: ['v'], linked: true }).doc;
    doc = splitAt(doc, 6, { clipIds: [lane(doc, 'V1')[1].id], linked: true }).doc;
    const middleV = lane(doc, 'V1')[1];
    const middleA = lane(doc, 'A1')[1];
    const r = deleteClips(doc, [middleV.id], { ripple: false, linked: true });
    expectValid(r.doc);
    expect(r.doc.clips.find((c) => c.id === middleA.id)).toBeUndefined();
    expect(lane(r.doc, 'V1').map((c) => c.startTime)).toEqual([0, 6]);
    expect(lane(r.doc, 'A1').map((c) => c.startTime)).toEqual([0, 6]);
    // Outer segments are untouched (the first and last A1 pieces survive).
    expect(lane(r.doc, 'A1').map((c) => c.sourceIn)).toEqual([0, 6]);
  });

  it('ripple delete closes the gap on picture and sound together and leaves other tracks alone', () => {
    let doc = splitAt(interviewDoc(), 3.5, { clipIds: ['v'], linked: true }).doc;
    doc = splitAt(doc, 6, { clipIds: [lane(doc, 'V1')[1].id], linked: true }).doc;
    const r = deleteClips(doc, [lane(doc, 'V1')[1].id], { ripple: true, linked: true });
    expectValid(r.doc);
    expect(lane(r.doc, 'V1').map((c) => [c.startTime, c.duration, c.sourceIn])).toEqual([[0, 3.5, 0], [3.5, 3.5, 6]]);
    expect(lane(r.doc, 'A1').map((c) => [c.startTime, c.duration, c.sourceIn])).toEqual([[0, 3.5, 0], [3.5, 3.5, 6]]);
    // Linked pieces still in sync and still linked.
    const [v2, a2] = [lane(r.doc, 'V1')[1], lane(r.doc, 'A1')[1]];
    expect(v2.linkId).toBe(a2.linkId);
    expect(byId(r.doc, 'm').startTime).toBe(0);
    expect(byId(r.doc, 't').startTime).toBe(1);
  });

  it('ripple deleting several clips shifts each downstream clip by the total removed before it', () => {
    const doc = montageDoc();
    const r = deleteClips(doc, ['c1', 'c2'], { ripple: true, linked: true });
    expectValid(r.doc);
    expect(lane(r.doc, 'V1').map((c) => [c.id, c.startTime])).toEqual([['c3', 0]]);
    const r2 = deleteClips(doc, ['c2'], { ripple: true, linked: true });
    expect(lane(r2.doc, 'V1').map((c) => [c.id, c.startTime])).toEqual([['c1', 0], ['c3', 4]]);
  });

  it('never touches clips on locked tracks', () => {
    const doc = interviewDoc();
    const locked = { ...doc, tracks: doc.tracks.map((t) => (t.id === 'A1' ? { ...t, locked: true } : t)) };
    const r = deleteClips(locked, ['v'], { ripple: true, linked: true });
    expect(byId(r.doc, 'a')).toBeDefined();
    expect(r.doc.clips.find((c) => c.id === 'v')).toBeUndefined();
    expectValid(r.doc);
  });
});

describe('move', () => {
  it('moves linked partners by the same delta and clamps at zero', () => {
    const r = moveClips(interviewDoc(), ['v'], -5, { linked: true, overwrite: true });
    expect(r.changed).toBe(false); // already at 0
    const doc = moveClips(interviewDoc(), ['v'], 2, { linked: true, overwrite: true }).doc;
    expect(byId(doc, 'v').startTime).toBe(2);
    expect(byId(doc, 'a').startTime).toBe(2);
    expectValid(doc);
  });

  it('dropping onto another clip overwrites it instead of overlapping', () => {
    const r = moveClips(montageDoc(), ['c3'], -6, { linked: true, overwrite: true }); // c3 -> 2..6
    expectValid(r.doc);
    const v1 = lane(r.doc, 'V1');
    expect(v1.map((c) => [c.originClipId, c.startTime, c.duration])).toEqual([
      ['c1', 0, 2],
      ['c3', 2, 4],
      ['c2', 6, 2],
    ]);
    // The overwritten head of c2 advanced its source in point.
    expect(v1[2].sourceIn).toBe(3);
  });

  it('dropping into the middle of a longer clip splits it around the moved clip', () => {
    const doc = createDocument({
      playhead: 0,
      clips: [clip('asset-music-bed', 'A2', 0, 20, { id: 'bed' }), clip('asset-whoosh-sfx', 'A2', 21, 2, { id: 'w' })],
    });
    const r = moveClips(doc, ['w'], -16, { linked: true, overwrite: true });
    expectValid(r.doc);
    expect(lane(r.doc, 'A2').map((c) => [c.originClipId, c.startTime, c.duration, c.sourceIn])).toEqual([
      ['bed', 0, 5, 0],
      ['w', 5, 2, 0],
      ['bed', 7, 13, 7],
    ]);
  });
});

describe('trim', () => {
  it('cannot extend past the start or end of the source media', () => {
    const doc = montageDoc(); // c2: coffee (6s), sourceIn 1, duration 4 -> 1 s of tail handle
    const right = trimEdge(doc, 'c2', 'right', 20, { linked: true, ripple: true });
    expect(byId(right.doc, 'c2').duration).toBe(5);
    expectValid(right.doc);
    const left = trimEdge(doc, 'c2', 'left', 0, { linked: true, ripple: true });
    expect(byId(left.doc, 'c2').sourceIn).toBe(0);
    expect(byId(left.doc, 'c2').duration).toBe(5);
    expect(left.message).toMatch(/limited/);
  });

  it('selection-mode trim stops at the neighbouring clip; ripple trim pushes it', () => {
    const doc = montageDoc();
    expect(trimEdge(doc, 'c1', 'right', 5, { linked: true, ripple: false }).changed).toBe(false);
    const ripple = trimEdge(doc, 'c1', 'right', 5, { linked: true, ripple: true }).doc;
    expectValid(ripple);
    expect(lane(ripple, 'V1').map((c) => c.startTime)).toEqual([0, 5, 9]);
  });

  it('ripple trimming the head keeps the clip start and pulls downstream clips left', () => {
    const r = trimEdge(montageDoc(), 'c1', 'left', 1, { linked: true, ripple: true });
    expectValid(r.doc);
    expect(lane(r.doc, 'V1').map((c) => [c.startTime, c.duration, c.sourceIn])).toEqual([
      [0, 3, 1],
      [3, 4, 1],
      [7, 4, 0],
    ]);
  });

  it('trims linked picture and sound together, limited by the more constrained clip', () => {
    const doc = createDocument({
      playhead: 0,
      clips: [
        clip('asset-interview', 'V1', 0, 6, { id: 'v', linkId: 'L', sourceIn: 5 }), // 1s tail handle
        clip('asset-dialogue-a1', 'A1', 0, 6, { id: 'a', linkId: 'L' }), // 6s tail handle
      ],
    });
    const r = trimEdge(doc, 'a', 'right', 9, { linked: true, ripple: false });
    expectValid(r.doc);
    expect(byId(r.doc, 'v').duration).toBe(7);
    expect(byId(r.doc, 'a').duration).toBe(7);
  });

  it('keeps at least one frame', () => {
    const r = trimEdge(montageDoc(), 'c1', 'right', -5, { linked: true, ripple: false });
    expect(near(byId(r.doc, 'c1').duration, FRAME)).toBe(true);
    expectValid(r.doc);
  });

  it('trim start / end to playhead (ripple and non-ripple)', () => {
    const ripple = trimToTime(montageDoc(), 'left', 5, { linked: true, ripple: true });
    expect(lane(ripple.doc, 'V1').map((c) => [c.startTime, c.duration, c.sourceIn])).toEqual([
      [0, 4, 0],
      [4, 3, 2],
      [7, 4, 0],
    ]);
    const lift = trimToTime(montageDoc(), 'right', 5, { linked: true, ripple: false });
    expect(lane(lift.doc, 'V1').map((c) => [c.startTime, c.duration])).toEqual([[0, 4], [4, 1], [8, 4]]);
    expectValid(ripple.doc);
    expectValid(lift.doc);
  });
});

describe('source edits', () => {
  const edit = { asset: getAsset('asset-runner'), sourceIn: 1, sourceOut: 3 };

  it('insert splits clips under the playhead on all tracks and keeps everything in sync', () => {
    const r = editFromSource(interviewDoc(), edit, 'insert', 2);
    expectValid(r.doc);
    expect(r.endTime).toBe(4);
    expect(lane(r.doc, 'V1').map((c) => [c.assetId, c.startTime, c.duration])).toEqual([
      ['asset-interview', 0, 2],
      ['asset-runner', 2, 2],
      ['asset-interview', 4, 7.5],
    ]);
    // Sound under the picture was split and pushed by the same amount; links still pair up.
    const a1 = lane(r.doc, 'A1');
    expect(a1.map((c) => [c.startTime, c.duration])).toEqual([[0, 2], [4, 7.5]]);
    expect(a1[1].linkId).toBe(lane(r.doc, 'V1')[2].linkId);
    expect(lane(r.doc, 'A2').map((c) => [c.startTime, c.duration])).toEqual([[0, 2], [4, 10]]);
  });

  it('places sync sound linked under picture', () => {
    const r = editFromSource(montageDoc(), { asset: getAsset('asset-interview'), syncAsset: getAsset('asset-dialogue-a1'), sourceIn: 0, sourceOut: 2 }, 'append', 0);
    expectValid(r.doc);
    const v = lane(r.doc, 'V1').at(-1)!;
    const a = lane(r.doc, 'A1')[0];
    expect([v.startTime, a.startTime]).toEqual([12, 12]);
    expect(v.linkId).toBe(a.linkId);
    expect(r.doc.selectedClipIds.sort()).toEqual([v.id, a.id].sort());
  });

  it('overwrite replaces the range without moving later clips', () => {
    const r = editFromSource(montageDoc(), edit, 'overwrite', 3);
    expectValid(r.doc);
    expect(lane(r.doc, 'V1').map((c) => [c.assetId, c.startTime, c.duration])).toEqual([
      ['asset-city', 0, 3],
      ['asset-runner', 3, 2],
      ['asset-coffee', 5, 3],
      ['asset-mountain', 8, 4],
    ]);
  });

  it('rejects ranges outside the media and locked targets', () => {
    expect(editFromSource(montageDoc(), { ...edit, sourceIn: 2, sourceOut: 2 }, 'insert', 0).changed).toBe(false);
    const doc = montageDoc();
    const locked = { ...doc, tracks: doc.tracks.map((t) => (t.id === 'V1' ? { ...t, locked: true } : t)) };
    expect(editFromSource(locked, edit, 'overwrite', 0).message).toMatch(/locked/);
  });
});

describe('transitions, inspector, marks', () => {
  it('adds a dissolve at the nearest picture edit point when nothing is selected', () => {
    const r = addTransition(montageDoc(), 4.2);
    expect(byId(r.doc, 'c2').transitionIn).toEqual({ type: 'cross-dissolve', duration: 1 });
    expect(byId(r.doc, 'c1').transitionIn).toBeUndefined();
  });

  it('inspector edits are clamped and cannot change timeline structure', () => {
    const r = updateClip(montageDoc(), 'c1', (c) => ({ ...c, startTime: 99, duration: 99, volumeDb: 50, grade: { ...c.grade, exposure: 400 }, fadeIn: 10 }));
    const c1 = byId(r.doc, 'c1');
    expect([c1.startTime, c1.duration, c1.volumeDb, c1.grade.exposure, c1.fadeIn]).toEqual([0, 4, 12, 100, 4]);
    expectValid(r.doc);
  });

  it('setting In after Out clears Out', () => {
    let doc = setMark(montageDoc(), 'out', 3).doc;
    doc = setMark(doc, 'in', 5).doc;
    expect([doc.inPoint, doc.outPoint]).toEqual([5, null]);
  });
});

describe('randomized edit sequences preserve invariants', () => {
  // Small deterministic PRNG so failures are reproducible.
  const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

  it.each(Array.from({ length: 25 }, (_, i) => i + 1))('seed %i: 1000 random operations keep the timeline valid', (seed) => {
    const rand = rng(seed);
    let doc = interviewDoc();
    const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
    for (let i = 0; i < 1000; i++) {
      const t = quantize(rand() * 16);
      const ids = doc.clips.map((c) => c.id);
      const linked = rand() > 0.3;
      const op = Math.floor(rand() * 7);
      const before = doc;
      if (op === 0) doc = splitAt(doc, t, { linked, clipIds: rand() > 0.5 && ids.length ? [pick(ids)] : undefined }).doc;
      if (op === 1 && ids.length) doc = deleteClips(doc, [pick(ids)], { ripple: rand() > 0.5, linked }).doc;
      if (op === 2 && ids.length) doc = moveClips(doc, [pick(ids)], (rand() - 0.5) * 8, { linked, overwrite: true }).doc;
      if (op === 3 && ids.length) doc = trimEdge(doc, pick(ids), rand() > 0.5 ? 'left' : 'right', t, { linked, ripple: rand() > 0.5 }).doc;
      if (op === 4) doc = editFromSource(doc, { asset: getAsset(pick(['asset-runner', 'asset-whoosh-sfx', 'asset-title-lower'])), sourceIn: 0, sourceOut: 1 + rand() }, pick(['insert', 'overwrite', 'append', 'placeOnTop'] as const), t).doc;
      if (op === 5) doc = trimToTime(doc, rand() > 0.5 ? 'left' : 'right', t, { linked, ripple: rand() > 0.5 }).doc;
      if (op === 6) doc = addTransition(doc, t).doc;
      const violations = validateDocument(doc);
      if (violations.length) {
        throw new Error(`step ${i} op ${op} broke invariants: ${violations.map((v) => v.message).join('; ')}\nbefore: ${JSON.stringify(before.clips.map((c) => [c.id, c.trackId, c.startTime, c.duration, c.linkId]))}`);
      }
      if (doc.clips.length < 3) doc = interviewDoc();
    }
  });
});
