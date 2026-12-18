import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Keyboard,
  RotateCcw,
  Search,
  Settings2,
  XCircle,
} from 'lucide-react';
import { SHORTCUT_LIBRARY } from '../data/shortcuts';
import { OSProfile, ShortcutCategory, ShortcutItem, SoftwareId, UserProgress } from '../types/editor';
import { formatKeyCombo, matchesKeyboardEvent } from '../utils/timecode';
import { OnScreenKeyboard } from './shortcuts/OnScreenKeyboard';

type LabMode = 'learn' | 'drill' | 'test';

interface ShortcutLabViewProps {
  software: SoftwareId;
  onChangeSoftware: (sw: SoftwareId) => void;
  osProfile: OSProfile;
  onChangeOS: (os: OSProfile) => void;
  progress: UserProgress;
  initialMode?: LabMode;
  prioritizeMissed?: boolean;
  onRecordAttempt: (shortcutId: string, isCorrect: boolean, responseMs: number) => void;
  onSaveCustomMapping: (shortcutId: string, keys: string[]) => void;
}

const CATEGORIES: ('All' | ShortcutCategory)[] = [
  'All',
  'Tools & Modes',
  'Cutting & Trimming',
  'Timeline Navigation',
  'Track & View',
  'Color & Audio',
];

export function ShortcutLabView({
  software,
  onChangeSoftware,
  osProfile,
  onChangeOS,
  progress,
  initialMode = 'learn',
  prioritizeMissed = false,
  onRecordAttempt,
  onSaveCustomMapping,
}: ShortcutLabViewProps) {
  const [mode, setMode] = useState<LabMode>(initialMode);
  const [category, setCategory] = useState<'All' | ShortcutCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLearnId, setSelectedLearnId] = useState<string>(SHORTCUT_LIBRARY[0].id);

  // Keyboard visual state
  const [pressedKeys, setPressedKeys] = useState<string[]>([]);
  const [remappingId, setRemappingId] = useState<string | null>(null);

  // Drill & Test state
  const [drillQueue, setDrillQueue] = useState<ShortcutItem[]>([]);
  const [drillIndex, setDrillIndex] = useState(0);
  const [questionStartMs, setQuestionStartMs] = useState<number>(() => performance.now());
  const [feedback, setFeedback] = useState<{
    status: 'correct' | 'wrong';
    message: string;
    responseMs: number;
  } | null>(null);
  const [virtualBuffer, setVirtualBuffer] = useState<string[]>([]);
  const [testResults, setTestResults] = useState<{
    total: number;
    correct: number;
    avgMs: number;
  } | null>(null);

  const testScoresRef = useRef<{ correct: boolean; ms: number }[]>([]);

  const softwareShortcuts = useMemo(
    () => SHORTCUT_LIBRARY.filter((s) => s.software === software),
    [software]
  );

  const filteredShortcuts = useMemo(() => {
    return softwareShortcuts.filter((s) => {
      if (category !== 'All' && s.category !== category) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return (
          s.action.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q) ||
          s.macKeys.join(' ').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [softwareShortcuts, category, searchQuery]);

  const getEffectiveKeys = (item: ShortcutItem): string[] => {
    const custom = progress.customMappings[item.id];
    if (custom) return osProfile === 'mac' ? custom.macKeys : custom.winKeys;
    return osProfile === 'mac' ? item.macKeys : item.winKeys;
  };

  // Build weighted Drill / Test Queue prioritizing frequently missed shortcuts
  const startSession = (targetMode: 'drill' | 'test', focusMissed = false) => {
    setMode(targetMode);
    setFeedback(null);
    setTestResults(null);
    setVirtualBuffer([]);
    testScoresRef.current = [];

    const pool = [...softwareShortcuts];
    pool.sort((a, b) => {
      const missA = progress.shortcutStats[a.id]?.missedCount ?? 0;
      const missB = progress.shortcutStats[b.id]?.missedCount ?? 0;
      if (focusMissed || missA !== missB) return missB - missA;
      return Math.random() - 0.5;
    });

    const queue = targetMode === 'test' ? pool.slice(0, Math.min(10, pool.length)) : pool;
    setDrillQueue(queue);
    setDrillIndex(0);
    setQuestionStartMs(performance.now());
  };

  useEffect(() => {
    if (initialMode === 'drill' || initialMode === 'test') {
      startSession(initialMode, prioritizeMissed);
    } else {
      setMode('learn');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMode, prioritizeMissed, software]);

  const currentPrompt = drillQueue[drillIndex] ?? softwareShortcuts[0];

  const advanceQuestion = () => {
    setFeedback(null);
    setVirtualBuffer([]);
    if (drillIndex + 1 >= drillQueue.length) {
      if (mode === 'test') {
        const list = testScoresRef.current;
        const correct = list.filter((x) => x.correct).length;
        const avgMs =
          list.length > 0 ? Math.round(list.reduce((a, b) => a + b.ms, 0) / list.length) : 0;
        setTestResults({ total: list.length, correct, avgMs });
        return;
      }
      startSession('drill', true);
      return;
    }
    setDrillIndex((i) => i + 1);
    setQuestionStartMs(performance.now());
  };

  const evaluateAnswer = (isCorrect: boolean, shortcut: ShortcutItem) => {
    const elapsed = Math.round(performance.now() - questionStartMs);
    onRecordAttempt(shortcut.id, isCorrect, elapsed);
    const expectedStr = formatKeyCombo(getEffectiveKeys(shortcut), osProfile);

    if (mode === 'test') {
      testScoresRef.current.push({ correct: isCorrect, ms: elapsed });
    }

    setFeedback({
      status: isCorrect ? 'correct' : 'wrong',
      message: isCorrect
        ? `Correct · ${expectedStr} (${elapsed} ms)`
        : `Expected ${expectedStr}`,
      responseMs: elapsed,
    });

    window.setTimeout(() => {
      advanceQuestion();
    }, isCorrect ? 650 : 1200);
  };

  // Physical Keyboard Listener
  useEffect(() => {
    const formatEventKeys = (e: KeyboardEvent): string[] => {
      const list: string[] = [];
      if (e.metaKey || e.ctrlKey) list.push(osProfile === 'mac' ? 'Cmd' : 'Ctrl');
      if (e.shiftKey) list.push('Shift');
      if (e.altKey) list.push(osProfile === 'mac' ? 'Opt' : 'Alt');
      const k = e.key;
      if (!['Meta', 'Control', 'Shift', 'Alt'].includes(k)) {
        list.push(k === ' ' ? 'Space' : k.length === 1 ? k.toUpperCase() : k);
      }
      return list;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;

      const list = formatEventKeys(e);
      setPressedKeys(list);

      // Remapping mode
      if (remappingId) {
        e.preventDefault();
        if (!['Meta', 'Control', 'Shift', 'Alt'].includes(e.key)) {
          onSaveCustomMapping(remappingId, list);
          setRemappingId(null);
        }
        return;
      }

      if ((mode === 'drill' || mode === 'test') && currentPrompt && !feedback && !testResults) {
        if (['Meta', 'Control', 'Shift', 'Alt'].includes(e.key)) return;
        e.preventDefault();

        const customKeys = progress.customMappings[currentPrompt.id]
          ? osProfile === 'mac'
            ? progress.customMappings[currentPrompt.id].macKeys
            : progress.customMappings[currentPrompt.id].winKeys
          : undefined;

        const isCorrect = matchesKeyboardEvent(e, currentPrompt, customKeys, osProfile);
        evaluateAnswer(isCorrect, currentPrompt);
      }
    };

    const handleKeyUp = () => {
      setPressedKeys([]);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, currentPrompt, feedback, testResults, remappingId, osProfile, progress.customMappings]);

  const handleVirtualKey = (keyLabel: string) => {
    setPressedKeys([keyLabel]);
    window.setTimeout(() => setPressedKeys([]), 220);

    if ((mode !== 'drill' && mode !== 'test') || !currentPrompt || feedback || testResults) return;

    const isModifier = ['Cmd', 'Ctrl', 'Shift', 'Opt', 'Alt'].includes(keyLabel);
    const nextBuf = isModifier
      ? virtualBuffer.includes(keyLabel)
        ? virtualBuffer
        : [...virtualBuffer, keyLabel]
      : [...virtualBuffer, keyLabel];

    if (isModifier) {
      setVirtualBuffer(nextBuf);
      return;
    }

    const expected = getEffectiveKeys(currentPrompt).map((k) => k.toLowerCase());
    const actual = nextBuf.map((k) => k.toLowerCase());
    const isCorrect =
      expected.length === actual.length && expected.every((k) => actual.includes(k));
    evaluateAnswer(isCorrect, currentPrompt);
  };

  const selectedLearnItem =
    softwareShortcuts.find((s) => s.id === selectedLearnId) ?? softwareShortcuts[0];

  return (
    <div className="flex-1 overflow-y-auto studio-scroll bg-[#111214]">
      <div className="max-w-[1280px] mx-auto px-6 py-6 space-y-6">
        {/* Top Control Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#262930]">
          <div>
            <h1 className="text-2xl font-semibold text-[#F3F4F6]">Keyboard Shortcut Studio</h1>
            <p className="text-sm text-[#9AA1AC] mt-1">
              Build muscle memory with Learn, Drill, and timed Test sessions. Frequently missed shortcuts automatically surface first.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Software Selector */}
            <div className="flex items-center gap-1 p-1 bg-[#181A1E] border border-[#262930] rounded-lg">
              {(
                [
                  { id: 'davinci', label: 'DaVinci Resolve' },
                  { id: 'after-effects', label: 'After Effects' },
                  { id: 'capcut', label: 'CapCut' },
                ] as { id: SoftwareId; label: string }[]
              ).map((sw) => (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => onChangeSoftware(sw.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                    software === sw.id ? 'bg-[#282D37] text-white' : 'text-[#9AA1AC] hover:text-white'
                  }`}
                >
                  {sw.label}
                </button>
              ))}
            </div>

            {/* Mode Switcher */}
            <div className="flex items-center gap-1 p-1 bg-[#181A1E] border border-[#262930] rounded-lg">
              <button
                type="button"
                onClick={() => setMode('learn')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  mode === 'learn' ? 'bg-[#E5734A] text-[#111214] font-semibold' : 'text-[#9AA1AC] hover:text-white'
                }`}
              >
                Learn
              </button>
              <button
                type="button"
                onClick={() => startSession('drill', true)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  mode === 'drill' ? 'bg-[#E5734A] text-[#111214] font-semibold' : 'text-[#9AA1AC] hover:text-white'
                }`}
              >
                Drill
              </button>
              <button
                type="button"
                onClick={() => startSession('test', false)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  mode === 'test' ? 'bg-[#E5734A] text-[#111214] font-semibold' : 'text-[#9AA1AC] hover:text-white'
                }`}
              >
                Test
              </button>
            </div>

            {/* OS Toggle */}
            <div className="flex items-center gap-1 p-1 bg-[#181A1E] border border-[#262930] rounded-lg">
              <button
                type="button"
                onClick={() => onChangeOS('mac')}
                className={`px-2.5 py-1.5 text-xs font-mono rounded-md cursor-pointer ${
                  osProfile === 'mac' ? 'bg-[#282D37] text-white' : 'text-[#9AA1AC]'
                }`}
              >
                macOS
              </button>
              <button
                type="button"
                onClick={() => onChangeOS('win')}
                className={`px-2.5 py-1.5 text-xs font-mono rounded-md cursor-pointer ${
                  osProfile === 'win' ? 'bg-[#282D37] text-white' : 'text-[#9AA1AC]'
                }`}
              >
                Windows
              </button>
            </div>
          </div>
        </div>

        {/* Active Practice Stage (Drill / Test OR Learn Showcase) */}
        {(mode === 'drill' || mode === 'test') && currentPrompt && (
          <section className="bg-[#181A1E] border border-[#262930] rounded-lg p-6 space-y-5">
            {testResults ? (
              <div className="text-center py-6 space-y-4">
                <h2 className="text-2xl font-semibold text-[#F3F4F6]">Timed Test Complete</h2>
                <div className="flex items-center justify-center gap-8 text-sm">
                  <div>
                    <div className="text-[#9AA1AC] text-xs">Accuracy</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-[#22C55E] mt-1">
                      {Math.round((testResults.correct / Math.max(1, testResults.total)) * 100)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[#9AA1AC] text-xs">Score</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-[#F3F4F6] mt-1">
                      {testResults.correct} / {testResults.total}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#9AA1AC] text-xs">Avg Response</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-[#7CC4FA] mt-1">
                      {testResults.avgMs} ms
                    </div>
                  </div>
                </div>
                <div className="pt-2 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => startSession('test', false)}
                    className="px-4 py-2 text-xs font-semibold bg-[#E5734A] hover:bg-[#EE845E] text-[#111214] rounded-md cursor-pointer"
                  >
                    Retake Test
                  </button>
                  <button
                    type="button"
                    onClick={() => startSession('drill', true)}
                    className="px-4 py-2 text-xs font-medium bg-[#252932] hover:bg-[#323743] text-white rounded-md cursor-pointer"
                  >
                    Drill Missed Shortcuts
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="text-xs text-[#9AA1AC] flex items-center gap-2">
                    <span className="font-semibold text-[#E5734A]">
                      {mode === 'test' ? 'Timed Assessment' : 'Active Muscle-Memory Drill'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Prompt {drillIndex + 1} of {drillQueue.length}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{currentPrompt.category}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[#9AA1AC]">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Press physical keys or click keycaps below</span>
                  </div>
                </div>

                <div className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-2xl font-semibold text-[#F3F4F6]">
                      {currentPrompt.action}
                    </h2>
                    <p className="text-sm text-[#9AA1AC] mt-1">{currentPrompt.description}</p>
                    {virtualBuffer.length > 0 && (
                      <div className="mt-2 text-xs font-mono text-[#7CC4FA]">
                        Buffer: {virtualBuffer.join(' + ')} + ...
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {feedback ? (
                      <div
                        className={`px-4 py-2 rounded-md border flex items-center gap-2 text-xs font-semibold ${
                          feedback.status === 'correct'
                            ? 'bg-[#132A1E] border-[#22C55E] text-[#86EFAC]'
                            : 'bg-[#2C1618] border-[#EF4444] text-[#FCA5A5]'
                        }`}
                      >
                        {feedback.status === 'correct' ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : (
                          <XCircle className="w-4 h-4" />
                        )}
                        {feedback.message}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => advanceQuestion()}
                        className="px-3 py-1.5 text-xs text-[#9AA1AC] hover:text-white bg-[#232730] rounded-md cursor-pointer"
                      >
                        Skip Prompt
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {mode === 'learn' && selectedLearnItem && (
          <section className="bg-[#181A1E] border border-[#262930] rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs text-[#9AA1AC] flex items-center gap-2">
                <span>{selectedLearnItem.category}</span>
                <span aria-hidden="true">·</span>
                <span>{selectedLearnItem.software === 'davinci' ? 'DaVinci Resolve' : selectedLearnItem.software}</span>
              </div>
              <h2 className="text-xl font-semibold text-[#F3F4F6]">{selectedLearnItem.action}</h2>
              <p className="text-sm text-[#C4C9D4]">{selectedLearnItem.description}</p>
              <p className="text-xs text-[#8B929E] pt-1">
                Interface response: {selectedLearnItem.visualEffect}
              </p>
            </div>
            <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
              <div className="text-lg font-mono font-semibold text-[#E5734A] bg-[#111214] border border-[#2D323B] px-4 py-2 rounded-md">
                {formatKeyCombo(getEffectiveKeys(selectedLearnItem), osProfile)}
              </div>
              <button
                type="button"
                onClick={() => startSession('drill', false)}
                className="text-xs text-[#7CC4FA] hover:underline cursor-pointer"
              >
                Practice this in Drill Mode
              </button>
            </div>
          </section>
        )}

        {/* Interactive On-Screen Keyboard */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#9AA1AC]">
            <span className="flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5" />
              Interactive Keyboard Monitor
            </span>
            <span>
              {remappingId
                ? 'Press any new key combination to save custom binding (Esc to cancel)...'
                : mode === 'learn'
                  ? 'Highlighted blue keys show the selected shortcut'
                  : 'Orange keys flash your live keyboard input'}
            </span>
          </div>
          <OnScreenKeyboard
            activeKeys={pressedKeys}
            targetKeys={
              mode === 'learn' && selectedLearnItem
                ? getEffectiveKeys(selectedLearnItem)
                : feedback?.status === 'wrong' && currentPrompt
                  ? getEffectiveKeys(currentPrompt)
                  : []
            }
            osProfile={osProfile}
            onVirtualKeyPress={handleVirtualKey}
          />
        </div>

        {/* Searchable Shortcut Library */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    category === cat
                      ? 'bg-[#262B35] text-[#F3F4F6]'
                      : 'text-[#8B929E] hover:text-[#E6E8EC]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter actions or keys..."
                className="w-full bg-[#181A1E] border border-[#262930] rounded-md pl-9 pr-3 py-1.5 text-xs text-[#E6E8EC] placeholder:text-[#6B7280] focus:outline-none focus:border-[#E5734A]"
              />
            </div>
          </div>

          <div className="bg-[#181A1E] border border-[#262930] rounded-lg divide-y divide-[#23262E]">
            {filteredShortcuts.map((item) => {
              const stats = progress.shortcutStats[item.id];
              const accuracy =
                stats && stats.attempts > 0
                  ? Math.round((stats.correct / stats.attempts) * 100)
                  : null;
              const isSelected = selectedLearnId === item.id;
              const isRemapping = remappingId === item.id;
              const effectiveKeys = getEffectiveKeys(item);
              const isCustomized = Boolean(progress.customMappings[item.id]);

              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedLearnId(item.id)}
                  className={`px-4 py-3 flex flex-wrap items-center justify-between gap-4 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#20242C]' : 'hover:bg-[#1C1F25]'
                  }`}
                >
                  <div className="min-w-[220px] flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[#F3F4F6]">{item.action}</span>
                      {isCustomized && (
                        <span className="text-[11px] text-[#7CC4FA]">Custom binding</span>
                      )}
                    </div>
                    <p className="text-xs text-[#9AA1AC] mt-0.5">{item.description}</p>
                  </div>

                  <div className="flex items-center gap-5 shrink-0">
                    {accuracy !== null && (
                      <div className="text-right text-xs font-mono tabular-nums">
                        <span className={accuracy >= 80 ? 'text-[#22C55E]' : 'text-[#F59E0B]'}>
                          {accuracy}% acc
                        </span>
                        {stats.missedCount > 0 && (
                          <span className="text-[#8B929E] ml-2">· {stats.missedCount} missed</span>
                        )}
                      </div>
                    )}

                    <span className="font-mono text-xs font-semibold text-[#E6E8EC] bg-[#111214] border border-[#2D323B] px-3 py-1.5 rounded min-w-[110px] text-center">
                      {isRemapping ? 'Press keys...' : formatKeyCombo(effectiveKeys, osProfile)}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRemappingId(isRemapping ? null : item.id);
                        }}
                        title="Customize shortcut mapping"
                        className="p-1.5 text-[#8B929E] hover:text-white rounded cursor-pointer"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                      </button>
                      {isCustomized && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSaveCustomMapping(item.id, []);
                          }}
                          title="Reset to default shortcut"
                          className="p-1.5 text-[#8B929E] hover:text-white rounded cursor-pointer"
                        >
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
