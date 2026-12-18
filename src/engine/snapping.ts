/**
 * Snapping. Always picks the NEAREST target within the threshold (the original implementation
 * returned the first target found, which could snap to a farther edge).
 */
import type { EditorDocument, TimelineClip } from '../types/editor';
import { clipEnd } from './model';

export const SNAP_THRESHOLD_PX = 10;

export function collectSnapTargets(doc: EditorDocument, opts: { playhead: number; excludeIds?: Set<string> }): number[] {
  const targets = [0, opts.playhead, ...doc.markers.map((m) => m.time)];
  if (doc.inPoint !== null) targets.push(doc.inPoint);
  if (doc.outPoint !== null) targets.push(doc.outPoint);
  for (const c of doc.clips) {
    if (opts.excludeIds?.has(c.id)) continue;
    targets.push(c.startTime, clipEnd(c));
  }
  return [...new Set(targets)];
}

/** Snap a single time value to the nearest target within `threshold` seconds. */
export function snapValue(raw: number, targets: number[], threshold: number): { value: number; target: number | null } {
  let best: number | null = null;
  let bestDist = Infinity;
  for (const t of targets) {
    const d = Math.abs(raw - t);
    if (d <= threshold && d < bestDist) {
      best = t;
      bestDist = d;
    }
  }
  return best === null ? { value: raw, target: null } : { value: best, target: best };
}

/**
 * Snap a move: considers the start AND end edge of every moving clip and applies the smallest
 * correction that lands any edge on a target.
 */
export function snapMoveDelta(moving: TimelineClip[], rawDelta: number, targets: number[], threshold: number): number {
  let bestAdj = 0;
  let bestDist = Infinity;
  for (const c of moving) {
    for (const edge of [c.startTime + rawDelta, clipEnd(c) + rawDelta]) {
      const { target } = snapValue(edge, targets, threshold);
      if (target === null) continue;
      const dist = Math.abs(target - edge);
      if (dist < bestDist) {
        bestDist = dist;
        bestAdj = target - edge;
      }
    }
  }
  return rawDelta + bestAdj;
}
