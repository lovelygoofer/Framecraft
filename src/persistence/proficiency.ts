/**
 * Proficiency is separate from completion: a challenge can be completed once with a low score
 * after many attempts (completed, not proficient), and a shortcut can be practised often yet
 * still be unreliable.
 */
import type { ChallengeAttemptRecord, ShortcutStats } from '../types/editor';

export type ProficiencyLevel = 'new' | 'learning' | 'practicing' | 'proficient';

export const PROFICIENT_ACCURACY = 0.9;
export const PROFICIENT_MIN_ATTEMPTS = 5;
export const PROFICIENT_MAX_AVG_MS = 2500;

export function shortcutProficiency(s: ShortcutStats | undefined): ProficiencyLevel {
  if (!s || s.attempts === 0) return 'new';
  const acc = s.correct / s.attempts;
  const avg = s.totalResponseMs / s.attempts;
  if (s.attempts >= PROFICIENT_MIN_ATTEMPTS && acc >= PROFICIENT_ACCURACY && avg <= PROFICIENT_MAX_AVG_MS) return 'proficient';
  if (s.attempts >= 3 && acc >= 0.7) return 'practicing';
  return 'learning';
}

export function challengeProficiency(rec: ChallengeAttemptRecord | undefined, completed: boolean): ProficiencyLevel {
  if (!rec) return completed ? 'practicing' : 'new';
  if (completed && rec.bestScore >= 90 && rec.lastScore >= 90) return 'proficient';
  if (completed) return 'practicing';
  return 'learning';
}

export const PROFICIENCY_LABEL: Record<ProficiencyLevel, string> = {
  new: 'Not started',
  learning: 'Learning',
  practicing: 'Practising',
  proficient: 'Proficient',
};
