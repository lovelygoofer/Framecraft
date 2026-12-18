import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, CircleAlert, HelpCircle, RotateCcw } from 'lucide-react';
import type { EditingChallenge } from '../../types/editor';
import type { EvaluationResult } from '../../challenges/evaluator';

interface Props {
  challenge: EditingChallenge;
  evaluation: EvaluationResult | null;
  onVerify: () => void;
  onReset: () => void;
  onExit: () => void;
}

export function ChallengeStrip({ challenge, evaluation, onVerify, onReset, onExit }: Props) {
  const [showHints, setShowHints] = useState(false);
  const [showReference, setShowReference] = useState(false);
  const btn = 'px-3 py-1.5 text-xs font-medium text-[#D1D5DB] bg-[#242830] hover:bg-[#2D323C] rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap';

  return (
    <div className="px-4 py-2.5 bg-[#1A1E24] border-b border-[#2D323B] shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-xs text-[#9AA1AC] mb-0.5">
            <span className="font-semibold text-[#E5734A]">Active Challenge</span>
            <span aria-hidden="true">·</span>
            <span>{challenge.category}</span>
            <span aria-hidden="true">·</span>
            <span>{challenge.title}</span>
          </div>
          <p className="text-sm text-[#E6E8EC]">{challenge.objective}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={() => setShowHints((h) => !h)} className={btn}>
            <HelpCircle className="w-3.5 h-3.5" />
            {showHints ? 'Hide Hints' : 'Hints'}
            {showHints ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
          <button type="button" onClick={() => setShowReference((r) => !r)} className={btn}>
            {showReference ? 'Hide Target' : 'Reference Target'}
          </button>
          <button type="button" onClick={onReset} className={btn}>
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
          <button type="button" onClick={onVerify} className="px-4 py-1.5 text-xs font-semibold text-[#111214] bg-[#22C55E] hover:bg-[#34D399] rounded-md cursor-pointer whitespace-nowrap">
            Verify Solution
          </button>
          <button type="button" onClick={onExit} className="px-2.5 py-1.5 text-xs text-[#9AA1AC] hover:text-white cursor-pointer whitespace-nowrap">
            Exit
          </button>
        </div>
      </div>

      {showHints && (
        <div className="mt-2.5 pt-2.5 border-t border-[#2A2F38] grid md:grid-cols-3 gap-3 text-xs text-[#C4C9D4]">
          {challenge.hints.map((hint, idx) => (
            <div key={idx} className="bg-[#131519] border border-[#262930] rounded p-2.5">
              <span className="font-mono text-[#E5734A] mr-1.5">0{idx + 1}.</span>
              {hint}
            </div>
          ))}
        </div>
      )}
      {showReference && (
        <div className="mt-2.5 pt-2.5 border-t border-[#2A2F38] flex flex-wrap items-center justify-between gap-4 text-xs text-[#D1D5DB]">
          <div>
            <span className="font-semibold text-[#F3F4F6]">Expected Result: </span>
            {challenge.referenceSummary}
          </div>
          <div className="text-[#9AA1AC]">Recommended: {challenge.requiredShortcuts.join(' · ')}</div>
        </div>
      )}
      {evaluation && (
        <div className="mt-2.5 pt-2.5 border-t border-[#2A2F38] flex flex-wrap items-start justify-between gap-4" aria-live="polite">
          <ul className="flex flex-wrap items-start gap-x-4 gap-y-1.5">
            {evaluation.results.map((r) => (
              <li key={r.id} className="flex items-start gap-1.5 text-xs max-w-[22rem]">
                {r.passed ? <CheckCircle2 className="w-4 h-4 text-[#22C55E] shrink-0" /> : <CircleAlert className="w-4 h-4 text-[#F59E0B] shrink-0" />}
                <span>
                  <span className={r.passed ? 'text-[#D1FAE5]' : 'text-[#FDE68A]'}>{r.label}</span>
                  {!r.passed && r.detail && <span className="block text-[11px] text-[#9AA1AC]">{r.detail}</span>}
                </span>
              </li>
            ))}
          </ul>
          <span className={`text-xs font-semibold ${evaluation.passed ? 'text-[#22C55E]' : 'text-[#F59E0B]'}`}>
            {evaluation.passed ? `PASSED · ${evaluation.score}%` : `INCOMPLETE · ${evaluation.score}% · adjust and re-verify`}
          </span>
        </div>
      )}
    </div>
  );
}
