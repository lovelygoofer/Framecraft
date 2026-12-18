/**
 * Progress persistence behind a replaceable, async interface.
 *
 * The app talks only to ProgressRepository. The initial release uses localStorage; a cloud
 * implementation only needs load/save/clear (see docs/ARCHITECTURE.md › Persistence).
 *
 * Storage format (localStorage key STORAGE_KEY):
 *   { "schemaVersion": 2, "savedAt": 1797580000000, "data": { ...UserProgress } }
 * The v1 app stored bare data under LEGACY_V1_KEY; it is migrated on first load and left in place
 * (read-only) so a rollback to the old build still finds its data.
 */
import type { OSProfile, UserProgress } from '../types/editor';
import { CURRENT_SCHEMA_VERSION, defaultProgress, validateProgress } from './schema';
import { migrate } from './migrations';

export const STORAGE_KEY = 'framecraft.progress';
export const LEGACY_V1_KEY = 'framecraft_progress_v1';

export interface LoadResult {
  progress: UserProgress;
  source: 'empty' | 'current' | 'migrated' | 'corrupt';
  /** Fields/entries that were invalid and dropped. */
  issues: string[];
  /** Stored by a newer app version: we must not overwrite it. */
  readOnly: boolean;
}

export interface ProgressRepository {
  load(): Promise<LoadResult>;
  save(progress: UserProgress): Promise<void>;
  clear(): Promise<void>;
}

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function decodeStored(rawText: string | null, legacyText: string | null, os?: OSProfile): LoadResult {
  const empty = (source: LoadResult['source'], issues: string[] = []): LoadResult => ({ progress: defaultProgress(os), source, issues, readOnly: false });
  const parse = (t: string): unknown => {
    try {
      return JSON.parse(t);
    } catch {
      return undefined;
    }
  };

  if (rawText !== null) {
    const env = parse(rawText) as { schemaVersion?: unknown; data?: unknown } | undefined;
    if (!env || typeof env !== 'object' || typeof env.schemaVersion !== 'number' || typeof env.data !== 'object' || env.data === null)
      return empty('corrupt', ['stored progress could not be parsed']);
    if (env.schemaVersion > CURRENT_SCHEMA_VERSION) {
      const { progress, issues } = validateProgress(env.data, os);
      return { progress, source: 'current', issues: [`stored by newer schema v${env.schemaVersion}; read-only`, ...issues], readOnly: true };
    }
    try {
      const data = migrate(env.data as Record<string, unknown>, env.schemaVersion);
      const { progress, issues } = validateProgress(data, os);
      return { progress, source: env.schemaVersion === CURRENT_SCHEMA_VERSION ? 'current' : 'migrated', issues, readOnly: false };
    } catch (e) {
      return empty('corrupt', [(e as Error).message]);
    }
  }

  if (legacyText !== null) {
    const legacy = parse(legacyText);
    if (!legacy || typeof legacy !== 'object') return empty('corrupt', ['legacy progress could not be parsed']);
    const { progress, issues } = validateProgress(migrate(legacy as Record<string, unknown>, 1), os);
    return { progress, source: 'migrated', issues, readOnly: false };
  }
  return empty('empty');
}

export function encodeStored(progress: UserProgress, now = Date.now()): string {
  return JSON.stringify({ schemaVersion: CURRENT_SCHEMA_VERSION, savedAt: now, data: progress });
}

export class LocalStorageProgressRepository implements ProgressRepository {
  private readOnly = false;

  constructor(private readonly storage: KeyValueStorage | null = typeof localStorage !== 'undefined' ? localStorage : null) {}

  /** Synchronous load so the first render already has the learner's settings. */
  loadSync(os?: OSProfile): LoadResult {
    let raw: string | null = null;
    let legacy: string | null = null;
    try {
      raw = this.storage?.getItem(STORAGE_KEY) ?? null;
      legacy = raw === null ? (this.storage?.getItem(LEGACY_V1_KEY) ?? null) : null;
    } catch {
      // Storage disabled (privacy mode): run with defaults.
    }
    const result = decodeStored(raw, legacy, os);
    this.readOnly = result.readOnly;
    if (result.source === 'corrupt' && raw !== null) {
      // Keep the unreadable payload for support instead of silently overwriting it.
      try {
        this.storage?.setItem(`${STORAGE_KEY}.corrupt-${Date.now()}`, raw);
      } catch {
        /* ignore */
      }
    }
    return result;
  }

  async load(): Promise<LoadResult> {
    return this.loadSync();
  }

  async save(progress: UserProgress): Promise<void> {
    if (this.readOnly || !this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEY, encodeStored(progress));
    } catch {
      // Quota exceeded / storage disabled: progress stays in memory for this session.
    }
  }

  async clear(): Promise<void> {
    try {
      this.storage?.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
}
