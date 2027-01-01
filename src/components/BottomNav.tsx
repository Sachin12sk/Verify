import React from 'react';
import {
  Grid2x2,
  Home,
  PackageCheck,
  ShoppingBag,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { MobileTab } from '../types/store';

interface BottomNavProps {
  onSelectTab: (tab: MobileTab) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ onSelectTab }) => {
  const { mobileTab, cartCount, isCartOpen, isOrdersOpen } = useStore();
  const { firebaseUser, customerOrders } = useAuth();
  const visibleOrdersCount = firebaseUser ? customerOrders.length : 0;

  const resolvedActive: MobileTab = isCartOpen
    ? 'cart'
    : isOrdersOpen
      ? 'orders'
      : mobileTab;

  const tabs: {
    id: MobileTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }[] = [
    {
      id: 'home',
      label: 'Home',
      icon: (
        <Home
          className="h-[21px] w-[21px]"
          strokeWidth={resolvedActive === 'home' ? 2.5 : 1.9}
        />
      ),
    },
    {
      id: 'categories',
      label: 'Categories',
      icon: (
        <Grid2x2
          className="h-[21px] w-[21px]"
          strokeWidth={resolvedActive === 'categories' ? 2.5 : 1.9}
        />
      ),
    },
    {
      id: 'cart',
      label: 'Cart',
      icon: (
        <ShoppingBag
          className="h-[21px] w-[21px]"
          strokeWidth={resolvedActive === 'cart' ? 2.5 : 1.9}
        />
      ),
      badge: cartCount,
    },
    {
      id: 'orders',
      label: 'Orders',
      icon: (
        <PackageCheck
          className="h-[21px] w-[21px]"
          strokeWidth={resolvedActive === 'orders' ? 2.5 : 1.9}
        />
      ),
      badge: visibleOrdersCount > 0 ? visibleOrdersCount : undefined,
    },
  ];

  return (
    <nav
      data-mobile-bottom-nav="true"
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[#E6E1D3] bg-[#FCFCFA]/96 backdrop-blur-md pb-safe transition-all duration-200"
    >
      <div className="grid grid-cols-4 h-[56px] max-w-lg mx-auto">
        {tabs.map((tab) => {
          const active = resolvedActive === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[48px] transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#157A45] cursor-pointer ${
                active ? 'text-[#157A45]' : 'text-[#526058] hover:text-[#132219]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 h-[3px] w-8 rounded-b-full bg-[#157A45]"
                />
              )}
              <span className="relative mt-0.5">
                {tab.icon}
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span
                    className={`absolute -right-2.5 -top-1.5 flex h-[17px] min-w-[17px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums leading-none ${
                      tab.id === 'cart'
                        ? 'bg-[#157A45] text-white'
                        : 'bg-[#132219] text-white'
                    }`}
                  >
                    {tab.badge > 9 ? '9+' : tab.badge}
                  </span>
                )}
              </span>
              <span
                className={`text-[10.5px] leading-tight whitespace-nowrap ${
                  active ? 'font-bold' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
