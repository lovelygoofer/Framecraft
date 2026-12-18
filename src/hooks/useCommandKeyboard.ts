/**
 * Global keyboard → command dispatch for the simulator.
 *
 * - Resolves the physical chord (OS-aware) against the effective keymap (defaults + custom).
 * - Ignores typing in inputs/textareas/selects/contentEditable and IME composition.
 * - Bound chords always preventDefault (so Cmd+B does not open bookmarks, Space does not scroll).
 *   Unbound chords whose browser default would disrupt editing (Space, arrows, Backspace…) are
 *   also suppressed while the simulator is active. Browser-reserved chords (Cmd/Ctrl+T/W/N…)
 *   cannot be intercepted; their commands remain available from the toolbar.
 * - Key auto-repeat only re-triggers commands marked `repeatable`.
 */
import { useEffect, useRef } from 'react';
import type { OSProfile } from '../types/editor';
import { chordFromEvent, isDisruptiveDefault, isModifierOnlyEvent, type Chord } from '../commands/keys';
import { resolveChord, type Keymap } from '../commands/keymap';
import type { ShortcutBinding } from '../commands/bindings';
import { COMMANDS } from '../commands/registry';

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!target || !(target as HTMLElement).tagName) return false;
  const el = target as HTMLElement;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    // Sliders/checkboxes don't take text: let editing shortcuts through, but not arrows (they adjust the control).
    return !['range', 'checkbox', 'radio', 'button', 'submit'].includes(type);
  }
  return false;
}

export interface CommandKeyboardOptions {
  keymap: Keymap;
  os: OSProfile;
  enabled: boolean;
  onBinding: (binding: ShortcutBinding, chord: Chord) => void;
  /** Escape is reserved for cancelling an in-progress drag. */
  onEscape?: () => void;
}

export function useCommandKeyboard(opts: CommandKeyboardOptions): void {
  const ref = useRef(opts);
  ref.current = opts;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const { keymap, os, enabled, onBinding, onEscape } = ref.current;
      if (!enabled || e.defaultPrevented || e.isComposing || isModifierOnlyEvent(e)) return;
      if (isTypingTarget(e.target)) return;
      const isRange = (e.target as HTMLInputElement | null)?.type === 'range';
      if (e.key === 'Escape' && onEscape) {
        onEscape();
        return;
      }
      const chord = chordFromEvent(e, os);
      if (!chord) return;
      if (isRange && ['Left', 'Right', 'Up', 'Down', 'Home', 'End', 'PageUp', 'PageDown'].includes(chord.key)) return;
      const binding = resolveChord(keymap, chord);
      if (binding) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat && !COMMANDS.get(binding.commandId)?.repeatable) return;
        onBinding(binding, chord);
      } else if (isDisruptiveDefault(chord)) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
