/**
 * Key chords: parsing, canonical form, OS-correct event matching and display.
 *
 * Canonical chord strings look like 'Cmd+Shift+L', 'Shift+Backspace', 'Opt+[', 'F9'.
 * Key names match the on-screen keyboard codes ('Left', 'Esc', 'Delete', 'Space', '[' …).
 *
 * OS rules (fixes the old matcher which accepted Ctrl for Cmd and vice versa):
 *   mac:  Cmd = metaKey, Ctrl = ctrlKey, Opt = altKey
 *   win:  Ctrl = ctrlKey, Alt = altKey, Win = metaKey
 * A chord matches only if the exact modifier set is held — no extra modifiers.
 */
import type { OSProfile } from '../types/editor';

export type Modifier = 'Cmd' | 'Ctrl' | 'Opt' | 'Alt' | 'Shift' | 'Win';

export interface Chord {
  mods: Modifier[]; // canonical order, unique
  key: string;
}

/** Display / canonical order. */
const MOD_ORDER: Modifier[] = ['Cmd', 'Ctrl', 'Opt', 'Alt', 'Shift', 'Win'];
export const OS_MODIFIERS: Record<OSProfile, Modifier[]> = {
  mac: ['Cmd', 'Ctrl', 'Opt', 'Shift'],
  win: ['Ctrl', 'Alt', 'Shift', 'Win'],
};

const MOD_ALIASES: Record<string, Modifier> = {
  cmd: 'Cmd', command: 'Cmd', '⌘': 'Cmd', meta: 'Cmd',
  ctrl: 'Ctrl', control: 'Ctrl', '⌃': 'Ctrl',
  opt: 'Opt', option: 'Opt', '⌥': 'Opt',
  alt: 'Alt',
  shift: 'Shift', '⇧': 'Shift',
  win: 'Win', windows: 'Win', super: 'Win',
};

const KEY_ALIASES: Record<string, string> = {
  arrowleft: 'Left', left: 'Left', arrowright: 'Right', right: 'Right',
  arrowup: 'Up', up: 'Up', arrowdown: 'Down', down: 'Down',
  escape: 'Esc', esc: 'Esc', del: 'Delete', delete: 'Delete', backspace: 'Backspace',
  space: 'Space', spacebar: 'Space', ' ': 'Space', enter: 'Enter', return: 'Enter', tab: 'Tab',
  home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
  backslash: '\\', slash: '/', comma: ',', period: '.', semicolon: ';', quote: "'", apostrophe: "'",
  equals: '=', equal: '=', minus: '-', hyphen: '-', bracketleft: '[', bracketright: ']', backquote: '`',
};

export function normalizeKeyName(raw: string): string | null {
  const k = raw.trim();
  if (!k) return null;
  const lower = k.toLowerCase();
  if (KEY_ALIASES[lower]) return KEY_ALIASES[lower];
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(lower)) return lower.toUpperCase();
  if (k.length === 1) return /[a-z]/i.test(k) ? k.toUpperCase() : k;
  return null;
}

export function isModifierName(raw: string): boolean {
  return Boolean(MOD_ALIASES[raw.trim().toLowerCase()]);
}

function sortMods(mods: Iterable<Modifier>): Modifier[] {
  const set = new Set(mods);
  return MOD_ORDER.filter((m) => set.has(m));
}

/** Parse 'Cmd+Shift+L' (also accepts arrays of tokens like ['Cmd','Shift','L']). */
export function parseChord(input: string | string[]): Chord | null {
  const tokens = Array.isArray(input)
    ? input
    : input
        .split(/\+(?!$)/) // a trailing '+' would be a key named '+' — we name it '=' instead
        .map((t) => t.trim())
        .filter(Boolean);
  const mods: Modifier[] = [];
  let key: string | null = null;
  for (const t of tokens) {
    const mod = MOD_ALIASES[t.toLowerCase()];
    if (mod) mods.push(mod);
    else {
      if (key !== null) return null; // two non-modifier keys
      key = normalizeKeyName(t);
      if (key === null) return null;
    }
  }
  if (key === null) return null;
  return { mods: sortMods(mods), key };
}

export const chordToString = (c: Chord) => [...c.mods, c.key].join('+');
export const chordLabels = (c: Chord) => [...c.mods, c.key];
export const chordsEqual = (a: Chord, b: Chord) => chordToString(a) === chordToString(b);

/** Normalize a chord string (or return null if invalid). */
export function canonicalChord(input: string): string | null {
  const c = parseChord(input);
  return c ? chordToString(c) : null;
}

export function displayChord(input: string | Chord): string {
  const c = typeof input === 'string' ? parseChord(input) : input;
  return c ? chordLabels(c).join(' + ') : String(input);
}

/** Modifiers that do not exist on the OS (e.g. 'Cmd' on Windows). */
export function foreignModifiers(c: Chord, os: OSProfile): Modifier[] {
  return c.mods.filter((m) => !OS_MODIFIERS[os].includes(m));
}

// ---------------------------------------------------------------------------------------------
// Keyboard events
// ---------------------------------------------------------------------------------------------

/** The subset of KeyboardEvent we read (lets tests pass plain objects). */
export interface KeyEventLike {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const CODE_KEYS: Record<string, string> = {
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', IntlBackslash: '\\', Semicolon: ';', Quote: "'",
  Comma: ',', Period: '.', Slash: '/', Minus: '-', Equal: '=', Backquote: '`',
  Space: 'Space', Backspace: 'Backspace', Delete: 'Delete', Enter: 'Enter', NumpadEnter: 'Enter', Tab: 'Tab', Escape: 'Esc',
  ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  NumpadAdd: '=', NumpadSubtract: '-',
};

const MODIFIER_KEYS = new Set(['Meta', 'Control', 'Shift', 'Alt', 'AltGraph', 'OS', 'CapsLock', 'Fn']);

export function isModifierOnlyEvent(e: KeyEventLike): boolean {
  return MODIFIER_KEYS.has(e.key);
}

/**
 * Physical key of an event. Letters prefer `e.key` (so AZERTY/Dvorak users get the letter printed
 * on their key) unless Option/Alt is held (macOS Option changes e.key to a symbol); everything
 * else uses `e.code`, which is unaffected by Shift/Option (Shift+[ reports '{' in e.key).
 */
export function keyFromEvent(e: KeyEventLike): string | null {
  if (isModifierOnlyEvent(e)) return null;
  if (!e.altKey && e.key.length === 1 && /[a-z]/i.test(e.key)) return e.key.toUpperCase();
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if (/^Digit\d$/.test(e.code)) return e.code.slice(5);
  if (/^Numpad\d$/.test(e.code)) return e.code.slice(6);
  if (/^F\d{1,2}$/.test(e.code)) return e.code;
  if (CODE_KEYS[e.code]) return CODE_KEYS[e.code];
  return normalizeKeyName(e.key);
}

export function chordFromEvent(e: KeyEventLike, os: OSProfile): Chord | null {
  const key = keyFromEvent(e);
  if (!key) return null;
  const mods: Modifier[] = [];
  if (e.shiftKey) mods.push('Shift');
  if (os === 'mac') {
    if (e.metaKey) mods.push('Cmd');
    if (e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Opt');
  } else {
    if (e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.metaKey) mods.push('Win');
  }
  return { mods: sortMods(mods), key };
}

/** Labels for the on-screen keyboard while the user holds keys (modifiers included). */
export function heldLabelsFromEvent(e: KeyEventLike, os: OSProfile): string[] {
  const chord = chordFromEvent(e, os);
  if (chord) return chordLabels(chord);
  const mods: string[] = [];
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push(os === 'mac' ? 'Cmd' : 'Win');
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push(os === 'mac' ? 'Opt' : 'Alt');
  return mods;
}

// ---------------------------------------------------------------------------------------------
// Reserved chords: the browser or OS handles these before (or instead of) the page.
// ---------------------------------------------------------------------------------------------

const RESERVED: Record<OSProfile, Record<string, string>> = {
  mac: {
    'Cmd+Q': 'quits the browser',
    'Cmd+W': 'closes the browser tab',
    'Cmd+T': 'opens a new browser tab',
    'Cmd+N': 'opens a new browser window',
    'Cmd+Shift+N': 'opens a private browser window',
    'Cmd+Shift+T': 'reopens a closed tab',
    'Cmd+Tab': 'switches applications',
    'Cmd+Space': 'opens Spotlight',
    'Cmd+H': 'hides the browser',
    'Cmd+M': 'minimizes the window',
    'Cmd+Shift+3': 'takes a screenshot',
    'Cmd+Shift+4': 'takes a screenshot',
    'Cmd+Shift+5': 'opens the screenshot tool',
    'Ctrl+Left': 'switches desktop spaces',
    'Ctrl+Right': 'switches desktop spaces',
    'Ctrl+Up': 'opens Mission Control',
    'Ctrl+Down': 'shows application windows',
  },
  win: {
    'Ctrl+W': 'closes the browser tab',
    'Ctrl+T': 'opens a new browser tab',
    'Ctrl+N': 'opens a new browser window',
    'Ctrl+Shift+N': 'opens a private browser window',
    'Ctrl+Shift+T': 'reopens a closed tab',
    'Ctrl+Tab': 'switches browser tabs',
    'Ctrl+Shift+Tab': 'switches browser tabs',
    'Alt+F4': 'closes the window',
    'Alt+Tab': 'switches applications',
    'Ctrl+Shift+Esc': 'opens Task Manager',
  },
};

/** Why a chord cannot be captured by a web page, or null if it can. */
export function reservedReason(input: string | Chord, os: OSProfile): string | null {
  const c = typeof input === 'string' ? parseChord(input) : input;
  if (!c) return null;
  if (os === 'win' && c.mods.includes('Win')) return 'Windows-key shortcuts are handled by the operating system';
  return RESERVED[os][chordToString(c)] ?? null;
}

/**
 * Unbound keys whose browser default would disrupt the simulator (page scroll, history back,
 * Firefox quick-find). These are suppressed while the simulator has keyboard focus.
 */
const DISRUPTIVE_KEYS = new Set(['Space', 'Backspace', 'Up', 'Down', 'Left', 'Right', 'PageUp', 'PageDown', 'Home', 'End', '/', "'"]);
export function isDisruptiveDefault(c: Chord): boolean {
  return c.mods.every((m) => m === 'Shift') && DISRUPTIVE_KEYS.has(c.key);
}
