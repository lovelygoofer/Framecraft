/**
 * Core timeline model helpers shared by every engine module.
 *
 * Time is stored in seconds (number) but every editing operation quantizes to whole frames at
 * TIMELINE_FPS. Comparisons use EPS so that float noise (1/24 is not representable) never
 * creates phantom gaps or overlaps.
 */
import type { EditorDocument, TimelineClip, TimelineMarker, TimelinePreset, TrackId, TrackState } from '../types/editor';

export const TIMELINE_FPS = 24;
export const FRAME = 1 / TIMELINE_FPS;
/** Tolerance for time equality (well below half a frame). */
export const EPS = 1e-4;

export const toFrames = (t: number) => Math.round(t * TIMELINE_FPS);
export const fromFrames = (f: number) => f / TIMELINE_FPS;
/** Round a time to the nearest frame boundary. */
export const quantize = (t: number) => fromFrames(toFrames(t));

export const clipEnd = (c: TimelineClip) => c.startTime + c.duration;
export const originOf = (c: TimelineClip) => c.originClipId ?? c.id;
/** Titles are generators: they can be extended indefinitely. */
export const isSourceBounded = (c: TimelineClip) => c.kind !== 'title';
/** Seconds of source media available after the clip's current out point. */
export const tailHandle = (c: TimelineClip) =>
  isSourceBounded(c) ? Math.max(0, c.maxDuration - (c.sourceIn + c.duration)) : Infinity;

export const DEFAULT_TRACKS: TrackState[] = [
  { id: 'V2', label: 'Overlay / Title', kind: 'video', muted: false, solo: false, locked: false },
  { id: 'V1', label: 'Primary Video', kind: 'video', muted: false, solo: false, locked: false },
  { id: 'A1', label: 'Dialogue', kind: 'audio', muted: false, solo: false, locked: false },
  { id: 'A2', label: 'Music & SFX', kind: 'audio', muted: false, solo: false, locked: false },
];

export function trackKindAccepts(trackKind: TrackState['kind'], clipKind: TimelineClip['kind']): boolean {
  return trackKind === 'audio' ? clipKind === 'audio' : clipKind === 'video' || clipKind === 'title';
}

export function getTrack(doc: EditorDocument, id: TrackId): TrackState | undefined {
  return doc.tracks.find((t) => t.id === id);
}

export function isTrackLocked(doc: EditorDocument, id: TrackId): boolean {
  return Boolean(getTrack(doc, id)?.locked);
}

export function clipsOnTrack(doc: EditorDocument, trackId: TrackId): TimelineClip[] {
  return doc.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.startTime - b.startTime);
}

/** All members of the clip's link group, including itself. */
export function linkGroup(doc: EditorDocument, clipId: string): TimelineClip[] {
  const clip = doc.clips.find((c) => c.id === clipId);
  if (!clip) return [];
  if (!clip.linkId) return [clip];
  return doc.clips.filter((c) => c.linkId === clip.linkId);
}

/** Expand a set of clip ids with their link partners. */
export function expandLinked(doc: EditorDocument, ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const id of ids) for (const c of linkGroup(doc, id)) out.add(c.id);
  return out;
}

/** Clip whose [start, end) covers t on the given track. */
export function clipAt(doc: EditorDocument, trackId: TrackId, t: number): TimelineClip | undefined {
  return doc.clips.find((c) => c.trackId === trackId && t >= c.startTime - EPS && t < clipEnd(c) - EPS);
}

/**
 * The Inspector target: the primary clip when it is selected, else the first selected clip
 * (documents created before `primaryClipId` existed), else null.
 */
export function primaryClip(doc: EditorDocument): TimelineClip | null {
  const id = doc.primaryClipId && doc.selectedClipIds.includes(doc.primaryClipId) ? doc.primaryClipId : doc.selectedClipIds[0];
  return (id && doc.clips.find((c) => c.id === id)) || null;
}

/** Keep `primaryClipId` consistent with a new selection: prefer `preferred`, then the old primary. */
export function reconcilePrimary(selected: string[], preferred: string | null | undefined): string | null {
  if (preferred && selected.includes(preferred)) return preferred;
  return selected[0] ?? null;
}

export function sequenceEnd(doc: EditorDocument): number {
  return doc.clips.reduce((max, c) => Math.max(max, clipEnd(c)), 0);
}

/** Deterministic id generator: returns [id, nextDoc.seq]. */
export function allocId(doc: EditorDocument, prefix: string): [string, number] {
  let seq = doc.seq;
  const taken = new Set(doc.clips.map((c) => c.id).concat(doc.markers.map((m) => m.id)));
  let id: string;
  do {
    seq += 1;
    id = `${prefix}-${seq}`;
  } while (taken.has(id));
  return [id, seq];
}

/**
 * Convert legacy pairwise `linkedClipId` references into link groups and fill `originClipId`.
 * Safe to run on already-normalized clips.
 */
export function normalizeClips(clips: TimelineClip[]): TimelineClip[] {
  const out = clips.map((c) => ({ ...c }));
  const byId = new Map(out.map((c) => [c.id, c]));
  for (const c of out) {
    if (c.linkedClipId && !c.linkId) {
      const partner = byId.get(c.linkedClipId);
      if (partner) {
        const group = partner.linkId ?? `link-${[c.id, partner.id].sort().join('+')}`;
        c.linkId = group;
        partner.linkId = group;
      }
    }
    delete c.linkedClipId;
    if (!c.originClipId) c.originClipId = c.id;
  }
  return pruneLinkGroups(out);
}

/** Remove linkIds from groups that no longer have at least two members. */
export function pruneLinkGroups(clips: TimelineClip[]): TimelineClip[] {
  const counts = new Map<string, number>();
  for (const c of clips) if (c.linkId) counts.set(c.linkId, (counts.get(c.linkId) ?? 0) + 1);
  return clips.map((c) => (c.linkId && (counts.get(c.linkId) ?? 0) < 2 ? { ...c, linkId: undefined } : c));
}

export function createDocument(preset: TimelinePreset, tracks: TrackState[] = DEFAULT_TRACKS): EditorDocument {
  const clips = normalizeClips(preset.clips);
  return {
    clips,
    tracks: tracks.map((t) => ({ ...t })),
    markers: (preset.markers ?? []).map((m: TimelineMarker) => ({ ...m })),
    inPoint: null,
    outPoint: null,
    selectedClipIds: [],
    primaryClipId: null,
    seq: 1000,
  };
}
