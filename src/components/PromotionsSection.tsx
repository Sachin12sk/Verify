import React, { useMemo, useState } from 'react';
import { ArrowRight, Clock, ShoppingBag, Tag } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { isSafeImageUrl } from '../services/adminApi';
import { resolveAssetUrl } from '../services/apiClient';
import {
  buildDefaultSelection,
  formatRupees,
} from '../services/pricingEngine';
import {
  calculateComboDealSummary,
  formatOfferWindowLabel,
  getOfferDiscountSummary,
  PROMOTION_TYPE_MAP,
  PROMOTION_TYPES,
} from '../services/promotionEngine';
import { ASSETS } from '../data/catalog';
import { PromoOffer, PromotionType } from '../types/store';
import { ProductCard } from './ProductCard';

interface PromotionsSectionProps {
  onShopNow: () => void;
  onExploreCategory: (categoryId: string) => void;
}

export const PromotionsSection: React.FC<PromotionsSectionProps> = ({
  onShopNow,
  onExploreCategory,
}) => {
  const {
    activeOffers,
    products,
    offerClockMs,
    appliedPromo,
    applyPromoCode,
    addSelectionToCart,
    setIsCartOpen,
    showToast,
  } = useStore();

  const [selectedType, setSelectedType] = useState<'all' | PromotionType>('all');

  const homepageOffers = useMemo(
    () =>
      activeOffers
        .filter((o) => o.showOnHomepage !== false)
        .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99)),
    [activeOffers]
  );

  // Only show campaign tabs that have at least one live offer
  const availableTypes = useMemo(() => {
    const present = new Set(homepageOffers.map((o) => o.type));
    return PROMOTION_TYPES.filter((t) => present.has(t.id));
  }, [homepageOffers]);

  const effectiveType: 'all' | PromotionType =
    selectedType === 'all' || availableTypes.some((t) => t.id === selectedType)
      ? selectedType
      : 'all';

  const visibleOffers = useMemo(() => {
    if (effectiveType === 'all') return homepageOffers;
    return homepageOffers.filter((o) => o.type === effectiveType);
  }, [homepageOffers, effectiveType]);

  // Featured product deals matching the currently selected campaign tab
  const featuredProducts = useMemo(() => {
    const targetedIds = new Set<string>();
    const targetedCategoryIds = new Set<string>();

    visibleOffers.forEach((offer) => {
      if (offer.type === 'combo-offers') return;
      offer.targetProductIds?.forEach((id) => targetedIds.add(id));
      offer.productOverrides?.forEach((ov) => targetedIds.add(ov.productId));
      if (offer.categoryId && (!offer.targetProductIds || offer.targetProductIds.length === 0)) {
        targetedCategoryIds.add(offer.categoryId);
      }
    });

    if (targetedIds.size === 0 && targetedCategoryIds.size === 0) {
      return [];
    }

    return products.filter(
      (p) =>
        targetedIds.has(p.id) ||
        targetedCategoryIds.has(p.categoryId) ||
        Boolean(p.secondaryCategoryIds?.some((c) => targetedCategoryIds.has(c)))
    );
  }, [visibleOffers, products]);

  // Combo deals shown as clean bundle cards with original price, bundle price, and savings
  const comboDeals = useMemo(() => {
    return visibleOffers
      .filter((o) => o.type === 'combo-offers')
      .map((o) => calculateComboDealSummary(o, products))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [visibleOffers, products]);

  if (homepageOffers.length === 0) return null;

  const handleOfferAction = (offer: PromoOffer) => {
    if (offer.type === 'combo-offers') {
      const summary = calculateComboDealSummary(offer, products);
      if (!summary) {
        onShopNow();
        return;
      }
      let addedCount = 0;
      const ratio =
        summary.originalTotal > 0
          ? summary.discountedTotal / summary.originalTotal
          : 1;
      const availableItems = summary.products.filter(
        (p) => p.inStock && p.buyingConfig.availableStock > 0
      );
      let allocated = 0;
      availableItems.forEach((p, idx) => {
        const baseSel = buildDefaultSelection(p);
        const unitMrp = Math.max(baseSel.unitMrp, baseSel.unitPrice);
        const isLast = idx === availableItems.length - 1;
        const rawUnit = Math.max(1, Math.round(unitMrp * ratio));
        const discountedUnit =
          isLast && availableItems.length === summary.products.length
            ? Math.max(1, Math.round(summary.discountedTotal - allocated))
            : rawUnit;
        allocated += discountedUnit;
        const res = addSelectionToCart(
          p.id,
          {
            ...baseSel,
            unitPrice: discountedUnit,
            unitMrp,
            label: `${baseSel.label} · Combo`,
            appliedOfferId: offer.id,
            appliedOfferLabel: offer.productLabel || 'Combo Offer',
          },
          1
        );
        if (res.ok) addedCount += 1;
      });
      if (addedCount > 0) {
        showToast(
          `Added ${addedCount} items from ${offer.title}`,
          'success',
          'View cart',
          () => setIsCartOpen(true)
        );
      } else {
        showToast('Combo items are currently out of stock.', 'error');
      }
      return;
    }

    if (offer.code && offer.code.trim().length > 0) {
      const res = applyPromoCode(offer.code);
      if (!res.ok) {
        showToast(`${offer.code}: ${res.message}`, 'info');
        if (offer.categoryId) {
          onExploreCategory(offer.categoryId);
        } else {
          onShopNow();
        }
      }
      return;
    }

    if (offer.categoryId) {
      onExploreCategory(offer.categoryId);
      return;
    }

    const firstTarget = offer.targetProductIds?.[0];
    if (firstTarget) {
      const el = document.getElementById('deals-products-grid');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        return;
      }
    }
    onShopNow();
  };

  const bannerOffers = visibleOffers.filter((o) => o.type !== 'combo-offers');

  return (
    <section
      id="offers"
      className="mt-8 sm:mt-10 py-8 sm:py-10 bg-[#F5F3EB] border-y border-[#E6E1D3] scroll-mt-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-5 sm:space-y-6">
        {/* Section Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h2
              className="font-display text-[22px] sm:text-[28px] font-bold tracking-[-0.02em] text-[#132219]"
              style={{ textWrap: 'balance' }}
            >
              Offers &amp; Daily Promotions
            </h2>
            <p className="text-[13px] sm:text-[14px] text-[#526058] mt-0.5">
              Live deals, scheduled offers, and value combos — expired deals hide automatically.
            </p>
          </div>
          <span className="text-[12px] font-medium text-[#526058] tabular-nums whitespace-nowrap">
            {homepageOffers.length} active{' '}
            {homepageOffers.length === 1 ? 'offer' : 'offers'}
          </span>
        </div>

        {/* Interactive Promotion Category Filter Bar */}
        {availableTypes.length > 1 && (
          <div
            role="tablist"
            aria-label="Filter promotions by campaign"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={effectiveType === 'all'}
              onClick={() => setSelectedType('all')}
              className={`h-9 px-3.5 rounded-lg text-[12px] sm:text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                effectiveType === 'all'
                  ? 'bg-[#157A45] text-white'
                  : 'bg-white text-[#435249] border border-[#E6E1D3] hover:text-[#132219]'
              }`}
            >
              All Active
            </button>
            {availableTypes.map((meta) => {
              const active = effectiveType === meta.id;
              return (
                <button
                  key={meta.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedType(meta.id)}
                  className={`h-9 px-3.5 rounded-lg text-[12px] sm:text-[13px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#157A45] text-white'
                      : 'bg-white text-[#435249] border border-[#E6E1D3] hover:text-[#132219]'
                  }`}
                >
                  {meta.shortLabel}
                </button>
              );
            })}
          </div>
        )}

        {/* Active Campaign Banners — Grouped cleanly across all live categories */}
        {bannerOffers.length > 0 && (() => {
          const groupedBanners = availableTypes
            .filter((t) => t.id !== 'combo-offers')
            .map((meta) => ({
              meta,
              items: bannerOffers.filter((o) => o.type === meta.id),
            }))
            .filter((g) => g.items.length > 0);

          const renderOfferCard = (offer: PromoOffer) => {
            const typeMeta = PROMOTION_TYPE_MAP[offer.type];
            const windowLabel = formatOfferWindowLabel(offer, offerClockMs);
            const isApplied = Boolean(
              offer.code && appliedPromo?.code === offer.code
            );
            const hasBannerImg =
              Boolean(offer.bannerImage) &&
              isSafeImageUrl(offer.bannerImage ?? '');
            const isGreen = offer.accent === 'green';

            return (
              <article
                key={offer.id}
                className={`group rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5 ${
                  isGreen
                    ? 'bg-[#157A45] text-white'
                    : 'bg-white text-[#132219] border border-[#E6E1D3]'
                }`}
              >
                {hasBannerImg && (
                  <div className="relative h-32 w-full overflow-hidden bg-[#ECE8DA]">
                    <img
                      src={resolveAssetUrl(offer.bannerImage!)}
                      alt={offer.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-transparent"
                    />
                    <div className="absolute bottom-2.5 left-3.5 right-3.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-white">
                      <span>{typeMeta?.label}</span>
                      <span className="tabular-nums">
                        {getOfferDiscountSummary(offer)}
                      </span>
                    </div>
                  </div>
                )}

                <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-1.5">
                    {!hasBannerImg && (
                      <div
                        className={`flex items-center gap-1.5 text-[11px] font-medium ${
                          isGreen ? 'text-[#CBEAD7]' : 'text-[#157A45]'
                        }`}
                      >
                        <span>{typeMeta?.label}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {getOfferDiscountSummary(offer)}
                        </span>
                      </div>
                    )}

                    <h3 className="font-display text-[17px] font-bold leading-snug">
                      {offer.title}
                    </h3>

                    <p
                      className={`text-[12px] sm:text-[13px] leading-relaxed line-clamp-2 ${
                        isGreen ? 'text-white/85' : 'text-[#526058]'
                      }`}
                    >
                      {offer.subtitle}
                    </p>

                    <div
                      className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] pt-1 tabular-nums ${
                        isGreen ? 'text-[#D6EFE0]' : 'text-[#66736C]'
                      }`}
                    >
                      {offer.minOrder > 0 && (
                        <span>Min {formatRupees(offer.minOrder)}</span>
                      )}
                      {offer.minOrder > 0 && windowLabel && (
                        <span aria-hidden="true">·</span>
                      )}
                      {windowLabel && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 shrink-0" />
                          {windowLabel}
                        </span>
                      )}
                      {offer.usageLimit && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {Math.max(
                              0,
                              offer.usageLimit - (offer.usedCount ?? 0)
                            )}{' '}
                            left
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div
                    className={`pt-3 border-t flex items-center justify-between gap-2 ${
                      isGreen ? 'border-white/15' : 'border-[#EFECE2]'
                    }`}
                  >
                    {offer.code ? (
                      <span
                        className={`inline-flex items-center gap-1 text-[12px] font-bold tracking-wide ${
                          isGreen ? 'text-white' : 'text-[#132219]'
                        }`}
                      >
                        <Tag className="h-3.5 w-3.5 shrink-0" />
                        {isApplied ? `${offer.code} applied` : offer.code}
                      </span>
                    ) : (
                      <span
                        className={`text-[12px] font-semibold ${
                          isGreen ? 'text-[#CBEAD7]' : 'text-[#157A45]'
                        }`}
                      >
                        Auto-applied
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => handleOfferAction(offer)}
                      className={`inline-flex items-center gap-1 h-8 px-3 rounded-lg text-[12px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isGreen
                          ? 'bg-white text-[#157A45] hover:bg-[#E9F4EE]'
                          : 'bg-[#157A45] text-white hover:bg-[#0F5C33]'
                      }`}
                    >
                      <span>
                        {offer.code
                          ? isApplied
                            ? 'Applied'
                            : 'Apply'
                          : offer.ctaLabel || 'Shop deal'}
                      </span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </article>
            );
          };

          if (effectiveType !== 'all') {
            return (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {bannerOffers.map(renderOfferCard)}
              </div>
            );
          }

          return (
            <div className="space-y-6">
              {groupedBanners.map(({ meta, items }) => (
                <div key={meta.id} className="space-y-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <h3 className="font-display text-[17px] sm:text-[19px] font-bold text-[#132219]">
                        {meta.label}
                      </h3>
                      <p className="text-[12px] text-[#526058]">
                        {meta.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedType(meta.id)}
                      className="text-[12px] font-semibold text-[#157A45] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Focus
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {items.map(renderOfferCard)}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        {/* Combo Offer Bundle Cards */}
        {comboDeals.length > 0 && (
          <div className="space-y-3">
            {effectiveType === 'all' && (
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h3 className="font-display text-[17px] sm:text-[19px] font-bold text-[#132219]">
                    Combo Offers
                  </h3>
                  <p className="text-[12px] text-[#526058]">
                    Value bundles pairing complementary kitchen vegetables.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedType('combo-offers')}
                  className="text-[12px] font-semibold text-[#157A45] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Focus
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {comboDeals.map((combo) => {
              const { offer } = combo;
              const imgUrl =
                offer.bannerImage && isSafeImageUrl(offer.bannerImage)
                  ? offer.bannerImage
                  : ASSETS.daily;
              const windowLabel = formatOfferWindowLabel(offer, offerClockMs);

              return (
                <article
                  key={offer.id}
                  className="rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden flex flex-col sm:flex-row"
                >
                  <div className="sm:w-[38%] aspect-[16/10] sm:aspect-auto relative bg-[#ECE8DA] shrink-0">
                    <img
                      src={resolveAssetUrl(imgUrl)}
                      alt={offer.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-[#157A45]">
                        <span>Combo Offer</span>
                        {windowLabel && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#526058] tabular-nums">
                              {windowLabel}
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="font-display text-[17px] font-bold text-[#132219] leading-snug">
                        {offer.title}
                      </h3>
                      <p className="text-[12px] text-[#526058] leading-relaxed">
                        {combo.products.map((p) => p.name).join(' + ')}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-[#EFECE2] flex items-center justify-between gap-3">
                      <div className="tabular-nums leading-tight">
                        <div className="flex items-baseline gap-2">
                          <span className="font-display text-[20px] font-bold text-[#132219]">
                            {formatRupees(combo.discountedTotal)}
                          </span>
                          {combo.originalTotal > combo.discountedTotal && (
                            <span className="text-[12px] text-[#738079] line-through">
                              {formatRupees(combo.originalTotal)}
                            </span>
                          )}
                        </div>
                        {combo.savings > 0 && (
                          <div className="text-[11px] font-semibold text-[#157A45]">
                            Save {formatRupees(combo.savings)} ({combo.discountPercent}% off)
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleOfferAction(offer)}
                        className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" />
                        Add combo
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
            </div>
          </div>
        )}

        {/* Product-specific discounted items for the active promotion view */}
        {featuredProducts.length > 0 && (
          <div id="deals-products-grid" className="pt-2 space-y-3 scroll-mt-24">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display text-[17px] sm:text-[19px] font-bold text-[#132219]">
                {effectiveType === 'all'
                  ? 'Discounted vegetables right now'
                  : `${PROMOTION_TYPE_MAP[effectiveType].label} picks`}
              </h3>
              <span className="text-[12px] text-[#526058] tabular-nums">
                {featuredProducts.length}{' '}
                {featuredProducts.length === 1 ? 'item' : 'items'}
              </span>
            </div>
            <div className="flex md:grid md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 snap-x">
              {featuredProducts.slice(0, 10).map((product) => (
                <div
                  key={product.id}
                  className="w-[172px] sm:w-[205px] md:w-auto shrink-0 snap-start"
                >
                  <ProductCard product={product} />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
