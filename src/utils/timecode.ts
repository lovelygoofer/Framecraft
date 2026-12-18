import { OSProfile, ShortcutItem } from '../types/editor';

export const TIMELINE_FPS = 24;

export function formatTimecode(seconds: number, baseHour = 1): string {
  const safeSeconds = Math.max(0, seconds);
  const totalFrames = Math.round(safeSeconds * TIMELINE_FPS);
  const frames = totalFrames % TIMELINE_FPS;
  const totalSec = Math.floor(totalFrames / TIMELINE_FPS);
  const secs = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const mins = totalMin % 60;
  const hours = baseHour + Math.floor(totalMin / 60);

  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
}

export function formatDurationShort(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = (safe % 60).toFixed(1).padStart(4, '0');
  return mins > 0 ? `${mins}:${secs}` : `${safe.toFixed(1)}s`;
}

export function formatKeyCombo(keys: string[], os: OSProfile): string {
  return keys
    .map((k) => {
      if (k === 'Cmd' && os === 'win') return 'Ctrl';
      if (k === 'Opt' && os === 'win') return 'Alt';
      return k;
    })
    .join(' + ');
}

export function matchesKeyboardEvent(
  e: KeyboardEvent,
  shortcut: ShortcutItem,
  customKeys?: string[],
  os: OSProfile = 'mac'
): boolean {
  const keys = customKeys && customKeys.length > 0 ? customKeys : os === 'mac' ? shortcut.macKeys : shortcut.winKeys;
  const normalized = keys.map((k) => k.toLowerCase());

  const wantsMod = normalized.includes('cmd') || normalized.includes('ctrl');
  const wantsShift = normalized.includes('shift');
  const wantsAlt = normalized.includes('opt') || normalized.includes('alt');

  const hasMod = e.metaKey || e.ctrlKey;
  if (wantsMod !== hasMod) return false;
  if (wantsShift !== e.shiftKey) return false;
  if (wantsAlt !== e.altKey) return false;

  const primary = normalized.find(
    (k) => !['cmd', 'ctrl', 'shift', 'opt', 'alt'].includes(k)
  );
  if (!primary) return false;

  const pressedKey = e.key.toLowerCase();
  const pressedCode = e.code.toLowerCase();

  if (primary === 'space') return pressedCode === 'space' || pressedKey === ' ';
  if (primary === 'backspace') return pressedKey === 'backspace' || pressedKey === 'delete';
  if (primary === 'left') return pressedKey === 'arrowleft';
  if (primary === 'right') return pressedKey === 'arrowright';
  if (primary === 'up') return pressedKey === 'arrowup';
  if (primary === 'down') return pressedKey === 'arrowdown';
  if (primary === '=') return pressedKey === '=' || pressedKey === '+';
  if (primary === '-') return pressedKey === '-' || pressedKey === '_';
  if (primary === '\\') return pressedKey === '\\' || pressedCode === 'backslash';

  if (/^f\d+$/.test(primary)) {
    return pressedKey === primary;
  }

  return pressedKey === primary || pressedCode === `key${primary}` || pressedCode === `digit${primary}`;
}
