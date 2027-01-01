import React from 'react';
import { Heart, Minus, Plus } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  buildDefaultSelection,
  formatBasePriceLabel,
  formatRupees,
} from '../services/pricingEngine';
import { Product } from '../types/store';
import { FreshImage } from './FreshImage';

interface ProductCardProps {
  product: Product;
}

const ProductCardInner: React.FC<ProductCardProps> = ({ product }) => {
  const {
    getDefaultLineKey,
    getLineQuantity,
    addDefaultToCart,
    updateCartLineQuantity,
    setActiveProduct,
    favorites,
    toggleFavorite,
    showToast,
    setIsCartOpen,
    getProductOffer,
  } = useStore();

  const defaultSel = buildDefaultSelection(product);
  const lineKey = getDefaultLineKey(product);
  const qty = getLineQuantity(lineKey);
  const isFav = favorites.includes(product.id);
  const activeOffer = getProductOffer(product.id);
  const savingsAmount = Math.max(
    0,
    Math.round((defaultSel.unitMrp - defaultSel.unitPrice) * 100) / 100
  );
  const discountPct =
    defaultSel.unitMrp > defaultSel.unitPrice
      ? Math.round(
          ((defaultSel.unitMrp - defaultSel.unitPrice) / defaultSel.unitMrp) * 100
        )
      : 0;

  const handleAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    const res = addDefaultToCart(product.id);
    if (res.ok && qty === 0) {
      showToast(
        `Added ${product.name} (${defaultSel.label})`,
        'success',
        'View cart',
        () => setIsCartOpen(true)
      );
    }
  };

  const handleIncrement = (e: React.MouseEvent) => {
    e.stopPropagation();
    updateCartLineQuantity(lineKey, qty + 1);
  };

  const handleDecrement = (e: React.MouseEvent) => {
    e.stopPropagation();
    updateCartLineQuantity(lineKey, qty - 1);
  };

  const handleFavorite = (e: React.MouseEvent) => {
    e.stopPropagation();
    toggleFavorite(product.id);
  };

  return (
    <article
      onClick={() => setActiveProduct(product)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setActiveProduct(product);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`View options for ${product.name}${product.hindiName ? ` (${product.hindiName})` : ''}, ${formatBasePriceLabel(product)}`}
      className="group flex flex-col h-full rounded-2xl bg-white border border-[#E6E1D3] p-2 sm:p-3 transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md hover:shadow-[#132219]/6 active:scale-[0.985] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#157A45]"
    >
      {/* Product Photo */}
      <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-[#F5F3EB] mb-2 sm:mb-3 shrink-0">
        <FreshImage
          image={product.image}
          className="h-full w-full"
          imgClassName="group-hover:brightness-[1.02]"
        />
        {discountPct >= 5 && (
          <span className="absolute left-1.5 top-1.5 rounded-lg bg-[#157A45] text-white px-1.5 py-0.5 text-[10px] font-bold tracking-tight tabular-nums leading-none shadow-xs">
            {discountPct}% OFF
          </span>
        )}
        <button
          type="button"
          onClick={handleFavorite}
          aria-label={isFav ? `Remove ${product.name} from saved` : `Save ${product.name}`}
          className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-white/92 backdrop-blur-sm text-[#526058] shadow-xs hover:text-[#157A45] transition-colors active:scale-90 cursor-pointer"
        >
          <Heart
            className={`h-4 w-4 ${isFav ? 'fill-[#157A45] text-[#157A45]' : ''}`}
            strokeWidth={2}
          />
        </button>
      </div>

      {/* Metadata */}
      <div className="flex flex-col flex-1 px-0.5">
        <div className="flex items-center gap-1 text-[10.5px] sm:text-[11px] text-[#526058] leading-tight mb-1 truncate">
          {activeOffer ? (
            <>
              <span className="font-semibold text-[#157A45] truncate">
                {activeOffer.label}
              </span>
              <span aria-hidden="true">·</span>
            </>
          ) : (
            product.isOrganic && (
              <>
                <span className="font-semibold text-[#157A45]">Organic</span>
                <span aria-hidden="true">·</span>
              </>
            )
          )}
          <span className="truncate tabular-nums">
            {formatBasePriceLabel(product)}
          </span>
        </div>

        <h3 className="font-display text-[13.5px] sm:text-[15px] font-semibold text-[#132219] leading-snug line-clamp-2 min-h-[2.35em]">
          <span>{product.name}</span>
          {product.hindiName && (
            <span className="font-sans text-[11.5px] sm:text-[13px] font-medium text-[#526058] ml-1 whitespace-nowrap">
              ({product.hindiName})
            </span>
          )}
        </h3>

        <div className="flex items-center gap-1.5 text-[11px] sm:text-[12px] text-[#526058] mt-1 truncate">
          <span className="tabular-nums truncate font-medium">{defaultSel.label}</span>
          {discountPct > 0 && discountPct < 5 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#B26510] tabular-nums whitespace-nowrap">
                {discountPct}% off
              </span>
            </>
          )}
        </div>

        {/* Bottom Baseline Row */}
        <div className="mt-auto pt-2.5 sm:pt-3 flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex flex-col leading-none min-w-0">
            <div className="flex items-baseline gap-1 sm:gap-1.5 tabular-nums">
              <span className="font-display text-[15px] sm:text-[17px] font-bold text-[#132219]">
                {formatRupees(defaultSel.unitPrice)}
              </span>
              {defaultSel.unitMrp > defaultSel.unitPrice && (
                <span className="text-[10.5px] sm:text-[11px] text-[#738079] line-through">
                  {formatRupees(defaultSel.unitMrp)}
                </span>
              )}
            </div>
            {savingsAmount >= 1 && (
              <span className="text-[10px] sm:text-[11px] font-semibold text-[#157A45] tabular-nums mt-0.5 truncate">
                Save {formatRupees(savingsAmount)}
              </span>
            )}
          </div>

          {!product.inStock || product.buyingConfig.availableStock <= 0 ? (
            <span className="text-[11px] sm:text-[12px] font-semibold text-[#738079] whitespace-nowrap">
              Restocking
            </span>
          ) : qty === 0 ? (
            <button
              type="button"
              onClick={handleAdd}
              className="inline-flex items-center justify-center h-9 min-w-[66px] sm:min-w-[78px] px-2.5 sm:px-3 rounded-xl border border-[#157A45] bg-[#E9F4EE]/80 text-[#157A45] text-[12px] sm:text-[13px] font-bold tracking-wide hover:bg-[#157A45] hover:text-white active:scale-95 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0"
              aria-label={`Add ${defaultSel.label} of ${product.name} to cart`}
            >
              ADD
            </button>
          ) : (
            <div
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center justify-between h-9 min-w-[82px] sm:min-w-[94px] rounded-xl bg-[#157A45] text-white shadow-xs shadow-[#157A45]/20 overflow-hidden shrink-0"
            >
              <button
                type="button"
                onClick={handleDecrement}
                aria-label={`Decrease quantity of ${product.name}`}
                className="flex h-full w-8 sm:w-9 items-center justify-center hover:bg-[#0F5C33] active:scale-90 transition-colors cursor-pointer"
              >
                <Minus className="h-3.5 w-3.5" strokeWidth={2.5} />
              </button>
              <span
                aria-live="polite"
                className="text-[13px] font-bold tabular-nums select-none"
              >
                {qty}
              </span>
              <button
                type="button"
                onClick={handleIncrement}
                aria-label={`Increase quantity of ${product.name}`}
                className="flex h-full w-8 sm:w-9 items-center justify-center hover:bg-[#0F5C33] active:scale-90 transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
};

export const ProductCard = React.memo(ProductCardInner);
