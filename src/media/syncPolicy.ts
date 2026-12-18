/**
 * How to bring one HTMLMediaElement in line with the master clock. Pure, so it is unit tested.
 *
 * - Forward playback at 0 < rate <= 4: let the element play natively at `rate`; only re-seek if
 *   it drifts more than DRIFT_TOLERANCE (constant re-seeking causes stutter).
 * - Paused, scrubbing, reverse (J) or very fast shuttle: browsers cannot play backwards, so the
 *   element is paused and seeked to the exact frame (frame-accurate scrubbing).
 * - Never issue a seek while the element is still completing a previous one.
 */
import { FRAME } from '../engine/model';

export const DRIFT_TOLERANCE = 0.15;
export const MAX_NATIVE_RATE = 4;

export interface MediaElementState {
  currentTime: number;
  paused: boolean;
  playbackRate: number;
  seeking: boolean;
  duration: number; // NaN until metadata is loaded
}

export interface SyncTarget {
  sourceTime: number;
  playing: boolean;
  rate: number;
}

export interface SyncPlan {
  seekTo?: number;
  play?: true;
  pause?: true;
  playbackRate?: number;
}

export function planSync(el: MediaElementState, target: SyncTarget): SyncPlan {
  const plan: SyncPlan = {};
  const maxTime = Number.isFinite(el.duration) ? Math.max(0, el.duration - 1e-3) : Infinity;
  const want = Math.min(Math.max(0, target.sourceTime), maxTime);
  const drift = Math.abs(el.currentTime - want);
  const native = target.playing && target.rate > 0 && target.rate <= MAX_NATIVE_RATE;

  if (native) {
    if (el.playbackRate !== target.rate) plan.playbackRate = target.rate;
    if (drift > DRIFT_TOLERANCE && !el.seeking) plan.seekTo = want;
    if (el.paused) plan.play = true;
  } else {
    if (!el.paused) plan.pause = true;
    if (drift > FRAME / 2 && !el.seeking) plan.seekTo = want;
  }
  return plan;
}
