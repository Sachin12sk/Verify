import React from 'react';
import { ChevronRight, ShoppingBag } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { formatRupees } from '../services/pricingEngine';

/**
 * Blinkit-style floating cart summary strip on mobile viewports right above the bottom nav bar.
 * Hides automatically when cart is empty or any drawer/modal overlay is open.
 */
export const FloatingCartBar: React.FC = () => {
  const {
    cartCount,
    grandTotal,
    isCartOpen,
    setIsCartOpen,
    isOrdersOpen,
    isLocationOpen,
    isSettingsOpen,
    activeProduct,
  } = useStore();
  const { isAccountOpen } = useAuth();

  if (
    cartCount === 0 ||
    isCartOpen ||
    isOrdersOpen ||
    isLocationOpen ||
    isSettingsOpen ||
    isAccountOpen ||
    Boolean(activeProduct)
  ) {
    return null;
  }

  return (
    <div
      data-floating-cart-bar="true"
      className="md:hidden fixed left-3 right-3 bottom-above-nav z-30 transition-all duration-200 animate-slide-up"
    >
      <button
        type="button"
        onClick={() => setIsCartOpen(true)}
        className="w-full h-[52px] rounded-2xl bg-[#157A45] text-white px-4 shadow-lg shadow-[#157A45]/30 flex items-center justify-between gap-3 active:scale-[0.985] transition-transform cursor-pointer"
        aria-label={`View cart with ${cartCount} items, total ${formatRupees(grandTotal)}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/18 shrink-0">
            <ShoppingBag className="h-4 w-4" strokeWidth={2.2} />
          </span>
          <div className="text-left leading-tight min-w-0">
            <div className="text-[11px] font-medium text-white/85 tabular-nums">
              {cartCount} {cartCount === 1 ? 'item' : 'items'}
            </div>
            <div className="font-display text-[15px] font-bold tabular-nums">
              {formatRupees(grandTotal)}
            </div>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[13.5px] font-bold whitespace-nowrap shrink-0">
          View Cart
          <ChevronRight className="h-4 w-4" strokeWidth={2.5} />
        </span>
      </button>
    </div>
  );
};
