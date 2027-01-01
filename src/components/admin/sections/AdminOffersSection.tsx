import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  RotateCcw,
  Search,
  Tag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { ASSETS } from '../../../data/catalog';
import { adminApi, isSafeImageUrl } from '../../../services/adminApi';
import { resolveAssetUrl } from '../../../services/apiClient';
import { formatRupees } from '../../../services/pricingEngine';
import {
  calculateComboDealSummary,
  computeDiscountedUnitPrice,
  formatOfferWindowLabel,
  fromISTDateTimeInput,
  getOfferDiscountSummary,
  getOfferLifecycleStatus,
  getOfferStatusLabel,
  MAX_DISCOUNT_PERCENT,
  PROMOTION_TYPE_MAP,
  PROMOTION_TYPES,
  toISTDateTimeInput,
  validateOffer,
} from '../../../services/promotionEngine';
import {
  ProductDiscountOverride,
  PromoOffer,
  PromotionDiscountType,
  PromotionLifecycleStatus,
  PromotionType,
} from '../../../types/store';

interface AdminOffersSectionProps {
  adminToken: string;
}

const PRESET_BANNERS = [
  { label: 'Daily Staples', url: ASSETS.daily },
  { label: 'Potato & Onion', url: ASSETS.potatoOnion },
  { label: 'Leafy Greens', url: ASSETS.leafy },
  { label: 'Lemon & Cauli', url: ASSETS.lemonCauli },
  { label: 'Brinjal & Okra', url: ASSETS.brinjalOkra },
  { label: 'Seasonal Harvest', url: ASSETS.seasonal },
  { label: 'Exotic & Premium', url: ASSETS.exotic },
];

const STATUS_STYLE: Record<PromotionLifecycleStatus, string> = {
  live: 'bg-[#E9F4EE] text-[#157A45]',
  scheduled: 'bg-[#EFF6FF] text-[#1D4ED8]',
  expired: 'bg-[#F5F3EB] text-[#66736C]',
  paused: 'bg-[#FFF8EB] text-[#8A560E]',
  'limit-reached': 'bg-[#FEF3F2] text-[#B42318]',
};

export const AdminOffersSection: React.FC<AdminOffersSectionProps> = ({
  adminToken,
}) => {
  const {
    allOffers,
    allProducts,
    allCategories,
    offerClockMs,
    saveOffer,
    deleteOffer,
    resetOffers,
    showToast,
  } = useStore();

  const [statusFilter, setStatusFilter] = useState<'all' | PromotionLifecycleStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | PromotionType>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [editing, setEditing] = useState<PromoOffer | null>(null);
  const [productPickerQuery, setProductPickerQuery] = useState('');
  const [startInput, setStartInput] = useState('');
  const [endInput, setEndInput] = useState('');
  const [formError, setFormError] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const counts = useMemo(() => {
    const map: Record<PromotionLifecycleStatus, number> = {
      live: 0,
      scheduled: 0,
      expired: 0,
      paused: 0,
      'limit-reached': 0,
    };
    allOffers.forEach((o) => {
      const s = getOfferLifecycleStatus(o, offerClockMs);
      map[s] += 1;
    });
    return map;
  }, [allOffers, offerClockMs]);

  const filteredOffers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return allOffers.filter((offer) => {
      const status = getOfferLifecycleStatus(offer, offerClockMs);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (typeFilter !== 'all' && offer.type !== typeFilter) return false;
      if (q) {
        const hay = `${offer.title} ${offer.subtitle} ${offer.code} ${offer.productLabel ?? ''} ${PROMOTION_TYPE_MAP[offer.type]?.label ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allOffers, offerClockMs, statusFilter, typeFilter, searchTerm]);

  const filteredPickerProducts = useMemo(() => {
    const q = productPickerQuery.trim().toLowerCase();
    if (!q) return allProducts;
    return allProducts.filter((p) =>
      `${p.name} ${p.hindiName ?? ''} ${p.id}`.toLowerCase().includes(q)
    );
  }, [allProducts, productPickerQuery]);

  const openEditor = (offer: PromoOffer) => {
    setEditing({
      ...offer,
      targetProductIds: offer.targetProductIds ? [...offer.targetProductIds] : [],
      productOverrides: offer.productOverrides
        ? offer.productOverrides.map((ov) => ({ ...ov }))
        : [],
    });
    setStartInput(toISTDateTimeInput(offer.startAt));
    setEndInput(toISTDateTimeInput(offer.endAt));
    setProductPickerQuery('');
    setFormError('');
  };

  const openNew = (defaultType: PromotionType = 'todays-best-deals') => {
    const meta = PROMOTION_TYPE_MAP[defaultType];
    openEditor({
      id: `offer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      code: '',
      type: defaultType,
      title: '',
      subtitle: '',
      bannerImage: ASSETS.daily,
      ctaLabel: defaultType === 'combo-offers' ? 'Add combo' : 'Shop deal',
      productLabel: meta.defaultBadge,
      minOrder: 0,
      discountType: defaultType === 'combo-offers' ? 'fixed-price' : 'percent',
      discountValue: defaultType === 'combo-offers' ? 99 : 15,
      targetProductIds: [],
      productOverrides: [],
      showOnHomepage: true,
      priority: allOffers.length + 1,
      usedCount: 0,
      accent: meta.defaultAccent,
      isActive: true,
    });
  };

  const handleDuplicate = (offer: PromoOffer) => {
    const copy: PromoOffer = {
      ...offer,
      id: `offer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${offer.title} (Copy)`,
      code: offer.code ? `${offer.code}COPY` : '',
      usedCount: 0,
      isActive: false,
      priority: allOffers.length + 1,
    };
    saveOffer(copy);
    showToast('Duplicated offer (paused until you review)', 'success');
    openEditor(copy);
  };

  const handleUploadBanner = async (file: File) => {
    if (!editing) return;
    setUploading(true);
    try {
      const url = await adminApi.uploadImage(adminToken, file);
      setEditing({ ...editing, bannerImage: url });
      showToast('Promotional banner uploaded', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  const applySchedulePreset = (preset: '24h' | 'weekend' | '7d' | 'clear') => {
    if (preset === 'clear') {
      setStartInput('');
      setEndInput('');
      return;
    }
    const now = new Date();
    if (preset === '24h') {
      setStartInput(toISTDateTimeInput(now.toISOString()));
      setEndInput(
        toISTDateTimeInput(new Date(now.getTime() + 24 * 3600 * 1000).toISOString())
      );
      return;
    }
    if (preset === '7d') {
      setStartInput(toISTDateTimeInput(now.toISOString()));
      setEndInput(
        toISTDateTimeInput(
          new Date(now.getTime() + 7 * 24 * 3600 * 1000).toISOString()
        )
      );
      return;
    }
    // Next upcoming Saturday 00:00 IST to Sunday 23:59 IST
    const day = now.getDay();
    const daysToSat = (6 - day + 7) % 7;
    const sat = new Date(now.getTime() + daysToSat * 24 * 3600 * 1000);
    const sun = new Date(sat.getTime() + 2 * 24 * 3600 * 1000 - 60000);
    setStartInput(`${toISTDateTimeInput(sat.toISOString()).slice(0, 10)}T00:00`);
    setEndInput(`${toISTDateTimeInput(sun.toISOString()).slice(0, 10)}T23:59`);
  };

  const toggleTargetProduct = (productId: string) => {
    if (!editing) return;
    const current = editing.targetProductIds ?? [];
    const exists = current.includes(productId);
    const nextTargets = exists
      ? current.filter((id) => id !== productId)
      : [...current, productId];
    const nextOverrides = exists
      ? (editing.productOverrides ?? []).filter((o) => o.productId !== productId)
      : editing.productOverrides ?? [];
    setEditing({
      ...editing,
      targetProductIds: nextTargets,
      productOverrides: nextOverrides,
    });
  };

  const setProductOverride = (
    productId: string,
    patch: Partial<ProductDiscountOverride> | null
  ) => {
    if (!editing) return;
    const current = editing.productOverrides ?? [];
    if (patch === null) {
      setEditing({
        ...editing,
        productOverrides: current.filter((o) => o.productId !== productId),
      });
      return;
    }
    const existing = current.find((o) => o.productId === productId);
    const prod = allProducts.find((p) => p.id === productId);
    const nextItem: ProductDiscountOverride = existing
      ? { ...existing, ...patch }
      : {
          productId,
          discountType: patch.discountType ?? 'percent',
          discountValue:
            patch.discountValue ??
            (prod ? Math.max(1, Math.round(prod.buyingConfig.pricePerUnit * 0.85)) : 10),
        };
    const next = existing
      ? current.map((o) => (o.productId === productId ? nextItem : o))
      : [...current, nextItem];
    setEditing({ ...editing, productOverrides: next });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;

    const cleanCode = editing.code
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');

    if (
      cleanCode &&
      allOffers.some(
        (o) =>
          o.id !== editing.id &&
          o.code &&
          o.code.toUpperCase() === cleanCode
      )
    ) {
      setFormError(`Promo code "${cleanCode}" is already used by another offer.`);
      return;
    }

    const candidate: PromoOffer = {
      ...editing,
      code: cleanCode,
      title: editing.title.trim(),
      subtitle: editing.subtitle.trim(),
      ctaLabel: editing.ctaLabel?.trim() || undefined,
      productLabel: editing.productLabel?.trim() || undefined,
      bannerImage:
        editing.bannerImage && isSafeImageUrl(editing.bannerImage)
          ? editing.bannerImage.trim()
          : undefined,
      minOrder: Math.max(0, Number(editing.minOrder) || 0),
      discountValue:
        editing.discountType === 'free-delivery'
          ? 0
          : Number(editing.discountValue),
      maxDiscount:
        editing.discountType === 'percent' && editing.maxDiscount
          ? Number(editing.maxDiscount)
          : undefined,
      startAt: startInput ? fromISTDateTimeInput(startInput) : undefined,
      endAt: endInput ? fromISTDateTimeInput(endInput) : undefined,
      usageLimit: editing.usageLimit ? Math.floor(Number(editing.usageLimit)) : undefined,
      perCustomerLimit: editing.perCustomerLimit
        ? Math.floor(Number(editing.perCustomerLimit))
        : undefined,
      priority: Math.max(1, Math.floor(Number(editing.priority) || 1)),
      isActive: editing.isActive !== false,
      showOnHomepage: editing.showOnHomepage !== false,
    };

    const validationError = validateOffer(candidate, allProducts);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    saveOffer(candidate);
    setEditing(null);
    setFormError('');
    showToast(`Saved "${candidate.title}"`, 'success');
  };

  const comboPreview = useMemo(() => {
    if (!editing || editing.type !== 'combo-offers') return null;
    return calculateComboDealSummary(editing, allProducts);
  }, [editing, allProducts]);

  return (
    <div className="space-y-5">
      {/* Summary KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[12px] text-[#526058]">Total Campaigns</div>
          <div className="font-display text-[24px] font-bold text-[#132219] tabular-nums mt-1">
            {allOffers.length}
          </div>
          <div className="text-[11px] text-[#738079]">Unlimited allowed</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[12px] text-[#526058]">Live on Storefront</div>
          <div className="font-display text-[24px] font-bold text-[#157A45] tabular-nums mt-1">
            {counts.live}
          </div>
          <div className="text-[11px] text-[#738079]">Visible to customers</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[12px] text-[#526058]">Scheduled</div>
          <div className="font-display text-[24px] font-bold text-[#1D4ED8] tabular-nums mt-1">
            {counts.scheduled}
          </div>
          <div className="text-[11px] text-[#738079]">Auto-starts on date</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[12px] text-[#526058]">Expired / Paused</div>
          <div className="font-display text-[24px] font-bold text-[#8A560E] tabular-nums mt-1">
            {counts.expired + counts.paused + counts['limit-reached']}
          </div>
          <div className="text-[11px] text-[#738079]">Auto-hidden safely</div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="h-4 w-4 text-[#738079] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search offers, codes, labels…"
              className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white pl-9 pr-3 text-[13px] focus:border-[#157A45] focus:outline-none"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) =>
              setTypeFilter(e.target.value as 'all' | PromotionType)
            }
            aria-label="Filter by campaign category"
            className="h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] text-[#132219]"
          >
            <option value="all">All 7 Campaign Types</option>
            {PROMOTION_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#ECE8DA]/70 overflow-x-auto no-scrollbar">
            {(['all', 'live', 'scheduled', 'expired', 'paused'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`h-8 px-2.5 rounded-lg text-[12px] font-semibold capitalize whitespace-nowrap cursor-pointer transition-colors ${
                    statusFilter === st
                      ? 'bg-white text-[#132219] shadow-xs'
                      : 'text-[#526058] hover:text-[#132219]'
                  }`}
                >
                  {st}
                </button>
              )
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              resetOffers();
              showToast('Restored default promotional campaigns', 'info');
            }}
            className="inline-flex items-center gap-1.5 h-10 px-3 rounded-xl border border-[#E6E1D3] bg-white text-[#526058] text-[12px] font-semibold hover:text-[#132219] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => openNew(typeFilter === 'all' ? 'todays-best-deals' : typeFilter)}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Create Offer
          </button>
        </div>
      </div>

      {/* Offers Grid */}
      {filteredOffers.length === 0 ? (
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-10 text-center space-y-3">
          <p className="text-[14px] text-[#526058]">
            No offers match your current filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('all');
              setTypeFilter('all');
              setSearchTerm('');
            }}
            className="text-[13px] font-semibold text-[#157A45] hover:underline cursor-pointer"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredOffers.map((offer) => {
            const lifecycle = getOfferLifecycleStatus(offer, offerClockMs);
            const isActive = offer.isActive !== false;
            const windowLabel = formatOfferWindowLabel(offer, offerClockMs);
            const typeMeta = PROMOTION_TYPE_MAP[offer.type];
            const targetCount = offer.targetProductIds?.length ?? 0;

            return (
              <article
                key={offer.id}
                className={`rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden flex flex-col justify-between ${
                  lifecycle === 'expired' || lifecycle === 'paused'
                    ? 'opacity-80'
                    : ''
                }`}
              >
                <div>
                  {offer.bannerImage && isSafeImageUrl(offer.bannerImage) && (
                    <div className="relative h-28 bg-[#F5F3EB]">
                      <img
                        src={resolveAssetUrl(offer.bannerImage!)}
                        alt={offer.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/15 to-transparent"
                      />
                      <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between text-[11px] font-semibold text-white">
                        <span>{typeMeta?.label}</span>
                        <span className="tabular-nums">
                          {getOfferDiscountSummary(offer)}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`rounded-md px-2 py-0.5 font-semibold ${STATUS_STYLE[lifecycle]}`}
                      >
                        {getOfferStatusLabel(lifecycle)}
                      </span>
                      {offer.code ? (
                        <span className="inline-flex items-center gap-1 font-bold text-[#132219] tracking-wide">
                          <Tag className="h-3 w-3 text-[#157A45]" />
                          {offer.code}
                        </span>
                      ) : (
                        <span className="text-[#526058] font-medium">
                          Auto-applied
                        </span>
                      )}
                    </div>

                    <div>
                      <h3 className="font-display text-[15px] font-bold text-[#132219] leading-snug">
                        {offer.title}
                      </h3>
                      <p className="text-[12px] text-[#526058] mt-0.5 line-clamp-2">
                        {offer.subtitle}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#526058] pt-1 tabular-nums">
                      <span>{getOfferDiscountSummary(offer)}</span>
                      {offer.minOrder > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Min {formatRupees(offer.minOrder)}</span>
                        </>
                      )}
                      {targetCount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {targetCount}{' '}
                            {targetCount === 1 ? 'product' : 'products'}
                          </span>
                        </>
                      )}
                      {offer.usageLimit && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            Used {offer.usedCount ?? 0}/{offer.usageLimit}
                          </span>
                        </>
                      )}
                    </div>

                    {windowLabel && (
                      <div className="flex items-center gap-1 text-[11px] text-[#66736C] tabular-nums">
                        <Calendar className="h-3 w-3 shrink-0" />
                        <span>{windowLabel}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-[#EFECE2] flex items-center justify-between gap-2 bg-[#FCFCFA]">
                  <button
                    type="button"
                    onClick={() => saveOffer({ ...offer, isActive: !isActive })}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      isActive
                        ? 'bg-[#E9F4EE] text-[#157A45]'
                        : 'bg-[#F5F3EB] text-[#66736C]'
                    }`}
                  >
                    {isActive ? (
                      <>
                        <Eye className="h-3 w-3" /> Active
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3 w-3" /> Paused
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleDuplicate(offer)}
                      title="Duplicate offer"
                      aria-label={`Duplicate ${offer.title}`}
                      className="h-8 w-8 rounded-lg bg-[#F5F3EB] text-[#526058] hover:text-[#132219] flex items-center justify-center cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditor(offer)}
                      className="h-8 px-2.5 rounded-lg bg-white border border-[#E6E1D3] text-[12px] font-semibold text-[#435249] hover:text-[#157A45] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteOffer(offer.id);
                        showToast(`Deleted "${offer.title}"`, 'info');
                      }}
                      aria-label={`Delete ${offer.title}`}
                      className="h-8 w-8 rounded-lg bg-[#FEF3F2] text-[#B42318] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Rich Campaign Editor Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-3 sm:p-5"
          onClick={() => setEditing(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[92dvh] rounded-3xl bg-[#FCFCFA] border border-[#E6E1D3] shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-5 h-14 border-b border-[#E6E1D3] bg-white flex items-center justify-between shrink-0">
              <h3 className="font-display text-[17px] font-bold text-[#132219]">
                {allOffers.some((o) => o.id === editing.id)
                  ? 'Edit Promotional Offer'
                  : 'Create Promotional Offer'}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close editor"
                className="h-8 w-8 rounded-lg bg-[#F5F3EB] text-[#526058] flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSave}
              className="flex-1 overflow-y-auto p-5 space-y-5 text-[13px]"
            >
              {formError && (
                <div className="rounded-xl bg-[#FEF3F2] border border-[#F3CACA] px-3.5 py-2.5 flex items-start gap-2 text-[#B42318] text-[12px] font-medium">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {/* 1. Campaign Category & Visibility */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Promotion Category *
                  </label>
                  <select
                    value={editing.type}
                    onChange={(e) => {
                      const nextType = e.target.value as PromotionType;
                      const meta = PROMOTION_TYPE_MAP[nextType];
                      setEditing({
                        ...editing,
                        type: nextType,
                        productLabel: editing.productLabel || meta.defaultBadge,
                      });
                    }}
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 font-medium"
                  >
                    {PROMOTION_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Card Theme
                  </label>
                  <select
                    value={editing.accent}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        accent: e.target.value as 'green' | 'cream',
                      })
                    }
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3"
                  >
                    <option value="green">Fresh Green</option>
                    <option value="cream">Clean White / Cream</option>
                  </select>
                </div>
              </div>

              {/* 2. Promotional Banner Image & Copy */}
              <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-3">
                <div className="text-[12px] font-bold text-[#132219]">
                  Banner &amp; Messaging
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="w-full sm:w-40 h-24 rounded-xl overflow-hidden bg-[#F5F3EB] border border-[#E6E1D3] shrink-0">
                    {editing.bannerImage && isSafeImageUrl(editing.bannerImage) ? (
                      <img
                        src={resolveAssetUrl(editing.bannerImage)}
                        alt="Banner preview"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="h-full w-full flex items-center justify-center text-[11px] text-[#738079]">
                        No banner image
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleUploadBanner(file);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#E9F4EE] text-[#157A45] text-[12px] font-semibold cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {uploading ? 'Uploading…' : 'Upload Banner Image'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing({ ...editing, bannerImage: '' })}
                        className="text-[11px] text-[#66736C] hover:text-[#B42318] cursor-pointer"
                      >
                        Remove image
                      </button>
                    </div>

                    <input
                      type="text"
                      value={editing.bannerImage ?? ''}
                      onChange={(e) =>
                        setEditing({ ...editing, bannerImage: e.target.value })
                      }
                      placeholder="Or paste safe image URL"
                      className="w-full h-8 rounded-lg border border-[#E6E1D3] px-2.5 text-[11px]"
                    />

                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_BANNERS.map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() =>
                            setEditing({ ...editing, bannerImage: p.url })
                          }
                          className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#F5F3EB] text-[#435249] hover:text-[#157A45] cursor-pointer"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Banner Heading *
                  </label>
                  <input
                    type="text"
                    required
                    value={editing.title}
                    onChange={(e) =>
                      setEditing({ ...editing, title: e.target.value })
                    }
                    placeholder="e.g. Weekend Family Vegetable Bonanza"
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-3"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Offer Description
                  </label>
                  <textarea
                    rows={2}
                    value={editing.subtitle}
                    onChange={(e) =>
                      setEditing({ ...editing, subtitle: e.target.value })
                    }
                    placeholder="Describe savings, eligible vegetables, and terms clearly"
                    className="w-full rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-3 py-2 resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                      Product Card Label
                    </label>
                    <input
                      type="text"
                      value={editing.productLabel ?? ''}
                      onChange={(e) =>
                        setEditing({ ...editing, productLabel: e.target.value })
                      }
                      placeholder="e.g. Weekend Deal, Combo Offer"
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-3"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                      Button Label
                    </label>
                    <input
                      type="text"
                      value={editing.ctaLabel ?? ''}
                      onChange={(e) =>
                        setEditing({ ...editing, ctaLabel: e.target.value })
                      }
                      placeholder="e.g. Shop deal"
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-3"
                    />
                  </div>
                </div>

                {/* Live Storefront Card Preview */}
                <div className="pt-2 border-t border-[#EFECE2]">
                  <div className="text-[11px] font-semibold text-[#66736C] mb-2">
                    Storefront Preview
                  </div>
                  <div
                    className={`rounded-xl overflow-hidden flex items-center justify-between gap-4 p-3.5 ${
                      editing.accent === 'green'
                        ? 'bg-[#157A45] text-white'
                        : 'bg-[#F5F3EB] text-[#132219] border border-[#E6E1D3]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div
                        className={`text-[10px] font-semibold mb-0.5 ${
                          editing.accent === 'green' ? 'text-[#CBEAD7]' : 'text-[#157A45]'
                        }`}
                      >
                        {PROMOTION_TYPE_MAP[editing.type]?.label} · {getOfferDiscountSummary(editing)}
                      </div>
                      <div className="font-display text-[14px] font-bold truncate">
                        {editing.title.trim() || 'Your banner heading appears here'}
                      </div>
                      <div
                        className={`text-[11px] truncate ${
                          editing.accent === 'green' ? 'text-white/80' : 'text-[#526058]'
                        }`}
                      >
                        {editing.subtitle.trim() || 'Short offer description for customers'}
                      </div>
                    </div>
                    {editing.bannerImage && isSafeImageUrl(editing.bannerImage) && (
                      <img
                        src={resolveAssetUrl(editing.bannerImage)}
                        alt="Live preview thumbnail"
                        className="h-12 w-16 rounded-lg object-cover shrink-0 border border-white/20"
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* 3. Discount Rules & Limits */}
              <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-3">
                <div className="text-[12px] font-bold text-[#132219]">
                  Discount Pricing &amp; Limits
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      Discount Type
                    </label>
                    <select
                      value={editing.discountType}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          discountType: e.target.value as PromotionDiscountType,
                        })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-2.5"
                    >
                      <option value="percent">Percent (% Off)</option>
                      <option value="flat">Flat ₹ Off</option>
                      <option value="fixed-price">Fixed-Price Deal</option>
                      <option value="free-delivery">Free Delivery</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      {editing.discountType === 'percent'
                        ? 'Discount (%)'
                        : editing.discountType === 'fixed-price'
                          ? 'Deal Price (₹)'
                          : editing.discountType === 'flat'
                            ? 'Off Amount (₹)'
                            : 'Value'}
                    </label>
                    <input
                      type="number"
                      min={editing.discountType === 'free-delivery' ? 0 : 1}
                      max={editing.discountType === 'percent' ? 95 : undefined}
                      step="any"
                      disabled={editing.discountType === 'free-delivery'}
                      value={editing.discountValue}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          discountValue: Number(e.target.value),
                        })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-2.5 tabular-nums disabled:opacity-50"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      Max Cap (₹)
                    </label>
                    <input
                      type="number"
                      min="1"
                      disabled={editing.discountType !== 'percent'}
                      value={editing.maxDiscount ?? ''}
                      placeholder="Optional"
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          maxDiscount: e.target.value
                            ? Number(e.target.value)
                            : undefined,
                        })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-2.5 tabular-nums disabled:opacity-50"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      Min Order (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={editing.minOrder}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          minOrder: Number(e.target.value) || 0,
                        })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-2.5 tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      Promo Code (optional — leave blank for auto-apply)
                    </label>
                    <input
                      type="text"
                      value={editing.code}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          code: e.target.value.toUpperCase(),
                        })
                      }
                      placeholder="e.g. WEEKEND40"
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-3 uppercase font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      Total Usage Limit
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={editing.usageLimit ?? ''}
                      placeholder="Unlimited"
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          usageLimit: e.target.value
                            ? Number(e.target.value)
                            : undefined,
                        })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-2.5 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      Per-Customer Limit
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={editing.perCustomerLimit ?? ''}
                      placeholder="Unlimited"
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          perCustomerLimit: e.target.value
                            ? Number(e.target.value)
                            : undefined,
                        })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-2.5 tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Schedule (IST) */}
              <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[12px] font-bold text-[#132219]">
                    Schedule (IST)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => applySchedulePreset('24h')}
                      className="text-[11px] font-semibold px-2 py-1 rounded-lg bg-[#F5F3EB] text-[#435249] hover:text-[#157A45] cursor-pointer"
                    >
                      Today 24h
                    </button>
                    <button
                      type="button"
                      onClick={() => applySchedulePreset('weekend')}
                      className="text-[11px] font-semibold px-2 py-1 rounded-lg bg-[#F5F3EB] text-[#435249] hover:text-[#157A45] cursor-pointer"
                    >
                      This Weekend
                    </button>
                    <button
                      type="button"
                      onClick={() => applySchedulePreset('7d')}
                      className="text-[11px] font-semibold px-2 py-1 rounded-lg bg-[#F5F3EB] text-[#435249] hover:text-[#157A45] cursor-pointer"
                    >
                      7 Days
                    </button>
                    <button
                      type="button"
                      onClick={() => applySchedulePreset('clear')}
                      className="text-[11px] font-semibold px-2 py-1 rounded-lg bg-[#F5F3EB] text-[#66736C] cursor-pointer"
                    >
                      No expiry
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      Start Date &amp; Time (IST)
                    </label>
                    <input
                      type="datetime-local"
                      value={startInput}
                      onChange={(e) => setStartInput(e.target.value)}
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-3 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      End Date &amp; Time (IST)
                    </label>
                    <input
                      type="datetime-local"
                      value={endInput}
                      onChange={(e) => setEndInput(e.target.value)}
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-3 tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* 5. Targeted Category / Specific Products + Overrides */}
              <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[12px] font-bold text-[#132219]">
                    {editing.type === 'combo-offers'
                      ? 'Combo Bundle Items'
                      : 'Target Products & Category'}
                  </div>
                  <select
                    value={editing.categoryId ?? ''}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        categoryId: e.target.value || undefined,
                      })
                    }
                    className="h-8 rounded-lg border border-[#E6E1D3] bg-[#FCFCFA] px-2.5 text-[12px]"
                  >
                    <option value="">All / Selected products only</option>
                    {allCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                {comboPreview && (
                  <div className="rounded-xl bg-[#E9F4EE] border border-[#CBE5D6] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#0F5C33] tabular-nums">
                    <span>
                      Original total: <strong>{formatRupees(comboPreview.originalTotal)}</strong>
                    </span>
                    <span>
                      Combo price: <strong>{formatRupees(comboPreview.discountedTotal)}</strong>
                    </span>
                    <span>
                      Savings: <strong>{formatRupees(comboPreview.savings)} ({comboPreview.discountPercent}% off)</strong>
                    </span>
                  </div>
                )}

                <input
                  type="text"
                  value={productPickerQuery}
                  onChange={(e) => setProductPickerQuery(e.target.value)}
                  placeholder="Search vegetables by English or Hindi name…"
                  className="w-full h-9 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-3 text-[12px]"
                />

                <div className="max-h-52 overflow-y-auto rounded-xl border border-[#E6E1D3] divide-y divide-[#EFECE2]">
                  {filteredPickerProducts.map((product) => {
                    const selected = Boolean(
                      editing.targetProductIds?.includes(product.id)
                    );
                    const override = editing.productOverrides?.find(
                      (o) => o.productId === product.id
                    );
                    return (
                      <div
                        key={product.id}
                        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 hover:bg-[#FCFCFA]"
                      >
                        <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleTargetProduct(product.id)}
                            className="h-4 w-4 accent-[#157A45]"
                          />
                          <span className="truncate font-medium text-[#132219]">
                            {product.name}{' '}
                            {product.hindiName && (
                              <span className="text-[#526058] font-normal">
                                ({product.hindiName})
                              </span>
                            )}
                          </span>
                          <span className="text-[11px] text-[#738079] tabular-nums shrink-0">
                            {formatRupees(product.buyingConfig.pricePerUnit)}/
                            {product.buyingConfig.baseUnit}
                          </span>
                        </label>

                        {selected && editing.type !== 'combo-offers' && (() => {
                          const basePrice = product.buyingConfig.pricePerUnit;
                          const effType = override?.discountType ?? editing.discountType;
                          const effVal = override?.discountValue ?? editing.discountValue;
                          const isInvalidOverride =
                            effType === 'percent'
                              ? !Number.isFinite(effVal) || effVal <= 0 || effVal > MAX_DISCOUNT_PERCENT
                              : effType === 'flat'
                                ? !Number.isFinite(effVal) || effVal <= 0 || effVal >= basePrice
                                : effType === 'fixed-price'
                                  ? !Number.isFinite(effVal) || effVal <= 0 || effVal >= basePrice
                                  : false;
                          const previewPrice =
                            effType === 'free-delivery' || isInvalidOverride
                              ? basePrice
                              : computeDiscountedUnitPrice(
                                  basePrice,
                                  effType,
                                  effVal,
                                  override ? undefined : editing.maxDiscount
                                );
                          const previewSave = Math.max(0, Math.round((basePrice - previewPrice) * 100) / 100);

                          return (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {effType !== 'free-delivery' && (
                                isInvalidOverride ? (
                                  <span className="text-[#B42318] font-semibold">
                                    Invalid discount
                                  </span>
                                ) : (
                                  <span className="text-[#157A45] font-semibold tabular-nums">
                                    {formatRupees(basePrice)} → {formatRupees(previewPrice)} (Save {formatRupees(previewSave)})
                                  </span>
                                )
                              )}
                              {override ? (
                                <>
                                  <select
                                    value={override.discountType}
                                    onChange={(e) =>
                                      setProductOverride(product.id, {
                                        discountType: e.target.value as
                                          | 'percent'
                                          | 'flat'
                                          | 'fixed-price',
                                      })
                                    }
                                    className="h-7 rounded border border-[#E6E1D3] bg-white px-1.5"
                                  >
                                    <option value="percent">% off</option>
                                    <option value="flat">₹ off</option>
                                    <option value="fixed-price">Fixed ₹</option>
                                  </select>
                                  <input
                                    type="number"
                                    min="1"
                                    max={override.discountType === 'percent' ? MAX_DISCOUNT_PERCENT : undefined}
                                    value={override.discountValue}
                                    onChange={(e) =>
                                      setProductOverride(product.id, {
                                        discountValue: Number(e.target.value) || 0,
                                      })
                                    }
                                    className="w-16 h-7 rounded border border-[#E6E1D3] bg-white px-1.5 tabular-nums"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setProductOverride(product.id, null)}
                                    className="text-[#B42318] px-1 cursor-pointer"
                                    title="Use campaign default"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setProductOverride(product.id, {
                                      discountType: 'fixed-price',
                                      discountValue: Math.max(
                                        1,
                                        Math.round(basePrice * 0.85)
                                      ),
                                    })
                                  }
                                  className="text-[#157A45] font-semibold hover:underline cursor-pointer"
                                >
                                  Custom price
                                </button>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 6. Placement Toggles */}
              <div className="flex flex-wrap items-center gap-5 px-1 text-[13px]">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.isActive !== false}
                    onChange={(e) =>
                      setEditing({ ...editing, isActive: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#157A45]"
                  />
                  <span className="font-medium text-[#132219]">
                    Offer Active
                  </span>
                </label>

                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.showOnHomepage !== false}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        showOnHomepage: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-[#157A45]"
                  />
                  <span className="font-medium text-[#132219]">
                    Show on Customer Homepage
                  </span>
                </label>

                <label className="inline-flex items-center gap-2">
                  <span className="text-[#526058] font-medium">Priority</span>
                  <input
                    type="number"
                    min="1"
                    value={editing.priority ?? 1}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        priority: Number(e.target.value) || 1,
                      })
                    }
                    className="w-16 h-8 rounded-lg border border-[#E6E1D3] bg-white px-2 tabular-nums"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E6E1D3]">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="h-10 px-4 rounded-xl bg-[#F5F3EB] text-[#435249] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-[#157A45] text-white font-semibold hover:bg-[#0F5C33] cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  Save Offer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
