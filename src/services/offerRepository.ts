import { ASSETS, PROMO_OFFERS } from '../data/catalog';
import { PromoOffer } from '../types/store';

const OFFERS_KEY = 'vegify_offers_v2';

function hoursFromNowIso(hours: number): string {
  return new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
}

function buildSeedOffers(): PromoOffer[] {
  const migratedCoupons: PromoOffer[] = PROMO_OFFERS.map((offer, idx) => ({
    ...offer,
    type:
      offer.code === 'FRESH25'
        ? 'todays-best-deals'
        : offer.code === 'GREEN45'
          ? 'special-vegetable-offers'
          : 'limited-time-deals',
    productLabel:
      offer.code === 'FRESH25'
        ? '25% Off Basket'
        : offer.code === 'GREEN45'
          ? 'Leafy Special'
          : 'Free Delivery',
    showOnHomepage: true,
    priority: idx + 1,
    usedCount: 0,
    isActive: true,
    startAt: hoursFromNowIso(-24),
    endAt: hoursFromNowIso(24 * 30),
  }));

  const campaignOffers: PromoOffer[] = [
    {
      id: 'deal-todays-best-staples',
      code: '',
      type: 'todays-best-deals',
      title: "Today's Best Mandi Deals",
      subtitle:
        'Extra 15% off fresh Potato, Onion, and Tomato harvested this morning.',
      bannerImage: ASSETS.potatoOnion,
      ctaLabel: 'Grab daily deals',
      productLabel: "Today's Best Deal",
      minOrder: 0,
      discountType: 'percent',
      discountValue: 15,
      targetProductIds: ['potato', 'onion', 'tomato'],
      startAt: hoursFromNowIso(-6),
      endAt: hoursFromNowIso(18),
      usageLimit: 200,
      usedCount: 14,
      showOnHomepage: true,
      priority: 1,
      accent: 'green',
      isActive: true,
    },
    {
      id: 'deal-special-greens',
      code: '',
      type: 'special-vegetable-offers',
      title: 'Special Leafy Greens Offer',
      subtitle:
        'Crisp Palak, Coriander, and Methi at special farm-direct fixed prices.',
      bannerImage: ASSETS.leafy,
      ctaLabel: 'Shop leafy greens',
      productLabel: 'Special Offer',
      minOrder: 0,
      discountType: 'percent',
      discountValue: 20,
      targetProductIds: ['spinach', 'coriander', 'fenugreek'],
      productOverrides: [
        { productId: 'spinach', discountType: 'fixed-price', discountValue: 18 },
        { productId: 'coriander', discountType: 'fixed-price', discountValue: 12 },
      ],
      startAt: hoursFromNowIso(-12),
      endAt: hoursFromNowIso(24 * 10),
      showOnHomepage: true,
      priority: 2,
      accent: 'cream',
      isActive: true,
    },
    {
      id: 'deal-limited-flash',
      code: '',
      type: 'limited-time-deals',
      title: 'Limited Time Express Markdown',
      subtitle:
        'Flash savings on Cauliflower, Lemon, and Green Chilli — automatically hides when timer ends.',
      bannerImage: ASSETS.lemonCauli,
      ctaLabel: 'Shop flash deal',
      productLabel: 'Limited Time',
      minOrder: 0,
      discountType: 'percent',
      discountValue: 22,
      targetProductIds: ['cauliflower', 'lemon', 'green-chilli'],
      startAt: hoursFromNowIso(-2),
      endAt: hoursFromNowIso(10),
      usageLimit: 100,
      usedCount: 23,
      showOnHomepage: true,
      priority: 3,
      accent: 'green',
      isActive: true,
    },
    {
      id: 'deal-combo-sabzi',
      code: '',
      type: 'combo-offers',
      title: 'Daily Sabzi Essentials Combo',
      subtitle:
        'Aloo + Pyaz + Tamatar + Hari Mirch + Dhaniya packed together at one flat bundle price.',
      bannerImage: ASSETS.daily,
      ctaLabel: 'Add combo to cart',
      productLabel: 'Combo Offer',
      minOrder: 0,
      discountType: 'fixed-price',
      discountValue: 99,
      targetProductIds: ['potato', 'onion', 'tomato', 'green-chilli', 'coriander'],
      startAt: hoursFromNowIso(-24),
      endAt: hoursFromNowIso(24 * 14),
      showOnHomepage: true,
      priority: 4,
      accent: 'cream',
      isActive: true,
    },
    {
      id: 'deal-bestseller-savings',
      code: '',
      type: 'best-seller-discounts',
      title: 'Best Seller Favorites On Sale',
      subtitle:
        'Flat savings on our most reordered fresh vegetables: Brinjal, Cucumber, and Okra.',
      bannerImage: ASSETS.brinjalOkra,
      ctaLabel: 'Shop best sellers',
      productLabel: 'Best Seller Deal',
      minOrder: 0,
      discountType: 'flat',
      discountValue: 8,
      targetProductIds: ['brinjal', 'cucumber', 'okra'],
      startAt: hoursFromNowIso(-24),
      endAt: hoursFromNowIso(24 * 7),
      showOnHomepage: true,
      priority: 5,
      accent: 'green',
      isActive: true,
    },
    {
      id: 'deal-weekend-basket',
      code: 'WEEKEND40',
      type: 'weekend-offers',
      title: 'Weekend Family Feast Offer',
      subtitle:
        'Flat ₹40 off weekend orders above ₹249 across fresh vegetables and salads.',
      bannerImage: ASSETS.exotic,
      ctaLabel: 'Apply WEEKEND40',
      productLabel: 'Weekend Deal',
      minOrder: 249,
      discountType: 'flat',
      discountValue: 40,
      usageLimit: 150,
      perCustomerLimit: 2,
      usedCount: 9,
      startAt: hoursFromNowIso(-12),
      endAt: hoursFromNowIso(24 * 5),
      showOnHomepage: true,
      priority: 6,
      accent: 'cream',
      isActive: true,
    },
    {
      id: 'deal-seasonal-harvest',
      code: '',
      type: 'seasonal-offers',
      title: 'Peak Seasonal Harvest Savings',
      subtitle:
        'Sweet Green Peas, Golden Corn, and Farm Pumpkin freshly picked with 18% off.',
      bannerImage: ASSETS.seasonal,
      ctaLabel: 'Shop seasonal',
      productLabel: 'Seasonal Offer',
      minOrder: 0,
      discountType: 'percent',
      discountValue: 18,
      targetProductIds: ['green-peas', 'sweet-corn', 'pumpkin'],
      startAt: hoursFromNowIso(-24),
      endAt: hoursFromNowIso(24 * 20),
      showOnHomepage: true,
      priority: 7,
      accent: 'green',
      isActive: true,
    },
    {
      id: 'deal-scheduled-nextweek',
      code: 'EARLY15',
      type: 'seasonal-offers',
      title: 'Next Harvest Preview Offer',
      subtitle:
        'Scheduled offer that stays hidden on the storefront until its start date arrives.',
      bannerImage: ASSETS.root,
      ctaLabel: 'Coming soon',
      productLabel: 'Upcoming',
      minOrder: 199,
      discountType: 'percent',
      discountValue: 15,
      maxDiscount: 75,
      startAt: hoursFromNowIso(24 * 3),
      endAt: hoursFromNowIso(24 * 10),
      showOnHomepage: true,
      priority: 8,
      accent: 'cream',
      isActive: true,
    },
  ];

  return [...campaignOffers, ...migratedCoupons];
}

function readOffers(): PromoOffer[] {
  try {
    const raw = window.localStorage.getItem(OFFERS_KEY);
    if (!raw) return buildSeedOffers();
    const parsed = JSON.parse(raw) as PromoOffer[];
    if (!Array.isArray(parsed)) return buildSeedOffers();
    return parsed.map((o) => ({
      ...o,
      type: o.type ?? 'special-vegetable-offers',
      isActive: o.isActive !== false,
      showOnHomepage: o.showOnHomepage !== false,
      usedCount: typeof o.usedCount === 'number' ? o.usedCount : 0,
    }));
  } catch {
    return buildSeedOffers();
  }
}

function writeOffers(offers: PromoOffer[]): void {
  try {
    window.localStorage.setItem(OFFERS_KEY, JSON.stringify(offers));
  } catch {
    // Ignore storage quota errors
  }
}

export const offerRepository = {
  list(): PromoOffer[] {
    return readOffers().sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
  },

  save(offers: PromoOffer[]): PromoOffer[] {
    const sorted = [...offers].sort(
      (a, b) => (a.priority ?? 99) - (b.priority ?? 99)
    );
    writeOffers(sorted);
    return sorted;
  },

  upsert(offer: PromoOffer): PromoOffer[] {
    const nowIso = new Date().toISOString();
    const normalized: PromoOffer = {
      ...offer,
      updatedAt: nowIso,
      createdAt: offer.createdAt ?? nowIso,
    };
    const current = this.list();
    const idx = current.findIndex((o) => o.id === normalized.id);
    const next =
      idx >= 0
        ? current.map((o) => (o.id === normalized.id ? normalized : o))
        : [...current, normalized];
    return this.save(next);
  },

  incrementUsage(offerId: string): PromoOffer[] {
    return this.incrementUsageBulk([offerId]);
  },

  incrementUsageBulk(offerIds: string[]): PromoOffer[] {
    const unique = new Set(offerIds.filter(Boolean));
    if (unique.size === 0) return this.list();
    const current = this.list();
    const next = current.map((o) =>
      unique.has(o.id) ? { ...o, usedCount: (o.usedCount ?? 0) + 1 } : o
    );
    return this.save(next);
  },

  remove(offerId: string): PromoOffer[] {
    return this.save(this.list().filter((o) => o.id !== offerId));
  },

  reset(): PromoOffer[] {
    return this.save(buildSeedOffers());
  },
};
