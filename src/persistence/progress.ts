/**
 * Pure progress transitions. No storage access here: App keeps UserProgress in state and a single
 * effect persists it through the ProgressRepository (see App.tsx). Every function returns the
 * same object when nothing changes so React can skip renders/saves.
 */
import type { CustomMapping, OSProfile, PracticeArea, SoftwareId, UserProgress } from '../types/editor';
import { defaultProgress } from './schema';

export function recordShortcutAttempt(p: UserProgress, bindingId: string, correct: boolean, responseMs: number, now = Date.now()): UserProgress {
  const prev = p.shortcutStats[bindingId] ?? { attempts: 0, correct: 0, totalResponseMs: 0, missedCount: 0 };
  return {
    ...p,
    shortcutStats: {
      ...p.shortcutStats,
      [bindingId]: {
        attempts: prev.attempts + 1,
        correct: prev.correct + (correct ? 1 : 0),
        totalResponseMs: prev.totalResponseMs + Math.max(0, Math.min(responseMs, 60_000)),
        missedCount: prev.missedCount + (correct ? 0 : 1),
        lastPracticedAt: now,
      },
    },
  };
}

/**
 * Every verification counts as an attempt; completion is recorded only when the challenge passes
 * (and keeps the best passing score). Attempts and completion are deliberately separate.
 */
export function recordChallengeAttempt(
  p: UserProgress,
  challengeId: string,
  result: { score: number; passed: boolean; shortcutsUsed: number },
  now = Date.now(),
): UserProgress {
  const score = Math.max(0, Math.min(100, Math.round(result.score)));
  const prev = p.challengeAttempts[challengeId];
  const challengeAttempts = {
    ...p.challengeAttempts,
    [challengeId]: { attempts: (prev?.attempts ?? 0) + 1, bestScore: Math.max(prev?.bestScore ?? 0, score), lastScore: score, lastAttemptAt: now },
  };
  let completedChallenges = p.completedChallenges;
  const done = p.completedChallenges[challengeId];
  if (result.passed && (!done || score >= done.score)) {
    completedChallenges = { ...p.completedChallenges, [challengeId]: { score, completedAt: now, shortcutsUsed: result.shortcutsUsed } };
  }
  return { ...p, challengeAttempts, completedChallenges };
}

export function markDemoCompleted(p: UserProgress, demoId: string): UserProgress {
  return p.completedDemos.includes(demoId) ? p : { ...p, completedDemos: [...p.completedDemos, demoId] };
}

/** chord === null removes the custom mapping for that OS (restoring the default). Validate first with validateCustomMapping. */
export function setCustomMapping(p: UserProgress, bindingId: string, os: OSProfile, chord: string | null): UserProgress {
  const existing: CustomMapping = { ...(p.customMappings[bindingId] ?? {}) };
  if (chord === null) delete existing[os];
  else existing[os] = chord;
  const customMappings = { ...p.customMappings };
  if (existing.mac || existing.win) customMappings[bindingId] = existing;
  else delete customMappings[bindingId];
  return { ...p, customMappings };
}

export function setOSProfile(p: UserProgress, os: OSProfile): UserProgress {
  return p.osProfile === os ? p : { ...p, osProfile: os };
}

export function setSkipIntro(p: UserProgress, skip: boolean): UserProgress {
  return p.skipIntro === skip ? p : { ...p, skipIntro: skip };
}

export function setSoftwareVersion(p: UserProgress, software: SoftwareId, version: string): UserProgress {
  return p.softwareVersions[software] === version ? p : { ...p, softwareVersions: { ...p.softwareVersions, [software]: version } };
}

export function addPracticeTime(p: UserProgress, area: PracticeArea, seconds: number): UserProgress {
  if (!(seconds > 0) || !Number.isFinite(seconds)) return p;
  const s = Math.round(seconds * 10) / 10;
  return {
    ...p,
    practiceSeconds: p.practiceSeconds + s,
    practiceSecondsByArea: { ...p.practiceSecondsByArea, [area]: p.practiceSecondsByArea[area] + s },
  };
}

/** Reset learning data; keeps device/learner preferences (OS, intro preference, custom keys, versions). */
export function resetProgress(p: UserProgress): UserProgress {
  return { ...defaultProgress(p.osProfile), skipIntro: p.skipIntro, customMappings: p.customMappings, softwareVersions: p.softwareVersions };
}
