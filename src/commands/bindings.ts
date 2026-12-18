/**
 * Software key bindings. Each binding maps a product's default shortcut to a registry command.
 *
 * - `id` is stable: progress (shortcutStats, customMappings) is keyed by it. Never rename an id;
 *   add a migration in src/persistence/migrations.ts if one must change.
 * - `keys.mac[0]` / `keys.win[0]` is the primary chord shown to learners; further entries are
 *   alternates that also work (and are accepted in practice).
 * - `verification` records where the mapping was checked. 'vendor-doc' = official manual or
 *   shortcut guide, 'vendor-web' = official website, 'community' = reputable third-party sources
 *   only (must be re-checked against the product's keyboard settings).
 */
import type { ShortcutCategory, SoftwareId } from '../types/editor';
import { COMMANDS, type CommandId } from './registry';
import { SOFTWARE_CONFIGS } from './software';

export interface BindingVerification {
  status: 'vendor-doc' | 'vendor-web' | 'community';
  source: string;
  url?: string;
  notes?: string;
}

export interface ShortcutBinding {
  id: string;
  software: SoftwareId;
  commandId: CommandId;
  keys: { mac: string[]; win: string[] };
  /** Product versions this binding applies to; undefined = every supported version. */
  versions?: string[];
  /** Product-specific name, when it differs from the command label. */
  label?: string;
  description?: string;
  /** Allow learners to rebind (default true). */
  customizable?: boolean;
  verification: BindingVerification;
}

const RESOLVE_GUIDE: BindingVerification = {
  status: 'vendor-doc',
  source: 'Blackmagic Design, "DaVinci Resolve Menus & Keyboard Shortcuts" guide — default keyboard preset. The guide uses macOS notation and states Windows/Linux use Control for Command and Alt for Option.',
  url: 'https://documents.blackmagicdesign.com/UserManuals/DaVinci-Resolve-15-Keyboard-Shortcuts.pdf',
  notes: 'Guide predates Resolve 18–20; confirm in DaVinci Resolve > Keyboard Customization when a new major version ships.',
};
const RESOLVE_COMMUNITY: BindingVerification = {
  status: 'community',
  source: 'Multiple third-party Resolve shortcut references (e.g. evercast.us, motionarray.com). Not in the vendor guide.',
};
const CAPCUT_SITE: BindingVerification = {
  status: 'vendor-web',
  source: 'CapCut, "CapCut Desktop Tutorial" — default "Shortcut 1" keymap, CapCut Desktop 9.9.0.',
  url: 'https://www.capcut.com/resource/capcut-desktop-tutorial',
};
const AE_COMMUNITY: BindingVerification = {
  status: 'community',
  source: 'Adobe Community forum answers and School of Motion layer tutorial. Adobe\'s helpx shortcut reference could not be retrieved during verification.',
  url: 'https://community.adobe.com/t5/after-effects/how-do-i-trim-split-a-layer-on-after-effects/td-p/8039449',
  notes: 'Re-check against https://helpx.adobe.com/after-effects/using/keyboard-shortcuts-reference.html',
};

/** Same physical chord on both platforms with Cmd→Ctrl / Opt→Alt. */
function both(...macChords: string[]): { mac: string[]; win: string[] } {
  return { mac: macChords, win: macChords.map((c) => c.replace(/\bCmd\b/g, 'Ctrl').replace(/\bOpt\b/g, 'Alt')) };
}

export const SHORTCUT_BINDINGS: ShortcutBinding[] = [
  // ---------------------------------------------------------------- DaVinci Resolve (full)
  { id: 'dr-select-mode', software: 'davinci', commandId: 'tool.select', keys: both('A'), verification: RESOLVE_GUIDE },
  { id: 'dr-blade-mode', software: 'davinci', commandId: 'tool.blade', keys: both('B'), verification: RESOLVE_GUIDE },
  { id: 'dr-trim-mode', software: 'davinci', commandId: 'tool.trim', keys: both('T'), verification: RESOLVE_GUIDE },
  { id: 'dr-snapping', software: 'davinci', commandId: 'toggle.snapping', keys: both('N'), verification: RESOLVE_GUIDE },
  { id: 'dr-link-selection', software: 'davinci', commandId: 'toggle.linkedSelection', keys: both('Cmd+Shift+L'), verification: RESOLVE_GUIDE },
  { id: 'dr-split-playhead', software: 'davinci', commandId: 'edit.splitAtPlayhead', label: 'Razor (Split at Playhead)', keys: both('Cmd+B', 'Cmd+\\'), verification: RESOLVE_GUIDE },
  {
    id: 'dr-ripple-delete', software: 'davinci', commandId: 'edit.deleteRipple', label: 'Delete with Ripple',
    // macOS keyboards label Backspace as "delete". Forward Delete as ripple on Windows is community-reported.
    keys: { mac: ['Shift+Backspace'], win: ['Shift+Backspace', 'Delete'] },
    verification: { ...RESOLVE_GUIDE, notes: `${RESOLVE_GUIDE.notes} Windows forward-Delete alternate is community-reported.` },
  },
  { id: 'dr-lift-delete', software: 'davinci', commandId: 'edit.deleteLift', label: 'Delete Selected (Leave Gap)', keys: both('Backspace'), verification: RESOLVE_GUIDE },
  { id: 'dr-insert-clip', software: 'davinci', commandId: 'edit.insert', keys: both('F9'), verification: RESOLVE_GUIDE },
  { id: 'dr-overwrite-clip', software: 'davinci', commandId: 'edit.overwrite', keys: both('F10'), verification: RESOLVE_GUIDE },
  { id: 'dr-place-on-top', software: 'davinci', commandId: 'edit.placeOnTop', keys: both('F12'), verification: RESOLVE_GUIDE },
  { id: 'dr-append-end', software: 'davinci', commandId: 'edit.append', label: 'Append at End', keys: both('Shift+F12'), verification: RESOLVE_GUIDE },
  { id: 'dr-add-transition', software: 'davinci', commandId: 'edit.addTransition', keys: both('Cmd+T'), verification: RESOLVE_GUIDE },
  { id: 'dr-trim-start', software: 'davinci', commandId: 'edit.rippleTrimStart', label: 'Trim Start', keys: both('Shift+['), verification: RESOLVE_GUIDE },
  { id: 'dr-trim-end', software: 'davinci', commandId: 'edit.rippleTrimEnd', label: 'Trim End', keys: both('Shift+]'), verification: RESOLVE_GUIDE },
  { id: 'dr-nudge-left', software: 'davinci', commandId: 'edit.nudgeLeft', label: 'Nudge One Frame Left', keys: both(','), verification: RESOLVE_GUIDE },
  { id: 'dr-nudge-right', software: 'davinci', commandId: 'edit.nudgeRight', label: 'Nudge One Frame Right', keys: both('.'), verification: RESOLVE_GUIDE },
  { id: 'dr-select-all', software: 'davinci', commandId: 'edit.selectAll', keys: both('Cmd+A'), verification: RESOLVE_GUIDE },
  { id: 'dr-deselect-all', software: 'davinci', commandId: 'edit.deselectAll', keys: both('Cmd+Shift+A'), verification: RESOLVE_GUIDE },
  { id: 'dr-undo', software: 'davinci', commandId: 'history.undo', keys: both('Cmd+Z'), verification: RESOLVE_GUIDE },
  { id: 'dr-redo', software: 'davinci', commandId: 'history.redo', keys: both('Cmd+Shift+Z'), verification: RESOLVE_GUIDE },
  { id: 'dr-play-pause', software: 'davinci', commandId: 'transport.playPause', keys: both('Space'), verification: RESOLVE_GUIDE },
  { id: 'dr-shuttle-forward', software: 'davinci', commandId: 'transport.shuttleForward', label: 'Play Forward', keys: both('L'), verification: RESOLVE_GUIDE },
  { id: 'dr-shuttle-stop', software: 'davinci', commandId: 'transport.shuttleStop', label: 'Stop', keys: both('K'), verification: RESOLVE_GUIDE },
  { id: 'dr-shuttle-reverse', software: 'davinci', commandId: 'transport.shuttleReverse', label: 'Play Reverse', keys: both('J'), verification: RESOLVE_GUIDE },
  { id: 'dr-step-back', software: 'davinci', commandId: 'transport.stepBack', keys: both('Left'), verification: RESOLVE_GUIDE },
  { id: 'dr-step-forward', software: 'davinci', commandId: 'transport.stepForward', keys: both('Right'), verification: RESOLVE_GUIDE },
  { id: 'dr-step-back-second', software: 'davinci', commandId: 'transport.stepBackSecond', keys: both('Shift+Left'), verification: RESOLVE_GUIDE },
  { id: 'dr-step-forward-second', software: 'davinci', commandId: 'transport.stepForwardSecond', keys: both('Shift+Right'), verification: RESOLVE_GUIDE },
  { id: 'dr-prev-edit', software: 'davinci', commandId: 'transport.prevEdit', label: 'Previous Clip/Edit', keys: both('Up'), verification: RESOLVE_GUIDE },
  { id: 'dr-next-edit', software: 'davinci', commandId: 'transport.nextEdit', label: 'Next Clip/Edit', keys: both('Down'), verification: RESOLVE_GUIDE },
  { id: 'dr-first-frame', software: 'davinci', commandId: 'transport.goToStart', label: 'First Frame', keys: both(';', 'Home'), verification: { ...RESOLVE_GUIDE, notes: `${RESOLVE_GUIDE.notes} Home alternate is community-reported.` } },
  { id: 'dr-last-frame', software: 'davinci', commandId: 'transport.goToEnd', label: 'Last Frame', keys: both("'", 'End'), verification: { ...RESOLVE_GUIDE, notes: `${RESOLVE_GUIDE.notes} End alternate is community-reported.` } },
  { id: 'dr-mark-in', software: 'davinci', commandId: 'mark.in', keys: both('I'), verification: RESOLVE_GUIDE },
  { id: 'dr-mark-out', software: 'davinci', commandId: 'mark.out', keys: both('O'), verification: RESOLVE_GUIDE },
  { id: 'dr-add-marker', software: 'davinci', commandId: 'marker.add', keys: both('M'), verification: RESOLVE_GUIDE },
  { id: 'dr-zoom-fit', software: 'davinci', commandId: 'view.zoomToFit', keys: both('Shift+Z'), verification: RESOLVE_GUIDE },
  { id: 'dr-zoom-in', software: 'davinci', commandId: 'view.zoomIn', keys: both('Cmd+='), verification: RESOLVE_GUIDE },
  { id: 'dr-zoom-out', software: 'davinci', commandId: 'view.zoomOut', keys: both('Cmd+-'), verification: RESOLVE_GUIDE },

  // ---------------------------------------------------------------- After Effects (preview)
  { id: 'ae-split-layer', software: 'after-effects', commandId: 'edit.splitAtPlayhead', label: 'Split Layer at CTI', keys: both('Cmd+Shift+D'), verification: AE_COMMUNITY },
  { id: 'ae-trim-in', software: 'after-effects', commandId: 'edit.trimStart', label: 'Trim Layer In Point to CTI', keys: both('Opt+['), verification: AE_COMMUNITY },
  { id: 'ae-trim-out', software: 'after-effects', commandId: 'edit.trimEnd', label: 'Trim Layer Out Point to CTI', keys: both('Opt+]'), verification: AE_COMMUNITY },
  { id: 'ae-delete-layer', software: 'after-effects', commandId: 'edit.deleteLift', label: 'Delete Layer', keys: { mac: ['Backspace', 'Delete'], win: ['Delete', 'Backspace'] }, verification: AE_COMMUNITY },
  { id: 'ae-preview', software: 'after-effects', commandId: 'transport.playPause', label: 'Start / Stop Preview', keys: both('Space'), verification: AE_COMMUNITY },
  { id: 'ae-step-back', software: 'after-effects', commandId: 'transport.stepBack', label: 'Go Back One Frame', keys: both('Cmd+Left', 'PageUp'), verification: AE_COMMUNITY },
  { id: 'ae-step-forward', software: 'after-effects', commandId: 'transport.stepForward', label: 'Go Forward One Frame', keys: both('Cmd+Right', 'PageDown'), verification: AE_COMMUNITY },
  { id: 'ae-go-start', software: 'after-effects', commandId: 'transport.goToStart', label: 'Go to Composition Start', keys: both('Home'), verification: AE_COMMUNITY },
  { id: 'ae-undo', software: 'after-effects', commandId: 'history.undo', keys: both('Cmd+Z'), verification: AE_COMMUNITY },
  { id: 'ae-redo', software: 'after-effects', commandId: 'history.redo', keys: both('Cmd+Shift+Z'), verification: AE_COMMUNITY },

  // ---------------------------------------------------------------- CapCut Desktop (preview)
  { id: 'cc-split', software: 'capcut', commandId: 'edit.splitAtPlayhead', label: 'Split Selected Clip', keys: both('Cmd+B'), verification: CAPCUT_SITE },
  { id: 'cc-split-all', software: 'capcut', commandId: 'edit.splitAllAtPlayhead', label: 'Split All Unlocked Tracks', keys: both('Cmd+Shift+B'), verification: CAPCUT_SITE },
  { id: 'cc-blade-mode', software: 'capcut', commandId: 'tool.blade', label: 'Split Mode', keys: both('B'), verification: CAPCUT_SITE },
  { id: 'cc-select-mode', software: 'capcut', commandId: 'tool.select', label: 'Select Mode', keys: both('A'), verification: CAPCUT_SITE },
  { id: 'cc-trim-left', software: 'capcut', commandId: 'edit.rippleTrimStart', label: 'Trim Left of Playhead', keys: both('Q'), verification: CAPCUT_SITE },
  { id: 'cc-trim-right', software: 'capcut', commandId: 'edit.rippleTrimEnd', label: 'Trim Right of Playhead', keys: both('W'), verification: CAPCUT_SITE },
  {
    id: 'cc-delete', software: 'capcut', commandId: 'edit.deleteLift', label: 'Delete',
    keys: { mac: ['Backspace'], win: ['Delete', 'Backspace'] },
    verification: { ...CAPCUT_SITE, notes: 'CapCut lists "Delete"; on Mac keyboards that key reports as Backspace. CapCut\'s magnetic main track closes gaps automatically, which the simulator does not model.' },
  },
  { id: 'cc-play-pause', software: 'capcut', commandId: 'transport.playPause', label: 'Play / Pause', keys: both('Space'), verification: CAPCUT_SITE },
  { id: 'cc-undo', software: 'capcut', commandId: 'history.undo', keys: both('Cmd+Z'), verification: CAPCUT_SITE },
  { id: 'cc-redo', software: 'capcut', commandId: 'history.redo', keys: both('Cmd+Shift+Z'), verification: CAPCUT_SITE },
];

export const BINDINGS_BY_ID: ReadonlyMap<string, ShortcutBinding> = new Map(SHORTCUT_BINDINGS.map((b) => [b.id, b]));

export function bindingLabel(b: ShortcutBinding): string {
  return b.label ?? COMMANDS.get(b.commandId)?.label ?? b.id;
}
export function bindingDescription(b: ShortcutBinding): string {
  return b.description ?? COMMANDS.get(b.commandId)?.description ?? '';
}
export function bindingCategory(b: ShortcutBinding): ShortcutCategory {
  return COMMANDS.get(b.commandId)?.category ?? 'Track & View';
}

/** Bindings active for a product version. */
export function bindingsFor(software: SoftwareId, version?: string): ShortcutBinding[] {
  const v = version ?? SOFTWARE_CONFIGS[software].defaultVersion;
  return SHORTCUT_BINDINGS.filter((b) => b.software === software && (!b.versions || b.versions.includes(v)));
}
