import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  ArrowRight,
  Eye,
} from 'lucide-react';
import { VISUAL_DEMONSTRATIONS } from '../data/demonstrations';
import { UserProgress, VisualDemonstration } from '../types/editor';
import { formatTimecode } from '../utils/timecode';

interface DemonstrationsViewProps {
  progress: UserProgress;
  onToggleSkipIntro: () => void;
  onMarkDemoCompleted: (demoId: string) => void;
  onPracticeInSimulator: (demo: VisualDemonstration) => void;
}

type CompareMode = 'walkthrough' | 'original' | 'final';

export function DemonstrationsView({
  progress,
  onToggleSkipIntro,
  onMarkDemoCompleted,
  onPracticeInSimulator,
}: DemonstrationsViewProps) {
  const visibleDemos = progress.skipIntro
    ? VISUAL_DEMONSTRATIONS.filter((d) => d.level >= 3)
    : VISUAL_DEMONSTRATIONS;

  const [selectedId, setSelectedId] = useState<string>(visibleDemos[0]?.id ?? VISUAL_DEMONSTRATIONS[0].id);
  const [stepIdx, setStepIdx] = useState(0);
  const [autoPlay, setAutoPlay] = useState(false);
  const [compareMode, setCompareMode] = useState<CompareMode>('walkthrough');

  const activeDemo =
    visibleDemos.find((d) => d.id === selectedId) ?? visibleDemos[0] ?? VISUAL_DEMONSTRATIONS[0];
  const currentStep = activeDemo.steps[stepIdx] ?? activeDemo.steps[0];

  useEffect(() => {
    setStepIdx(0);
    setAutoPlay(false);
    setCompareMode('walkthrough');
  }, [activeDemo.id]);

  useEffect(() => {
    if (!autoPlay) return;
    const timer = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev + 1 >= activeDemo.steps.length) {
          setAutoPlay(false);
          onMarkDemoCompleted(activeDemo.id);
          return prev;
        }
        return prev + 1;
      });
    }, 2800);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPlay, activeDemo.id, activeDemo.steps.length]);

  const zoneActive = (zone: string) => currentStep.highlightZone === zone;

  return (
    <div className="flex-1 overflow-y-auto studio-scroll bg-[#111214]">
      <div className="max-w-[1320px] mx-auto px-6 py-6 space-y-6">
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#262930]">
          <div>
            <h1 className="text-2xl font-semibold text-[#F3F4F6]">Visual Workflow Demonstrations</h1>
            <p className="text-sm text-[#9AA1AC] mt-1">
              Observe real editing techniques with visible keystrokes and interface highlights, then load the exact sequence into the simulator.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#C4C9D4] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={progress.skipIntro}
              onChange={onToggleSkipIntro}
              className="accent-[#E5734A] rounded cursor-pointer"
            />
            Skip introductory levels (Levels 1–2)
          </label>
        </div>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Left Lesson List */}
          <aside className="lg:col-span-4 space-y-2">
            {visibleDemos.map((demo) => {
              const isSelected = demo.id === activeDemo.id;
              const isDone = progress.completedDemos.includes(demo.id);
              return (
                <button
                  key={demo.id}
                  type="button"
                  onClick={() => setSelectedId(demo.id)}
                  className={`w-full text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#1D2026] border-[#E5734A]'
                      : 'bg-[#16181C] border-[#262930] hover:border-[#3A3F4A]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-[#8B929E] mb-1">
                    <span>{demo.levelTitle}</span>
                    {isDone && (
                      <span className="flex items-center gap-1 text-[#22C55E]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Watched
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-[#F3F4F6]">{demo.title}</div>
                  <div className="text-xs text-[#9AA1AC] mt-1 line-clamp-2">{demo.summary}</div>
                </button>
              );
            })}
          </aside>

          {/* Right Interactive Demo Stage */}
          <section className="lg:col-span-8 bg-[#16181C] border border-[#262930] rounded-lg overflow-hidden">
            {/* Stage Header */}
            <div className="p-4 border-b border-[#262930] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs text-[#9AA1AC]">
                  {activeDemo.levelTitle} · {activeDemo.durationLabel}
                </div>
                <h2 className="text-lg font-semibold text-[#F3F4F6] mt-0.5">{activeDemo.title}</h2>
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#111214] border border-[#262930] rounded-md">
                {(
                  [
                    { id: 'walkthrough', label: 'Screen Walkthrough' },
                    { id: 'original', label: 'Original Footage' },
                    { id: 'final', label: 'Expected Final' },
                  ] as { id: CompareMode; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCompareMode(tab.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                      compareMode === tab.id
                        ? 'bg-[#282D37] text-white'
                        : 'text-[#8B929E] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Stage Canvas */}
            <div className="p-4 space-y-4">
              {compareMode === 'walkthrough' ? (
                <div className="bg-[#111214] border border-[#262930] rounded-lg p-3 space-y-3">
                  {/* Simulated DaVinci Interface Schematic highlighting active UI zone */}
                  <div className="grid grid-cols-12 gap-2 h-56">
                    {/* Media Pool Zone */}
                    <div
                      className={`col-span-3 rounded border p-2 flex flex-col justify-between transition-all ${
                        zoneActive('media-pool')
                          ? 'border-[#E5734A] bg-[#E5734A]/10 ring-1 ring-[#E5734A]'
                          : 'border-[#252830] bg-[#16181C]'
                      }`}
                    >
                      <span className="text-[11px] font-medium text-[#9AA1AC]">Media Pool</span>
                      <div className="space-y-1.5">
                        <div className="h-6 rounded bg-[#22262E] border border-[#2E333E]" />
                        <div className="h-6 rounded bg-[#22262E] border border-[#2E333E]" />
                        <div className="h-6 rounded bg-[#22262E] border border-[#2E333E]" />
                      </div>
                    </div>

                    {/* Source + Program Viewers */}
                    <div className="col-span-6 grid grid-cols-2 gap-2">
                      <div
                        className={`rounded border p-2 flex flex-col justify-between overflow-hidden relative ${
                          zoneActive('source-viewer')
                            ? 'border-[#E5734A] ring-1 ring-[#E5734A]'
                            : 'border-[#252830] bg-black'
                        }`}
                      >
                        <span className="text-[10px] font-mono text-[#9AA1AC] z-10">Source</span>
                        <img
                          src={activeDemo.previewImage}
                          alt="Source preview"
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover opacity-65"
                        />
                        <span className="text-[10px] font-mono text-white z-10 bg-black/60 px-1.5 py-0.5 rounded self-start">
                          I / O Marks
                        </span>
                      </div>

                      <div
                        className={`rounded border p-2 flex flex-col justify-between overflow-hidden relative ${
                          zoneActive('program-viewer')
                            ? 'border-[#E5734A] ring-1 ring-[#E5734A]'
                            : 'border-[#252830] bg-black'
                        }`}
                      >
                        <span className="text-[10px] font-mono text-[#E5734A] z-10">
                          Program · {formatTimecode(currentStep.playheadTarget)}
                        </span>
                        <img
                          src={
                            stepIdx === activeDemo.steps.length - 1
                              ? activeDemo.finalPreviewImage
                              : activeDemo.previewImage
                          }
                          alt="Program preview"
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover opacity-80"
                        />
                        <span className="text-[10px] text-white z-10 bg-black/65 px-1.5 py-0.5 rounded truncate">
                          {currentStep.previewNote}
                        </span>
                      </div>
                    </div>

                    {/* Inspector Zone */}
                    <div
                      className={`col-span-3 rounded border p-2 flex flex-col justify-between transition-all ${
                        zoneActive('inspector')
                          ? 'border-[#E5734A] bg-[#E5734A]/10 ring-1 ring-[#E5734A]'
                          : 'border-[#252830] bg-[#16181C]'
                      }`}
                    >
                      <span className="text-[11px] font-medium text-[#9AA1AC]">Inspector</span>
                      <div className="space-y-2">
                        <div className="h-2 rounded bg-[#2B303B]" />
                        <div className="h-2 rounded bg-[#2B303B] w-4/5" />
                        <div className="h-2 rounded bg-[#E5734A]/70 w-3/5" />
                      </div>
                    </div>
                  </div>

                  {/* Toolbar Strip Highlight */}
                  <div
                    className={`h-8 rounded border px-3 flex items-center justify-between text-[11px] transition-all ${
                      zoneActive('toolbar')
                        ? 'border-[#E5734A] bg-[#E5734A]/10 text-[#F3F4F6]'
                        : 'border-[#252830] bg-[#16181C] text-[#8B929E]'
                    }`}
                  >
                    <span>Edit Toolbar · Select (A) · Trim (T) · Blade (B) · Snapping (N)</span>
                    <span className="font-mono text-[#E5734A]">{currentStep.targetControlLabel}</span>
                  </div>

                  {/* Timeline Zone Highlight */}
                  <div
                    className={`h-20 rounded border p-2 relative overflow-hidden transition-all ${
                      zoneActive('timeline')
                        ? 'border-[#E5734A] bg-[#E5734A]/5 ring-1 ring-[#E5734A]'
                        : 'border-[#252830] bg-[#15171B]'
                    }`}
                  >
                    <div className="flex gap-1 h-7 mt-2">
                      <div className="flex-1 bg-[#1B2C3E] border border-[#3B82F6] rounded px-2 flex items-center text-[10px] text-[#E6E8EC]">
                        V1 · Primary Clip
                      </div>
                      {stepIdx >= 1 && (
                        <div className="w-1/3 bg-[#1B2C3E] border border-[#3B82F6] rounded px-2 flex items-center text-[10px] text-[#E6E8EC]">
                          Segment B
                        </div>
                      )}
                    </div>
                    <div className="flex gap-1 h-6 mt-1">
                      <div className="flex-1 bg-[#173329] border border-[#10B981] rounded px-2 flex items-center text-[10px] text-[#A7F3D0]">
                        A1 · Audio Track
                      </div>
                    </div>
                    {/* Animated Playhead */}
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-[#E5734A] transition-all duration-300"
                      style={{
                        left: `${Math.min(90, Math.max(8, (currentStep.playheadTarget / 8) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="bg-[#111214] border border-[#262930] rounded-lg overflow-hidden">
                  <div className="aspect-video relative bg-black">
                    <img
                      src={
                        compareMode === 'original'
                          ? activeDemo.previewImage
                          : activeDemo.finalPreviewImage
                      }
                      alt={compareMode === 'original' ? 'Original footage' : 'Final expected frame'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-4">
                      <div className="flex items-center gap-2 text-xs text-[#E5734A] font-medium">
                        <Eye className="w-3.5 h-3.5" />
                        {compareMode === 'original' ? 'Original Unedited Footage' : 'Expected Final Output'}
                      </div>
                      <p className="text-sm text-[#F3F4F6] mt-1">
                        {compareMode === 'original'
                          ? activeDemo.originalSummary
                          : activeDemo.finalSummary}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Active Step Explanation + Keystroke Callout */}
              <div className="bg-[#111214] border border-[#262930] rounded-lg p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-xs font-mono text-[#E5734A]">
                    Step {stepIdx + 1} of {activeDemo.steps.length} · Focus: {currentStep.targetControlLabel}
                  </div>
                  <h3 className="text-base font-semibold text-[#F3F4F6]">{currentStep.title}</h3>
                  <p className="text-sm text-[#C4C9D4] leading-relaxed">
                    {currentStep.explanation}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {currentStep.keystroke.map((k, idx) => (
                    <span
                      key={idx}
                      className="px-3 py-1.5 bg-[#1D2026] border border-[#363C48] rounded font-mono text-xs font-semibold text-[#F3F4F6]"
                    >
                      {k}
                    </span>
                  ))}
                </div>
              </div>

              {/* Footer Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAutoPlay(false);
                      setStepIdx((i) => Math.max(0, i - 1));
                    }}
                    disabled={stepIdx === 0}
                    className="px-3 py-1.5 text-xs bg-[#22262E] hover:bg-[#2C313B] disabled:opacity-40 text-[#E6E8EC] rounded-md flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => setAutoPlay((p) => !p)}
                    className="px-3 py-1.5 text-xs bg-[#22262E] hover:bg-[#2C313B] text-[#E6E8EC] rounded-md flex items-center gap-1.5 cursor-pointer"
                  >
                    {autoPlay ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Pause Demo
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Auto Play
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAutoPlay(false);
                      if (stepIdx + 1 >= activeDemo.steps.length) {
                        onMarkDemoCompleted(activeDemo.id);
                      } else {
                        setStepIdx((i) => i + 1);
                      }
                    }}
                    className="px-3 py-1.5 text-xs bg-[#22262E] hover:bg-[#2C313B] text-[#E6E8EC] rounded-md flex items-center gap-1 cursor-pointer"
                  >
                    {stepIdx + 1 >= activeDemo.steps.length ? 'Finish Demo' : 'Next Step'}
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onMarkDemoCompleted(activeDemo.id);
                    onPracticeInSimulator(activeDemo);
                  }}
                  className="px-4 py-2 text-xs font-semibold bg-[#E5734A] hover:bg-[#EE845E] text-[#111214] rounded-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  Practise in Simulator
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
