import React from 'react';
import { ArrowRight, Clock, Leaf, Tag } from 'lucide-react';
import { ASSETS } from '../data/catalog';
import { useStore } from '../context/StoreContext';
import { isSafeImageUrl } from '../services/adminApi';
import { resolveAssetUrl } from '../services/apiClient';
import { PromoOffer } from '../types/store';
import { SearchBar } from './SearchBar';

interface HeroSectionProps {
  onShopNow: () => void;
  onExploreCategory: (categoryId?: string) => void;
}

export const HeroSection: React.FC<HeroSectionProps> = ({
  onShopNow,
  onExploreCategory,
}) => {
  const {
    activeBanners,
    activeCouponOffers,
    schedule,
    applyPromoCode,
    appliedPromo,
    showToast,
  } = useStore();

  const heroBanner =
    activeBanners.find((b) => b.kind === 'hero') ?? {
      id: 'fallback-hero',
      kind: 'hero' as const,
      badgeText: 'Picked this morning',
      title: 'Farm-fresh greens, at your door fast.',
      subtitle:
        'Hand-sorted vegetables, leafy herbs, and crisp salad essentials packed fresh from local growers.',
      ctaLabel: 'Shop fresh produce',
      promoCode: activeCouponOffers[0]?.code,
      imageUrl: ASSETS.hero,
      accent: 'cream' as const,
      isActive: true,
      sortOrder: 1,
    };

  const heroImage = isSafeImageUrl(heroBanner.imageUrl)
    ? heroBanner.imageUrl
    : ASSETS.hero;

  const extraPromoBanners = activeBanners.filter((b) => b.kind === 'promo');
  const primaryOffer =
    activeCouponOffers.find((o) => o.code === heroBanner.promoCode) ??
    activeCouponOffers[0] ??
    null;

  const handlePromoClick = (offer: PromoOffer) => {
    if (offer.categoryId) {
      onExploreCategory(offer.categoryId);
      showToast(`Showing category — use code ${offer.code}`, 'info');
      return;
    }
    const res = applyPromoCode(offer.code);
    if (!res.ok) {
      showToast(`Code ${offer.code}: ${res.message}`, 'info');
      onShopNow();
    }
  };

  return (
    <section className="mx-auto max-w-7xl px-3 sm:px-6 lg:px-8 pt-3 sm:pt-6">
      {/* Mobile Prominent Bilingual Search Bar */}
      <div className="md:hidden mb-3">
        <SearchBar variant="prominent" />
      </div>

      {/* Main Hero Banner (Admin-editable via Banner Management) */}
      <div className="relative overflow-hidden rounded-2xl sm:rounded-[28px] bg-[#F5F3EB] border border-[#E6E1D3] min-h-[205px] sm:min-h-[340px] lg:min-h-[390px] flex items-center">
        <img
          src={resolveAssetUrl(heroImage)}
          alt={heroBanner.title}
          loading="eager"
          decoding="async"
          fetchPriority="high"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover object-right select-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#F5F3EB] via-[#F5F3EB]/92 to-[#F5F3EB]/15 md:via-[#F5F3EB]/85 md:to-transparent"
        />

        <div className="relative z-10 max-w-xl px-4 py-5 sm:px-10 sm:py-12 lg:px-14">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] sm:text-[13px] font-medium text-[#157A45] mb-2 sm:mb-3">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
              <span className="tabular-nums">
                {schedule.sameDayExpressAvailable
                  ? '~1 hr delivery'
                  : 'Next-day 10 AM+'}
              </span>
            </span>
            {heroBanner.badgeText && (
              <>
                <span aria-hidden="true" className="text-[#B8B19D]">·</span>
                <span className="inline-flex items-center gap-1.5 text-[#435249]">
                  <Leaf
                    className="h-3.5 w-3.5 text-[#157A45] shrink-0"
                    strokeWidth={2.2}
                  />
                  {heroBanner.badgeText}
                </span>
              </>
            )}
          </div>

          <h1
            className="font-display font-bold tracking-[-0.025em] text-[#132219] leading-[1.08] mb-2 sm:mb-4"
            style={{
              fontSize: 'clamp(1.55rem, 3.8vw, 3.35rem)',
              textWrap: 'balance',
            }}
          >
            {heroBanner.title}
          </h1>

          <p className="text-[13px] sm:text-[16px] text-[#435249] leading-snug sm:leading-relaxed max-w-md mb-4 sm:mb-6 line-clamp-2 sm:line-clamp-none">
            {heroBanner.subtitle}
          </p>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                if (heroBanner.targetCategoryId) {
                  onExploreCategory(heroBanner.targetCategoryId);
                } else {
                  onShopNow();
                }
              }}
              className="inline-flex items-center gap-2 h-11 sm:h-12 px-6 rounded-xl bg-[#157A45] text-white text-[14px] sm:text-[15px] font-semibold shadow-sm shadow-[#157A45]/20 hover:bg-[#0F5C33] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
            >
              <span>{heroBanner.ctaLabel || 'Shop fresh produce'}</span>
              <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.2} />
            </button>
            {primaryOffer && (
              <button
                type="button"
                onClick={() => handlePromoClick(primaryOffer)}
                className="inline-flex items-center gap-1.5 h-11 sm:h-12 px-4 rounded-xl bg-white/85 backdrop-blur-sm text-[#132219] border border-[#DFD9C7] text-[13px] sm:text-[14px] font-semibold hover:bg-white transition-colors whitespace-nowrap cursor-pointer"
              >
                <Tag className="h-3.5 w-3.5 text-[#157A45]" strokeWidth={2.2} />
                <span>
                  {appliedPromo?.code === primaryOffer.code
                    ? `${primaryOffer.code} applied`
                    : `${primaryOffer.code}`}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Extra Admin Promotional Banners */}
      {extraPromoBanners.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 mt-4">
          {extraPromoBanners.map((banner) => (
            <button
              key={banner.id}
              type="button"
              onClick={() => {
                if (banner.targetCategoryId) {
                  onExploreCategory(banner.targetCategoryId);
                } else if (banner.promoCode) {
                  const found = activeCouponOffers.find(
                    (o) => o.code.toUpperCase() === banner.promoCode?.toUpperCase()
                  );
                  if (found) handlePromoClick(found);
                  else onShopNow();
                } else {
                  onShopNow();
                }
              }}
              className={`relative overflow-hidden text-left rounded-2xl p-5 border flex items-center justify-between gap-4 transition-all hover:-translate-y-0.5 cursor-pointer ${
                banner.accent === 'green'
                  ? 'bg-[#157A45] text-white border-[#157A45]'
                  : 'bg-[#F5F3EB] text-[#132219] border-[#E6E1D3]'
              }`}
            >
              <div className="min-w-0 z-10">
                {banner.badgeText && (
                  <div
                    className={`text-[11px] font-semibold tracking-wide mb-1 ${
                      banner.accent === 'green' ? 'text-[#CBEAD7]' : 'text-[#157A45]'
                    }`}
                  >
                    {banner.badgeText}
                  </div>
                )}
                <div className="font-display text-[17px] font-bold leading-snug">
                  {banner.title}
                </div>
                <div
                  className={`text-[12px] mt-0.5 ${
                    banner.accent === 'green' ? 'text-white/85' : 'text-[#526058]'
                  }`}
                >
                  {banner.subtitle}
                </div>
              </div>
              {isSafeImageUrl(banner.imageUrl) && (
                <img
                  src={resolveAssetUrl(banner.imageUrl)}
                  alt={banner.title}
                  loading="lazy"
                  decoding="async"
                  className="h-16 w-16 rounded-xl object-cover shrink-0 border border-white/20"
                />
              )}
            </button>
          ))}
        </div>
      )}

      {/* Dynamic Coupon Offers Strip (Admin-editable via Offers & Discounts) */}
      {activeCouponOffers.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mt-4 sm:mt-5">
          {activeCouponOffers.slice(0, 3).map((offer) => {
            const isApplied = appliedPromo?.code === offer.code;
            return (
              <button
                key={offer.id}
                type="button"
                onClick={() => handlePromoClick(offer)}
                className={`group text-left flex items-center justify-between gap-4 rounded-2xl p-4 sm:p-5 transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#157A45] cursor-pointer ${
                  offer.accent === 'green'
                    ? 'bg-[#157A45] text-white shadow-sm shadow-[#157A45]/15 hover:bg-[#0F5C33]'
                    : 'bg-[#F5F3EB] text-[#132219] border border-[#E6E1D3] hover:bg-[#EFECE1]'
                }`}
              >
                <div className="min-w-0">
                  <div
                    className={`text-[11px] font-semibold tracking-wide mb-1 tabular-nums ${
                      offer.accent === 'green' ? 'text-[#CBEAD7]' : 'text-[#157A45]'
                    }`}
                  >
                    {isApplied ? 'Applied to basket' : `Code ${offer.code}`}
                  </div>
                  <div className="font-display text-[15px] sm:text-[16px] font-semibold leading-snug truncate">
                    {offer.title}
                  </div>
                  <div
                    className={`text-[12px] mt-0.5 truncate ${
                      offer.accent === 'green' ? 'text-white/80' : 'text-[#526058]'
                    }`}
                  >
                    {offer.subtitle}
                  </div>
                </div>
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:translate-x-0.5 ${
                    offer.accent === 'green'
                      ? 'bg-white/15 text-white'
                      : 'bg-white text-[#157A45] border border-[#E6E1D3]'
                  }`}
                  aria-hidden="true"
                >
                  <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
