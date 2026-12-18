/**
 * Measures ACTUAL practice time: time counts only while the tab is visible and the learner has
 * interacted within IDLE_CUTOFF_MS. Leaving a tab open overnight adds nothing.
 *
 * The accumulator is framework-free (injectable clock) so it is unit-tested; usePracticeTimer
 * wires it to DOM events and flushes into progress periodically.
 */
import { useEffect, useRef } from 'react';
import type { PracticeArea } from '../types/editor';

export const IDLE_CUTOFF_MS = 60_000;

export class PracticeTimeAccumulator {
  private lastActivity: number | null = null;
  private pendingMs = 0;
  private visible = true;

  constructor(private readonly now: () => number = () => Date.now(), private readonly idleCutoffMs = IDLE_CUTOFF_MS) {}

  /** Credit the time since the last activity (capped at the idle cutoff), then restart the window. */
  activity(): void {
    const t = this.now();
    if (this.lastActivity !== null && this.visible) this.pendingMs += Math.min(t - this.lastActivity, this.idleCutoffMs);
    this.lastActivity = t;
  }

  setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    if (!visible) this.activity(); // credit up to the moment we were hidden
    this.visible = visible;
    this.lastActivity = visible ? this.now() : null;
  }

  /** Returns and clears accumulated seconds (credits the open window without closing it). */
  flush(): number {
    if (this.lastActivity !== null && this.visible) {
      const t = this.now();
      const span = t - this.lastActivity;
      if (span <= this.idleCutoffMs) {
        this.pendingMs += span;
        this.lastActivity = t;
      } else {
        this.pendingMs += this.idleCutoffMs;
        this.lastActivity = null; // idle: next activity starts a new window
      }
    }
    const s = this.pendingMs / 1000;
    this.pendingMs = 0;
    return s;
  }
}

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const;

/** Tracks practice time for `area` while mounted; calls onFlush(area, seconds) every intervalMs and on unmount. */
export function usePracticeTimer(area: PracticeArea, onFlush: (area: PracticeArea, seconds: number) => void, intervalMs = 15_000): void {
  const flushRef = useRef(onFlush);
  flushRef.current = onFlush;

  useEffect(() => {
    const acc = new PracticeTimeAccumulator();
    acc.activity();
    const onActivity = () => acc.activity();
    const onVisibility = () => acc.setVisible(document.visibilityState === 'visible');
    const flush = () => {
      const s = acc.flush();
      if (s > 0) flushRef.current(area, s);
    };
    for (const ev of ACTIVITY_EVENTS) window.addEventListener(ev, onActivity, { passive: true, capture: true });
    document.addEventListener('visibilitychange', onVisibility);
    const id = window.setInterval(flush, intervalMs);
    return () => {
      window.clearInterval(id);
      for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, onActivity, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, [area, intervalMs]);
}
