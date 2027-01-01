import { ASSETS } from '../data/catalog';
import { BannerItem } from '../types/store';

const BANNERS_KEY = 'vegify_banners_v1';

export const SEED_BANNERS: BannerItem[] = [
  {
    id: 'banner-hero-main',
    kind: 'hero',
    badgeText: 'Picked this morning',
    title: 'Farm-fresh greens, at your door fast.',
    subtitle:
      'Hand-sorted vegetables, leafy herbs, and crisp salad essentials packed fresh from local growers.',
    ctaLabel: 'Shop fresh produce',
    promoCode: 'FRESH25',
    imageUrl: ASSETS.hero,
    accent: 'cream',
    isActive: true,
    sortOrder: 1,
  },
];

function readBanners(): BannerItem[] {
  try {
    const raw = window.localStorage.getItem(BANNERS_KEY);
    if (!raw) return SEED_BANNERS;
    const parsed = JSON.parse(raw) as BannerItem[];
    if (!Array.isArray(parsed)) return SEED_BANNERS;
    return parsed.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  } catch {
    return SEED_BANNERS;
  }
}

function writeBanners(banners: BannerItem[]): void {
  try {
    window.localStorage.setItem(BANNERS_KEY, JSON.stringify(banners));
  } catch {
    // Ignore storage quota errors
  }
}

export const bannerRepository = {
  list(): BannerItem[] {
    return readBanners();
  },

  save(banners: BannerItem[]): BannerItem[] {
    const sorted = banners.slice().sort((a, b) => a.sortOrder - b.sortOrder);
    writeBanners(sorted);
    return sorted;
  },

  upsert(banner: BannerItem): BannerItem[] {
    const current = this.list();
    const idx = current.findIndex((b) => b.id === banner.id);
    const next =
      idx >= 0
        ? current.map((b) => (b.id === banner.id ? banner : b))
        : [...current, banner];
    return this.save(next);
  },

  remove(bannerId: string): BannerItem[] {
    return this.save(this.list().filter((b) => b.id !== bannerId));
  },

  reset(): BannerItem[] {
    return this.save(SEED_BANNERS);
  },
};
