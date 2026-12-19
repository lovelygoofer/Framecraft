/**
 * Pure timeline editing operations.
 *
 * Contract: every function takes a valid EditorDocument and returns an OpResult whose `doc` is
 * valid again (see invariants.ts). Operations never mutate their input; unchanged documents are
 * returned by reference with `changed: false` so the reducer does not record empty undo steps.
 *
 * Semantics follow DaVinci Resolve's Edit page (the MVP reference) — see docs/ARCHITECTURE.md
 * › "Editing semantics" for each decision.
 */
import type { EditorDocument, MediaAsset, TimelineClip, TimelineMarker, TrackId, TrackState } from '../types/editor';
import { clampClipExtras, createClipFromAsset, sanitizeInspectorEdit } from './clipFactory';
import {
  clipEnd,
  clipsOnTrack,
  EPS,
  expandLinked,
  FRAME,
  isSourceBounded,
  isTrackLocked,
  linkGroup,
  originOf,
  pruneLinkGroups,
  quantize,
  reconcilePrimary,
  tailHandle,
  trackKindAccepts,
} from './model';

export interface OpResult {
  doc: EditorDocument;
  changed: boolean;
  /** Feedback for the learner when nothing happened (or something was limited). */
  message?: string;
}

const unchanged = (doc: EditorDocument, message?: string): OpResult => ({ doc, changed: false, message });

/** Local deterministic id generator bound to a document. */
function idGen(doc: EditorDocument) {
  let seq = doc.seq;
  const taken = new Set(doc.clips.map((c) => c.id).concat(doc.markers.map((m) => m.id)));
  return {
    next(prefix: string) {
      let id: string;
      do {
        seq += 1;
        id = `${prefix}-${seq}`;
      } while (taken.has(id));
      taken.add(id);
      return id;
    },
    get seq() {
      return seq;
    },
  };
}
type IdGen = ReturnType<typeof idGen>;

/** Build the next document from a new clip list: prunes link groups and stale selection. */
function commit(doc: EditorDocument, clips: TimelineClip[], patch: Partial<EditorDocument> = {}): OpResult {
  const pruned = pruneLinkGroups(clips);
  const ids = new Set(pruned.map((c) => c.id));
  const selected = (patch.selectedClipIds ?? doc.selectedClipIds).filter((id) => ids.has(id));
  const primaryClipId = reconcilePrimary(selected, 'primaryClipId' in patch ? patch.primaryClipId : doc.primaryClipId);
  return { doc: { ...doc, ...patch, clips: pruned, selectedClipIds: selected, primaryClipId }, changed: true };
}

function interpolateKeyframes(c: TimelineClip, a: number, b: number): TimelineClip['keyframes'] {
  const k = c.keyframes;
  if (!k.enabled) return k;
  const z = (p: number) => k.startZoom + (k.endZoom - k.startZoom) * p;
  const y = (p: number) => k.startPosY + (k.endPosY - k.startPosY) * p;
  return { ...k, startZoom: z(a), endZoom: z(b), startPosY: y(a), endPosY: y(b) };
}

/**
 * Cut a clip at absolute timeline time t (must be strictly inside, frame aligned).
 * Left piece keeps the id; right piece gets `rightId`. Keyframed motion is re-based so playback
 * across the cut is visually continuous.
 */
export function cutClip(c: TimelineClip, t: number, rightId: string, rightLinkId?: string): [TimelineClip, TimelineClip] {
  const off = quantize(t - c.startTime);
  const a = off / c.duration;
  const left = clampClipExtras({
    ...c,
    duration: off,
    fadeOut: 0,
    transitionOut: undefined,
    keyframes: interpolateKeyframes(c, 0, a),
  });
  const right = clampClipExtras({
    ...c,
    id: rightId,
    startTime: c.startTime + off,
    duration: quantize(c.duration - off),
    sourceIn: c.sourceIn + off,
    fadeIn: 0,
    transitionIn: undefined,
    linkId: rightLinkId,
    originClipId: originOf(c),
    keyframes: interpolateKeyframes(c, a, 1),
  });
  return [left, right];
}

const strictlyInside = (c: TimelineClip, t: number) => t > c.startTime + EPS && t < clipEnd(c) - EPS;

/** Cut a set of clips at t; right halves of the same link group share a new link group. */
function cutMany(clips: TimelineClip[], targetIds: Set<string>, t: number, gen: IdGen): TimelineClip[] {
  const groupCount = new Map<string, number>();
  for (const c of clips) if (targetIds.has(c.id) && c.linkId) groupCount.set(c.linkId, (groupCount.get(c.linkId) ?? 0) + 1);
  const newGroups = new Map<string, string>();
  const out: TimelineClip[] = [];
  for (const c of clips) {
    if (!targetIds.has(c.id)) {
      out.push(c);
      continue;
    }
    let rightLink: string | undefined;
    if (c.linkId && (groupCount.get(c.linkId) ?? 0) >= 2) {
      if (!newGroups.has(c.linkId)) newGroups.set(c.linkId, gen.next('link'));
      rightLink = newGroups.get(c.linkId);
    }
    out.push(...cutClip(c, t, gen.next('seg'), rightLink));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Split (Razor / Blade)
// ---------------------------------------------------------------------------------------------

export interface SplitOptions {
  /** Explicit targets (blade click, or the current selection). Empty/undefined = all clips under t. */
  clipIds?: string[];
  linked: boolean;
}

/**
 * Razor at time t. If any of `clipIds` lie under t only those are cut; otherwise every clip on an
 * unlocked track under t is cut (Resolve behaviour with no selection). With linked selection,
 * link partners under t are cut too and the right halves stay linked to each other.
 */
export function splitAt(doc: EditorDocument, time: number, opts: SplitOptions): OpResult {
  const t = quantize(time);
  const eligible = (c: TimelineClip) => !isTrackLocked(doc, c.trackId) && strictlyInside(c, t);
  const explicit = (opts.clipIds ?? []).filter((id) => {
    const c = doc.clips.find((x) => x.id === id);
    return c && eligible(c);
  });
  let targets = new Set(explicit.length ? explicit : doc.clips.filter(eligible).map((c) => c.id));
  if (opts.linked) targets = new Set([...expandLinked(doc, targets)].filter((id) => eligible(doc.clips.find((c) => c.id === id)!)));
  if (targets.size === 0) return unchanged(doc, 'No clip under the playhead to split');

  const gen = idGen(doc);
  const clips = cutMany(doc.clips, targets, t, gen);
  return commit(doc, clips, { seq: gen.seq });
}

// ---------------------------------------------------------------------------------------------
// Delete (lift / ripple)
// ---------------------------------------------------------------------------------------------

function mergeIntervals(iv: [number, number][]): [number, number][] {
  const sorted = [...iv].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const cur of sorted) {
    const last = out[out.length - 1];
    if (last && cur[0] <= last[1] + EPS) last[1] = Math.max(last[1], cur[1]);
    else out.push([...cur] as [number, number]);
  }
  return out;
}

export interface DeleteOptions {
  ripple: boolean;
  linked: boolean;
}

/**
 * Delete clips. Lift leaves gaps. Ripple closes the removed time on every track that lost
 * material (with linked selection that is both picture and sound, so sync is preserved).
 * Tracks that lost nothing are not moved, matching Resolve. Locked tracks are never touched.
 */
export function deleteClips(doc: EditorDocument, ids: string[], opts: DeleteOptions): OpResult {
  const base = opts.linked ? expandLinked(doc, ids) : new Set(ids);
  const remove = new Set([...base].filter((id) => {
    const c = doc.clips.find((x) => x.id === id);
    return c && !isTrackLocked(doc, c.trackId);
  }));
  if (remove.size === 0) return unchanged(doc, ids.length ? 'Selected clips are on locked tracks' : 'Nothing selected to delete');

  const removed = doc.clips.filter((c) => remove.has(c.id));
  let remaining = doc.clips.filter((c) => !remove.has(c.id));

  if (opts.ripple) {
    const byTrack = new Map<TrackId, [number, number][]>();
    for (const c of removed) byTrack.set(c.trackId, [...(byTrack.get(c.trackId) ?? []), [c.startTime, clipEnd(c)]]);
    const merged = new Map([...byTrack].map(([k, v]) => [k, mergeIntervals(v)]));
    remaining = remaining.map((c) => {
      const iv = merged.get(c.trackId);
      if (!iv) return c;
      const shift = iv.filter(([, e]) => e <= c.startTime + EPS).reduce((s, [a, e]) => s + (e - a), 0);
      return shift > 0 ? { ...c, startTime: quantize(c.startTime - shift) } : c;
    });
  }
  return commit(doc, remaining, { selectedClipIds: [] });
}

// ---------------------------------------------------------------------------------------------
// Overwrite carving (used by move commit and overwrite edits)
// ---------------------------------------------------------------------------------------------

/** A linked clip that an overwrite cut into two remnants (left keeps the id and the link). */
interface CarveSplit {
  linkId: string;
  rightId: string;
  /** Timeline time where the right remnant starts (end of the overwritten range). */
  end: number;
}

/**
 * Overwrite [start, end) on `trackId`: remove that range from every clip on the track except
 * `keep`, then repair link groups (see `relinkCarvedGroups`).
 *
 * Remnants of a linked clip:
 * - left-only (tail overwritten) / right-only (head overwritten): the remnant keeps its link; its
 *   partners keep their full length (they now extend under the new material, like an L/J-cut);
 * - two-sided (middle overwritten): both remnants stay linked, each to its own partners.
 */
export function carveRange(
  clips: TimelineClip[],
  trackId: TrackId,
  start: number,
  end: number,
  gen: IdGen,
  keep: Set<string> = new Set(),
  isLocked: (c: TimelineClip) => boolean = () => false
): TimelineClip[] {
  const splits: CarveSplit[] = [];
  const carved = carveTrack(clips, trackId, start, end, gen, keep, splits);
  return relinkCarvedGroups(carved, splits, gen, (c) => isLocked(c) || keep.has(c.id));
}

function carveTrack(
  clips: TimelineClip[],
  trackId: TrackId,
  start: number,
  end: number,
  gen: IdGen,
  keep: Set<string>,
  splits: CarveSplit[]
): TimelineClip[] {
  const out: TimelineClip[] = [];
  for (const c of clips) {
    if (c.trackId !== trackId || keep.has(c.id) || clipEnd(c) <= start + EPS || c.startTime >= end - EPS) {
      out.push(c);
      continue;
    }
    const coversHead = c.startTime >= start - EPS;
    const coversTail = clipEnd(c) <= end + EPS;
    if (coversHead && coversTail) continue; // fully overwritten
    if (!coversHead && !coversTail) {
      const [left, rest] = cutClip(c, start, gen.next('seg'));
      const [, right] = cutClip(rest, end, gen.next('seg'));
      out.push(left, { ...right, linkId: undefined });
      if (c.linkId) splits.push({ linkId: c.linkId, rightId: right.id, end: right.startTime });
      continue;
    }
    if (!coversHead) {
      out.push(clampClipExtras({ ...c, duration: quantize(start - c.startTime), fadeOut: 0 }));
    } else {
      const off = quantize(end - c.startTime);
      out.push(clampClipExtras({ ...c, startTime: c.startTime + off, sourceIn: c.sourceIn + off, duration: quantize(c.duration - off), fadeIn: 0, transitionIn: undefined }));
    }
  }
  return out;
}

/**
 * After a two-sided carve, a link group would otherwise end up with the left remnant still linked
 * to partners that run on under (and past) the overwrite, and an unlinked right remnant whose
 * picture/sound now has no partner. For every such group:
 * - the right remnants form a new link group;
 * - each partner that was not carved itself is cut at the right remnant's start: the part before
 *   stays with the left remnant (extending under the new material, like an L-cut), the part
 *   after joins the right remnant's group. Partners entirely after that point move groups whole;
 * - if a partner straddling that point cannot be cut (locked track, or itself being moved), the
 *   link cannot be kept truthfully, so the whole group is unlinked.
 * The audio/picture itself never changes: partner cuts are seamless (same source, contiguous).
 */
function relinkCarvedGroups(clips: TimelineClip[], splits: CarveSplit[], gen: IdGen, cannotCut: (c: TimelineClip) => boolean): TimelineClip[] {
  let out = clips;
  const groups = new Map<string, CarveSplit[]>();
  for (const sp of splits) groups.set(sp.linkId, [...(groups.get(sp.linkId) ?? []), sp]);
  for (const [linkId, group] of groups) {
    const rightIds = new Set(group.map((g) => g.rightId));
    const at = quantize(Math.max(...group.map((g) => g.end)));
    const partners = out.filter((c) => c.linkId === linkId && clipEnd(c) > at + EPS);
    if (partners.some((p) => strictlyInside(p, at) && cannotCut(p))) {
      out = out.map((c) => (c.linkId === linkId ? { ...c, linkId: undefined } : c));
      continue;
    }
    const rightLink = gen.next('link');
    const next: TimelineClip[] = [];
    for (const c of out) {
      if (rightIds.has(c.id)) next.push({ ...c, linkId: rightLink });
      else if (c.linkId !== linkId || clipEnd(c) <= at + EPS) next.push(c);
      else if (strictlyInside(c, at)) next.push(...cutClip(c, at, gen.next('seg'), rightLink));
      else next.push({ ...c, linkId: rightLink });
    }
    out = next;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Move
// ---------------------------------------------------------------------------------------------

export interface MoveOptions {
  linked: boolean;
  /** Resolve the move as an overwrite edit (true on commit; false while dragging). */
  overwrite: boolean;
}

/** The clips that move with `ids` (link partners when linked), excluding locked tracks. */
export function moveSet(doc: EditorDocument, ids: string[], linked: boolean): Set<string> {
  const base = linked ? expandLinked(doc, ids) : new Set(ids);
  return new Set([...base].filter((id) => {
    const c = doc.clips.find((x) => x.id === id);
    return c && !isTrackLocked(doc, c.trackId);
  }));
}

/** Move clips by `delta` seconds (frame quantized, clamped at 0). Linked partners move in sync. */
export function moveClips(doc: EditorDocument, ids: string[], delta: number, opts: MoveOptions): OpResult {
  const set = moveSet(doc, ids, opts.linked);
  if (set.size === 0) return unchanged(doc, 'Clip is on a locked track');
  const moving = doc.clips.filter((c) => set.has(c.id));
  const minStart = Math.min(...moving.map((c) => c.startTime));
  const d = quantize(Math.max(delta, -minStart));
  if (Math.abs(d) < EPS && !opts.overwrite) return unchanged(doc);

  const moves = Math.abs(d) > EPS;
  let clips = doc.clips.map((c) => (moves && set.has(c.id) ? { ...c, startTime: quantize(c.startTime + d) } : c));
  const gen = idGen(doc);
  if (opts.overwrite) {
    const locked = (c: TimelineClip) => isTrackLocked(doc, c.trackId);
    for (const m of clips.filter((c) => set.has(c.id))) clips = carveRange(clips, m.trackId, m.startTime, clipEnd(m), gen, set, locked);
  }
  if (!moves && clips.length === doc.clips.length && clips.every((c, i) => c === doc.clips[i])) return unchanged(doc);
  return commit(doc, clips, { seq: gen.seq });
}

/** Commit an in-progress drag: resolve overlaps created by the moved clips as overwrites. */
export function resolveOverwrites(doc: EditorDocument, movedIds: Set<string>): OpResult {
  return moveClips(doc, [...movedIds], 0, { linked: false, overwrite: true });
}

// ---------------------------------------------------------------------------------------------
// Trim
// ---------------------------------------------------------------------------------------------

export type TrimEdge = 'left' | 'right';

export interface TrimOptions {
  linked: boolean;
  /** Ripple (Trim Edit Mode): the clip's other edge stays put and downstream clips follow. */
  ripple: boolean;
}

/**
 * Move one edge of a clip toward `edgeTime`. The delta is limited so that:
 * - the clip keeps at least one frame,
 * - the source range stays within the media (0 … maxDuration) — titles are unbounded,
 * - in non-ripple mode the clip cannot run into its neighbour or before 0,
 * - every linked partner sharing that edge gets exactly the same delta (sync is preserved).
 * In ripple mode a left-edge trim keeps the clip's timeline start and shifts downstream clips.
 */
export function trimEdge(doc: EditorDocument, clipId: string, edge: TrimEdge, edgeTime: number, opts: TrimOptions): OpResult {
  const clip = doc.clips.find((c) => c.id === clipId);
  if (!clip) return unchanged(doc);
  if (isTrackLocked(doc, clip.trackId)) return unchanged(doc, 'Track is locked');

  const edgeOf = (c: TimelineClip) => (edge === 'left' ? c.startTime : clipEnd(c));
  const members = (opts.linked ? linkGroup(doc, clipId) : [clip]).filter(
    (m) => !isTrackLocked(doc, m.trackId) && Math.abs(edgeOf(m) - edgeOf(clip)) < EPS
  );
  const memberIds = new Set(members.map((m) => m.id));

  let lo = -Infinity;
  let hi = Infinity;
  for (const m of members) {
    const lane = clipsOnTrack(doc, m.trackId).filter((c) => !memberIds.has(c.id));
    if (edge === 'right') {
      lo = Math.max(lo, -(m.duration - FRAME));
      hi = Math.min(hi, tailHandle(m));
      if (!opts.ripple) {
        const next = lane.find((c) => c.startTime >= clipEnd(m) - EPS);
        if (next) hi = Math.min(hi, next.startTime - clipEnd(m));
      }
    } else {
      hi = Math.min(hi, m.duration - FRAME);
      lo = Math.max(lo, isSourceBounded(m) ? -m.sourceIn : -Infinity);
      if (!opts.ripple) {
        lo = Math.max(lo, -m.startTime);
        const prev = [...lane].reverse().find((c) => clipEnd(c) <= m.startTime + EPS);
        if (prev) lo = Math.max(lo, clipEnd(prev) - m.startTime);
      }
    }
  }
  const desired = quantize(edgeTime) - edgeOf(clip);
  const d = quantize(Math.min(hi, Math.max(lo, desired)));
  if (lo > hi + EPS || Math.abs(d) < EPS) return unchanged(doc, Math.abs(desired) > EPS ? 'Trim limited by media or neighbouring clips' : undefined);

  // Downstream ripple shift per track = change of the trimmed clip's end.
  const shiftByTrack = new Map<TrackId, { from: number; by: number }>();
  let clips = doc.clips.map((c) => {
    if (!memberIds.has(c.id)) return c;
    let next: TimelineClip;
    if (edge === 'right') next = { ...c, duration: quantize(c.duration + d) };
    else {
      // Generators (titles) have no real source offset: keep it at >= 0 while extending the head.
      const sourceIn = isSourceBounded(c) ? c.sourceIn + d : Math.max(0, c.sourceIn + d);
      next = opts.ripple
        ? { ...c, sourceIn, duration: quantize(c.duration - d) }
        : { ...c, startTime: quantize(c.startTime + d), sourceIn, duration: quantize(c.duration - d) };
    }
    if (opts.ripple) shiftByTrack.set(c.trackId, { from: clipEnd(c), by: clipEnd(next) - clipEnd(c) });
    return clampClipExtras(next);
  });
  if (opts.ripple) {
    clips = clips.map((c) => {
      const s = shiftByTrack.get(c.trackId);
      if (!s || memberIds.has(c.id) || c.startTime < s.from - EPS) return c;
      return { ...c, startTime: quantize(c.startTime + s.by) };
    });
  }
  const res = commit(doc, clips);
  return Math.abs(d - desired) > EPS ? { ...res, message: 'Trim limited by media or neighbouring clips' } : res;
}

/**
 * Trim the start ('left') or end ('right') of the clips under `time` to `time`
 * (Resolve Shift+[ / Shift+], CapCut Q / W, After Effects Alt+[ / Alt+]).
 */
export function trimToTime(
  doc: EditorDocument,
  edge: TrimEdge,
  time: number,
  opts: TrimOptions & { clipIds?: string[] }
): OpResult {
  const t = quantize(time);
  const under = doc.clips.filter((c) => !isTrackLocked(doc, c.trackId) && strictlyInside(c, t));
  const selectedUnder = under.filter((c) => opts.clipIds?.includes(c.id));
  const targets = selectedUnder.length ? selectedUnder : under;
  if (targets.length === 0) return unchanged(doc, 'No clip under the playhead to trim');

  let cur = doc;
  const done = new Set<string>();
  let changed = false;
  for (const target of targets) {
    if (done.has(target.id)) continue;
    const live = cur.clips.find((c) => c.id === target.id);
    if (!live) continue;
    const group = opts.linked ? linkGroup(cur, live.id) : [live];
    group.forEach((g) => done.add(g.id));
    // In ripple mode the left trim keeps the clip start, so the content at t moves to the clip start.
    const res = trimEdge(cur, live.id, edge, t, opts);
    if (res.changed) {
      cur = res.doc;
      changed = true;
    }
  }
  return changed ? { doc: cur, changed } : unchanged(doc, 'Nothing to trim at the playhead');
}

// ---------------------------------------------------------------------------------------------
// Source edits: insert / overwrite / place on top / append
// ---------------------------------------------------------------------------------------------

export type SourceEditMode = 'insert' | 'overwrite' | 'placeOnTop' | 'append';

export interface SourceEdit {
  asset: MediaAsset;
  /** Sync-sound asset placed linked under the picture (optional). */
  syncAsset?: MediaAsset;
  sourceIn: number;
  sourceOut: number;
}

export function defaultTrackFor(asset: MediaAsset, mode: SourceEditMode): TrackId {
  if (asset.kind === 'title') return 'V2';
  if (asset.kind === 'audio') return asset.id === 'asset-dialogue-a1' ? 'A1' : 'A2';
  return mode === 'placeOnTop' ? 'V2' : 'V1';
}

function sourcePlacements(edit: SourceEdit, mode: SourceEditMode): { asset: MediaAsset; track: TrackId }[] {
  const placements = [{ asset: edit.asset, track: defaultTrackFor(edit.asset, mode) }];
  if (edit.syncAsset && mode !== 'placeOnTop') placements.push({ asset: edit.syncAsset, track: 'A1' });
  return placements;
}

/** Timeline time at which a source edit will place the new clip. */
export function sourceEditTime(doc: EditorDocument, edit: SourceEdit, mode: SourceEditMode, time: number): number {
  if (mode !== 'append') return quantize(Math.max(0, time));
  const tracks = new Set(sourcePlacements(edit, mode).map((p) => p.track));
  return quantize(Math.max(0, ...doc.clips.filter((c) => tracks.has(c.trackId)).map(clipEnd)));
}

export interface SourceEditResult extends OpResult {
  /** Timeline time just after the new clip (where the playhead should go). */
  endTime: number;
}

/**
 * Edit the source range onto the timeline.
 * - insert: at `time`; clips under `time` on all unlocked tracks are split and everything after
 *   `time` on those tracks moves right by the clip length, so all tracks stay in sync.
 * - overwrite: replaces whatever is on the target tracks in [time, time+len).
 * - placeOnTop: overwrite onto V2 (picture only).
 * - append: after the last clip of the target tracks.
 */
export function editFromSource(doc: EditorDocument, edit: SourceEdit, mode: SourceEditMode, time: number): SourceEditResult {
  const { asset } = edit;
  const srcIn = quantize(Math.max(0, edit.sourceIn));
  const srcOut = asset.kind === 'title' ? quantize(edit.sourceOut) : quantize(Math.min(asset.duration, edit.sourceOut));
  const len = quantize(srcOut - srcIn);
  if (len < FRAME - EPS) return { ...unchanged(doc, 'Source In/Out range is empty'), endTime: time };

  const placements = sourcePlacements(edit, mode);

  for (const p of placements) {
    const track = doc.tracks.find((t) => t.id === p.track) as TrackState | undefined;
    if (!track || !trackKindAccepts(track.kind, p.asset.kind)) return { ...unchanged(doc, `Cannot place ${p.asset.kind} on ${p.track}`), endTime: time };
    if (track.locked) return { ...unchanged(doc, `Track ${p.track} is locked`), endTime: time };
    if (p.asset.kind !== 'title' && srcOut > p.asset.duration + EPS) return { ...unchanged(doc, 'Source range exceeds media'), endTime: time };
  }

  const gen = idGen(doc);
  let clips = doc.clips;
  let t = quantize(Math.max(0, time));

  if (mode === 'append') {
    t = sourceEditTime(doc, edit, mode, time);
  } else if (mode === 'insert') {
    const straddling = new Set(clips.filter((c) => !isTrackLocked(doc, c.trackId) && strictlyInside(c, t)).map((c) => c.id));
    clips = cutMany(clips, straddling, t, gen);
    clips = clips.map((c) => (!isTrackLocked(doc, c.trackId) && c.startTime >= t - EPS ? { ...c, startTime: quantize(c.startTime + len) } : c));
  } else {
    for (const p of placements) clips = carveRange(clips, p.track, t, t + len, gen, new Set(), (c) => isTrackLocked(doc, c.trackId));
  }

  const linkId = placements.length > 1 ? gen.next('link') : undefined;
  const created = placements.map((p) => {
    const id = gen.next('clip');
    return createClipFromAsset(p.asset, p.track, t, {
      id,
      originClipId: id,
      duration: len,
      sourceIn: srcIn,
      linkId,
      maxDuration: p.asset.kind === 'title' ? Math.max(p.asset.duration, srcOut) : p.asset.duration,
    });
  });
  const res = commit(doc, [...clips, ...created], { seq: gen.seq, selectedClipIds: created.map((c) => c.id), primaryClipId: created[0].id });
  return { ...res, endTime: t + len };
}

// ---------------------------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------------------------

export const DEFAULT_TRANSITION_SECONDS = 1;

/**
 * Add a cross dissolve at the head of the target clips. Targets are the selected picture clips;
 * with no picture selection, the picture clip whose head is the edit point nearest `time`.
 */
export function addTransition(doc: EditorDocument, time: number, opts: { clipIds?: string[]; duration?: number } = {}): OpResult {
  const visual = (c: TimelineClip) => c.kind !== 'audio' && !isTrackLocked(doc, c.trackId);
  let targets = doc.clips.filter((c) => visual(c) && opts.clipIds?.includes(c.id));
  if (targets.length === 0) {
    const nearest = doc.clips.filter(visual).sort((a, b) => Math.abs(a.startTime - time) - Math.abs(b.startTime - time))[0];
    if (!nearest) return unchanged(doc, 'No video clip to add a transition to');
    targets = [nearest];
  }
  const want = opts.duration ?? DEFAULT_TRANSITION_SECONDS;
  const ids = new Set(targets.map((c) => c.id));
  let changed = false;
  const clips = doc.clips.map((c) => {
    if (!ids.has(c.id)) return c;
    const duration = quantize(Math.min(want, c.duration));
    if (c.transitionIn?.type === 'cross-dissolve' && Math.abs(c.transitionIn.duration - duration) < EPS) return c;
    changed = true;
    return clampClipExtras({ ...c, transitionIn: { type: 'cross-dissolve', duration } });
  });
  return changed ? commit(doc, clips) : unchanged(doc, 'Transition already applied');
}

// ---------------------------------------------------------------------------------------------
// Inspector, markers, marks, tracks, selection
// ---------------------------------------------------------------------------------------------

export function updateClip(doc: EditorDocument, clipId: string, updater: (c: TimelineClip) => TimelineClip): OpResult {
  const prev = doc.clips.find((c) => c.id === clipId);
  if (!prev) return unchanged(doc);
  if (isTrackLocked(doc, prev.trackId)) return unchanged(doc, 'Track is locked');
  const next = sanitizeInspectorEdit(prev, updater(prev));
  if (JSON.stringify(next) === JSON.stringify(prev)) return unchanged(doc);
  return commit(doc, doc.clips.map((c) => (c.id === clipId ? next : c)));
}

export function addMarker(doc: EditorDocument, time: number, marker: Partial<Omit<TimelineMarker, 'id' | 'time'>> = {}): OpResult {
  const t = quantize(Math.max(0, time));
  if (doc.markers.some((m) => Math.abs(m.time - t) < EPS)) return unchanged(doc, 'A marker already exists on this frame');
  const gen = idGen(doc);
  const m: TimelineMarker = { id: gen.next('marker'), time: t, label: marker.label ?? `Beat ${doc.markers.length + 1}`, color: marker.color ?? 'blue' };
  return { doc: { ...doc, seq: gen.seq, markers: [...doc.markers, m].sort((a, b) => a.time - b.time) }, changed: true };
}

export function removeMarker(doc: EditorDocument, id: string): OpResult {
  if (!doc.markers.some((m) => m.id === id)) return unchanged(doc);
  return { doc: { ...doc, markers: doc.markers.filter((m) => m.id !== id) }, changed: true };
}

/** Set In or Out. Setting one past the other clears the other (Resolve behaviour). */
export function setMark(doc: EditorDocument, which: 'in' | 'out', time: number | null): OpResult {
  const t = time === null ? null : quantize(Math.max(0, time));
  let { inPoint, outPoint } = doc;
  if (which === 'in') {
    inPoint = t;
    if (t !== null && outPoint !== null && outPoint < t) outPoint = null;
  } else {
    outPoint = t;
    if (t !== null && inPoint !== null && inPoint > t) inPoint = null;
  }
  if (inPoint === doc.inPoint && outPoint === doc.outPoint) return unchanged(doc);
  return { doc: { ...doc, inPoint, outPoint }, changed: true };
}

export function toggleTrackFlag(doc: EditorDocument, trackId: TrackId, flag: 'muted' | 'solo' | 'locked'): OpResult {
  if (!doc.tracks.some((t) => t.id === trackId)) return unchanged(doc);
  return { doc: { ...doc, tracks: doc.tracks.map((t) => (t.id === trackId ? { ...t, [flag]: !t[flag] } : t)) }, changed: true };
}

/**
 * Click selection. The clicked clip becomes the primary (Inspector) clip; with Linked Selection
 * its link partners are selected too. Shift/Cmd-click toggles the clicked clip's group; when the
 * primary is toggled off, the primary falls back to the first remaining selected clip.
 */
export function selectClip(doc: EditorDocument, clipId: string | null, opts: { additive: boolean; linked: boolean }): OpResult {
  if (clipId === null)
    return doc.selectedClipIds.length || doc.primaryClipId !== null ? { doc: { ...doc, selectedClipIds: [], primaryClipId: null }, changed: true } : unchanged(doc);
  const clip = doc.clips.find((c) => c.id === clipId);
  if (!clip || isTrackLocked(doc, clip.trackId)) return unchanged(doc);
  const group = opts.linked ? linkGroup(doc, clipId).map((c) => c.id) : [clipId];
  let next: string[];
  if (opts.additive) {
    const already = doc.selectedClipIds.includes(clipId);
    next = already ? doc.selectedClipIds.filter((id) => !group.includes(id)) : [...new Set([...doc.selectedClipIds, ...group])];
  } else next = group;
  const primary = reconcilePrimary(next, next.includes(clipId) ? clipId : doc.primaryClipId);
  const same = next.length === doc.selectedClipIds.length && next.every((id, i) => id === doc.selectedClipIds[i]);
  if (same && primary === doc.primaryClipId) return unchanged(doc);
  return { doc: { ...doc, selectedClipIds: next, primaryClipId: primary }, changed: true };
}

export function selectAll(doc: EditorDocument): OpResult {
  const ids = doc.clips.filter((c) => !isTrackLocked(doc, c.trackId)).map((c) => c.id);
  const primary = reconcilePrimary(ids, doc.primaryClipId);
  const same = ids.length === doc.selectedClipIds.length && ids.every((id) => doc.selectedClipIds.includes(id));
  if (same && primary === doc.primaryClipId) return unchanged(doc);
  return { doc: { ...doc, selectedClipIds: ids, primaryClipId: primary }, changed: true };
}
