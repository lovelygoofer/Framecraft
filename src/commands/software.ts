/**
 * Software-specific editor configurations. One editing engine serves every product; a config
 * only changes naming, supported versions and how complete the simulation is.
 *
 * DaVinci Resolve is the fully supported MVP simulator. After Effects and CapCut are
 * 'preview': their bindings drive the same Resolve-style timeline engine, so only operations
 * with an equivalent there are bound (see bindings.ts). Add product-specific behaviour by
 * extending this config, not by forking the engine.
 */
import type { SoftwareId } from '../types/editor';

export interface SoftwareConfig {
  id: SoftwareId;
  displayName: string;
  /** Short workspace title shown above the program viewer. */
  workspaceLabel: (version: string) => string;
  /** Product versions the bindings were checked against (oldest first). */
  versions: string[];
  defaultVersion: string;
  supportLevel: 'full' | 'preview';
  /** Panel naming used by the UI. */
  terms: { mediaPool: string; clip: string; playhead: string };
}

export const SOFTWARE_CONFIGS: Record<SoftwareId, SoftwareConfig> = {
  davinci: {
    id: 'davinci',
    displayName: 'DaVinci Resolve',
    workspaceLabel: (v) => `DaVinci Resolve ${v} · Edit`,
    versions: ['18', '19', '20'],
    defaultVersion: '19',
    supportLevel: 'full',
    terms: { mediaPool: 'Media Pool', clip: 'clip', playhead: 'playhead' },
  },
  'after-effects': {
    id: 'after-effects',
    displayName: 'After Effects',
    workspaceLabel: (v) => `After Effects ${v} · Composition`,
    versions: ['2024', '2025'],
    defaultVersion: '2025',
    supportLevel: 'preview',
    terms: { mediaPool: 'Project Bin', clip: 'layer', playhead: 'CTI' },
  },
  capcut: {
    id: 'capcut',
    displayName: 'CapCut',
    workspaceLabel: (v) => `CapCut Desktop ${v} · Timeline`,
    versions: ['9'],
    defaultVersion: '9',
    supportLevel: 'preview',
    terms: { mediaPool: 'Media', clip: 'clip', playhead: 'playhead' },
  },
};

export const SOFTWARE_IDS = Object.keys(SOFTWARE_CONFIGS) as SoftwareId[];

export function resolveVersion(software: SoftwareId, requested?: string): string {
  const cfg = SOFTWARE_CONFIGS[software];
  return requested && cfg.versions.includes(requested) ? requested : cfg.defaultVersion;
}
