import React from 'react';
import { Search } from 'lucide-react';
import type { Category, FilterState } from '../types/index.ts';

interface HeroSectionProps {
  filters: FilterState;
  onFilterChange: (updates: Partial<FilterState>) => void;
  onOpenReportModal: (type: 'lost' | 'found') => void;
  categories: Category[];
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  filters,
  onFilterChange,
  onOpenReportModal,
  categories,
}) => {
  return (
    <div className="relative pt-12 pb-14 sm:pt-16 sm:pb-18 border-b border-white/[0.06]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <h1 className="text-5xl sm:text-7xl md:text-8xl font-bold tracking-tighter text-white leading-none">
          Lost it?<br />Shine a light.
        </h1>
        <p className="mt-5 text-base sm:text-lg text-slate-400 max-w-md">
          Report what you lost or found, and see what others have posted.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <button onClick={() => onOpenReportModal('lost')} className="px-5 py-3 rounded-lg text-sm font-bold bg-sky-200 hover:bg-sky-100 text-slate-950 cursor-pointer">
            Report a lost item
          </button>
          <button onClick={() => onOpenReportModal('found')} className="px-5 py-3 rounded-lg text-sm font-bold bg-slate-900 hover:bg-slate-800 text-white border border-slate-700 cursor-pointer">
            Report a found item
          </button>
        </div>

        {/* Search Bar */}
        <div className="mt-8 max-w-2xl">
          <div className="relative flex items-center rounded-xl bg-[#121214] border border-white/[0.1] shadow-lg shadow-black/20 focus-within:border-sky-500/50 transition-colors">
            <div className="pl-4 text-slate-400">
              <Search className="w-4 h-4" />
            </div>
            <input
              type="text"
              value={filters.searchQuery}
              onChange={(e) => onFilterChange({ searchQuery: e.target.value })}
              placeholder="Search by keywords, item title, or location..."
              className="w-full bg-transparent px-3 py-3 text-sm text-white placeholder-slate-500 focus:outline-none"
            />
            {filters.searchQuery && (
              <button
                onClick={() => onFilterChange({ searchQuery: '' })}
                className="px-2 text-xs text-slate-500 hover:text-slate-300 mr-1"
              >
                Clear
              </button>
            )}
            <button
              onClick={() => onFilterChange({ searchQuery: filters.searchQuery })}
              className="mr-1.5 px-4 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.12] text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Search
            </button>
          </div>

          {/* Understated Category Chips */}
          <div className="mt-5 flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none justify-start">
            <button
              onClick={() => onFilterChange({ category: 'All' })}
              className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                filters.category === 'All'
                  ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                  : 'bg-white/[0.03] text-slate-400 hover:text-slate-200 border border-white/[0.06] hover:bg-white/[0.06]'
              }`}
            >
              All Items
            </button>
            {categories.slice(0, 6).map((cat) => (
              <button
                key={cat}
                onClick={() => onFilterChange({ category: cat })}
                className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  filters.category === cat
                    ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                    : 'bg-white/[0.03] text-slate-400 hover:text-slate-200 border border-white/[0.06] hover:bg-white/[0.06]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
