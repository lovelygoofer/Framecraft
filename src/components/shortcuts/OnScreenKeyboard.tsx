import { OSProfile } from '../../types/editor';

interface OnScreenKeyboardProps {
  activeKeys: string[]; // normalized uppercase/label strings e.g. ['Cmd', 'B']
  targetKeys?: string[]; // keys to highlight as hint/learn preview
  osProfile: OSProfile;
  onVirtualKeyPress?: (keyLabel: string) => void;
}

interface KeyDef {
  label: string;
  code: string;
  width?: string;
}

export function OnScreenKeyboard({
  activeKeys,
  targetKeys = [],
  osProfile,
  onVirtualKeyPress,
}: OnScreenKeyboardProps) {
  const modLabel = osProfile === 'mac' ? 'Cmd' : 'Ctrl';
  const altLabel = osProfile === 'mac' ? 'Opt' : 'Alt';

  const rows: KeyDef[][] = [
    [
      { label: 'Esc', code: 'Esc', width: 'w-12' },
      { label: 'F1', code: 'F1' },
      { label: 'F2', code: 'F2' },
      { label: 'F3', code: 'F3' },
      { label: 'F4', code: 'F4' },
      { label: 'F5', code: 'F5' },
      { label: 'F6', code: 'F6' },
      { label: 'F7', code: 'F7' },
      { label: 'F8', code: 'F8' },
      { label: 'F9', code: 'F9' },
      { label: 'F10', code: 'F10' },
      { label: 'F11', code: 'F11' },
      { label: 'F12', code: 'F12' },
    ],
    [
      { label: '1', code: '1' },
      { label: '2', code: '2' },
      { label: '3', code: '3' },
      { label: '4', code: '4' },
      { label: '5', code: '5' },
      { label: '6', code: '6' },
      { label: '7', code: '7' },
      { label: '8', code: '8' },
      { label: '9', code: '9' },
      { label: '0', code: '0' },
      { label: '-', code: '-' },
      { label: '=', code: '=' },
      { label: 'Backspace', code: 'Backspace', width: 'w-24' },
    ],
    [
      { label: 'Tab', code: 'Tab', width: 'w-16' },
      { label: 'Q', code: 'Q' },
      { label: 'W', code: 'W' },
      { label: 'E', code: 'E' },
      { label: 'R', code: 'R' },
      { label: 'T', code: 'T' },
      { label: 'Y', code: 'Y' },
      { label: 'U', code: 'U' },
      { label: 'I', code: 'I' },
      { label: 'O', code: 'O' },
      { label: 'P', code: 'P' },
      { label: '[', code: '[' },
      { label: ']', code: ']' },
      { label: '\\', code: '\\', width: 'w-14' },
    ],
    [
      { label: 'Caps', code: 'Caps', width: 'w-18' },
      { label: 'A', code: 'A' },
      { label: 'S', code: 'S' },
      { label: 'D', code: 'D' },
      { label: 'F', code: 'F' },
      { label: 'G', code: 'G' },
      { label: 'H', code: 'H' },
      { label: 'J', code: 'J' },
      { label: 'K', code: 'K' },
      { label: 'L', code: 'L' },
      { label: ';', code: ';' },
      { label: "'", code: "'" },
      { label: 'Enter', code: 'Enter', width: 'w-22' },
    ],
    [
      { label: 'Shift', code: 'Shift', width: 'w-24' },
      { label: 'Z', code: 'Z' },
      { label: 'X', code: 'X' },
      { label: 'C', code: 'C' },
      { label: 'V', code: 'V' },
      { label: 'B', code: 'B' },
      { label: 'N', code: 'N' },
      { label: 'M', code: 'M' },
      { label: ',', code: ',' },
      { label: '.', code: '.' },
      { label: '/', code: '/' },
      { label: 'Shift', code: 'Shift', width: 'w-24' },
    ],
    [
      { label: osProfile === 'mac' ? 'Ctrl' : 'Ctrl', code: osProfile === 'win' ? 'Ctrl' : 'Control', width: 'w-16' },
      { label: altLabel, code: altLabel, width: 'w-16' },
      { label: modLabel, code: modLabel, width: 'w-20' },
      { label: 'Space', code: 'Space', width: 'flex-1 max-w-[260px]' },
      { label: 'Left', code: 'Left', width: 'w-12' },
      { label: 'Right', code: 'Right', width: 'w-12' },
    ],
  ];

  const isMatch = (list: string[], code: string) =>
    list.some((k) => {
      const n = k.toLowerCase();
      const c = code.toLowerCase();
      if (n === 'cmd' || n === 'ctrl') {
        return c === 'cmd' || c === 'ctrl';
      }
      if (n === 'opt' || n === 'alt') {
        return c === 'opt' || c === 'alt';
      }
      return n === c;
    });

  return (
    <div className="bg-[#141619] border border-[#262930] rounded-lg p-3 select-none overflow-x-auto">
      <div className="min-w-[660px] space-y-1.5">
        {rows.map((row, rIdx) => (
          <div key={rIdx} className="flex items-center justify-center gap-1.5">
            {row.map((keyDef, kIdx) => {
              const pressed = isMatch(activeKeys, keyDef.code);
              const targeted = isMatch(targetKeys, keyDef.code);

              return (
                <button
                  key={`${rIdx}-${kIdx}`}
                  type="button"
                  onClick={() => onVirtualKeyPress?.(keyDef.code)}
                  className={`h-9 ${keyDef.width ?? 'w-10'} px-2 rounded border text-[11px] font-mono font-medium transition-all duration-100 flex items-center justify-center cursor-pointer ${
                    pressed
                      ? 'bg-[#E5734A] border-[#F59E0B] text-[#111214] translate-y-[1px]'
                      : targeted
                        ? 'bg-[#263547] border-[#38BDF8] text-[#E0F2FE]'
                        : 'bg-[#1D2026] border-[#2D323B] text-[#C4C9D4] hover:border-[#444B57] hover:text-white'
                  }`}
                >
                  {keyDef.label}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
