import { describe, expect, it } from 'vitest';
import { EDITING_CHALLENGES } from '../data/challenges';
import { evaluateChallenge } from './evaluator';
import { createStore, EditorAction, editorReducer, EditorStore } from '../engine/editorReducer';
import { createDocument } from '../engine/model';
import { getAsset } from '../data/mediaAssets';
import { validateDocument } from '../engine/invariants';
import type { TimelineClip } from '../types/editor';

const challenge = (id: string) => EDITING_CHALLENGES.find((c) => c.id === id)!;

function attempt(id: string, ...actions: EditorAction[]) {
  const ch = challenge(id);
  const initial = createDocument(ch.initialState);
  const store = actions.reduce<EditorStore>(editorReducer, createStore(initial, { snapping: false }));
  expect(validateDocument(store.doc)).toEqual([]);
  return { store, result: evaluateChallenge(ch, { doc: store.doc, initial, usedCommands: [] }) };
}

const failed = (r: ReturnType<typeof attempt>['result']) => r.results.filter((x) => !x.passed).map((x) => x.id);
const segAt = (s: EditorStore, track: string, i: number) => s.doc.clips.filter((c) => c.trackId === track).sort((a, b) => a.startTime - b.startTime)[i].id;
const edit = (clipId: string, updater: (c: TimelineClip) => TimelineClip): EditorAction => ({ type: 'updateClip', clipId, updater });

describe('every challenge starts incomplete', () => {
  it.each(EDITING_CHALLENGES.map((c) => c.id))('%s is not passed by its initial state', (id) => {
    expect(attempt(id).result.passed).toBe(false);
  });
});

describe('ch-basic-split-remove', () => {
  it('passes with split, split, ripple delete', () => {
    let { store } = attempt('ch-basic-split-remove', { type: 'split', time: 3.5 }, { type: 'split', time: 6 });
    store = ([{ type: 'select', clipId: segAt(store, 'V1', 1) }, { type: 'delete', ripple: true }] as EditorAction[]).reduce(editorReducer, store as EditorStore);
    const r = evaluateChallenge(challenge('ch-basic-split-remove'), { doc: store.doc, initial: createDocument(challenge('ch-basic-split-remove').initialState), usedCommands: [] });
    expect(r).toMatchObject({ passed: true, score: 100 });
  });

  it('fails when the WRONG 2.5s is removed (old check only looked at total duration)', () => {
    let { store } = attempt('ch-basic-split-remove', { type: 'split', time: 2.5 });
    store = ([{ type: 'select', clipId: segAt(store, 'V1', 0) }, { type: 'delete', ripple: true }] as EditorAction[]).reduce(editorReducer, store as EditorStore);
    const r = evaluateChallenge(challenge('ch-basic-split-remove'), { doc: store.doc, initial: createDocument(challenge('ch-basic-split-remove').initialState), usedCommands: [] });
    expect(r.passed).toBe(false);
    expect(failed(r)).toContain('c1-removed');
  });

  it('fails when only the picture is cut (sound left out of sync)', () => {
    let { store } = attempt('ch-basic-split-remove', { type: 'toggleLinkedSelection' }, { type: 'select', clipId: 'ch1-v1' }, { type: 'split', time: 3.5 }, { type: 'split', time: 6 });
    store = ([{ type: 'select', clipId: segAt(store, 'V1', 1) }, { type: 'delete', ripple: true }] as EditorAction[]).reduce(editorReducer, store as EditorStore);
    const r = evaluateChallenge(challenge('ch-basic-split-remove'), { doc: store.doc, initial: createDocument(challenge('ch-basic-split-remove').initialState), usedCommands: [] });
    expect(failed(r)).toEqual(['c1-sync']);
  });

  it('fails with a lift delete (gap left behind)', () => {
    let { store } = attempt('ch-basic-split-remove', { type: 'split', time: 3.5 }, { type: 'split', time: 6 });
    store = ([{ type: 'select', clipId: segAt(store, 'V1', 1) }, { type: 'delete', ripple: false }] as EditorAction[]).reduce(editorReducer, store as EditorStore);
    const r = evaluateChallenge(challenge('ch-basic-split-remove'), { doc: store.doc, initial: createDocument(challenge('ch-basic-split-remove').initialState), usedCommands: [] });
    expect(failed(r)).toEqual(['c1-no-gap']);
  });
});

describe('ch-story-montage', () => {
  const rippleTrim = (clipId: string, end: number): EditorAction[] => [
    { type: 'trimBegin', clipId, edge: 'right' },
    { type: 'trimUpdate', rawEdgeTime: end, playhead: 0 },
    { type: 'gestureEnd' },
  ];

  it('passes with ripple trims in Trim mode', () => {
    const { result } = attempt('ch-story-montage', { type: 'setTool', tool: 'trim' }, ...rippleTrim('ch2-v1', 3), ...rippleTrim('ch2-v2', 5.5), ...rippleTrim('ch2-v3', 8.5));
    expect(result).toMatchObject({ passed: true });
  });

  it('fails when the shots are replaced by other footage (old check only counted V1 clips)', () => {
    const { result } = attempt(
      'ch-story-montage',
      { type: 'selectAll' },
      { type: 'delete', ripple: true },
      ...[0, 1, 2].map((i): EditorAction => ({ type: 'sourceEdit', mode: 'append', edit: { asset: getAsset('asset-runner'), sourceIn: i, sourceOut: i + 2.5 }, time: 0 }))
    );
    expect(result.passed).toBe(false);
    expect(failed(result)).toContain('c2-count');
  });
});

describe('ch-audio-balance', () => {
  const solution: EditorAction[] = [
    edit('ch3-a1', (c) => ({ ...c, volumeDb: 3 })),
    edit('ch3-a2', (c) => ({ ...c, volumeDb: -18, fadeIn: 0.8 })),
  ];
  it('passes when dialogue and music are mixed', () => {
    expect(attempt('ch-audio-balance', ...solution).result.passed).toBe(true);
  });
  it('fails if the music is muted instead of ducked, or clips are moved', () => {
    expect(failed(attempt('ch-audio-balance', ...solution, { type: 'toggleTrackFlag', trackId: 'A2', flag: 'muted' }).result)).toEqual(['c3-music']);
    expect(failed(attempt('ch-audio-balance', ...solution, { type: 'select', clipId: 'ch3-a2' }, { type: 'nudge', frames: 12 }).result)).toEqual(['c3-timing']);
  });
});

describe('ch-visual-titles-dissolve', () => {
  const addTitle: EditorAction = { type: 'sourceEdit', mode: 'overwrite', edit: { asset: getAsset('asset-title-lower'), sourceIn: 0, sourceOut: 4 }, time: 1 };
  it('passes with a customized title and a dissolve on the cut', () => {
    let { store } = attempt('ch-visual-titles-dissolve', addTitle);
    const titleId = store.doc.clips.find((c) => c.kind === 'title')!.id;
    store = ([edit(titleId, (c) => ({ ...c, titleData: { ...c.titleData!, headline: 'Maya Chen' } })), { type: 'select', clipId: 'ch4-v2' }, { type: 'addTransition', time: 0 }] as EditorAction[]).reduce(editorReducer, store as EditorStore);
    const r = evaluateChallenge(challenge('ch-visual-titles-dissolve'), { doc: store.doc, initial: createDocument(challenge('ch-visual-titles-dissolve').initialState), usedCommands: [] });
    expect(r.passed).toBe(true);
  });
  it('fails when the dissolve is put on the wrong clip (old check accepted any V1 clip)', () => {
    const { result } = attempt('ch-visual-titles-dissolve', addTitle, { type: 'select', clipId: 'ch4-v1' }, { type: 'addTransition', time: 0 });
    expect(failed(result)).toEqual(expect.arrayContaining(['c4-dissolve', 'c4-title-edited']));
  });
});

describe('ch-color-grade', () => {
  const gradeRunner = edit('ch5-v1', (c) => ({ ...c, grade: { ...c.grade, exposure: 12, contrast: 10, temperature: 15 } }));
  it('passes when only the runner is graded', () => {
    expect(attempt('ch-color-grade', gradeRunner).result.passed).toBe(true);
  });
  it('fails if the reference shot is graded too, or a duplicate runner clip is graded instead', () => {
    expect(failed(attempt('ch-color-grade', gradeRunner, edit('ch5-v2', (c) => ({ ...c, grade: { ...c.grade, temperature: 20 } }))).result)).toEqual(['c5-reference']);
    let { store } = attempt('ch-color-grade', { type: 'sourceEdit', mode: 'append', edit: { asset: getAsset('asset-runner'), sourceIn: 0, sourceOut: 2 }, time: 0 });
    const dup = store.doc.clips.find((c) => c.assetId === 'asset-runner' && c.id !== 'ch5-v1')!.id;
    store = editorReducer(store, edit(dup, (c) => ({ ...c, grade: { ...c.grade, exposure: 12, contrast: 10, temperature: 15 } })));
    const r = evaluateChallenge(challenge('ch-color-grade'), { doc: store.doc, initial: createDocument(challenge('ch-color-grade').initialState), usedCommands: [] });
    expect(r.passed).toBe(false);
  });
});

describe('ch-advanced-keyframes', () => {
  const kf = edit('ch6-v2', (c) => ({ ...c, keyframes: { ...c.keyframes, enabled: true, startZoom: 1, endZoom: 1.2 } }));
  const cutawayAt = (time: number): EditorAction => ({ type: 'sourceEdit', mode: 'placeOnTop', edit: { asset: getAsset('asset-coffee'), sourceIn: 0, sourceOut: 2 }, time });
  it('passes with a push-in and a cutaway over the interview', () => {
    expect(attempt('ch-advanced-keyframes', kf, cutawayAt(2)).result.passed).toBe(true);
  });
  it('fails when the cutaway is not over the interview, or is a title', () => {
    expect(failed(attempt('ch-advanced-keyframes', kf, cutawayAt(8)).result)).toEqual(['c6-v2-cutaway']);
    const title: EditorAction = { type: 'sourceEdit', mode: 'overwrite', edit: { asset: getAsset('asset-title-opener'), sourceIn: 0, sourceOut: 2 }, time: 2 };
    expect(failed(attempt('ch-advanced-keyframes', kf, title).result)).toEqual(['c6-v2-cutaway']);
  });
  it('still passes after the keyframed clip is split (identity + motion survive)', () => {
    const { result } = attempt('ch-advanced-keyframes', kf, cutawayAt(2), { type: 'split', time: 9, clipIds: ['ch6-v2'] });
    expect(result.passed).toBe(true);
  });
});
