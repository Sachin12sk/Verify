import React from 'react';
import {
  Carrot,
  Leaf,
  ShoppingBasket,
  Sparkles,
  Sprout,
  Sun,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { Category } from '../types/store';
import { FreshImage } from './FreshImage';

const CategoryIcon: React.FC<{ iconKey: Category['iconKey'] }> = ({
  iconKey,
}) => {
  const cls = 'h-3.5 w-3.5 text-[#157A45] shrink-0';
  switch (iconKey) {
    case 'leaf':
      return <Leaf className={cls} strokeWidth={2.2} />;
    case 'sprout':
      return <Sprout className={cls} strokeWidth={2.2} />;
    case 'carrot':
      return <Carrot className={cls} strokeWidth={2.2} />;
    case 'sun':
      return <Sun className={cls} strokeWidth={2.2} />;
    case 'sparkles':
      return <Sparkles className={cls} strokeWidth={2.2} />;
    default:
      return <ShoppingBasket className={cls} strokeWidth={2.2} />;
  }
};

export const CategoryRail: React.FC = () => {
  const { categories, openCategoryPage, getProductsByCategory } = useStore();

  return (
    <section
      id="categories"
      className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 pt-6 sm:pt-10 scroll-mt-20"
    >
      <div className="flex items-end justify-between gap-4 mb-3.5 sm:mb-5">
        <div>
          <h2 className="font-display text-[20px] sm:text-[26px] font-bold tracking-[-0.02em] text-[#132219]">
            Shop by category
          </h2>
          <p className="text-[13px] sm:text-[14px] text-[#526058] mt-0.5">
            Explore curated farm produce sorted for everyday cooking.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-4">
        {categories.map((category) => {
          const count = getProductsByCategory(category.id).length;
          return (
            <button
              key={category.id}
              type="button"
              onClick={() => openCategoryPage(category.id)}
              className="group flex flex-col text-center sm:text-left rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-2 sm:p-2.5 transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#ECE8DA] hover:shadow-sm active:scale-[0.97] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#157A45]"
            >
              <div className="w-full aspect-square sm:aspect-[4/3] rounded-xl overflow-hidden bg-white mb-2 sm:mb-2.5">
                <FreshImage
                  image={category.image}
                  className="h-full w-full"
                  imgClassName="group-hover:scale-105"
                />
              </div>
              <div className="px-0.5 pb-0.5 mt-auto">
                <div className="flex items-center justify-center sm:justify-start gap-1 sm:gap-1.5">
                  <span className="hidden sm:inline-flex">
                    <CategoryIcon iconKey={category.iconKey} />
                  </span>
                  <span className="font-display text-[12.5px] sm:text-[14px] font-bold text-[#132219] leading-tight line-clamp-2 sm:line-clamp-1 sm:truncate">
                    {category.shortLabel}
                  </span>
                </div>
                <div className="text-[11px] text-[#526058] mt-0.5 tabular-nums sm:pl-5">
                  {count} {count === 1 ? 'item' : 'items'}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
