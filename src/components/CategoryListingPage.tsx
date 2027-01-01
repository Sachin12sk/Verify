import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpDown, ChevronRight, SearchX } from 'lucide-react';
import { COLLECTION_META } from '../data/catalog';
import { useStore } from '../context/StoreContext';
import { ProductCollection, SortOption } from '../types/store';
import { FreshImage } from './FreshImage';
import { ProductCard } from './ProductCard';

type SubFilter = 'all' | 'bestsellers' | 'deals' | 'organic';

interface CategoryListingPageProps {
  categoryId?: string;
  collection?: ProductCollection;
}

export const CategoryListingPage: React.FC<CategoryListingPageProps> = ({
  categoryId,
  collection,
}) => {
  const {
    categories,
    goHome,
    openCategoryPage,
    getProductsByCategory,
    getProductsByCollection,
    sortProducts,
    sortBy,
    setSortBy,
  } = useStore();

  const PAGE_SIZE = 20;
  const [subFilter, setSubFilter] = useState<SubFilter>('all');
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [categoryId, collection, subFilter, sortBy]);

  const activeCategory = categoryId
    ? categories.find((c) => c.id === categoryId)
    : undefined;
  const activeCollectionMeta = collection
    ? COLLECTION_META[collection]
    : undefined;

  const baseProducts = useMemo(() => {
    if (categoryId) return getProductsByCategory(categoryId);
    if (collection) return getProductsByCollection(collection);
    return [];
  }, [categoryId, collection, getProductsByCategory, getProductsByCollection]);

  const displayedProducts = useMemo(() => {
    const filtered = baseProducts.filter((product) => {
      if (subFilter === 'bestsellers')
        return product.collections.includes('bestsellers');
      if (subFilter === 'deals') return product.collections.includes('deals');
      if (subFilter === 'organic') return Boolean(product.isOrganic);
      return true;
    });
    return sortProducts(filtered, sortBy);
  }, [baseProducts, subFilter, sortBy, sortProducts]);

  const pageTitle = activeCategory?.label ?? activeCollectionMeta?.title ?? 'Vegetables';
  const pageSubtitle =
    activeCategory?.description ??
    activeCollectionMeta?.subtitle ??
    'Hand-sorted morning harvest.';

  const switchCategory = (id: string) => {
    setSubFilter('all');
    setVisibleCount(PAGE_SIZE);
    openCategoryPage(id);
  };

  const visibleProducts = useMemo(
    () => displayedProducts.slice(0, visibleCount),
    [displayedProducts, visibleCount]
  );

  return (
    <div className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 pt-3.5 sm:pt-6 pb-8 animate-fade-in">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-[12px] sm:text-[13px] text-[#526058] mb-4">
        <button
          type="button"
          onClick={goHome}
          className="inline-flex items-center gap-1 font-medium hover:text-[#157A45] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.2} />
          <span>Home</span>
        </button>
        <ChevronRight className="h-3.5 w-3.5 text-[#A5A08F]" />
        <span className="font-semibold text-[#132219] truncate">
          {pageTitle}
        </span>
      </div>

      {/* Category Header Banner */}
      <div className="rounded-3xl bg-[#F5F3EB] border border-[#E6E1D3] overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-7 mb-5">
        <div className="max-w-xl">
          <h1 className="font-display text-[26px] sm:text-[34px] font-bold tracking-[-0.025em] text-[#132219] leading-tight">
            {pageTitle}
          </h1>
          <p className="text-[14px] sm:text-[15px] text-[#435249] mt-1.5 leading-relaxed">
            {pageSubtitle}
          </p>
          <div className="text-[12px] sm:text-[13px] font-medium text-[#157A45] mt-3 tabular-nums">
            {displayedProducts.length}{' '}
            {displayedProducts.length === 1 ? 'product' : 'products'} available
          </div>
        </div>
        {activeCategory && (
          <div className="hidden sm:block w-48 lg:w-60 aspect-[4/3] rounded-2xl overflow-hidden bg-white border border-[#E6E1D3] shrink-0">
            <FreshImage image={activeCategory.image} className="h-full w-full" loading="eager" />
          </div>
        )}
      </div>

      {/* Quick Category Switcher */}
      <div className="flex items-center gap-2 overflow-x-auto overscroll-x-contain no-scrollbar pb-2 mb-4 -mx-3 px-3 sm:mx-0 sm:px-0">
        {categories.map((cat) => {
          const isCurrent = cat.id === categoryId;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => switchCategory(cat.id)}
              className={`h-9 px-3.5 rounded-xl text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isCurrent
                  ? 'bg-[#157A45] text-white'
                  : 'bg-[#F5F3EB] text-[#132219] hover:bg-[#ECE8DA]'
              }`}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Sub-Filters & Sort Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-[#E6E1D3] mb-6">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'All items' },
              { id: 'bestsellers', label: 'Best Sellers' },
              { id: 'deals', label: "Today's Deals" },
              { id: 'organic', label: 'Organic' },
            ] as const
          ).map((chip) => {
            const active = subFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setSubFilter(chip.id)}
                className={`h-8 px-3 rounded-lg text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#E9F4EE] text-[#0F5C33] ring-1 ring-[#157A45]/40'
                    : 'text-[#526058] hover:bg-[#F5F3EB] hover:text-[#132219]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label
            htmlFor="category-sort"
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#526058]"
          >
            <ArrowUpDown className="h-3.5 w-3.5" strokeWidth={2} />
            <span className="hidden sm:inline">Sort</span>
          </label>
          <select
            id="category-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            className="h-9 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] font-medium text-[#132219] focus:border-[#157A45] focus:outline-none cursor-pointer"
          >
            <option value="featured">Featured</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
            <option value="discount">Biggest Savings</option>
          </select>
        </div>
      </div>

      {/* Product Grid */}
      {displayedProducts.length > 0 ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-5">
            {visibleProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
          {displayedProducts.length > visibleCount && (
            <div className="mt-7 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                className="h-11 px-6 rounded-xl border border-[#157A45] bg-white text-[#157A45] text-[13px] font-semibold hover:bg-[#E9F4EE] transition-colors cursor-pointer tabular-nums"
              >
                Load more ({displayedProducts.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-3xl bg-[#F5F3EB] border border-[#E6E1D3] py-14 px-6 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#526058] border border-[#E6E1D3] mb-3">
            <SearchX className="h-6 w-6" strokeWidth={1.8} />
          </span>
          <h3 className="font-display text-[18px] font-bold text-[#132219]">
            No items match this filter
          </h3>
          <p className="text-[14px] text-[#526058] max-w-sm mt-1 mb-5">
            Switch back to all items in {pageTitle} to browse everything currently available.
          </p>
          <button
            type="button"
            onClick={() => setSubFilter('all')}
            className="h-10 px-5 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
          >
            Show all items
          </button>
        </div>
      )}
    </div>
  );
};
