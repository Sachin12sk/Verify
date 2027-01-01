import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Product, ProductCollection } from '../types/store';
import { ProductCard } from './ProductCard';

interface ProductSectionProps {
  id?: string;
  collection: ProductCollection;
  title: string;
  subtitle: string;
  products: Product[];
  onSeeAll: (collection: ProductCollection) => void;
  layout?: 'grid' | 'row';
  surface?: 'canvas' | 'cream';
  maxItems?: number;
}

export const ProductSection: React.FC<ProductSectionProps> = ({
  id,
  collection,
  title,
  subtitle,
  products,
  onSeeAll,
  layout = 'grid',
  surface = 'canvas',
  maxItems,
}) => {
  if (products.length === 0) return null;

  const visible = maxItems ? products.slice(0, maxItems) : products;

  const inner = (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <div className="flex items-end justify-between gap-4 mb-4 sm:mb-5">
        <div className="min-w-0">
          <h2 className="font-display text-[20px] sm:text-[26px] font-bold tracking-[-0.02em] text-[#132219]">
            {title}
          </h2>
          <p className="text-[13px] sm:text-[14px] text-[#526058] mt-0.5 truncate sm:whitespace-normal">
            {subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSeeAll(collection)}
          className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#157A45] hover:text-[#0F5C33] whitespace-nowrap shrink-0 cursor-pointer group"
        >
          <span>See all</span>
          <ArrowRight
            className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
            strokeWidth={2.2}
          />
        </button>
      </div>

      {layout === 'row' ? (
        <div className="flex md:grid md:grid-cols-4 gap-3 sm:gap-5 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 snap-x">
          {visible.map((product) => (
            <div
              key={product.id}
              className="w-[172px] sm:w-[205px] md:w-auto shrink-0 snap-start"
            >
              <ProductCard product={product} />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
          {visible.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );

  if (surface === 'cream') {
    return (
      <section
        id={id}
        className="mt-9 sm:mt-12 py-8 sm:py-10 bg-[#F5F3EB] border-y border-[#E6E1D3] scroll-mt-20"
      >
        {inner}
      </section>
    );
  }

  return (
    <section id={id} className="pt-9 sm:pt-12 scroll-mt-20">
      {inner}
    </section>
  );
};
