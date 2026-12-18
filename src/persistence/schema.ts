/**
 * Progress schema: current version, defaults and validation.
 *
 * validateProgress() never throws and never discards everything because one field is bad:
 * each field/entry is checked individually and invalid entries are dropped (and reported).
 */
import type { ChallengeAttemptRecord, CustomMapping, OSProfile, PracticeArea, ShortcutStats, SoftwareId, UserProgress } from '../types/editor';
import { canonicalChord } from '../commands/keys';

export const CURRENT_SCHEMA_VERSION = 2 as const;

export const PRACTICE_AREAS: PracticeArea[] = ['simulator', 'shortcuts', 'demonstrations', 'challenges'];
const SOFTWARE: SoftwareId[] = ['davinci', 'after-effects', 'capcut'];

export function detectOS(): OSProfile {
  if (typeof navigator === 'undefined') return 'win';
  const p = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? '';
  return /mac|iphone|ipad/i.test(p) ? 'mac' : 'win';
}

export function defaultProgress(os: OSProfile = detectOS()): UserProgress {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    completedChallenges: {},
    challengeAttempts: {},
    completedDemos: [],
    shortcutStats: {},
    customMappings: {},
    osProfile: os,
    skipIntro: false,
    practiceSeconds: 0,
    practiceSecondsByArea: { simulator: 0, shortcuts: 0, demonstrations: 0, challenges: 0 },
    softwareVersions: {},
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, min = 0): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min;

function record<T>(raw: unknown, check: (v: unknown) => T | null, path: string, issues: string[]): Record<string, T> {
  const out: Record<string, T> = {};
  if (raw === undefined) return out;
  if (!isObj(raw)) {
    issues.push(`${path}: expected object`);
    return out;
  }
  for (const [k, v] of Object.entries(raw)) {
    const ok = check(v);
    if (ok === null) issues.push(`${path}.${k}: invalid entry dropped`);
    else out[k] = ok;
  }
  return out;
}

const checkStats = (v: unknown): ShortcutStats | null => {
  if (!isObj(v) || !num(v.attempts) || !num(v.correct) || !num(v.totalResponseMs) || !num(v.missedCount)) return null;
  if (v.correct > v.attempts) return null;
  return {
    attempts: Math.floor(v.attempts),
    correct: Math.floor(v.correct),
    totalResponseMs: v.totalResponseMs,
    missedCount: Math.floor(v.missedCount),
    ...(num(v.lastPracticedAt) ? { lastPracticedAt: v.lastPracticedAt } : {}),
  };
};

const checkCompletion = (v: unknown) =>
  isObj(v) && num(v.score) && v.score <= 100 && num(v.completedAt)
    ? { score: v.score, completedAt: v.completedAt, shortcutsUsed: num(v.shortcutsUsed) ? v.shortcutsUsed : 0 }
    : null;

const checkAttempt = (v: unknown): ChallengeAttemptRecord | null =>
  isObj(v) && num(v.attempts) && num(v.bestScore) && num(v.lastScore) && num(v.lastAttemptAt)
    ? { attempts: v.attempts, bestScore: Math.min(100, v.bestScore), lastScore: Math.min(100, v.lastScore), lastAttemptAt: v.lastAttemptAt }
    : null;

const checkMapping = (v: unknown): CustomMapping | null => {
  if (!isObj(v)) return null;
  const out: CustomMapping = {};
  for (const os of ['mac', 'win'] as const) {
    if (v[os] === undefined) continue;
    const c = typeof v[os] === 'string' ? canonicalChord(v[os] as string) : null;
    if (!c) return null;
    out[os] = c;
  }
  return out.mac || out.win ? out : null;
};

export interface ValidationReport {
  progress: UserProgress;
  issues: string[];
}

/** Validate an object that claims to be the CURRENT schema. */
export function validateProgress(raw: unknown, fallbackOS?: OSProfile): ValidationReport {
  const issues: string[] = [];
  const base = defaultProgress(fallbackOS);
  if (!isObj(raw)) return { progress: base, issues: ['progress: not an object, using defaults'] };

  const byArea = { ...base.practiceSecondsByArea };
  if (isObj(raw.practiceSecondsByArea)) for (const a of PRACTICE_AREAS) if (num(raw.practiceSecondsByArea[a])) byArea[a] = raw.practiceSecondsByArea[a] as number;

  const versions: UserProgress['softwareVersions'] = {};
  if (isObj(raw.softwareVersions)) for (const sw of SOFTWARE) if (typeof raw.softwareVersions[sw] === 'string') versions[sw] = raw.softwareVersions[sw] as string;

  const progress: UserProgress = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    completedChallenges: record(raw.completedChallenges, checkCompletion, 'completedChallenges', issues),
    challengeAttempts: record(raw.challengeAttempts, checkAttempt, 'challengeAttempts', issues),
    completedDemos: Array.isArray(raw.completedDemos) ? [...new Set(raw.completedDemos.filter((d): d is string => typeof d === 'string'))] : [],
    shortcutStats: record(raw.shortcutStats, checkStats, 'shortcutStats', issues),
    customMappings: record(raw.customMappings, checkMapping, 'customMappings', issues),
    osProfile: raw.osProfile === 'mac' || raw.osProfile === 'win' ? raw.osProfile : base.osProfile,
    skipIntro: typeof raw.skipIntro === 'boolean' ? raw.skipIntro : false,
    practiceSeconds: num(raw.practiceSeconds) ? raw.practiceSeconds : Object.values(byArea).reduce((a, b) => a + b, 0),
    practiceSecondsByArea: byArea,
    softwareVersions: versions,
  };
  if (raw.completedDemos !== undefined && !Array.isArray(raw.completedDemos)) issues.push('completedDemos: expected array');
  return { progress, issues };
}
