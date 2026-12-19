import { describe, expect, it } from 'vitest';
import { SHORTCUT_BINDINGS, bindingsFor, BINDINGS_BY_ID } from './bindings';
import { COMMANDS, canRun, getCommand, type CommandContext } from './registry';
import { SOFTWARE_CONFIGS, SOFTWARE_IDS } from './software';
import { buildKeymap, chordMatchesBinding, effectiveChords, resolveChord, searchBindings, validateCustomMapping, withCustomMapping } from './keymap';
import { canonicalChord, chordFromEvent, foreignModifiers, isDisruptiveDefault, KeyEventLike, parseChord, reservedReason } from './keys';
import { buildPracticeQueue, mulberry32, practiceReducer, startSession, summarize } from './practice';
import { createStore, editorReducer, type EditorAction } from '../engine/editorReducer';
import { montageDoc } from '../test/fixtures';
import { getAsset } from '../data/mediaAssets';
import type { OSProfile } from '../types/editor';

const ev = (p: Partial<KeyEventLike>): KeyEventLike => ({ key: '', code: '', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...p });

describe('registry integrity', () => {
  it('every binding points at an executable command (trainer cannot teach what the simulator cannot do)', () => {
    for (const b of SHORTCUT_BINDINGS) {
      const cmd = COMMANDS.get(b.commandId);
      expect(cmd, `${b.id} -> ${b.commandId}`).toBeDefined();
      expect(typeof cmd!.run).toBe('function');
    }
  });

  it('every binding has valid chords for both OSes using only that OS\'s modifiers', () => {
    for (const b of SHORTCUT_BINDINGS) {
      for (const os of ['mac', 'win'] as OSProfile[]) {
        expect(b.keys[os].length, `${b.id} ${os}`).toBeGreaterThan(0);
        for (const k of b.keys[os]) {
          const c = parseChord(k);
          expect(c, `${b.id}: ${k}`).not.toBeNull();
          expect(foreignModifiers(c!, os), `${b.id}: ${k} on ${os}`).toEqual([]);
        }
      }
    }
  });

  it('has unique ids and no chord conflicts within a software version', () => {
    expect(new Set(SHORTCUT_BINDINGS.map((b) => b.id)).size).toBe(SHORTCUT_BINDINGS.length);
    for (const sw of SOFTWARE_IDS) {
      for (const v of SOFTWARE_CONFIGS[sw].versions) {
        for (const os of ['mac', 'win'] as OSProfile[]) {
          const seen = new Map<string, string>();
          for (const b of bindingsFor(sw, v)) {
            for (const c of effectiveChords(b, os)) {
              expect(seen.get(c), `${sw} ${v} ${os}: ${c} used by ${seen.get(c)} and ${b.id}`).toBeUndefined();
              seen.set(c, b.id);
            }
          }
        }
      }
    }
  });

  it('every binding records how it was verified', () => {
    for (const b of SHORTCUT_BINDINGS) expect(b.verification.source.length).toBeGreaterThan(10);
  });

  it('every command runs against a real store without throwing', () => {
    for (const cmd of COMMANDS.values()) {
      let store = createStore(montageDoc());
      let time = 2;
      let rate = 0;
      const ctx: CommandContext = {
        get store() { return store; },
        dispatch: (a: EditorAction) => { store = editorReducer(store, a); },
        transport: { getTime: () => time, getRate: () => rate, play: (r = 1) => { rate = r; }, pause: () => { rate = 0; }, togglePlay: () => { rate = rate ? 0 : 1; }, seek: (t) => { time = t; } },
        source: { asset: { id: 'asset-runner', name: 'r', bin: 'B-Roll', kind: 'video', duration: 7, fps: 24, description: '' }, sourceIn: 0, sourceOut: 2 },
        ui: { zoomToFit: () => {} },
      };
      expect(() => cmd.run(ctx), cmd.id).not.toThrow();
    }
  });
});

describe('chord matching', () => {
  it('requires the OS-correct modifier and rejects extra modifiers', () => {
    const split = BINDINGS_BY_ID.get('dr-split-playhead')!;
    expect(chordMatchesBinding(chordFromEvent(ev({ key: 'b', code: 'KeyB', metaKey: true }), 'mac'), split, 'mac')).toBe(true);
    // Ctrl+B on a Mac is NOT Cmd+B.
    expect(chordMatchesBinding(chordFromEvent(ev({ key: 'b', code: 'KeyB', ctrlKey: true }), 'mac'), split, 'mac')).toBe(false);
    expect(chordMatchesBinding(chordFromEvent(ev({ key: 'b', code: 'KeyB', ctrlKey: true }), 'win'), split, 'win')).toBe(true);
    // Win+B on Windows is not Ctrl+B.
    expect(chordMatchesBinding(chordFromEvent(ev({ key: 'b', code: 'KeyB', metaKey: true }), 'win'), split, 'win')).toBe(false);
    // Extra Shift is a different shortcut.
    expect(chordMatchesBinding(chordFromEvent(ev({ key: 'B', code: 'KeyB', metaKey: true, shiftKey: true }), 'mac'), split, 'mac')).toBe(false);
  });

  it('uses physical keys for punctuation (Shift+[ reports "{") and Option-modified letters', () => {
    expect(canonicalChord('Shift+[')).toBe('Shift+[');
    const c = chordFromEvent(ev({ key: '{', code: 'BracketLeft', shiftKey: true }), 'mac');
    expect(c).toEqual({ mods: ['Shift'], key: '[' });
    // macOS Option+[ produces “ in e.key.
    expect(chordFromEvent(ev({ key: '“', code: 'BracketLeft', altKey: true }), 'mac')).toEqual({ mods: ['Opt'], key: '[' });
    // AZERTY: physical KeyQ prints "a"; we follow the printed letter.
    expect(chordFromEvent(ev({ key: 'a', code: 'KeyQ' }), 'win')).toEqual({ mods: [], key: 'A' });
  });

  it('distinguishes Backspace from forward Delete', () => {
    const km = buildKeymap('davinci', '19', 'win');
    expect(resolveChord(km, chordFromEvent(ev({ key: 'Backspace', code: 'Backspace' }), 'win'))?.id).toBe('dr-lift-delete');
    expect(resolveChord(km, chordFromEvent(ev({ key: 'Delete', code: 'Delete' }), 'win'))?.id).toBe('dr-ripple-delete');
    const mac = buildKeymap('davinci', '19', 'mac');
    expect(resolveChord(mac, chordFromEvent(ev({ key: 'Delete', code: 'Delete' }), 'mac'))).toBeUndefined();
  });

  it('ignores modifier-only key presses', () => {
    expect(chordFromEvent(ev({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }), 'mac')).toBeNull();
  });

  it('flags browser-reserved chords and disruptive defaults', () => {
    expect(reservedReason('Cmd+T', 'mac')).toMatch(/tab/);
    expect(reservedReason('Ctrl+T', 'win')).toMatch(/tab/);
    expect(reservedReason('Cmd+B', 'mac')).toBeNull();
    expect(isDisruptiveDefault(parseChord('Space')!)).toBe(true);
    expect(isDisruptiveDefault(parseChord('Cmd+Left')!)).toBe(false);
  });
});

describe('custom mappings', () => {
  const ctx = (custom = {}) => ({ os: 'mac' as OSProfile, version: '19', custom });

  it('accepts a free chord and makes it the only active chord on that OS', () => {
    const r = validateCustomMapping('dr-split-playhead', 'Cmd+K', ctx());
    expect(r).toEqual({ ok: true, chord: 'Cmd+K' });
    const custom = withCustomMapping({}, 'dr-split-playhead', 'mac', 'Cmd+K');
    const km = buildKeymap('davinci', '19', 'mac', custom);
    expect(km.byChord.get('Cmd+K')?.id).toBe('dr-split-playhead');
    expect(km.byChord.get('Cmd+B')).toBeUndefined();
    // Windows mapping untouched.
    expect(buildKeymap('davinci', '19', 'win', custom).byChord.get('Ctrl+B')?.id).toBe('dr-split-playhead');
  });

  it('rejects conflicts, reserved chords, foreign modifiers and modifier-only input', () => {
    expect(validateCustomMapping('dr-split-playhead', 'Cmd+Z', ctx())).toMatchObject({ ok: false, error: { code: 'conflict', conflictingBindingId: 'dr-undo' } });
    expect(validateCustomMapping('dr-split-playhead', 'Cmd+W', ctx())).toMatchObject({ ok: false, error: { code: 'reserved' } });
    expect(validateCustomMapping('dr-split-playhead', 'Alt+B', ctx())).toMatchObject({ ok: false, error: { code: 'foreign-modifier' } });
    expect(validateCustomMapping('dr-split-playhead', ['Cmd', 'Shift'], ctx())).toMatchObject({ ok: false, error: { code: 'no-key' } });
  });

  it('detects conflicts with other custom mappings and allows re-using a chord freed by a remap', () => {
    const custom = withCustomMapping({}, 'dr-undo', 'mac', 'Cmd+U');
    expect(validateCustomMapping('dr-split-playhead', 'Cmd+Z', ctx(custom)).ok).toBe(true);
    expect(validateCustomMapping('dr-split-playhead', 'Cmd+U', ctx(custom))).toMatchObject({ ok: false, error: { code: 'conflict' } });
  });

  it('reset removes the mapping', () => {
    const custom = withCustomMapping(withCustomMapping({}, 'dr-undo', 'mac', 'Cmd+U'), 'dr-undo', 'mac', null);
    expect(custom).toEqual({});
  });
});

describe('search across all mappings', () => {
  const dr = bindingsFor('davinci', '19');
  it('finds by Windows chord, macOS chord, display form and custom chord', () => {
    expect(searchBindings(dr, 'ctrl+b').map((b) => b.id)).toContain('dr-split-playhead');
    expect(searchBindings(dr, 'Cmd + B').map((b) => b.id)).toContain('dr-split-playhead');
    expect(searchBindings(dr, 'ctrl \\').map((b) => b.id)).toContain('dr-split-playhead');
    expect(searchBindings(dr, 'delete').map((b) => b.id)).toEqual(expect.arrayContaining(['dr-ripple-delete', 'dr-lift-delete']));
    const custom = withCustomMapping({}, 'dr-add-marker', 'mac', 'Cmd+Opt+M');
    expect(searchBindings(dr, 'cmd+opt+m', custom).map((b) => b.id)).toEqual(['dr-add-marker']);
    expect(searchBindings(dr, 'ripple').map((b) => b.id)).toContain('dr-ripple-delete');
    // Modifier queries are exact key searches (no "Undo … step Back" false positive).
    expect(searchBindings(dr, 'ctrl b').map((b) => b.id)).toEqual(['dr-split-playhead']);
  });
});

describe('practice queue and sessions', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({ id: `s${i}` }));

  it('is a permutation and is deterministic for a seed', () => {
    const a = buildPracticeQueue(items, {}, { rng: mulberry32(7) });
    expect(a.map((x) => x.id).sort()).toEqual(items.map((x) => x.id).sort());
    expect(buildPracticeQueue(items, {}, { rng: mulberry32(7) })).toEqual(a);
    expect(buildPracticeQueue(items, {}, { rng: mulberry32(8) })).not.toEqual(a);
  });

  it('is unbiased when all weights are equal (each item leads ~10% of the time)', () => {
    const rng = mulberry32(1);
    const firsts: Record<string, number> = {};
    for (let i = 0; i < 20000; i++) {
      const id = buildPracticeQueue(items, {}, { rng })[0].id;
      firsts[id] = (firsts[id] ?? 0) + 1;
    }
    for (const n of Object.values(firsts)) expect(Math.abs(n / 20000 - 0.1)).toBeLessThan(0.015);
  });

  it('surfaces frequently missed shortcuts first when focusing on misses', () => {
    const stats = { s3: { attempts: 10, correct: 1, totalResponseMs: 20000, missedCount: 9 }, s5: { attempts: 10, correct: 10, totalResponseMs: 5000, missedCount: 0 } };
    const rng = mulberry32(3);
    let s3First = 0;
    for (let i = 0; i < 1000; i++) if (buildPracticeQueue(items, stats, { focusMissed: true, rng })[0].id === 's3') s3First++;
    expect(s3First).toBeGreaterThan(300);
  });

  it('accepts one answer per prompt, re-queues drill misses once, and completes', () => {
    let s = startSession('drill', ['a', 'b'], 0);
    s = practiceReducer(s, { type: 'answer', correct: false, now: 500 });
    s = practiceReducer(s, { type: 'answer', correct: true, now: 600 }); // ignored during feedback
    expect(s.results).toEqual([{ id: 'a', correct: false, skipped: false, ms: 500 }]);
    expect(s.queue).toEqual(['a', 'b', 'a']);
    s = practiceReducer(s, { type: 'next', now: 1000 });
    expect(s.queue[s.index]).toBe('b');
    expect(s.promptStartedAt).toBe(1000);
    s = practiceReducer(s, { type: 'answer', correct: true, now: 1300 });
    s = practiceReducer(s, { type: 'next', now: 1400 });
    s = practiceReducer(s, { type: 'answer', correct: false, now: 1500 }); // second miss of 'a' not re-queued again
    expect(s.queue).toEqual(['a', 'b', 'a']);
    s = practiceReducer(s, { type: 'next', now: 1600 });
    expect(s.phase).toBe('complete');
    expect(summarize(s)).toEqual({ total: 3, correct: 1, accuracy: 33, avgMs: 300 });
  });

  it('test mode does not re-queue; skips count as incorrect', () => {
    let s = startSession('test', ['a', 'b'], 0);
    s = practiceReducer(s, { type: 'skip', now: 100 });
    s = practiceReducer(s, { type: 'next', now: 100 });
    s = practiceReducer(s, { type: 'answer', correct: true, now: 400 });
    s = practiceReducer(s, { type: 'next', now: 400 });
    expect(s.phase).toBe('complete');
    expect(summarize(s)).toMatchObject({ total: 2, correct: 1, accuracy: 50 });
  });
});

describe('context requirements', () => {
  it('reports why a command cannot run', () => {
    const store = createStore(montageDoc());
    const transport = { getTime: () => 100, getRate: () => 0, play() {}, pause() {}, togglePlay() {}, seek() {} };
    expect(canRun(getCommand('edit.deleteRipple'), { store, transport, source: null })).toEqual({ ok: false, reason: 'Select a clip first' });
    expect(canRun(getCommand('edit.splitAtPlayhead'), { store, transport, source: null })).toMatchObject({ ok: false });
    expect(canRun(getCommand('edit.insert'), { store, transport, source: null })).toMatchObject({ ok: false });
    expect(canRun(getCommand('tool.blade'), { store, transport, source: null })).toEqual({ ok: true });
  });
});

describe('keyboard focus filtering', () => {
  it('does not steal keys from text fields but does from sliders and buttons', async () => {
    const { isTypingTarget } = await import('../hooks/useCommandKeyboard');
    const el = (tagName: string, extra: Record<string, unknown> = {}) => ({ tagName, isContentEditable: false, ...extra }) as unknown as EventTarget;
    expect(isTypingTarget(el('INPUT', { type: 'text' }))).toBe(true);
    expect(isTypingTarget(el('INPUT', { type: 'search' }))).toBe(true);
    expect(isTypingTarget(el('TEXTAREA'))).toBe(true);
    expect(isTypingTarget(el('SELECT'))).toBe(true);
    expect(isTypingTarget(el('DIV', { isContentEditable: true }))).toBe(true);
    expect(isTypingTarget(el('INPUT', { type: 'range' }))).toBe(false);
    expect(isTypingTarget(el('BUTTON'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe('source edits only move the playhead when they succeed', () => {
  const city = () => ({ asset: getAsset('asset-city'), sourceIn: 0, sourceOut: 2 });

  function harness(store = createStore(montageDoc()), time = 2, source: CommandContext['source'] = city()) {
    const h = {
      store,
      time,
      seeks: [] as number[],
      dispatched: [] as EditorAction[],
      ctx: null as unknown as CommandContext,
    };
    h.ctx = {
      get store() {
        return h.store;
      },
      dispatch: (a: EditorAction) => {
        h.dispatched.push(a);
        h.store = editorReducer(h.store, a);
      },
      transport: {
        getTime: () => h.time,
        getRate: () => 0,
        play() {},
        pause() {},
        togglePlay() {},
        seek: (t: number) => {
          h.seeks.push(t);
          h.time = t;
        },
      },
      source,
      ui: { zoomToFit() {} },
    };
    return h;
  }

  it('a successful overwrite moves the playhead to the end of the new clip', () => {
    const h = harness();
    expect(getCommand('edit.overwrite').run(h.ctx)).toEqual({ ok: true });
    expect(h.seeks).toEqual([4]);
    expect(h.store.past).toHaveLength(1);
  });

  it('append moves the playhead to the end of the appended clip', () => {
    const h = harness();
    getCommand('edit.append').run(h.ctx);
    expect(h.seeks).toEqual([14]); // montage ends at 12
  });

  it('a locked target track: no edit, no playhead move, the engine reason is reported', () => {
    const h = harness(editorReducer(createStore(montageDoc()), { type: 'toggleTrackFlag', trackId: 'V1', flag: 'locked' }));
    const before = h.store;
    for (const id of ['edit.overwrite', 'edit.insert', 'edit.append'] as const) {
      expect(getCommand(id).run(h.ctx)).toEqual({ ok: false, reason: 'Track V1 is locked' });
    }
    expect(h.seeks).toEqual([]);
    expect(h.time).toBe(2);
    expect(h.dispatched).toEqual([]);
    expect(h.store).toBe(before);
  });

  it('an empty or reversed source range is refused by canRun with a specific reason, and by run itself', () => {
    for (const range of [{ sourceIn: 3, sourceOut: 3 }, { sourceIn: 3, sourceOut: 1 }, { sourceIn: 3, sourceOut: 3 + 1 / 60 }]) {
      const h = harness(undefined, 2, { asset: getAsset('asset-city'), ...range });
      const check = canRun(getCommand('edit.overwrite'), h.ctx);
      expect(check.ok).toBe(false);
      expect(!check.ok && check.reason).toMatch(/range is empty/);
      expect(getCommand('edit.overwrite').run(h.ctx)).toEqual({ ok: false, reason: 'Source In/Out range is empty' });
      expect(h.seeks).toEqual([]);
    }
  });

  it('no source loaded: refused without moving the playhead', () => {
    const h = harness(undefined, 2, null);
    expect(getCommand('edit.insert').run(h.ctx)).toMatchObject({ ok: false });
    expect(canRun(getCommand('edit.insert'), h.ctx)).toEqual({ ok: false, reason: 'Load a clip in the Source Viewer first' });
    expect(h.seeks).toEqual([]);
  });

  it('a mid-drag source edit is judged on the document the reducer will use', () => {
    const h = harness(editorReducer(createStore(montageDoc(), { snapping: false }), { type: 'moveBegin', clipId: 'c1' }));
    h.store = editorReducer(h.store, { type: 'moveUpdate', rawDelta: 30, playhead: 0 });
    expect(getCommand('edit.append').run(h.ctx)).toEqual({ ok: true });
    expect(h.seeks).toEqual([14]); // the drag (which would end at 34 s) was cancelled, not committed
    expect(h.store.gesture).toBeNull();
    expect(h.store.past).toHaveLength(1);
  });
});
