/**
 * Timeline invariants. Every committed editing operation must leave the document valid.
 * Tests run validateDocument() after each operation (including randomized sequences).
 *
 * Note: during an in-progress drag gesture the reducer may hold a transiently overlapping
 * document; overlaps are resolved (overwrite) when the gesture commits.
 */
import type { EditorDocument } from '../types/editor';
import { clipEnd, EPS, FRAME, isSourceBounded, trackKindAccepts } from './model';

export interface InvariantViolation {
  code:
    | 'duplicate-id'
    | 'unknown-track'
    | 'wrong-track-kind'
    | 'negative-start'
    | 'too-short'
    | 'source-out-of-bounds'
    | 'overlap'
    | 'link-group-size'
    | 'link-group-track'
    | 'transition-too-long'
    | 'fades-too-long'
    | 'dangling-selection'
    | 'marker-invalid'
    | 'marks-invalid';
  message: string;
  clipIds?: string[];
}

export function validateDocument(doc: EditorDocument): InvariantViolation[] {
  const v: InvariantViolation[] = [];
  const ids = new Set<string>();
  const trackIds = new Map(doc.tracks.map((t) => [t.id, t]));

  for (const c of doc.clips) {
    if (ids.has(c.id)) v.push({ code: 'duplicate-id', message: `Duplicate clip id ${c.id}`, clipIds: [c.id] });
    ids.add(c.id);
    const track = trackIds.get(c.trackId);
    if (!track) v.push({ code: 'unknown-track', message: `${c.id} on unknown track ${c.trackId}`, clipIds: [c.id] });
    else if (!trackKindAccepts(track.kind, c.kind))
      v.push({ code: 'wrong-track-kind', message: `${c.kind} clip ${c.id} on ${track.kind} track`, clipIds: [c.id] });
    if (c.startTime < -EPS) v.push({ code: 'negative-start', message: `${c.id} starts before 0`, clipIds: [c.id] });
    if (c.duration < FRAME - EPS) v.push({ code: 'too-short', message: `${c.id} shorter than one frame`, clipIds: [c.id] });
    if (c.sourceIn < -EPS || (isSourceBounded(c) && c.sourceIn + c.duration > c.maxDuration + EPS))
      v.push({
        code: 'source-out-of-bounds',
        message: `${c.id} source range ${c.sourceIn.toFixed(3)}–${(c.sourceIn + c.duration).toFixed(3)} exceeds media 0–${c.maxDuration}`,
        clipIds: [c.id],
      });
    if (c.transitionIn && (c.transitionIn.duration <= 0 || c.transitionIn.duration > c.duration + EPS))
      v.push({ code: 'transition-too-long', message: `${c.id} transition longer than clip`, clipIds: [c.id] });
    if (c.fadeIn < 0 || c.fadeOut < 0 || c.fadeIn + c.fadeOut > c.duration + EPS)
      v.push({ code: 'fades-too-long', message: `${c.id} fades exceed duration`, clipIds: [c.id] });
  }

  // No overlaps within a track.
  for (const t of doc.tracks) {
    const lane = doc.clips.filter((c) => c.trackId === t.id).sort((a, b) => a.startTime - b.startTime);
    for (let i = 1; i < lane.length; i++) {
      if (lane[i].startTime < clipEnd(lane[i - 1]) - EPS)
        v.push({ code: 'overlap', message: `${lane[i - 1].id} overlaps ${lane[i].id} on ${t.id}`, clipIds: [lane[i - 1].id, lane[i].id] });
    }
  }

  // Link groups: >= 2 members, one per track.
  const groups = new Map<string, typeof doc.clips>();
  for (const c of doc.clips) if (c.linkId) groups.set(c.linkId, [...(groups.get(c.linkId) ?? []), c]);
  for (const [gid, members] of groups) {
    if (members.length < 2)
      v.push({ code: 'link-group-size', message: `Link group ${gid} has a single member`, clipIds: members.map((m) => m.id) });
    const tracks = new Set(members.map((m) => m.trackId));
    if (tracks.size !== members.length)
      v.push({ code: 'link-group-track', message: `Link group ${gid} has two clips on one track`, clipIds: members.map((m) => m.id) });
  }

  for (const id of doc.selectedClipIds)
    if (!ids.has(id)) v.push({ code: 'dangling-selection', message: `Selected clip ${id} does not exist`, clipIds: [id] });

  const markerIds = new Set<string>();
  for (const m of doc.markers) {
    if (m.time < -EPS || markerIds.has(m.id)) v.push({ code: 'marker-invalid', message: `Marker ${m.id} invalid` });
    markerIds.add(m.id);
  }
  if (doc.inPoint !== null && doc.outPoint !== null && doc.outPoint < doc.inPoint - EPS)
    v.push({ code: 'marks-invalid', message: 'Out point before In point' });

  return v;
}

export function assertValid(doc: EditorDocument): void {
  const v = validateDocument(doc);
  if (v.length) throw new Error(`Timeline invariant violated:\n${v.map((x) => ` - ${x.message}`).join('\n')}`);
}
