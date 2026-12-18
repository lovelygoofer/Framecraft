/**
 * Schema migrations. MIGRATIONS[n] upgrades data from version n to n+1.
 * To change the schema: bump CURRENT_SCHEMA_VERSION, add MIGRATIONS[old], add a test fixture of
 * the old shape to persistence.test.ts. Never edit a released migration.
 */
import type { CustomMapping } from '../types/editor';
import { canonicalChord, foreignModifiers, parseChord } from '../commands/keys';
import { BINDINGS_BY_ID } from '../commands/bindings';
import { CURRENT_SCHEMA_VERSION } from './schema';

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);

/** v1 stored custom keys as label arrays and wrote the same array for both OSes. */
function migrateMappingV1(v: unknown): CustomMapping | null {
  if (!isObj(v)) return null;
  const out: CustomMapping = {};
  const convert = (keys: unknown, os: 'mac' | 'win') => {
    if (!Array.isArray(keys) || !keys.every((k) => typeof k === 'string')) return;
    const chord = parseChord(keys as string[]);
    // Drop chords with the other OS's modifiers (a v1 bug recorded Cmd into the Windows slot).
    if (chord && foreignModifiers(chord, os).length === 0) out[os] = canonicalChord(keys.join('+')) ?? undefined;
  };
  convert(v.macKeys, 'mac');
  convert(v.winKeys, 'win');
  return out.mac || out.win ? out : null;
}

export const MIGRATIONS: Record<number, (data: Raw) => Raw> = {
  1: (v1) => {
    const customMappings: Record<string, CustomMapping> = {};
    if (isObj(v1.customMappings)) {
      for (const [id, m] of Object.entries(v1.customMappings)) {
        if (!BINDINGS_BY_ID.has(id)) continue; // shortcut no longer taught
        const mm = migrateMappingV1(m);
        if (mm) customMappings[id] = mm;
      }
    }
    const challengeAttempts: Raw = {};
    if (isObj(v1.completedChallenges)) {
      for (const [id, c] of Object.entries(v1.completedChallenges)) {
        if (isObj(c) && typeof c.score === 'number' && typeof c.completedAt === 'number')
          challengeAttempts[id] = { attempts: 1, bestScore: c.score, lastScore: c.score, lastAttemptAt: c.completedAt };
      }
    }
    const minutes = typeof v1.totalPracticeMinutes === 'number' && v1.totalPracticeMinutes > 0 ? v1.totalPracticeMinutes : 0;
    const { totalPracticeMinutes: _dropped, ...rest } = v1;
    return {
      ...rest,
      schemaVersion: 2,
      customMappings,
      challengeAttempts,
      practiceSeconds: Math.round(minutes * 60),
      practiceSecondsByArea: { simulator: 0, shortcuts: 0, demonstrations: 0, challenges: 0 },
      softwareVersions: {},
    };
  },
};

export function migrate(data: Raw, fromVersion: number): Raw {
  let v = fromVersion;
  let out = data;
  while (v < CURRENT_SCHEMA_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`No migration from schema v${v}`);
    out = step(out);
    v += 1;
  }
  return out;
}
