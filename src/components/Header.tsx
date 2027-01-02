import React, { useEffect } from 'react';
import {
  ChevronDown,
  MapPin,
  PackageCheck,
  Search,
  ShoppingBag,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { formatRupees } from '../services/pricingEngine';
import { PWAInstallButton } from './PWAInstallButton';
import { SearchBar } from './SearchBar';
import { VegifyLogo } from './VegifyLogo';

interface HeaderProps {
  onGoHome: () => void;
  mobileSearchOpen: boolean;
  onToggleMobileSearch: (open: boolean) => void;
}

export const Header: React.FC<HeaderProps> = ({
  onGoHome,
  mobileSearchOpen,
  onToggleMobileSearch,
}) => {
  const {
    selectedAddress,
    setIsLocationOpen,
    cartCount,
    grandTotal,
    setIsCartOpen,
    setIsOrdersOpen,
    searchQuery,
  } = useStore();
  const { firebaseUser, profile, customerOrders, setIsAccountOpen } = useAuth();
  const visibleOrderCount = firebaseUser ? customerOrders.length : 0;

  useEffect(() => {
    if (searchQuery.trim().length > 0 && mobileSearchOpen) {
      return;
    }
  }, [searchQuery, mobileSearchOpen]);

  return (
    <header className="sticky top-0 z-40 border-b border-[#E6E1D3] bg-[#FCFCFA]/96 backdrop-blur-md pt-safe">
      <PWAInstallButton variant="mobile-bar" />
      <div className="mx-auto flex h-[56px] md:h-[72px] max-w-7xl items-center justify-between gap-2 md:gap-6 px-3 sm:px-6 lg:px-8">
        {mobileSearchOpen ? (
          <div className="flex md:hidden items-center gap-2 w-full">
            <div className="flex-1 min-w-0">
              <SearchBar variant="header" autoFocus placeholder='Search "आलू", "Tomato"...' />
            </div>
            <button
              type="button"
              onClick={() => onToggleMobileSearch(false)}
              aria-label="Close search bar"
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F5F3EB] text-[#132219] shrink-0 active:scale-95 transition-transform cursor-pointer"
            >
              <X className="h-4.5 w-4.5" strokeWidth={2.2} />
            </button>
          </div>
        ) : (
          <>
            {/* Left: Brand + Location Selector */}
            <div className="flex items-center gap-2 sm:gap-3 md:gap-5 min-w-0 flex-1 md:flex-none">
              <button
                type="button"
                onClick={onGoHome}
                className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#157A45] focus-visible:ring-offset-2 rounded-lg cursor-pointer shrink-0 active:scale-95 transition-transform"
                aria-label="VEGIFY home"
              >
                <span className="md:hidden">
                  <VegifyLogo compact />
                </span>
                <span className="hidden md:inline-flex">
                  <VegifyLogo />
                </span>
              </button>

              <span
                aria-hidden="true"
                className="block h-6 md:h-7 w-px bg-[#E6E1D3] shrink-0"
              />

              <button
                type="button"
                onClick={() => setIsLocationOpen(true)}
                className="group flex items-center gap-1.5 md:gap-2 min-h-[44px] min-w-0 flex-1 md:flex-none text-left rounded-xl px-1.5 md:px-2 py-1 hover:bg-[#F5F3EB] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#157A45] max-w-[200px] sm:max-w-[250px] cursor-pointer active:scale-[0.98]"
                aria-label={`Change delivery location. Currently ${selectedAddress.area}, ${selectedAddress.etaMinutes} minutes`}
              >
                <span className="hidden sm:flex h-8 w-8 items-center justify-center rounded-lg bg-[#E9F4EE] text-[#157A45] shrink-0">
                  <MapPin className="h-4 w-4" strokeWidth={2} />
                </span>
                <span className="flex flex-col min-w-0">
                  <span className="flex items-center gap-1 text-[12px] md:text-[13px] font-bold text-[#132219] leading-tight whitespace-nowrap">
                    <MapPin className="h-3.5 w-3.5 text-[#157A45] sm:hidden shrink-0" strokeWidth={2.3} />
                    <span className="tabular-nums text-[#157A45] md:text-[#132219]">
                      {selectedAddress.etaMinutes}m
                    </span>
                    <span className="text-[#9AA59F] font-normal">·</span>
                    <span className="truncate">{selectedAddress.area}</span>
                    <ChevronDown
                      className="h-3.5 w-3.5 text-[#526058] group-hover:text-[#157A45] shrink-0 transition-transform group-hover:translate-y-0.5"
                      strokeWidth={2.4}
                    />
                  </span>
                  <span className="text-[11px] text-[#526058] truncate leading-tight">
                    {selectedAddress.street}
                  </span>
                </span>
              </button>
            </div>

            {/* Center: Prominent Bilingual Search Bar (Desktop & Tablet) */}
            <div className="hidden md:flex flex-1 max-w-xl items-center">
              <SearchBar variant="header" />
            </div>

            {/* Right: Mobile Search + Install App (Desktop) + Profile (Desktop) + Orders (Desktop) + Cart */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onToggleMobileSearch(true)}
                aria-label="Search vegetables"
                className="md:hidden inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#F5F3EB]/85 text-[#132219] hover:bg-[#ECE8DA] active:scale-95 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#157A45]"
              >
                <Search className="h-[19px] w-[19px]" strokeWidth={2.2} />
              </button>

              <div className="hidden md:inline-flex">
                <PWAInstallButton variant="header" />
              </div>

              <button
                type="button"
                onClick={() => setIsAccountOpen(true)}
                aria-label={firebaseUser ? 'Open personal profile' : 'Sign in with Google'}
                className="hidden md:inline-flex items-center justify-center gap-2 h-10 w-10 lg:w-auto lg:px-3 md:h-11 rounded-xl text-[13px] font-semibold text-[#132219] hover:bg-[#F5F3EB] active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#157A45]"
              >
                {firebaseUser?.photoURL ? (
                  <img
                    src={firebaseUser.photoURL}
                    alt={profile?.fullName || firebaseUser.displayName || 'Account'}
                    className="h-6 w-6 rounded-full border border-[#E6E1D3] object-cover shrink-0"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E9F4EE] text-[#157A45] shrink-0">
                    <User className="h-3.5 w-3.5" strokeWidth={2.2} />
                  </span>
                )}
                <span className="hidden lg:inline max-w-[100px] truncate">
                  {firebaseUser
                    ? (profile?.fullName || firebaseUser.displayName || 'Profile').split(' ')[0]
                    : 'Sign in'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsOrdersOpen(true)}
                className="hidden md:inline-flex items-center gap-2 h-11 px-3.5 rounded-xl text-[13px] font-semibold text-[#132219] hover:bg-[#F5F3EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#157A45]"
              >
                <PackageCheck className="h-[18px] w-[18px] text-[#526058]" strokeWidth={1.9} />
                <span>Orders</span>
                {visibleOrderCount > 0 && (
                  <span className="tabular-nums text-[12px] font-bold text-[#157A45]">
                    ({visibleOrderCount})
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                className={`relative inline-flex items-center justify-center gap-1.5 md:gap-2 h-11 min-w-[44px] px-3 md:px-4 rounded-xl text-[13px] md:text-[14px] font-semibold transition-all duration-150 whitespace-nowrap shrink-0 active:scale-[0.96] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#157A45] focus-visible:ring-offset-2 ${
                  cartCount > 0
                    ? 'bg-[#157A45] text-white hover:bg-[#0F5C33] shadow-sm shadow-[#157A45]/20'
                    : 'bg-[#F5F3EB] text-[#132219] hover:bg-[#ECE8DA]'
                }`}
                aria-label={`Open shopping cart with ${cartCount} items`}
              >
                <ShoppingBag className="h-[19px] w-[19px] shrink-0" strokeWidth={2.1} />
                {cartCount > 0 ? (
                  <span className="flex items-center gap-1.5 tabular-nums">
                    <span className="md:hidden font-bold">{cartCount}</span>
                    <span className="hidden md:inline">
                      {cartCount} {cartCount === 1 ? 'item' : 'items'}
                    </span>
                    <span aria-hidden="true" className="opacity-50 hidden sm:inline">
                      ·
                    </span>
                    <span className="hidden sm:inline font-bold">{formatRupees(grandTotal)}</span>
                  </span>
                ) : (
                  <span className="hidden md:inline">Cart</span>
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
};
