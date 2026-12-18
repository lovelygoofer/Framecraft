/**
 * Effective keymaps (defaults + learner custom mappings), event resolution, custom-mapping
 * validation and shortcut search. Shared by the simulator and the shortcut trainer.
 */
import type { CustomMapping, OSProfile, SoftwareId } from '../types/editor';
import { bindingCategory, bindingDescription, bindingLabel, bindingsFor, BINDINGS_BY_ID, type ShortcutBinding } from './bindings';
import { canonicalChord, type Chord, chordToString, displayChord, foreignModifiers, parseChord, reservedReason } from './keys';

export type CustomMappings = Record<string, CustomMapping>;

/** Chords that trigger the binding on this OS: the custom chord if set, else the defaults. */
export function effectiveChords(b: ShortcutBinding, os: OSProfile, custom: CustomMappings = {}): string[] {
  const own = custom[b.id]?.[os];
  if (own) {
    const c = canonicalChord(own);
    if (c) return [c];
  }
  return b.keys[os].map((k) => canonicalChord(k)).filter((k): k is string => Boolean(k));
}

export const primaryChord = (b: ShortcutBinding, os: OSProfile, custom?: CustomMappings) => effectiveChords(b, os, custom)[0] ?? '';

export interface Keymap {
  byChord: Map<string, ShortcutBinding>;
  bindings: ShortcutBinding[];
}

export function buildKeymap(software: SoftwareId, version: string | undefined, os: OSProfile, custom: CustomMappings = {}): Keymap {
  const bindings = bindingsFor(software, version);
  const byChord = new Map<string, ShortcutBinding>();
  for (const b of bindings) for (const chord of effectiveChords(b, os, custom)) if (!byChord.has(chord)) byChord.set(chord, b);
  return { byChord, bindings };
}

export function resolveChord(keymap: Keymap, chord: Chord | null): ShortcutBinding | undefined {
  return chord ? keymap.byChord.get(chordToString(chord)) : undefined;
}

/** True if `chord` is one of the binding's effective chords. */
export function chordMatchesBinding(chord: Chord | null, b: ShortcutBinding, os: OSProfile, custom?: CustomMappings): boolean {
  return Boolean(chord) && effectiveChords(b, os, custom).includes(chordToString(chord!));
}

// ---------------------------------------------------------------------------------------------
// Custom mapping validation
// ---------------------------------------------------------------------------------------------

export type MappingError =
  | { code: 'invalid'; message: string }
  | { code: 'no-key'; message: string }
  | { code: 'foreign-modifier'; message: string }
  | { code: 'reserved'; message: string }
  | { code: 'conflict'; message: string; conflictingBindingId: string }
  | { code: 'not-customizable'; message: string };

export function validateCustomMapping(
  bindingId: string,
  input: string | string[],
  ctx: { os: OSProfile; version?: string; custom: CustomMappings }
): { ok: true; chord: string } | { ok: false; error: MappingError } {
  const b = BINDINGS_BY_ID.get(bindingId);
  if (!b) return { ok: false, error: { code: 'invalid', message: `Unknown shortcut ${bindingId}` } };
  if (b.customizable === false) return { ok: false, error: { code: 'not-customizable', message: 'This shortcut cannot be remapped' } };
  const chord = parseChord(input);
  if (!chord) return { ok: false, error: { code: 'no-key', message: 'Press a key together with any modifiers (modifiers alone are not a shortcut)' } };
  const foreign = foreignModifiers(chord, ctx.os);
  if (foreign.length)
    return { ok: false, error: { code: 'foreign-modifier', message: `${foreign.join(', ')} is not a ${ctx.os === 'mac' ? 'macOS' : 'Windows'} modifier` } };
  const reserved = reservedReason(chord, ctx.os);
  if (reserved) return { ok: false, error: { code: 'reserved', message: `${displayChord(chord)} ${reserved} and cannot be captured by the browser` } };
  const str = chordToString(chord);
  const others = bindingsFor(b.software, ctx.version).filter((o) => o.id !== b.id);
  const clash = others.find((o) => effectiveChords(o, ctx.os, ctx.custom).includes(str));
  if (clash)
    return { ok: false, error: { code: 'conflict', message: `${displayChord(chord)} is already used by "${bindingLabel(clash)}"`, conflictingBindingId: clash.id } };
  return { ok: true, chord: str };
}

/** Return new custom mappings with the binding remapped on `os` (or reset when chord is null). */
export function withCustomMapping(custom: CustomMappings, bindingId: string, os: OSProfile, chord: string | null): CustomMappings {
  const next = { ...custom };
  const entry = { ...(next[bindingId] ?? {}) };
  if (chord) entry[os] = chord;
  else delete entry[os];
  if (entry.mac || entry.win) next[bindingId] = entry;
  else delete next[bindingId];
  return next;
}

// ---------------------------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------------------------

const searchable = (s: string) => s.toLowerCase().replace(/\s*\+\s*/g, '+').trim();

/**
 * Search bindings by name, description, category, command id, and ANY key mapping: macOS and
 * Windows defaults, alternates, and the learner's custom chords. "ctrl b", "cmd+b", "⌘B" all work.
 */
export function searchBindings(bindings: ShortcutBinding[], query: string, custom: CustomMappings = {}): ShortcutBinding[] {
  const q = query.trim();
  if (!q) return bindings;
  const asChord = canonicalChord(q.replace(/\s+/g, '+'));
  const text = searchable(q);
  return bindings.filter((b) => {
    const chords = [...effectiveChords(b, 'mac', custom), ...effectiveChords(b, 'win', custom), ...b.keys.mac, ...b.keys.win].map((c) => canonicalChord(c) ?? c);
    if (asChord && chords.includes(asChord)) return true;
    // A query with modifiers ("ctrl b") is a key search: don't fall back to loose word matching,
    // which would match "Ctrl+Z … step Back".
    if (asChord && parseChord(asChord)!.mods.length > 0) return false;
    const hay = [bindingLabel(b), bindingDescription(b), bindingCategory(b), b.commandId, ...chords, ...chords.map((c) => displayChord(c))]
      .map(searchable)
      .join('\n');
    return text.split(/\s+/).every((tok) => hay.includes(tok));
  });
}
