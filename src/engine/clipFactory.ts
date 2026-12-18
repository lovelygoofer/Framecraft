/** Pure construction and sanitizing of timeline clips. */
import type { ClipColorGrade, ClipKeyframes, ClipTransform, MediaAsset, TimelineClip, TrackId } from '../types/editor';

export const DEFAULT_TRANSFORM: ClipTransform = { zoom: 1, posX: 0, posY: 0, rotation: 0, cropLeft: 0, cropRight: 0 };
export const DEFAULT_KEYFRAMES: ClipKeyframes = { enabled: false, startZoom: 1, endZoom: 1.15, startPosY: 0, endPosY: 0 };
export const DEFAULT_GRADE: ClipColorGrade = { exposure: 0, contrast: 0, saturation: 0, temperature: 0 };

/** Inclusive value ranges for inspector properties. The reducer clamps every inspector edit to these. */
export const PROPERTY_RANGES = {
  volumeDb: [-36, 12],
  transform: { zoom: [0.5, 2.5], posX: [-200, 200], posY: [-200, 200], rotation: [-45, 45], cropLeft: [0, 40], cropRight: [0, 40] },
  keyframes: { startZoom: [0.5, 2.5], endZoom: [0.5, 2.5], startPosY: [-200, 200], endPosY: [-200, 200] },
  grade: { exposure: [-100, 100], contrast: [-50, 50], saturation: [-100, 100], temperature: [-50, 50] },
  title: { fontSize: [8, 96], yOffset: [-200, 200] },
} as const;

export interface ClipOverrides extends Partial<Omit<TimelineClip, 'transform' | 'keyframes' | 'grade'>> {
  transform?: Partial<ClipTransform>;
  keyframes?: Partial<ClipKeyframes>;
  grade?: Partial<ClipColorGrade>;
}

let legacySeq = 100;
/** Id generator for static data files (presets). Engine operations use allocId() instead. */
export function nextClipId(prefix = 'clip'): string {
  legacySeq += 1;
  return `${prefix}-${legacySeq}`;
}

export function createClipFromAsset(
  asset: MediaAsset,
  trackId: TrackId,
  startTime: number,
  overrides: ClipOverrides = {}
): TimelineClip {
  const { transform, keyframes, grade, ...rest } = overrides;
  const id = rest.id ?? nextClipId();
  return {
    assetId: asset.id,
    name: asset.name,
    kind: asset.kind,
    duration: asset.duration,
    sourceIn: 0,
    maxDuration: asset.duration,
    thumbnail: asset.thumbnail,
    waveformSeed: asset.waveformSeed,
    volumeDb: 0,
    fadeIn: 0,
    fadeOut: 0,
    titleData: asset.titlePreset
      ? { headline: asset.titlePreset.headline, subtitle: asset.titlePreset.subtitle, fontSize: 24, yOffset: 0 }
      : undefined,
    ...rest,
    id,
    trackId,
    startTime,
    transform: { ...DEFAULT_TRANSFORM, ...transform },
    keyframes: { ...DEFAULT_KEYFRAMES, ...keyframes },
    grade: { ...DEFAULT_GRADE, ...grade },
  };
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;

function clampObj<T extends object>(obj: T, ranges: Record<string, readonly [number, number]>): T {
  const out = { ...obj } as Record<string, unknown>;
  for (const [k, r] of Object.entries(ranges)) if (typeof out[k] === 'number') out[k] = clamp(out[k] as number, r);
  return out as T;
}

/** Keep fades and transition within the clip's duration. */
export function clampClipExtras(c: TimelineClip): TimelineClip {
  const fadeIn = Math.min(Math.max(0, c.fadeIn), c.duration);
  const fadeOut = Math.min(Math.max(0, c.fadeOut), c.duration - fadeIn);
  const transitionIn =
    c.transitionIn && c.transitionIn.duration > 0
      ? { ...c.transitionIn, duration: Math.min(c.transitionIn.duration, c.duration) }
      : undefined;
  if (fadeIn === c.fadeIn && fadeOut === c.fadeOut && transitionIn?.duration === c.transitionIn?.duration) return c;
  return { ...c, fadeIn, fadeOut, transitionIn };
}

/**
 * Apply an inspector edit. Only "property" fields may change; structural timeline fields
 * (position, duration, source range, identity, links) are always taken from `prev` so an
 * inspector bug can never break timeline invariants.
 */
export function sanitizeInspectorEdit(prev: TimelineClip, next: TimelineClip): TimelineClip {
  const merged: TimelineClip = {
    ...next,
    id: prev.id,
    assetId: prev.assetId,
    name: prev.name,
    trackId: prev.trackId,
    kind: prev.kind,
    startTime: prev.startTime,
    duration: prev.duration,
    sourceIn: prev.sourceIn,
    maxDuration: prev.maxDuration,
    linkId: prev.linkId,
    originClipId: prev.originClipId,
    volumeDb: clamp(next.volumeDb, PROPERTY_RANGES.volumeDb),
    transform: clampObj(next.transform, PROPERTY_RANGES.transform),
    keyframes: clampObj(next.keyframes, PROPERTY_RANGES.keyframes),
    grade: clampObj(next.grade, PROPERTY_RANGES.grade),
    titleData: next.titleData ? clampObj(next.titleData, PROPERTY_RANGES.title) : prev.titleData,
  };
  return clampClipExtras(merged);
}
