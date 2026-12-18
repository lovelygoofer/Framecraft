/**
 * Shortcut practice: question selection and session state, as pure functions.
 *
 * Fixes over the original trainer:
 * - `sort(() => Math.random() - 0.5)` is a biased shuffle; we use weighted sampling without
 *   replacement (Efraimidis–Spirakis) with an injectable RNG, so tests are deterministic.
 * - Answers are only accepted while a prompt is open (no double scoring during feedback).
 * - Wrong answers in Drill re-queue the prompt a few questions later (once per session).
 * - Timing and advancing are driven by explicit actions; the component owns (and cleans up)
 *   the only timer.
 */
import type { ShortcutStats } from '../types/editor';

export type RNG = () => number;

/** Small seedable PRNG (mulberry32). */
export function mulberry32(seed: number): RNG {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Higher weight = asked sooner/more often. Unseen and frequently missed shortcuts dominate. */
export function practiceWeight(stats: ShortcutStats | undefined, focusMissed: boolean): number {
  if (!stats || stats.attempts === 0) return focusMissed ? 2 : 3;
  const missRate = (stats.attempts - stats.correct + 1) / (stats.attempts + 2); // Laplace-smoothed
  const avgMs = stats.totalResponseMs / stats.attempts;
  const slow = Math.min(1, Math.max(0, (avgMs - 1500) / 3000));
  const w = 1 + 6 * missRate + slow;
  return focusMissed ? w * w : w;
}

export function buildPracticeQueue<T extends { id: string }>(
  items: T[],
  stats: Record<string, ShortcutStats>,
  opts: { size?: number; focusMissed?: boolean; rng?: RNG } = {}
): T[] {
  const rng = opts.rng ?? Math.random;
  const keyed = items.map((item) => {
    const w = practiceWeight(stats[item.id], Boolean(opts.focusMissed));
    // Guard against rng() === 0, which would give every item the key 0.
    return { item, key: Math.pow(Math.max(rng(), Number.EPSILON), 1 / w) };
  });
  keyed.sort((a, b) => b.key - a.key);
  const out = keyed.map((k) => k.item);
  return opts.size ? out.slice(0, opts.size) : out;
}

// ---------------------------------------------------------------------------------------------
// Session reducer
// ---------------------------------------------------------------------------------------------

export type PracticeMode = 'drill' | 'test';

export interface PracticeResult {
  id: string;
  correct: boolean;
  skipped: boolean;
  ms: number;
}

export interface PracticeSession {
  mode: PracticeMode;
  queue: string[];
  index: number;
  phase: 'prompt' | 'feedback' | 'complete';
  promptStartedAt: number;
  lastAnswer: { correct: boolean; skipped: boolean; ms: number } | null;
  results: PracticeResult[];
  requeued: string[];
}

export type PracticeAction =
  | { type: 'start'; mode: PracticeMode; queue: string[]; now: number }
  | { type: 'answer'; correct: boolean; now: number }
  | { type: 'skip'; now: number }
  | { type: 'next'; now: number };

/** How many prompts later a missed Drill prompt comes back. */
export const REQUEUE_GAP = 3;

export function startSession(mode: PracticeMode, queue: string[], now: number): PracticeSession {
  return { mode, queue, index: 0, phase: queue.length ? 'prompt' : 'complete', promptStartedAt: now, lastAnswer: null, results: [], requeued: [] };
}

export const currentPromptId = (s: PracticeSession): string | undefined => (s.phase === 'complete' ? undefined : s.queue[s.index]);

export function practiceReducer(s: PracticeSession, a: PracticeAction): PracticeSession {
  switch (a.type) {
    case 'start':
      return startSession(a.mode, a.queue, a.now);
    case 'answer':
    case 'skip': {
      if (s.phase !== 'prompt') return s; // ignore input during feedback / after completion
      const id = s.queue[s.index];
      const skipped = a.type === 'skip';
      const correct = a.type === 'answer' && a.correct;
      const ms = Math.max(0, Math.round(a.now - s.promptStartedAt));
      let { queue, requeued } = s;
      if (s.mode === 'drill' && !correct && !requeued.includes(id)) {
        const at = Math.min(queue.length, s.index + 1 + REQUEUE_GAP);
        queue = [...queue.slice(0, at), id, ...queue.slice(at)];
        requeued = [...requeued, id];
      }
      return { ...s, queue, requeued, phase: 'feedback', lastAnswer: { correct, skipped, ms }, results: [...s.results, { id, correct, skipped, ms }] };
    }
    case 'next': {
      if (s.phase !== 'feedback') return s;
      const index = s.index + 1;
      if (index >= s.queue.length) return { ...s, index, phase: 'complete' };
      return { ...s, index, phase: 'prompt', promptStartedAt: a.now, lastAnswer: null };
    }
  }
}

export function summarize(s: PracticeSession): { total: number; correct: number; accuracy: number; avgMs: number } {
  const answered = s.results.filter((r) => !r.skipped);
  const correct = s.results.filter((r) => r.correct).length;
  const total = s.results.length;
  const avgMs = answered.length ? Math.round(answered.reduce((t, r) => t + r.ms, 0) / answered.length) : 0;
  return { total, correct, accuracy: total ? Math.round((correct / total) * 100) : 0, avgMs };
}
