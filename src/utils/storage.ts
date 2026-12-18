import { OSProfile, UserProgress } from '../types/editor';

const STORAGE_KEY = 'framecraft_progress_v1';

export const DEFAULT_PROGRESS: UserProgress = {
  completedChallenges: {},
  completedDemos: [],
  shortcutStats: {},
  customMappings: {},
  osProfile:
    typeof navigator !== 'undefined' && navigator.platform.toUpperCase().includes('MAC')
      ? 'mac'
      : 'win',
  skipIntro: false,
  totalPracticeMinutes: 0,
};

export function loadProgress(): UserProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PROGRESS;
    const parsed = JSON.parse(raw) as Partial<UserProgress>;
    return {
      ...DEFAULT_PROGRESS,
      ...parsed,
      completedChallenges: parsed.completedChallenges ?? {},
      completedDemos: parsed.completedDemos ?? [],
      shortcutStats: parsed.shortcutStats ?? {},
      customMappings: parsed.customMappings ?? {},
    };
  } catch {
    return DEFAULT_PROGRESS;
  }
}

export function saveProgress(progress: UserProgress): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetAllProgress(): UserProgress {
  const fresh: UserProgress = {
    ...DEFAULT_PROGRESS,
    osProfile: loadProgress().osProfile,
  };
  saveProgress(fresh);
  return fresh;
}

export function recordShortcutAttempt(
  progress: UserProgress,
  shortcutId: string,
  isCorrect: boolean,
  responseMs: number
): UserProgress {
  const prev = progress.shortcutStats[shortcutId] ?? {
    attempts: 0,
    correct: 0,
    totalResponseMs: 0,
    missedCount: 0,
  };

  const next: UserProgress = {
    ...progress,
    shortcutStats: {
      ...progress.shortcutStats,
      [shortcutId]: {
        attempts: prev.attempts + 1,
        correct: prev.correct + (isCorrect ? 1 : 0),
        totalResponseMs: prev.totalResponseMs + responseMs,
        missedCount: prev.missedCount + (isCorrect ? 0 : 1),
        lastPracticedAt: Date.now(),
      },
    },
  };
  saveProgress(next);
  return next;
}

export function setOSProfile(progress: UserProgress, osProfile: OSProfile): UserProgress {
  const next = { ...progress, osProfile };
  saveProgress(next);
  return next;
}
