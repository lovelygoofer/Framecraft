/**
 * On-screen keyboard. Key codes are the canonical key names from commands/keys.ts, so a chord
 * string like "Cmd+Shift+L" highlights exactly those caps. Modifier caps follow the selected OS
 * (macOS: Ctrl · Opt · Cmd, Windows: Ctrl · Win · Alt) — Ctrl and Cmd are different keys on a Mac.
 */
import type { OSProfile } from '../../types/editor';

interface OnScreenKeyboardProps {
  /** Canonical key names currently held (e.g. ['Cmd', 'B']). */
  activeKeys: string[];
  /** Canonical key names to hint (learn preview / correct answer). */
  targetKeys?: string[];
  /** Latched modifiers when answering with the mouse. */
  latchedKeys?: string[];
  osProfile: OSProfile;
  onVirtualKeyPress?: (key: string) => void;
}

interface KeyDef {
  label: string;
  code: string;
  width?: string;
}

const k = (code: string, width?: string, label = code): KeyDef => ({ code, width, label });

export function OnScreenKeyboard({ activeKeys, targetKeys = [], latchedKeys = [], osProfile, onVirtualKeyPress }: OnScreenKeyboardProps) {
  const mods: KeyDef[] =
    osProfile === 'mac'
      ? [k('Ctrl', 'w-14', 'Ctrl ⌃'), k('Opt', 'w-14', 'Opt ⌥'), k('Cmd', 'w-16', 'Cmd ⌘')]
      : [k('Ctrl', 'w-14'), k('Win', 'w-12', 'Win'), k('Alt', 'w-14')];

  const rows: KeyDef[][] = [
    [k('Esc', 'w-12'), ...Array.from({ length: 12 }, (_, i) => k(`F${i + 1}`))],
    [...'1234567890'.split('').map((c) => k(c)), k('-'), k('='), k('Backspace', 'w-24', osProfile === 'mac' ? 'Delete ⌫' : 'Backspace')],
    [k('Tab', 'w-16'), ...'QWERTYUIOP'.split('').map((c) => k(c)), k('['), k(']'), k('\\', 'w-14')],
    [k('Caps', 'w-18'), ...'ASDFGHJKL'.split('').map((c) => k(c)), k(';'), k("'"), k('Enter', 'w-22')],
    [k('Shift', 'w-24'), ...'ZXCVBNM'.split('').map((c) => k(c)), k(','), k('.'), k('/'), k('Shift', 'w-24')],
    [...mods, k('Space', 'flex-1 max-w-[260px]'), ...[...mods].reverse().slice(0, 2)],
  ];
  const nav: KeyDef[][] = [
    [k('Delete', 'w-14', osProfile === 'mac' ? 'Del ⌦' : 'Delete'), k('Home', 'w-14'), k('PageUp', 'w-14', 'PgUp')],
    [k('End', 'w-14'), k('PageDown', 'w-14', 'PgDn')],
    [k('Up', 'w-10', '↑')],
    [k('Left', 'w-10', '←'), k('Down', 'w-10', '↓'), k('Right', 'w-10', '→')],
  ];

  const cap = (def: KeyDef, idx: string) => {
    const pressed = activeKeys.includes(def.code);
    const latched = latchedKeys.includes(def.code);
    const targeted = targetKeys.includes(def.code);
    return (
      <button
        key={idx}
        type="button"
        tabIndex={-1}
        aria-label={def.code}
        aria-pressed={pressed || latched}
        onClick={() => onVirtualKeyPress?.(def.code)}
        className={`h-9 ${def.width ?? 'w-10'} px-1.5 rounded border text-[11px] font-mono font-medium transition-all duration-100 flex items-center justify-center cursor-pointer whitespace-nowrap ${
          pressed || latched
            ? 'bg-[#E5734A] border-[#F59E0B] text-[#111214] translate-y-[1px]'
            : targeted
              ? 'bg-[#263547] border-[#38BDF8] text-[#E0F2FE]'
              : 'bg-[#1D2026] border-[#2D323B] text-[#C4C9D4] hover:border-[#444B57] hover:text-white'
        }`}
      >
        {def.label}
      </button>
    );
  };

  return (
    <div className="bg-[#141619] border border-[#262930] rounded-lg p-3 select-none overflow-x-auto">
      <div className="min-w-[860px] flex gap-4 justify-center">
        <div className="space-y-1.5">
          {rows.map((row, r) => (
            <div key={r} className="flex items-center justify-center gap-1.5">
              {row.map((def, i) => cap(def, `${r}-${i}`))}
            </div>
          ))}
        </div>
        <div className="space-y-1.5 flex flex-col justify-between">
          {nav.map((row, r) => (
            <div key={r} className="flex items-center justify-center gap-1.5">
              {row.map((def, i) => cap(def, `n${r}-${i}`))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
