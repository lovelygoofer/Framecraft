import { describe, expect, it } from 'vitest';
import { decodeStored, encodeStored, LEGACY_V1_KEY, LocalStorageProgressRepository, STORAGE_KEY } from './repository';
import { CURRENT_SCHEMA_VERSION, defaultProgress, validateProgress } from './schema';
import { migrate } from './migrations';
import { addPracticeTime, recordChallengeAttempt, recordShortcutAttempt, resetProgress, setCustomMapping } from './progress';
import { PracticeTimeAccumulator } from './practiceTime';
import { challengeProficiency, shortcutProficiency } from './proficiency';

class MemoryStorage {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

const V1 = {
  completedChallenges: { 'challenge-1': { score: 80, completedAt: 1000, shortcutsUsed: 4 } },
  completedDemos: ['demo-1', 'demo-1', 7],
  shortcutStats: { 'dr-split-playhead': { attempts: 4, correct: 3, totalResponseMs: 4000, missedCount: 1 } },
  customMappings: {
    'dr-split-playhead': { macKeys: ['Cmd', 'K'], winKeys: ['Cmd', 'K'] },
    'gone-shortcut': { macKeys: ['X'], winKeys: ['X'] },
  },
  osProfile: 'mac',
  skipIntro: true,
  totalPracticeMinutes: 12,
};

describe('migrations', () => {
  it('migrates the v1 shape', () => {
    const r = decodeStored(null, JSON.stringify(V1), 'win');
    expect(r.source).toBe('migrated');
    const p = r.progress;
    expect(p.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(p.practiceSeconds).toBe(720);
    expect(p.osProfile).toBe('mac');
    expect(p.skipIntro).toBe(true);
    expect(p.completedDemos).toEqual(['demo-1']);
    expect(p.completedChallenges['challenge-1'].score).toBe(80);
    expect(p.challengeAttempts['challenge-1']).toEqual({ attempts: 1, bestScore: 80, lastScore: 80, lastAttemptAt: 1000 });
    // Cmd is not a Windows modifier: the bogus win mapping is dropped, mac kept.
    expect(p.customMappings['dr-split-playhead']).toEqual({ mac: 'Cmd+K' });
    expect(p.customMappings['gone-shortcut']).toBeUndefined();
    expect('totalPracticeMinutes' in p).toBe(false);
  });

  it('fails loudly for unknown versions', () => {
    expect(() => migrate({}, -1)).toThrow();
  });
});

describe('validation', () => {
  it('drops invalid entries individually and keeps valid ones', () => {
    const { progress, issues } = validateProgress({
      ...defaultProgress('win'),
      shortcutStats: { ok: { attempts: 2, correct: 1, totalResponseMs: 10, missedCount: 1 }, bad: { attempts: 1, correct: 5, totalResponseMs: 0, missedCount: 0 } },
      customMappings: { a: { win: 'ctrl+shift+k' }, b: { win: '???' } },
      osProfile: 'linux',
      practiceSeconds: -4,
    }, 'win');
    expect(Object.keys(progress.shortcutStats)).toEqual(['ok']);
    expect(progress.customMappings).toEqual({ a: { win: 'Ctrl+Shift+K' } });
    expect(progress.osProfile).toBe('win');
    expect(progress.practiceSeconds).toBe(0);
    expect(issues.length).toBeGreaterThanOrEqual(2);
  });

  it('handles non-objects', () => {
    expect(validateProgress(null, 'mac').progress).toEqual(defaultProgress('mac'));
  });
});

describe('repository', () => {
  it('round-trips through the versioned envelope', async () => {
    const storage = new MemoryStorage();
    const repo = new LocalStorageProgressRepository(storage);
    const p = recordShortcutAttempt(defaultProgress('mac'), 'dr-undo', true, 900, 5);
    await repo.save(p);
    const env = JSON.parse(storage.getItem(STORAGE_KEY)!);
    expect(env.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const loaded = repo.loadSync('win');
    expect(loaded.source).toBe('current');
    expect(loaded.progress).toEqual(p);
  });

  it('migrates legacy storage without deleting it', () => {
    const storage = new MemoryStorage();
    storage.setItem(LEGACY_V1_KEY, JSON.stringify(V1));
    const r = new LocalStorageProgressRepository(storage).loadSync('win');
    expect(r.source).toBe('migrated');
    expect(storage.getItem(LEGACY_V1_KEY)).not.toBeNull();
  });

  it('prefers the current key over legacy', () => {
    const storage = new MemoryStorage();
    storage.setItem(LEGACY_V1_KEY, JSON.stringify(V1));
    storage.setItem(STORAGE_KEY, encodeStored(defaultProgress('win')));
    expect(new LocalStorageProgressRepository(storage).loadSync('win').progress.practiceSeconds).toBe(0);
  });

  it('backs up corrupt data and starts fresh', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, '{not json');
    const r = new LocalStorageProgressRepository(storage).loadSync('win');
    expect(r.source).toBe('corrupt');
    expect([...storage.map.keys()].some((k) => k.startsWith(`${STORAGE_KEY}.corrupt-`))).toBe(true);
  });

  it('never overwrites data from a newer schema', async () => {
    const storage = new MemoryStorage();
    const future = JSON.stringify({ schemaVersion: 99, data: { ...defaultProgress('mac'), practiceSeconds: 50 } });
    storage.setItem(STORAGE_KEY, future);
    const repo = new LocalStorageProgressRepository(storage);
    const r = repo.loadSync('win');
    expect(r.readOnly).toBe(true);
    expect(r.progress.practiceSeconds).toBe(50);
    await repo.save(defaultProgress('win'));
    expect(storage.getItem(STORAGE_KEY)).toBe(future);
  });

  it('survives storage that throws', async () => {
    const throwing = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => {} };
    const repo = new LocalStorageProgressRepository(throwing);
    expect(repo.loadSync('mac').source).toBe('empty');
    await expect(repo.save(defaultProgress('mac'))).resolves.toBeUndefined();
  });
});

describe('progress transitions', () => {
  it('separates attempts from completion', () => {
    let p = defaultProgress('win');
    p = recordChallengeAttempt(p, 'c', { score: 40, passed: false, shortcutsUsed: 1 }, 1);
    expect(p.completedChallenges.c).toBeUndefined();
    expect(p.challengeAttempts.c.attempts).toBe(1);
    p = recordChallengeAttempt(p, 'c', { score: 75, passed: true, shortcutsUsed: 2 }, 2);
    p = recordChallengeAttempt(p, 'c', { score: 60, passed: true, shortcutsUsed: 2 }, 3);
    expect(p.completedChallenges.c.score).toBe(75);
    expect(p.challengeAttempts.c).toEqual({ attempts: 3, bestScore: 75, lastScore: 60, lastAttemptAt: 3 });
    expect(challengeProficiency(p.challengeAttempts.c, true)).toBe('practicing');
  });

  it('custom mappings per OS', () => {
    let p = setCustomMapping(defaultProgress('win'), 'x', 'mac', 'Cmd+K');
    p = setCustomMapping(p, 'x', 'win', 'Ctrl+K');
    expect(p.customMappings.x).toEqual({ mac: 'Cmd+K', win: 'Ctrl+K' });
    p = setCustomMapping(setCustomMapping(p, 'x', 'mac', null), 'x', 'win', null);
    expect(p.customMappings.x).toBeUndefined();
  });

  it('practice time by area, reset keeps preferences', () => {
    let p = addPracticeTime(defaultProgress('mac'), 'shortcuts', 30);
    p = addPracticeTime(p, 'simulator', 12.04);
    expect(addPracticeTime(p, 'simulator', -5)).toBe(p);
    expect(p.practiceSeconds).toBeCloseTo(42);
    p = setCustomMapping({ ...p, skipIntro: true }, 'x', 'mac', 'Cmd+K');
    const r = resetProgress(p);
    expect(r.practiceSeconds).toBe(0);
    expect(r.customMappings.x).toBeDefined();
    expect(r.skipIntro).toBe(true);
  });

  it('shortcut proficiency', () => {
    expect(shortcutProficiency(undefined)).toBe('new');
    expect(shortcutProficiency({ attempts: 6, correct: 6, totalResponseMs: 6000, missedCount: 0 })).toBe('proficient');
    expect(shortcutProficiency({ attempts: 6, correct: 6, totalResponseMs: 60000, missedCount: 0 })).toBe('practicing');
    expect(shortcutProficiency({ attempts: 2, correct: 0, totalResponseMs: 100, missedCount: 2 })).toBe('learning');
  });
});

describe('PracticeTimeAccumulator', () => {
  it('counts active time, caps idle gaps, ignores hidden time', () => {
    let t = 0;
    const acc = new PracticeTimeAccumulator(() => t, 60_000);
    acc.activity();
    t = 10_000;
    acc.activity();
    expect(acc.flush()).toBeCloseTo(10);
    t = 10_000 + 3_600_000; // an hour idle
    expect(acc.flush()).toBeCloseTo(60);
    acc.activity();
    t += 5_000;
    acc.setVisible(false);
    t += 1_000_000;
    acc.setVisible(true);
    t += 2_000;
    acc.activity();
    expect(acc.flush()).toBeCloseTo(7);
  });
});
