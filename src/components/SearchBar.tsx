import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { formatBasePriceLabel } from '../services/pricingEngine';
import { POPULAR_SEARCHES, searchCatalog } from '../services/searchEngine';
import { FreshImage } from './FreshImage';

interface SearchBarProps {
  variant?: 'header' | 'prominent';
  placeholder?: string;
  autoFocus?: boolean;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  variant = 'header',
  placeholder = 'Search "आलू", "Potato", "धनिया", "Coriander"...',
  autoFocus = false,
}) => {
  const {
    products,
    searchQuery,
    setSearchQuery,
    recentSearches,
    recordRecentSearch,
    removeRecentSearch,
    clearRecentSearches,
    setActiveProduct,
  } = useStore();

  const [isOpen, setIsOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const liveMatches = useMemo(() => {
    if (!searchQuery.trim()) return [];
    return searchCatalog(products, searchQuery).slice(0, 6);
  }, [products, searchQuery]);

  // Close dropdown on outside click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setHighlightIdx(-1);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const commitQuery = (query: string) => {
    const clean = query.trim();
    if (!clean) return;
    setSearchQuery(clean);
    recordRecentSearch(clean);
    setIsOpen(false);
    setHighlightIdx(-1);
    inputRef.current?.blur();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setIsOpen(true);
      return;
    }

    if (e.key === 'Escape') {
      setIsOpen(false);
      setHighlightIdx(-1);
      return;
    }

    if (liveMatches.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((prev) => (prev + 1) % liveMatches.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((prev) =>
          prev <= 0 ? liveMatches.length - 1 : prev - 1
        );
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (highlightIdx >= 0 && liveMatches[highlightIdx]) {
          const picked = liveMatches[highlightIdx].product;
          recordRecentSearch(searchQuery.trim() || picked.name);
          setActiveProduct(picked);
          setIsOpen(false);
          setHighlightIdx(-1);
        } else {
          commitQuery(searchQuery);
        }
        return;
      }
    } else if (e.key === 'Enter' && searchQuery.trim()) {
      e.preventDefault();
      commitQuery(searchQuery);
    }
  };

  const isHeader = variant === 'header';

  return (
    <div ref={wrapperRef} className="relative w-full">
      <div className="relative w-full">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#157A45]"
          strokeWidth={2.2}
        />
        <input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          autoFocus={autoFocus}
          value={searchQuery}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setIsOpen(true);
            setHighlightIdx(-1);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label="Search vegetables in Hindi or English"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          className={`w-full rounded-2xl border border-[#E6E1D3] pl-10 pr-10 text-[#132219] placeholder:text-[#66736C] focus:border-[#157A45] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#157A45]/15 transition-all ${
            isHeader
              ? 'h-11 bg-[#F5F3EB]/85 text-[14px]'
              : 'h-12 bg-white text-[15px] shadow-xs'
          }`}
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setHighlightIdx(-1);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-xl text-[#526058] hover:bg-[#ECE8DA] hover:text-[#132219] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Live Bilingual Suggestions Dropdown */}
      {isOpen && (
        <div
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 rounded-2xl bg-[#FCFCFA] border border-[#E6E1D3] shadow-xl shadow-[#132219]/10 overflow-hidden animate-fade-in max-h-[70dvh] overflow-y-auto"
        >
          {searchQuery.trim().length > 0 ? (
            liveMatches.length > 0 ? (
              <div className="p-2">
                <div className="px-2.5 pt-1 pb-1.5 text-[11px] font-semibold text-[#526058]">
                  Live suggestions
                </div>
                <div className="space-y-0.5">
                  {liveMatches.map(({ product, matchedAlias }, idx) => {
                    const active = idx === highlightIdx;
                    return (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => {
                          recordRecentSearch(searchQuery.trim());
                          setActiveProduct(product);
                          setIsOpen(false);
                          setHighlightIdx(-1);
                        }}
                        className={`w-full flex items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          active ? 'bg-[#E9F4EE]' : 'hover:bg-[#F5F3EB]'
                        }`}
                      >
                        <FreshImage
                          image={product.image}
                          className="h-11 w-11 rounded-lg border border-[#E6E1D3] shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-[13px] font-semibold text-[#132219] truncate">
                            {product.name}
                            {product.hindiName && (
                              <span className="text-[#526058] font-medium ml-1.5">
                                ({product.hindiName})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-[#526058] mt-0.5 truncate tabular-nums">
                            <span className="font-semibold text-[#157A45]">
                              {formatBasePriceLabel(product)}
                            </span>
                            {matchedAlias && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">
                                  Matched: {matchedAlias}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        <ArrowUpRight className="h-4 w-4 text-[#738079] shrink-0" />
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => commitQuery(searchQuery)}
                  className="w-full mt-1.5 h-9 rounded-xl bg-[#F5F3EB] text-[12px] font-semibold text-[#157A45] hover:bg-[#E9F4EE] transition-colors cursor-pointer"
                >
                  View all results for &ldquo;{searchQuery.trim()}&rdquo;
                </button>
              </div>
            ) : (
              <div className="p-4 text-center">
                <p className="text-[13px] font-medium text-[#132219]">
                  No quick matches for &ldquo;{searchQuery.trim()}&rdquo;
                </p>
                <p className="text-[12px] text-[#526058] mt-0.5">
                  Press Enter for smart suggestions or try a popular search below.
                </p>
                <div className="flex flex-wrap justify-center gap-1.5 mt-3">
                  {POPULAR_SEARCHES.slice(0, 5).map((item) => (
                    <button
                      key={item.query}
                      type="button"
                      onClick={() => commitQuery(item.query)}
                      className="h-8 px-2.5 rounded-lg bg-[#F5F3EB] text-[12px] font-medium text-[#132219] hover:bg-[#E9F4EE] hover:text-[#157A45] transition-colors cursor-pointer"
                    >
                      {item.hindi} · {item.english}
                    </button>
                  ))}
                </div>
              </div>
            )
          ) : (
            <div className="p-3.5 space-y-4">
              {/* Recent Searches */}
              {recentSearches.length > 0 && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2 px-1">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#526058]">
                      <Clock className="h-3.5 w-3.5" />
                      Recent searches
                    </span>
                    <button
                      type="button"
                      onClick={clearRecentSearches}
                      className="text-[11px] font-semibold text-[#157A45] hover:underline cursor-pointer"
                    >
                      Clear all
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recentSearches.map((term) => (
                      <span
                        key={term}
                        className="inline-flex items-center h-8 rounded-lg bg-[#F5F3EB] border border-[#E6E1D3] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => commitQuery(term)}
                          className="h-full px-2.5 text-[12px] font-medium text-[#132219] hover:bg-[#E9F4EE] hover:text-[#157A45] transition-colors cursor-pointer"
                        >
                          {term}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeRecentSearch(term)}
                          aria-label={`Remove ${term} from recent searches`}
                          className="h-full px-1.5 text-[#738079] hover:text-[#132219] hover:bg-[#ECE8DA] cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Popular Bilingual Searches */}
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#526058] mb-2 px-1">
                  <TrendingUp className="h-3.5 w-3.5 text-[#157A45]" />
                  Popular in Hindi &amp; English
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {POPULAR_SEARCHES.map((item) => (
                    <button
                      key={item.query}
                      type="button"
                      onClick={() => commitQuery(item.hindi)}
                      className="h-8 px-3 rounded-lg bg-white border border-[#E6E1D3] text-[12px] font-medium text-[#132219] hover:border-[#157A45] hover:bg-[#E9F4EE] hover:text-[#0F5C33] transition-colors cursor-pointer"
                    >
                      <span>{item.hindi}</span>
                      <span className="text-[#9CA39E] mx-1">·</span>
                      <span>{item.english}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
