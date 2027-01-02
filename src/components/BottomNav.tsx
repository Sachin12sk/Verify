import React from 'react';
import {
  Grid2x2,
  Home,
  PackageCheck,
  ShoppingBag,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { MobileTab } from '../types/store';

interface BottomNavProps {
  onSelectTab: (tab: MobileTab) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({ onSelectTab }) => {
  const { mobileTab, cartCount, isCartOpen, isOrdersOpen } = useStore();
  const { firebaseUser, profile, customerOrders, isAccountOpen } = useAuth();
  const visibleOrdersCount = firebaseUser ? customerOrders.length : 0;

  const resolvedActive: MobileTab = isAccountOpen
    ? 'profile'
    : isCartOpen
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
          className="h-[22px] w-[22px]"
          strokeWidth={resolvedActive === 'home' ? 2.4 : 1.9}
        />
      ),
    },
    {
      id: 'categories',
      label: 'Categories',
      icon: (
        <Grid2x2
          className="h-[22px] w-[22px]"
          strokeWidth={resolvedActive === 'categories' ? 2.4 : 1.9}
        />
      ),
    },
    {
      id: 'cart',
      label: 'Cart',
      icon: (
        <ShoppingBag
          className="h-[22px] w-[22px]"
          strokeWidth={resolvedActive === 'cart' ? 2.4 : 1.9}
        />
      ),
      badge: cartCount,
    },
    {
      id: 'orders',
      label: 'Orders',
      icon: (
        <PackageCheck
          className="h-[22px] w-[22px]"
          strokeWidth={resolvedActive === 'orders' ? 2.4 : 1.9}
        />
      ),
      badge: visibleOrdersCount > 0 ? visibleOrdersCount : undefined,
    },
    {
      id: 'profile',
      label: 'Profile',
      icon: firebaseUser?.photoURL ? (
        <img
          src={firebaseUser.photoURL}
          alt={profile?.fullName || firebaseUser.displayName || 'Profile'}
          referrerPolicy="no-referrer"
          className={`h-[23px] w-[23px] rounded-full object-cover border ${
            resolvedActive === 'profile'
              ? 'border-[#157A45] ring-2 ring-[#157A45]/25'
              : 'border-[#D7D2C2]'
          }`}
        />
      ) : (
        <User
          className="h-[22px] w-[22px]"
          strokeWidth={resolvedActive === 'profile' ? 2.4 : 1.9}
        />
      ),
    },
  ];

  return (
    <nav
      data-mobile-bottom-nav="true"
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-[#E2DDD0] bg-[#FCFCFA]/98 backdrop-blur-md shadow-[0_-4px_16px_rgba(19,34,25,0.06)] pb-safe transition-all duration-200"
    >
      <div className="grid grid-cols-5 h-[62px] max-w-xl mx-auto px-1">
        {tabs.map((tab) => {
          const active = resolvedActive === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#157A45] cursor-pointer ${
                active ? 'text-[#157A45]' : 'text-[#526058] hover:text-[#132219]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 h-[3px] w-9 rounded-b-full bg-[#157A45]"
                />
              )}
              <span className="relative flex items-center justify-center">
                {tab.icon}
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span
                    className={`absolute -right-2.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums leading-none ring-2 ring-[#FCFCFA] ${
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
                className={`text-[11px] leading-none whitespace-nowrap tracking-[-0.01em] ${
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
