import { NavSection } from '../types/editor';

interface TopNavProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  onQuickDrill: () => void;
}

const NAV_ITEMS: { id: NavSection; label: string }[] = [
  { id: 'simulator', label: 'Simulator' },
  { id: 'shortcuts', label: 'Shortcuts' },
  { id: 'demonstrations', label: 'Demonstrations' },
  { id: 'challenges', label: 'Challenges' },
  { id: 'progress', label: 'Progress' },
];

export function TopNav({ activeSection, onNavigate, onQuickDrill }: TopNavProps) {
  return (
    <header className="h-14 border-b border-[#262930] bg-[#141619] px-6 flex items-center justify-between gap-8 shrink-0">
      {/* Zone 1: Single text element wordmark */}
      <button
        type="button"
        onClick={() => onNavigate('simulator')}
        className="text-lg font-semibold tracking-tight text-[#F3F4F6] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#E5734A] rounded"
        style={{ fontFamily: 'var(--font-display)' }}
      >
        FrameCraft
      </button>

      {/* Zone 2: Clean single-line navigation links */}
      <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
        {NAV_ITEMS.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#E5734A] ${
                active ? 'text-[#F3F4F6]' : 'text-[#9AA1AC] hover:text-[#E6E8EC]'
              }`}
            >
              {item.label}
              {active && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-[#E5734A]" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary action button */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onQuickDrill}
          className="px-4 py-2 text-xs font-semibold text-[#111214] bg-[#E5734A] hover:bg-[#EE845E] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-white"
        >
          Shortcut Drill
        </button>
      </div>
    </header>
  );
}
