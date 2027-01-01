import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpDown, SearchX } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  getDidYouMeanSuggestions,
  POPULAR_SEARCHES,
} from '../services/searchEngine';
import { SortOption } from '../types/store';
import { ProductCard } from './ProductCard';
import { SearchBar } from './SearchBar';

export const SearchResultsView: React.FC = () => {
  const {
    products,
    searchQuery,
    setSearchQuery,
    recordRecentSearch,
    searchMatches,
    sortBy,
    setSortBy,
    goHome,
  } = useStore();

  const PAGE_SIZE = 20;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [searchQuery, sortBy]);

  const didYouMean = useMemo(() => {
    if (searchMatches.length > 0) return [];
    return getDidYouMeanSuggestions(products, searchQuery, 4);
  }, [products, searchQuery, searchMatches.length]);

  const visibleMatches = useMemo(
    () => searchMatches.slice(0, visibleCount),
    [searchMatches, visibleCount]
  );

  const applySuggestion = (term: string) => {
    setSearchQuery(term);
    recordRecentSearch(term);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <section className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 pt-3.5 sm:pt-7 pb-10 animate-fade-in">
      {/* Keep prominent search bar accessible on mobile during results */}
      <div className="md:hidden mb-4">
        <SearchBar variant="prominent" />
      </div>

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
        <div>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-[#526058] hover:text-[#157A45] mb-2 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.2} />
            <span>Back to browse</span>
          </button>
          <h1 className="font-display text-[22px] sm:text-[28px] font-bold tracking-[-0.02em] text-[#132219]">
            Results for &ldquo;{searchQuery.trim()}&rdquo;
          </h1>
          <p className="text-[13px] sm:text-[14px] text-[#526058] mt-0.5 tabular-nums">
            {searchMatches.length}{' '}
            {searchMatches.length === 1 ? 'vegetable' : 'vegetables'} found across English &amp; Hindi names
          </p>
        </div>

        {searchMatches.length > 0 && (
          <div className="flex items-center gap-2 shrink-0">
            <label
              htmlFor="search-sort"
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#526058]"
            >
              <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={2} />
              <span className="hidden sm:inline">Sort</span>
            </label>
            <select
              id="search-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="h-9 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] font-medium text-[#132219] focus:border-[#157A45] focus:outline-none cursor-pointer"
            >
              <option value="featured">Best match</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
              <option value="discount">Biggest Savings</option>
            </select>
          </div>
        )}
      </div>

      {searchMatches.length > 0 ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-5">
            {visibleMatches.map(({ product }) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
          {searchMatches.length > visibleCount && (
            <div className="mt-7 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="h-11 px-6 rounded-xl border border-[#157A45] bg-white text-[#157A45] text-[13px] font-semibold hover:bg-[#E9F4EE] transition-colors cursor-pointer tabular-nums"
              >
                Load more ({searchMatches.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="space-y-8">
          <div className="flex flex-col items-center justify-center rounded-3xl bg-[#F5F3EB] border border-[#E6E1D3] py-12 px-6 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#526058] border border-[#E6E1D3] mb-3">
              <SearchX className="h-6 w-6" strokeWidth={1.8} />
            </span>
            <h2 className="font-display text-[19px] font-bold text-[#132219]">
              No exact match for &ldquo;{searchQuery.trim()}&rdquo;
            </h2>
            <p className="text-[14px] text-[#526058] max-w-md mt-1 mb-5">
              Try searching in Hindi or English — for example आलू, Potato, प्याज, Onion, धनिया, or Coriander.
            </p>

            <div className="flex flex-wrap justify-center gap-2 mb-6 max-w-lg">
              {POPULAR_SEARCHES.map((item) => (
                <button
                  key={item.query}
                  type="button"
                  onClick={() => applySuggestion(item.hindi)}
                  className="h-9 px-3 rounded-xl bg-white border border-[#E6E1D3] text-[13px] font-medium text-[#132219] hover:border-[#157A45] hover:bg-[#E9F4EE] hover:text-[#0F5C33] transition-colors cursor-pointer"
                >
                  {item.hindi} · {item.english}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={goHome}
              className="h-10 px-5 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
            >
              Browse all categories
            </button>
          </div>

          {didYouMean.length > 0 && (
            <div>
              <h3 className="font-display text-[18px] sm:text-[22px] font-bold text-[#132219] mb-4">
                You might be looking for
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-5">
                {didYouMean.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
