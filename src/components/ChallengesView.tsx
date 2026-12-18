import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { EDITING_CHALLENGES } from '../data/challenges';
import { ChallengeCategory, EditingChallenge, UserProgress } from '../types/editor';

interface ChallengesViewProps {
  progress: UserProgress;
  onStartChallenge: (challenge: EditingChallenge) => void;
}

const CATEGORIES: ('All' | ChallengeCategory)[] = [
  'All',
  'Basic Editing',
  'Storytelling & Pacing',
  'Audio',
  'Visual Editing',
  'Advanced Techniques',
];

export function ChallengesView({ progress, onStartChallenge }: ChallengesViewProps) {
  const [category, setCategory] = useState<'All' | ChallengeCategory>('All');

  const filtered = useMemo(
    () =>
      EDITING_CHALLENGES.filter((c) => (category === 'All' ? true : c.category === category)),
    [category]
  );

  const completedCount = Object.keys(progress.completedChallenges).length;

  return (
    <div className="flex-1 overflow-y-auto studio-scroll bg-[#111214]">
      <div className="max-w-[1280px] mx-auto px-6 py-6 space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#262930]">
          <div>
            <h1 className="text-2xl font-semibold text-[#F3F4F6]">Practical Editing Challenges</h1>
            <p className="text-sm text-[#9AA1AC] mt-1">
              Apply cuts, audio ducking, titles, color grading, and keyframes directly on live timelines with automated verification.
            </p>
          </div>
          <div className="text-xs font-mono tabular-nums text-[#C4C9D4]">
            Completed {completedCount} / {EDITING_CHALLENGES.length} assignments
          </div>
        </div>

        {/* Category Filter Tabs */}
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

        {/* Challenge Cards */}
        <div className="grid md:grid-cols-2 gap-4">
          {filtered.map((ch) => {
            const completion = progress.completedChallenges[ch.id];
            return (
              <article
                key={ch.id}
                className="bg-[#16181C] border border-[#262930] rounded-lg p-5 flex flex-col justify-between gap-4 hover:border-[#3A3F4A] transition-colors"
              >
                <div className="space-y-2.5">
                  {/* Quiet unboxed metadata line */}
                  <div className="flex items-center justify-between gap-2 text-xs text-[#8B929E]">
                    <div className="flex items-center gap-2">
                      <span>{ch.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>Level {ch.level}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ch.difficulty}</span>
                    </div>
                    {completion ? (
                      <span className="flex items-center gap-1 text-[#22C55E] font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Passed ({completion.score}%)
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 font-mono tabular-nums">
                        <Clock className="w-3.5 h-3.5" />
                        {ch.estimatedMinutes} min
                      </span>
                    )}
                  </div>

                  <h2 className="text-lg font-semibold text-[#F3F4F6]">{ch.title}</h2>
                  <p className="text-sm text-[#C4C9D4] leading-relaxed">{ch.objective}</p>

                  <div className="pt-1 space-y-1 text-xs text-[#9AA1AC]">
                    <div>
                      <span className="text-[#D1D5DB] font-medium">Target: </span>
                      {ch.referenceSummary}
                    </div>
                    <div className="font-mono text-[11px] text-[#7CC4FA]">
                      Shortcuts: {ch.requiredShortcuts.join(' · ')}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[#23262E] flex items-center justify-between gap-4">
                  <span className="text-xs text-[#8B929E] font-mono tabular-nums">
                    {ch.criteria.length} verification checks
                  </span>
                  <button
                    type="button"
                    onClick={() => onStartChallenge(ch)}
                    className="px-4 py-2 text-xs font-semibold bg-[#E5734A] hover:bg-[#EE845E] text-[#111214] rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {completion ? 'Practise Again' : 'Open Challenge'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
