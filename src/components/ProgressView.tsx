import { useMemo, useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { EDITING_CHALLENGES } from '../data/challenges';
import { VISUAL_DEMONSTRATIONS } from '../data/demonstrations';
import { SHORTCUT_LIBRARY } from '../data/shortcuts';
import { ChallengeCategory, UserProgress } from '../types/editor';
import { formatKeyCombo } from '../utils/timecode';

interface ProgressViewProps {
  progress: UserProgress;
  onDrillMissed: () => void;
  onResetProgress: () => void;
}

const SKILL_CATEGORIES: ChallengeCategory[] = [
  'Basic Editing',
  'Storytelling & Pacing',
  'Audio',
  'Visual Editing',
  'Advanced Techniques',
];

export function ProgressView({ progress, onDrillMissed, onResetProgress }: ProgressViewProps) {
  const [confirmReset, setConfirmReset] = useState(false);

  const shortcutMetrics = useMemo(() => {
    const entries = Object.values(progress.shortcutStats);
    const totalAttempts = entries.reduce((sum, s) => sum + s.attempts, 0);
    const totalCorrect = entries.reduce((sum, s) => sum + s.correct, 0);
    const totalMs = entries.reduce((sum, s) => sum + s.totalResponseMs, 0);

    const accuracy = totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : 0;
    const avgMs = totalAttempts > 0 ? Math.round(totalMs / totalAttempts) : 0;
    return { totalAttempts, totalCorrect, accuracy, avgMs };
  }, [progress.shortcutStats]);

  const missedShortcuts = useMemo(() => {
    return SHORTCUT_LIBRARY.map((item) => {
      const st = progress.shortcutStats[item.id];
      return {
        item,
        missed: st?.missedCount ?? 0,
        attempts: st?.attempts ?? 0,
        accuracy: st && st.attempts > 0 ? Math.round((st.correct / st.attempts) * 100) : null,
      };
    })
      .filter((x) => x.missed > 0)
      .sort((a, b) => b.missed - a.missed)
      .slice(0, 6);
  }, [progress.shortcutStats]);

  const completedChallengesCount = Object.keys(progress.completedChallenges).length;
  const completedDemosCount = progress.completedDemos.length;

  const overallPercent = useMemo(() => {
    const totalItems = EDITING_CHALLENGES.length + VISUAL_DEMONSTRATIONS.length;
    const doneItems = completedChallengesCount + completedDemosCount;
    return Math.round((doneItems / Math.max(1, totalItems)) * 100);
  }, [completedChallengesCount, completedDemosCount]);

  return (
    <div className="flex-1 overflow-y-auto studio-scroll bg-[#111214]">
      <div className="max-w-[1280px] mx-auto px-6 py-6 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#262930]">
          <div>
            <h1 className="text-2xl font-semibold text-[#F3F4F6]">Learning Progress & Proficiency</h1>
            <p className="text-sm text-[#9AA1AC] mt-1">
              Track shortcut speed, accuracy, completed workflows, and skill mastery across editing categories.
            </p>
          </div>

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="px-3 py-1.5 text-xs text-[#9AA1AC] hover:text-white border border-[#262930] rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Progress
            </button>
          ) : (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[#FCA5A5]">Clear all stats?</span>
              <button
                type="button"
                onClick={() => {
                  onResetProgress();
                  setConfirmReset(false);
                }}
                className="px-3 py-1 bg-[#DC2626] text-white font-semibold rounded cursor-pointer"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2.5 py-1 bg-[#242830] text-[#D1D5DB] rounded cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {/* 4-Column KPI Strip */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#16181C] border border-[#262930] rounded-lg p-4">
            <div className="text-xs text-[#8B929E]">Overall Curriculum</div>
            <div className="text-3xl font-mono font-semibold tabular-nums text-[#F3F4F6] mt-1">
              {overallPercent}%
            </div>
            <div className="text-xs text-[#9AA1AC] mt-1">
              {completedDemosCount} demos · {completedChallengesCount} challenges
            </div>
          </div>

          <div className="bg-[#16181C] border border-[#262930] rounded-lg p-4">
            <div className="text-xs text-[#8B929E]">Shortcut Accuracy</div>
            <div className="text-3xl font-mono font-semibold tabular-nums text-[#22C55E] mt-1">
              {shortcutMetrics.totalAttempts > 0 ? `${shortcutMetrics.accuracy}%` : '—'}
            </div>
            <div className="text-xs text-[#9AA1AC] mt-1 font-mono tabular-nums">
              {shortcutMetrics.totalCorrect} / {shortcutMetrics.totalAttempts} drills correct
            </div>
          </div>

          <div className="bg-[#16181C] border border-[#262930] rounded-lg p-4">
            <div className="text-xs text-[#8B929E]">Avg Response Time</div>
            <div className="text-3xl font-mono font-semibold tabular-nums text-[#7CC4FA] mt-1">
              {shortcutMetrics.totalAttempts > 0 ? `${shortcutMetrics.avgMs} ms` : '—'}
            </div>
            <div className="text-xs text-[#9AA1AC] mt-1">Muscle-memory latency</div>
          </div>

          <div className="bg-[#16181C] border border-[#262930] rounded-lg p-4">
            <div className="text-xs text-[#8B929E]">Challenges Completed</div>
            <div className="text-3xl font-mono font-semibold tabular-nums text-[#E5734A] mt-1">
              {completedChallengesCount} / {EDITING_CHALLENGES.length}
            </div>
            <div className="text-xs text-[#9AA1AC] mt-1">Hands-on timeline tasks</div>
          </div>
        </div>

        {/* Two-Column Breakdown */}
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Skill Category Proficiency */}
          <section className="lg:col-span-6 bg-[#16181C] border border-[#262930] rounded-lg p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#F3F4F6]">Technique Proficiency by Category</h2>
            <div className="space-y-3.5">
              {SKILL_CATEGORIES.map((cat) => {
                const catChallenges = EDITING_CHALLENGES.filter((c) => c.category === cat);
                const catDone = catChallenges.filter(
                  (c) => Boolean(progress.completedChallenges[c.id])
                ).length;
                const pct =
                  catChallenges.length > 0 ? Math.round((catDone / catChallenges.length) * 100) : 0;

                return (
                  <div key={cat} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#D1D5DB] font-medium">{cat}</span>
                      <span className="font-mono tabular-nums text-[#9AA1AC]">
                        {catDone} / {catChallenges.length} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 bg-[#111214] border border-[#262930] rounded overflow-hidden">
                      <div
                        className="h-full bg-[#E5734A] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Frequently Missed Shortcuts */}
          <section className="lg:col-span-6 bg-[#16181C] border border-[#262930] rounded-lg p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-[#F3F4F6]">
                  Frequently Missed Shortcuts
                </h2>
                {missedShortcuts.length > 0 && (
                  <button
                    type="button"
                    onClick={onDrillMissed}
                    className="px-3 py-1.5 text-xs font-semibold bg-[#E5734A] hover:bg-[#EE845E] text-[#111214] rounded-md flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    Drill Weak Keys
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {missedShortcuts.length === 0 ? (
                <div className="py-8 text-center text-sm text-[#8B929E]">
                  No missed shortcuts recorded yet. Run a Shortcut Drill or Test session to track weak muscle-memory keys.
                </div>
              ) : (
                <div className="divide-y divide-[#23262E]">
                  {missedShortcuts.map(({ item, missed, accuracy }) => (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                      <div>
                        <div className="text-[#F3F4F6] font-medium">{item.action}</div>
                        <div className="text-[#8B929E]">{item.category}</div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                        <span className="text-[#F59E0B]">{missed} missed</span>
                        <span className="text-[#9AA1AC]">{accuracy}%</span>
                        <span className="px-2 py-1 bg-[#111214] border border-[#2D323B] rounded text-[#E6E8EC]">
                          {formatKeyCombo(
                            progress.osProfile === 'mac' ? item.macKeys : item.winKeys,
                            progress.osProfile
                          )}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Software Readiness Summary */}
        <section className="bg-[#16181C] border border-[#262930] rounded-lg p-5">
          <h2 className="text-base font-semibold text-[#F3F4F6] mb-3">Software Readiness</h2>
          <div className="grid md:grid-cols-3 gap-4 text-xs">
            <div className="p-3.5 bg-[#111214] border border-[#262930] rounded-md space-y-1">
              <div className="font-semibold text-[#F3F4F6] text-sm">DaVinci Resolve 19</div>
              <div className="text-[#22C55E]">Primary Edit Page Simulator · Full Curriculum</div>
              <p className="text-[#9AA1AC] pt-1">
                {completedChallengesCount} of {EDITING_CHALLENGES.length} editing challenges completed.
              </p>
            </div>
            <div className="p-3.5 bg-[#111214] border border-[#262930] rounded-md space-y-1">
              <div className="font-semibold text-[#F3F4F6] text-sm">Adobe After Effects</div>
              <div className="text-[#7CC4FA]">Composition Layout & Shortcut Drills Ready</div>
              <p className="text-[#9AA1AC] pt-1">
                Layer split, Position/Scale keyframe shortcuts, and trim drills supported.
              </p>
            </div>
            <div className="p-3.5 bg-[#111214] border border-[#262930] rounded-md space-y-1">
              <div className="font-semibold text-[#F3F4F6] text-sm">CapCut Desktop</div>
              <div className="text-[#7CC4FA]">Magnetic Track & Shortcut Drills Ready</div>
              <p className="text-[#9AA1AC] pt-1">
                Split, Select, and Play/Pause workflow bindings active in Simulator & Shortcut Lab.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
