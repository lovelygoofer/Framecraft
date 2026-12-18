/**
 * Shortcut trainer. Consumes the SAME bindings/keymap as the simulator (commands/bindings.ts,
 * commands/keymap.ts), so it can only teach operations the simulator performs.
 *
 * - Answers are matched as OS-specific chords (Cmd ≠ Ctrl on macOS) against effective chords,
 *   including learner custom mappings.
 * - Session state is a pure reducer (commands/practice.ts); the single auto-advance timer lives
 *   in an effect and is cleared on unmount / phase change.
 * - Remapping is validated (modifiers for this OS, reserved browser chords, conflicts).
 */
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { CheckCircle2, Clock, ExternalLink, Keyboard, RotateCcw, Search, Settings2, ShieldCheck, XCircle } from 'lucide-react';
import type { OSProfile, PracticeArea, ShortcutCategory, SoftwareId, UserProgress } from '../types/editor';
import { bindingCategory, bindingDescription, bindingLabel, bindingsFor, BINDINGS_BY_ID, type ShortcutBinding } from '../commands/bindings';
import { chordMatchesBinding, effectiveChords, primaryChord, searchBindings, validateCustomMapping } from '../commands/keymap';
import { chordFromEvent, chordToString, displayChord, heldLabelsFromEvent, isModifierName, isModifierOnlyEvent, parseChord, reservedReason } from '../commands/keys';
import { buildPracticeQueue, currentPromptId, practiceReducer, startSession, summarize, type PracticeMode, type PracticeSession } from '../commands/practice';
import { COMMANDS } from '../commands/registry';
import { SOFTWARE_CONFIGS, SOFTWARE_IDS } from '../commands/software';
import { PROFICIENCY_LABEL, shortcutProficiency } from '../persistence/proficiency';
import { usePracticeTimer } from '../persistence/practiceTime';
import { isTypingTarget } from '../hooks/useCommandKeyboard';
import { OnScreenKeyboard } from './shortcuts/OnScreenKeyboard';

type LabMode = 'learn' | PracticeMode;

export interface ShortcutLabViewProps {
  software: SoftwareId;
  onChangeSoftware: (sw: SoftwareId) => void;
  version: string;
  osProfile: OSProfile;
  onChangeOS: (os: OSProfile) => void;
  progress: UserProgress;
  /** Mount with a new `key` to start in a different mode. */
  initialMode?: LabMode;
  prioritizeMissed?: boolean;
  onRecordAttempt: (bindingId: string, correct: boolean, responseMs: number) => void;
  onSetCustomMapping: (bindingId: string, os: OSProfile, chord: string | null) => void;
  onPracticeTime: (area: PracticeArea, seconds: number) => void;
}

const CATEGORIES: ('All' | ShortcutCategory)[] = ['All', 'Tools & Modes', 'Cutting & Trimming', 'Timeline Navigation', 'Track & View', 'Color & Audio'];
const TEST_SIZE = 10;
const FEEDBACK_MS = { correct: 650, wrong: 1600 };
const EMPTY: PracticeSession = startSession('drill', [], 0);

export function ShortcutLabView(props: ShortcutLabViewProps) {
  const { software, version, osProfile, progress } = props;
  const custom = progress.customMappings;
  const bindings = useMemo(() => bindingsFor(software, version), [software, version]);

  const newQueue = (mode: PracticeMode, focusMissed: boolean) =>
    buildPracticeQueue(bindings, progress.shortcutStats, { focusMissed, size: mode === 'test' ? TEST_SIZE : undefined }).map((b) => b.id);

  const [mode, setMode] = useState<LabMode>(props.initialMode ?? 'learn');
  const [session, dispatch] = useReducer(practiceReducer, EMPTY, () =>
    props.initialMode && props.initialMode !== 'learn' ? startSession(props.initialMode, newQueue(props.initialMode, Boolean(props.prioritizeMissed)), performance.now()) : EMPTY,
  );
  const [category, setCategory] = useState<'All' | ShortcutCategory>('All');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(() => bindings[0]?.id ?? '');
  const [held, setHeld] = useState<string[]>([]);
  const [latched, setLatched] = useState<string[]>([]);
  const [remapId, setRemapId] = useState<string | null>(null);
  const [remapError, setRemapError] = useState<string | null>(null);

  usePracticeTimer('shortcuts', props.onPracticeTime);

  const practicing = mode !== 'learn';
  const promptId = practicing ? currentPromptId(session) : undefined;
  const prompt = promptId ? BINDINGS_BY_ID.get(promptId) : undefined;

  const start = (m: PracticeMode, focusMissed: boolean) => {
    setMode(m);
    setLatched([]);
    setRemapId(null);
    dispatch({ type: 'start', mode: m, queue: newQueue(m, focusMissed), now: performance.now() });
  };

  const changeSoftware = (sw: SoftwareId) => {
    props.onChangeSoftware(sw);
    setMode('learn');
    setRemapId(null);
    dispatch({ type: 'start', mode: 'drill', queue: [], now: 0 });
  };

  // Auto-advance after feedback. The only timer in this view; always cleaned up.
  useEffect(() => {
    if (!practicing || session.phase !== 'feedback') return;
    const ms = session.lastAnswer?.correct ? FEEDBACK_MS.correct : FEEDBACK_MS.wrong;
    const id = window.setTimeout(() => dispatch({ type: 'next', now: performance.now() }), ms);
    return () => window.clearTimeout(id);
  }, [practicing, session.phase, session.index, session.lastAnswer]);

  // Answer handling shared by the physical and on-screen keyboards.
  const answer = (chordString: string | null) => {
    if (!prompt || session.phase !== 'prompt') return;
    const chord = chordString ? parseChord(chordString) : null;
    const correct = chordMatchesBinding(chord, prompt, osProfile, custom);
    props.onRecordAttempt(prompt.id, correct, performance.now() - session.promptStartedAt);
    dispatch({ type: 'answer', correct, now: performance.now() });
    setLatched([]);
  };

  const finishRemap = (chordString: string) => {
    if (!remapId) return;
    const result = validateCustomMapping(remapId, chordString, { os: osProfile, version, custom });
    if (!result.ok) {
      setRemapError(result.error.message);
      return;
    }
    props.onSetCustomMapping(remapId, osProfile, result.chord);
    setRemapId(null);
    setRemapError(null);
  };

  // Physical keyboard. A ref keeps the listener stable while reading the latest state.
  const live = useRef({ answer, finishRemap, remapId, practicing, os: osProfile });
  live.current = { answer, finishRemap, remapId, practicing, os: osProfile };
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.isComposing) return;
      const s = live.current;
      setHeld(heldLabelsFromEvent(e, s.os));
      if (!s.remapId && !s.practicing) return;
      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && s.remapId) {
        e.preventDefault();
        setRemapId(null);
        setRemapError(null);
        return;
      }
      if (isModifierOnlyEvent(e)) return;
      // While answering/remapping, the keystroke belongs to the trainer: block browser defaults
      // (as far as the browser allows — reserved chords like Cmd+T never reach the page).
      e.preventDefault();
      if (e.repeat) return;
      const chord = chordFromEvent(e, s.os);
      if (s.remapId) {
        if (chord) s.finishRemap(chordToString(chord));
      } else s.answer(chord ? chordToString(chord) : null);
    };
    const up = (e: KeyboardEvent) => setHeld(heldLabelsFromEvent(e, live.current.os).filter((k) => isModifierName(k)));
    const clear = () => setHeld([]);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
    };
  }, []);

  // On-screen keyboard: modifiers latch, the first non-modifier completes the chord.
  const onVirtualKey = (key: string) => {
    if (isModifierName(key)) {
      setLatched((l) => (l.includes(key) ? l.filter((x) => x !== key) : [...l, key]));
      return;
    }
    const chord = [...latched, key].join('+');
    if (remapId) {
      setLatched([]);
      finishRemap(chord);
    } else if (practicing) answer(chord);
    else setLatched([]);
  };

  const filtered = useMemo(
    () => searchBindings(bindings, query, custom).filter((b) => category === 'All' || bindingCategory(b) === category),
    [bindings, query, custom, category],
  );
  const learnItem = BINDINGS_BY_ID.get(selectedId)?.software === software ? BINDINGS_BY_ID.get(selectedId)! : bindings[0];
  const chordOf = (b: ShortcutBinding) => primaryChord(b, osProfile, custom);
  const keysOf = (b: ShortcutBinding) => parseChord(chordOf(b)) ? [...parseChord(chordOf(b))!.mods, parseChord(chordOf(b))!.key] : [];
  const summary = summarize(session);

  const targetKeys =
    mode === 'learn' && learnItem ? keysOf(learnItem) : session.phase === 'feedback' && !session.lastAnswer?.correct && prompt ? keysOf(prompt) : [];

  const promptReserved = prompt ? reservedReason(chordOf(prompt), osProfile) : null;

  return (
    <div className="flex-1 overflow-y-auto studio-scroll bg-[#111214]">
      <div className="max-w-[1280px] mx-auto px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#262930]">
          <div>
            <h1 className="text-2xl font-semibold text-[#F3F4F6]">Keyboard Shortcut Studio</h1>
            <p className="text-sm text-[#9AA1AC] mt-1">
              Learn, Drill and timed Test sessions using the exact shortcuts the simulator responds to. Frequently missed shortcuts surface more often.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#181A1E] border border-[#262930] rounded-lg">
              {SOFTWARE_IDS.map((id) => (
                <button key={id} type="button" onClick={() => changeSoftware(id)} aria-pressed={software === id}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${software === id ? 'bg-[#282D37] text-white' : 'text-[#9AA1AC] hover:text-white'}`}>
                  {SOFTWARE_CONFIGS[id].displayName}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#181A1E] border border-[#262930] rounded-lg">
              {(['learn', 'drill', 'test'] as LabMode[]).map((m) => (
                <button key={m} type="button" aria-pressed={mode === m}
                  onClick={() => (m === 'learn' ? setMode('learn') : start(m, m === 'drill'))}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap capitalize ${mode === m ? 'bg-[#E5734A] text-[#111214] font-semibold' : 'text-[#9AA1AC] hover:text-white'}`}>
                  {m}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#181A1E] border border-[#262930] rounded-lg">
              {(['mac', 'win'] as OSProfile[]).map((os) => (
                <button key={os} type="button" onClick={() => props.onChangeOS(os)} aria-pressed={osProfile === os}
                  className={`px-2.5 py-1.5 text-xs font-mono rounded-md cursor-pointer ${osProfile === os ? 'bg-[#282D37] text-white' : 'text-[#9AA1AC]'}`}>
                  {os === 'mac' ? 'macOS' : 'Windows'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {practicing && (
          <section className="bg-[#181A1E] border border-[#262930] rounded-lg p-6 space-y-5">
            {session.phase === 'complete' ? (
              <div className="text-center py-6 space-y-4">
                <h2 className="text-2xl font-semibold text-[#F3F4F6]">{mode === 'test' ? 'Timed Test Complete' : 'Drill Round Complete'}</h2>
                <div className="flex items-center justify-center gap-8 text-sm">
                  <Stat label="Accuracy" value={`${summary.accuracy}%`} color="#22C55E" />
                  <Stat label="Score" value={`${summary.correct} / ${summary.total}`} color="#F3F4F6" />
                  <Stat label="Avg Response" value={`${summary.avgMs} ms`} color="#7CC4FA" />
                </div>
                <div className="pt-2 flex items-center justify-center gap-3">
                  <button type="button" onClick={() => start(mode, false)} className="px-4 py-2 text-xs font-semibold bg-[#E5734A] hover:bg-[#EE845E] text-[#111214] rounded-md cursor-pointer">
                    {mode === 'test' ? 'Retake Test' : 'New Drill Round'}
                  </button>
                  <button type="button" onClick={() => start('drill', true)} className="px-4 py-2 text-xs font-medium bg-[#252932] hover:bg-[#323743] text-white rounded-md cursor-pointer">
                    Drill Missed Shortcuts
                  </button>
                </div>
              </div>
            ) : prompt ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="text-xs text-[#9AA1AC] flex items-center gap-2">
                    <span className="font-semibold text-[#E5734A]">{mode === 'test' ? 'Timed Assessment' : 'Muscle-Memory Drill'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Prompt {session.index + 1} of {session.queue.length}</span>
                    <span aria-hidden="true">·</span>
                    <span>{bindingCategory(prompt)}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[#9AA1AC]">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Press the keys, or click keycaps below ({osProfile === 'mac' ? 'macOS' : 'Windows'} layout)</span>
                  </div>
                </div>
                <div className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-semibold text-[#F3F4F6]">{bindingLabel(prompt)}</h2>
                    <p className="text-sm text-[#9AA1AC] mt-1">{bindingDescription(prompt)}</p>
                    {promptReserved && session.phase === 'prompt' && (
                      <p className="mt-2 text-xs text-[#FCD34D]">The browser reserves this shortcut ({promptReserved}); answer with the on-screen keyboard.</p>
                    )}
                    {latched.length > 0 && <div className="mt-2 text-xs font-mono text-[#7CC4FA]">Holding: {latched.join(' + ')} + …</div>}
                  </div>
                  <div className="flex items-center gap-3 shrink-0" aria-live="polite">
                    {session.phase === 'feedback' && session.lastAnswer ? (
                      <div className={`px-4 py-2 rounded-md border flex items-center gap-2 text-xs font-semibold ${session.lastAnswer.correct ? 'bg-[#132A1E] border-[#22C55E] text-[#86EFAC]' : 'bg-[#2C1618] border-[#EF4444] text-[#FCA5A5]'}`}>
                        {session.lastAnswer.correct ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                        {session.lastAnswer.correct
                          ? `Correct · ${displayChord(chordOf(prompt))} (${session.lastAnswer.ms} ms)`
                          : `${session.lastAnswer.skipped ? 'Skipped' : 'Not quite'} · expected ${displayChord(chordOf(prompt))}${mode === 'drill' ? ' — it will come back soon' : ''}`}
                      </div>
                    ) : (
                      <button type="button" onClick={() => {
                        props.onRecordAttempt(prompt.id, false, performance.now() - session.promptStartedAt);
                        dispatch({ type: 'skip', now: performance.now() });
                      }} className="px-3 py-1.5 text-xs text-[#9AA1AC] hover:text-white bg-[#232730] rounded-md cursor-pointer">
                        Skip (counts as missed)
                      </button>
                    )}
                  </div>
                </div>
              </>
            ) : null}
          </section>
        )}

        {mode === 'learn' && learnItem && (
          <section className="bg-[#181A1E] border border-[#262930] rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs text-[#9AA1AC] flex items-center gap-2">
                <span>{bindingCategory(learnItem)}</span>
                <span aria-hidden="true">·</span>
                <span>{SOFTWARE_CONFIGS[software].displayName} {version}</span>
              </div>
              <h2 className="text-xl font-semibold text-[#F3F4F6]">{bindingLabel(learnItem)}</h2>
              <p className="text-sm text-[#C4C9D4]">{bindingDescription(learnItem)}</p>
              <p className="text-xs text-[#8B929E] pt-1">Interface response: {COMMANDS.get(learnItem.commandId)?.visualEffect}</p>
              <VerificationNote binding={learnItem} />
            </div>
            <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
              <div className="text-lg font-mono font-semibold text-[#E5734A] bg-[#111214] border border-[#2D323B] px-4 py-2 rounded-md">
                {displayChord(chordOf(learnItem))}
              </div>
              {effectiveChords(learnItem, osProfile, custom).length > 1 && (
                <div className="text-[11px] text-[#8B929E]">also {effectiveChords(learnItem, osProfile, custom).slice(1).map((c) => displayChord(c)).join(' · ')}</div>
              )}
              <button type="button" onClick={() => start('drill', false)} className="text-xs text-[#7CC4FA] hover:underline cursor-pointer">
                Practice in Drill Mode
              </button>
            </div>
          </section>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#9AA1AC]">
            <span className="flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5" />
              Interactive Keyboard Monitor
            </span>
            <span>
              {remapId ? 'Press the new key combination (Esc to cancel)…' : mode === 'learn' ? 'Blue keys show the selected shortcut' : 'Orange keys show your live input'}
            </span>
          </div>
          <OnScreenKeyboard activeKeys={held} latchedKeys={latched} targetKeys={targetKeys} osProfile={osProfile} onVirtualKeyPress={onVirtualKey} />
        </div>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((cat) => (
                <button key={cat} type="button" onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${category === cat ? 'bg-[#262B35] text-[#F3F4F6]' : 'text-[#8B929E] hover:text-[#E6E8EC]'}`}>
                  {cat}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input type="text" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search shortcuts"
                placeholder="Search actions or keys (e.g. ctrl b, ⌘⇧L)"
                className="w-full bg-[#181A1E] border border-[#262930] rounded-md pl-9 pr-3 py-1.5 text-xs text-[#E6E8EC] placeholder:text-[#6B7280] focus:outline-none focus:border-[#E5734A]" />
            </div>
          </div>

          {remapError && (
            <div role="alert" className="px-3 py-2 text-xs rounded border border-[#EF4444]/60 bg-[#2C1618] text-[#FCA5A5]">{remapError}</div>
          )}

          <div className="bg-[#181A1E] border border-[#262930] rounded-lg divide-y divide-[#23262E]">
            {filtered.length === 0 && <div className="px-4 py-6 text-xs text-[#8B929E] text-center">No shortcuts match “{query}”.</div>}
            {filtered.map((item) => {
              const stats = progress.shortcutStats[item.id];
              const accuracy = stats && stats.attempts > 0 ? Math.round((stats.correct / stats.attempts) * 100) : null;
              const isRemapping = remapId === item.id;
              const isCustom = Boolean(custom[item.id]?.[osProfile]);
              return (
                <div key={item.id} onClick={() => { setSelectedId(item.id); if (mode !== 'learn') setMode('learn'); }}
                  className={`px-4 py-3 flex flex-wrap items-center justify-between gap-4 transition-colors cursor-pointer ${selectedId === item.id ? 'bg-[#20242C]' : 'hover:bg-[#1C1F25]'}`}>
                  <div className="min-w-[220px] flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[#F3F4F6]">{bindingLabel(item)}</span>
                      {isCustom && <span className="text-[11px] text-[#7CC4FA]">Custom</span>}
                      <span className="text-[10px] text-[#8B929E]">{PROFICIENCY_LABEL[shortcutProficiency(stats)]}</span>
                    </div>
                    <p className="text-xs text-[#9AA1AC] mt-0.5">{bindingDescription(item)}</p>
                  </div>
                  <div className="flex items-center gap-5 shrink-0">
                    {accuracy !== null && (
                      <div className="text-right text-xs font-mono tabular-nums">
                        <span className={accuracy >= 80 ? 'text-[#22C55E]' : 'text-[#F59E0B]'}>{accuracy}% acc</span>
                        {stats.missedCount > 0 && <span className="text-[#8B929E] ml-2">· {stats.missedCount} missed</span>}
                      </div>
                    )}
                    <span className="font-mono text-xs font-semibold text-[#E6E8EC] bg-[#111214] border border-[#2D323B] px-3 py-1.5 rounded min-w-[110px] text-center">
                      {isRemapping ? 'Press keys…' : displayChord(chordOf(item))}
                    </span>
                    <div className="flex items-center gap-1">
                      {item.customizable !== false && (
                        <button type="button" title={isRemapping ? 'Cancel remapping' : `Customize (${osProfile === 'mac' ? 'macOS' : 'Windows'})`}
                          aria-label={`Customize ${bindingLabel(item)}`}
                          onClick={(e) => { e.stopPropagation(); setRemapError(null); setLatched([]); setRemapId(isRemapping ? null : item.id); }}
                          className={`p-1.5 rounded cursor-pointer ${isRemapping ? 'text-[#E5734A]' : 'text-[#8B929E] hover:text-white'}`}>
                          <Settings2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {isCustom && (
                        <button type="button" title="Reset to default" aria-label={`Reset ${bindingLabel(item)}`}
                          onClick={(e) => { e.stopPropagation(); props.onSetCustomMapping(item.id, osProfile, null); }}
                          className="p-1.5 text-[#8B929E] hover:text-white rounded cursor-pointer">
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div>
      <div className="text-[#9AA1AC] text-xs">{label}</div>
      <div className="text-2xl font-mono font-semibold tabular-nums mt-1" style={{ color }}>{value}</div>
    </div>
  );
}

function VerificationNote({ binding }: { binding: ShortcutBinding }) {
  const v = binding.verification;
  const label = v.status === 'vendor-doc' ? 'Verified against vendor documentation' : v.status === 'vendor-web' ? 'Verified against vendor website' : 'Community-sourced (not yet verified against vendor docs)';
  return (
    <p className="text-[11px] text-[#7A818E] flex items-center gap-1 pt-1" title={v.source}>
      <ShieldCheck className={`w-3 h-3 ${v.status === 'community' ? 'text-[#F59E0B]' : 'text-[#22C55E]'}`} />
      {label}
      {v.url && (
        <a href={v.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[#7CC4FA] hover:underline" onClick={(e) => e.stopPropagation()}>
          source <ExternalLink className="w-2.5 h-2.5" />
        </a>
      )}
    </p>
  );
}
