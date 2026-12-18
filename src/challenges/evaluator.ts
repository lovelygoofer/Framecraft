/**
 * Challenge evaluation.
 *
 * Criteria are written against clip IDENTITY (originClipId — survives splits/trims/overwrites),
 * exact tracks, positions, durations and source ranges with a frame-based tolerance, instead of
 * generic conditions ("some clip on V1 has a transition") that unrelated clips could satisfy.
 *
 * evaluateChallenge() also fails any attempt whose timeline breaks engine invariants.
 */
import type { ChallengeEvaluationContext, CriterionOutcome, EditingChallenge, EditorDocument, TimelineClip, TrackId } from '../types/editor';
import { clipEnd, FRAME, originOf } from '../engine/model';
import { validateDocument } from '../engine/invariants';

/** Default positional tolerance: two frames. */
export const TOL = 2 * FRAME;

export const pass = (): CriterionOutcome => ({ passed: true });
export const fail = (detail: string): CriterionOutcome => ({ passed: false, detail });
const fmt = (t: number) => `${t.toFixed(2)}s`;

// ---------------------------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------------------------

export const onTrack = (doc: EditorDocument, track: TrackId) =>
  doc.clips.filter((c) => c.trackId === track).sort((a, b) => a.startTime - b.startTime);

/** All clips derived from an original clip (its segments after splitting), in timeline order. */
export const fromOrigin = (doc: EditorDocument, originId: string) =>
  doc.clips.filter((c) => originOf(c) === originId).sort((a, b) => a.startTime - b.startTime);

export interface Segment {
  start: number;
  end: number;
  srcIn: number;
  srcOut: number;
}
export const segmentOf = (c: TimelineClip): Segment => ({ start: c.startTime, end: clipEnd(c), srcIn: c.sourceIn, srcOut: c.sourceIn + c.duration });

// ---------------------------------------------------------------------------------------------
// Assertions (each returns a CriterionOutcome with a learner-facing explanation)
// ---------------------------------------------------------------------------------------------

/** Track contains only clips from the given origins (no stray or substituted clips). */
export function onlyOrigins(doc: EditorDocument, track: TrackId, origins: string[]): CriterionOutcome {
  const stray = onTrack(doc, track).filter((c) => !origins.includes(originOf(c)));
  return stray.length ? fail(`${track} contains unexpected clip(s): ${stray.map((c) => c.name).join(', ')}`) : pass();
}

/** The origin's segments on `track` cover exactly these source ranges, in this order. */
export function sourceRanges(doc: EditorDocument, originId: string, track: TrackId, expected: [number, number][], tol = TOL): CriterionOutcome {
  const segs = fromOrigin(doc, originId).filter((c) => c.trackId === track).map(segmentOf);
  // Merge segments that are contiguous in both timeline and source (an extra cut that was not removed is fine).
  const merged: Segment[] = [];
  for (const s of segs) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(last.end - s.start) <= tol && Math.abs(last.srcOut - s.srcIn) <= tol) {
      last.end = s.end;
      last.srcOut = s.srcOut;
    } else merged.push({ ...s });
  }
  const desc = (r: { srcIn: number; srcOut: number }[]) => r.map((x) => `${fmt(x.srcIn)}–${fmt(x.srcOut)}`).join(', ') || 'nothing';
  const want = expected.map(([a, b]) => ({ srcIn: a, srcOut: b }));
  const ok = merged.length === want.length && merged.every((m, i) => Math.abs(m.srcIn - want[i].srcIn) <= tol && Math.abs(m.srcOut - want[i].srcOut) <= tol);
  return ok ? pass() : fail(`${track} plays source ${desc(merged)}; expected ${desc(want)}`);
}

/** Clips on `track` sit back to back from `from` with no gaps or overlaps. */
export function contiguous(doc: EditorDocument, track: TrackId, from = 0, tol = TOL): CriterionOutcome {
  const lane = onTrack(doc, track);
  if (!lane.length) return fail(`${track} is empty`);
  if (Math.abs(lane[0].startTime - from) > tol) return fail(`${track} starts at ${fmt(lane[0].startTime)} instead of ${fmt(from)}`);
  for (let i = 1; i < lane.length; i++) {
    const gap = lane[i].startTime - clipEnd(lane[i - 1]);
    if (gap > tol) return fail(`Gap of ${fmt(gap)} on ${track} at ${fmt(clipEnd(lane[i - 1]))}`);
    if (gap < -tol) return fail(`Clips overlap on ${track} at ${fmt(lane[i].startTime)}`);
  }
  return pass();
}

/**
 * Picture/sound sync: every segment of `pictureOrigin` has a LINKED partner from `soundOrigin`
 * at the same timeline position, duration and source offset (and vice versa).
 */
export function linkedInSync(doc: EditorDocument, pictureOrigin: string, soundOrigin: string, tol = TOL): CriterionOutcome {
  const pics = fromOrigin(doc, pictureOrigin);
  const sounds = fromOrigin(doc, soundOrigin);
  if (pics.length !== sounds.length) return fail(`${pics.length} picture segment(s) but ${sounds.length} sound segment(s)`);
  for (const p of pics) {
    const s = sounds.find((x) => x.linkId && x.linkId === p.linkId);
    if (!s) return fail(`Picture segment at ${fmt(p.startTime)} lost its linked audio`);
    if (Math.abs(s.startTime - p.startTime) > tol || Math.abs(s.duration - p.duration) > tol || Math.abs(s.sourceIn - p.sourceIn) > tol)
      return fail(`Audio is out of sync with picture at ${fmt(p.startTime)}`);
  }
  return pass();
}

/** Timing (start, duration, source) of the listed clips is unchanged from the initial state. */
export function timingUnchanged(ctx: ChallengeEvaluationContext, ids: string[], tol = TOL): CriterionOutcome {
  for (const id of ids) {
    const before = ctx.initial.clips.find((c) => c.id === id);
    const now = fromOrigin(ctx.doc, id);
    if (!before) continue;
    if (now.length !== 1) return fail(`${before.name} was cut or removed`);
    const c = now[0];
    if (c.trackId !== before.trackId || Math.abs(c.startTime - before.startTime) > tol || Math.abs(c.duration - before.duration) > tol || Math.abs(c.sourceIn - before.sourceIn) > tol)
      return fail(`${before.name} was moved or trimmed`);
  }
  return pass();
}

/** Combine assertions: first failure wins. */
export function all(...outcomes: CriterionOutcome[]): CriterionOutcome {
  return outcomes.find((o) => !o.passed) ?? pass();
}

// ---------------------------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------------------------

export interface CriterionResult {
  id: string;
  label: string;
  passed: boolean;
  detail?: string;
}

export interface EvaluationResult {
  passed: boolean;
  /** 0–100: share of criteria passed (partial credit for proficiency tracking). */
  score: number;
  results: CriterionResult[];
}

export function evaluateChallenge(challenge: EditingChallenge, ctx: ChallengeEvaluationContext): EvaluationResult {
  const results: CriterionResult[] = challenge.criteria.map((cr) => {
    let outcome: CriterionOutcome;
    try {
      const r = cr.check(ctx);
      outcome = typeof r === 'boolean' ? { passed: r } : r;
    } catch (e) {
      outcome = fail(`Could not evaluate: ${(e as Error).message}`);
    }
    return { id: cr.id, label: cr.label, passed: outcome.passed, detail: outcome.detail };
  });
  const violations = validateDocument(ctx.doc);
  if (violations.length) results.push({ id: 'timeline-valid', label: 'Timeline is valid', passed: false, detail: violations[0].message });
  const passedCount = results.filter((r) => r.passed).length;
  return { passed: passedCount === results.length, score: Math.round((passedCount / results.length) * 100), results };
}
