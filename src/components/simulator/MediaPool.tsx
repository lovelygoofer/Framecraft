import { useMemo, useState } from 'react';
import { FolderOpen, Plus, Search } from 'lucide-react';
import type { MediaAsset } from '../../types/editor';
import { MEDIA_ASSETS } from '../../data/mediaAssets';

interface Props {
  title: string;
  activeAssetId: string;
  onLoadSource: (asset: MediaAsset) => void;
  onAppend: (asset: MediaAsset) => void;
  onPlaceOnTop: (asset: MediaAsset) => void;
  appendLabel: string;
  placeOnTopLabel: string;
}

const BINS = ['All', 'A-Roll', 'B-Roll', 'Audio & SFX', 'Titles & FX'] as const;

export function MediaPool({ title, activeAssetId, onLoadSource, onAppend, onPlaceOnTop, appendLabel, placeOnTopLabel }: Props) {
  const [bin, setBin] = useState<(typeof BINS)[number]>('All');
  const [query, setQuery] = useState('');
  const filtered = useMemo(
    () => MEDIA_ASSETS.filter((m) => (bin === 'All' || m.bin === bin) && (!query || m.name.toLowerCase().includes(query.toLowerCase()))),
    [bin, query],
  );

  return (
    <aside className="w-64 lg:w-72 shrink-0 bg-[#181A1E] border-r border-[#262930] flex flex-col overflow-hidden">
      <div className="h-9 px-3 border-b border-[#262930] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E6E8EC]">
          <FolderOpen className="w-3.5 h-3.5 text-[#E5734A]" />
          <span>{title}</span>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-[#8B929E]">{filtered.length} items</span>
      </div>
      <div className="p-2 border-b border-[#262930] space-y-2 shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search footage, audio, titles..."
            className="w-full bg-[#111214] border border-[#262930] rounded pl-8 pr-2.5 py-1 text-xs text-[#E6E8EC] placeholder:text-[#6B7280] focus:outline-none focus:border-[#E5734A]"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {BINS.map((b) => (
            <button key={b} type="button" onClick={() => setBin(b)}
              className={`px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap ${bin === b ? 'bg-[#2C313A] text-[#F3F4F6]' : 'text-[#8B929E] hover:text-[#D1D5DB]'}`}>
              {b}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto studio-scroll p-2 space-y-1.5">
        {filtered.map((asset) => (
          <div
            key={asset.id}
            role="button"
            tabIndex={0}
            onClick={() => onLoadSource(asset)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onLoadSource(asset);
            }}
            className={`p-2 rounded border transition-colors cursor-pointer ${activeAssetId === asset.id ? 'bg-[#22262E] border-[#E5734A]' : 'bg-[#14161A] border-[#24272E] hover:border-[#373C46]'}`}
          >
            <div className="flex items-start gap-2.5">
              {asset.thumbnail ? (
                <img src={asset.thumbnail} alt="" className="w-16 h-9 object-cover rounded shrink-0 border border-black/40" />
              ) : (
                <div className="w-16 h-9 rounded shrink-0 bg-[#1B2228] border border-[#2D3642] flex items-center justify-center text-[10px] font-mono text-[#7CC4FA]">
                  {asset.kind === 'audio' ? 'AUDIO' : 'TITLE'}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[#E6E8EC] truncate">{asset.name}</div>
                <div className="text-[11px] text-[#8B929E] font-mono tabular-nums mt-0.5">
                  {asset.bin} · {asset.duration.toFixed(1)}s
                </div>
              </div>
            </div>
            <div className="mt-2 flex items-center justify-end gap-1.5">
              <button type="button" onClick={(e) => { e.stopPropagation(); onAppend(asset); }}
                title={appendLabel}
                className="px-2 py-0.5 text-[11px] bg-[#242830] hover:bg-[#323742] text-[#E6E8EC] rounded flex items-center gap-1 cursor-pointer">
                <Plus className="w-3 h-3" /> Append
              </button>
              {asset.kind !== 'audio' && (
                <button type="button" onClick={(e) => { e.stopPropagation(); onPlaceOnTop(asset); }}
                  title={placeOnTopLabel}
                  className="px-2 py-0.5 text-[11px] bg-[#242830] hover:bg-[#323742] text-[#93C5FD] rounded cursor-pointer">
                  Add to V2
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
