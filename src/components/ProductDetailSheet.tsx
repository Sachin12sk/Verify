import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Heart,
  Leaf,
  MapPin,
  Minus,
  Plus,
  SlidersHorizontal,
  Snowflake,
  Star,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import {
  calculateByPrice,
  calculateByUnit,
  calculateByWeight,
  formatAvailableStock,
  formatBasePriceLabel,
  formatRupees,
  formatUnitQty,
  formatWeight,
  getAvailableModes,
  getCartUsedStock,
  getMaxAllowedPrice,
  getRemainingStock,
  getRemainingStockGrams,
  toPricePerKg,
  UNIT_LABELS,
} from '../services/pricingEngine';
import { formatOfferWindowLabel } from '../services/promotionEngine';
import { BuyingMode, UnitType } from '../types/store';
import { AdminBuyingOptionsPanel } from './AdminBuyingOptionsPanel';
import { FreshImage } from './FreshImage';

export const ProductDetailSheet: React.FC = () => {
  const {
    activeProduct,
    setActiveProduct,
    saveProduct,
    cartItems,
    addSelectionToCart,
    favorites,
    toggleFavorite,
    selectedAddress,
    showToast,
    setIsCartOpen,
    getProductOffer,
    getRawProduct,
    offerClockMs,
  } = useStore();

  const [mode, setMode] = useState<BuyingMode>('weight');
  const [selectedGrams, setSelectedGrams] = useState<number>(500);
  const [customWeightStr, setCustomWeightStr] = useState<string>('');
  const [customWeightUnit, setCustomWeightUnit] = useState<'g' | 'kg'>('g');

  const [selectedPrice, setSelectedPrice] = useState<number>(20);
  const [customPriceStr, setCustomPriceStr] = useState<string>('');

  const [selectedUnit, setSelectedUnit] = useState<UnitType>('piece');
  const [packCount, setPackCount] = useState<number>(1);
  const [showAdminConfig, setShowAdminConfig] = useState<boolean>(false);

  // Initialize state cleanly whenever a product opens
  useEffect(() => {
    if (!activeProduct) return;
    const cfg = activeProduct.buyingConfig;
    const modes = getAvailableModes(activeProduct);
    const initialMode = modes.includes(cfg.defaultMode)
      ? cfg.defaultMode
      : modes[0];
    setMode(initialMode);

    const firstWeight =
      cfg.defaultWeightGrams && cfg.enabledWeightsGrams.includes(cfg.defaultWeightGrams)
        ? cfg.defaultWeightGrams
        : cfg.enabledWeightsGrams[0] ?? 500;
    setSelectedGrams(firstWeight);
    setCustomWeightStr('');
    setCustomWeightUnit('g');

    setSelectedPrice(cfg.enabledPrices[2] ?? cfg.enabledPrices[0] ?? 20);
    setCustomPriceStr('');

    setSelectedUnit(cfg.enabledUnits[0] ?? cfg.baseUnit);
    setPackCount(cfg.defaultUnitQty ?? 1);
    setShowAdminConfig(false);
  }, [activeProduct?.id]);

  // Keep selected mode valid if Admin toggles modes live
  useEffect(() => {
    if (!activeProduct) return;
    const modes = getAvailableModes(activeProduct);
    if (!modes.includes(mode)) {
      setMode(modes[0]);
    }
    if (!activeProduct.buyingConfig.enabledUnits.includes(selectedUnit)) {
      setSelectedUnit(activeProduct.buyingConfig.enabledUnits[0] ?? activeProduct.buyingConfig.baseUnit);
    }
  }, [activeProduct, mode, selectedUnit]);

  useEffect(() => {
    if (!activeProduct) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveProduct(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeProduct, setActiveProduct]);

  const remainingStock = useMemo(
    () => (activeProduct ? getRemainingStock(activeProduct, cartItems) : 0),
    [activeProduct, cartItems]
  );

  const usedInCart = useMemo(
    () => (activeProduct ? getCartUsedStock(cartItems, activeProduct.id) : 0),
    [activeProduct, cartItems]
  );

  const remainingGrams = useMemo(
    () => (activeProduct ? getRemainingStockGrams(activeProduct, cartItems) : 0),
    [activeProduct, cartItems]
  );

  const maxAllowedPrice = useMemo(
    () => (activeProduct ? getMaxAllowedPrice(activeProduct, cartItems) : 0),
    [activeProduct, cartItems]
  );

  const activeCalculation = useMemo(() => {
    if (!activeProduct) return null;

    if (mode === 'weight') {
      const hasCustom = customWeightStr.trim().length > 0;
      const numeric = hasCustom ? Number(customWeightStr) : selectedGrams;
      const grams = hasCustom
        ? customWeightUnit === 'kg'
          ? (Number.isFinite(numeric) ? numeric * 1000 : 0)
          : Number.isFinite(numeric)
            ? numeric
            : 0
        : selectedGrams;
      return calculateByWeight(activeProduct, grams, packCount, remainingStock);
    }

    if (mode === 'price') {
      const hasCustom = customPriceStr.trim().length > 0;
      const amount = hasCustom ? Number(customPriceStr) || 0 : selectedPrice;
      return calculateByPrice(activeProduct, amount, packCount, remainingStock);
    }

    return calculateByUnit(activeProduct, selectedUnit, packCount, remainingStock);
  }, [
    activeProduct,
    mode,
    selectedGrams,
    customWeightStr,
    customWeightUnit,
    selectedPrice,
    customPriceStr,
    selectedUnit,
    packCount,
    remainingStock,
  ]);

  if (!activeProduct || !activeCalculation) return null;

  const cfg = activeProduct.buyingConfig;
  const availableModes = getAvailableModes(activeProduct);
  const pricePerKg = toPricePerKg(activeProduct);
  const isFav = favorites.includes(activeProduct.id);
  const activeOffer = getProductOffer(activeProduct.id);
  const activeOfferWindow = activeOffer
    ? formatOfferWindowLabel(activeOffer.offer, offerClockMs)
    : null;
  const rawProductForAdmin = getRawProduct(activeProduct.id) ?? activeProduct;
  const discountPct =
    cfg.mrpPerUnit > cfg.pricePerUnit
      ? Math.round(((cfg.mrpPerUnit - cfg.pricePerUnit) / cfg.mrpPerUnit) * 100)
      : 0;

  const isLowStock =
    cfg.availableStock > 0 &&
    ((cfg.baseUnit === 'kg' && cfg.availableStock <= 5) ||
      (cfg.baseUnit !== 'kg' && cfg.availableStock <= 10));

  const canAdd =
    activeProduct.inStock &&
    remainingStock > 0 &&
    !activeCalculation.validationError &&
    !activeCalculation.exceedsStock;

  const handleUseMax = () => {
    if (mode === 'weight' && remainingGrams > 0) {
      setPackCount(1);
      setCustomWeightUnit('g');
      setCustomWeightStr(String(remainingGrams));
    } else if (mode === 'price' && maxAllowedPrice > 0) {
      setPackCount(1);
      setCustomPriceStr(String(maxAllowedPrice));
    } else if (mode === 'unit') {
      const maxUnits =
        cfg.baseUnit === 'kg' && selectedUnit === 'g'
          ? Math.floor(remainingStock * 1000)
          : Math.floor(remainingStock);
      if (maxUnits > 0) setPackCount(maxUnits);
    }
  };

  const handleAddToCart = () => {
    if (!canAdd) return;
    const res = addSelectionToCart(
      activeProduct.id,
      activeCalculation.selection,
      activeCalculation.packCount
    );
    if (res.ok) {
      const qtySummary =
        activeCalculation.packCount > 1
          ? `${activeCalculation.packCount} × ${activeCalculation.selection.label}`
          : activeCalculation.selection.label;
      showToast(
        `Added ${activeProduct.name} · ${qtySummary} (${formatRupees(activeCalculation.totalPrice)})`,
        'success',
        'View cart',
        () => {
          setActiveProduct(null);
          setIsCartOpen(true);
        }
      );
      setActiveProduct(null);
    }
  };

  const estimatedQtyText =
    mode === 'unit'
      ? formatUnitQty(activeCalculation.packCount, selectedUnit)
      : activeCalculation.selection.grams
        ? formatWeight(activeCalculation.selection.grams * activeCalculation.packCount)
        : activeCalculation.selection.label;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#132219]/50 backdrop-blur-xs p-0 md:p-6 animate-fade-in"
      onClick={() => setActiveProduct(null)}
      role="dialog"
      aria-modal="true"
      aria-label={`${activeProduct.name} details and quantity selection`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full md:max-w-4xl max-h-[92dvh] flex flex-col md:flex-row rounded-t-3xl md:rounded-3xl bg-[#FCFCFA] border border-[#E6E1D3] overflow-hidden shadow-2xl animate-slide-up"
      >
        {/* Mobile grab handle */}
        <div className="md:hidden pt-2.5 pb-1 flex justify-center bg-[#FCFCFA] shrink-0">
          <span className="h-1.5 w-10 rounded-full bg-[#D9D3C3]" />
        </div>

        {/* Left Column: Large Product Image & Quick Metadata */}
        <div className="relative md:w-[44%] flex flex-col bg-[#F5F3EB] shrink-0">
          <div className="relative aspect-[4/3] md:aspect-auto md:flex-1 min-h-[210px] sm:min-h-[260px]">
            <FreshImage
              image={activeProduct.image}
              className="h-full w-full"
              loading="eager"
            />
            <button
              type="button"
              onClick={() => setActiveProduct(null)}
              aria-label="Close product details"
              className="md:hidden absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[#132219] shadow-sm cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => toggleFavorite(activeProduct.id)}
              aria-label={isFav ? 'Remove from saved' : 'Save produce'}
              className="absolute left-3 top-3 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-[#526058] hover:text-[#157A45] shadow-sm transition-colors cursor-pointer"
            >
              <Heart
                className={`h-4 w-4 ${isFav ? 'fill-[#157A45] text-[#157A45]' : ''}`}
                strokeWidth={2}
              />
            </button>
          </div>

          {/* Origin & Storage Notes (desktop compact strip) */}
          <div className="hidden md:block p-4 border-t border-[#E6E1D3] space-y-2 text-[12px] text-[#435249] bg-[#F5F3EB]">
            <div className="flex items-start gap-2">
              <MapPin className="h-3.5 w-3.5 text-[#157A45] shrink-0 mt-0.5" />
              <span>
                <strong className="font-semibold text-[#132219]">Origin:</strong>{' '}
                {activeProduct.origin}
              </span>
            </div>
            <div className="flex items-start gap-2">
              <Leaf className="h-3.5 w-3.5 text-[#157A45] shrink-0 mt-0.5" />
              <span>{activeProduct.harvestNote}</span>
            </div>
            <div className="flex items-start gap-2">
              <Snowflake className="h-3.5 w-3.5 text-[#157A45] shrink-0 mt-0.5" />
              <span>{activeProduct.storageTip}</span>
            </div>
          </div>
        </div>

        {/* Right Column: Dynamic Quantity & Pricing Selector */}
        <div className="flex flex-col flex-1 min-h-0 bg-[#FCFCFA]">
          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6">
            {showAdminConfig ? (
              <AdminBuyingOptionsPanel
                product={rawProductForAdmin}
                onUpdate={(updated) => saveProduct(updated)}
                onDone={() => setShowAdminConfig(false)}
              />
            ) : (
              <>
                {/* Title Row */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[#526058] mb-1">
                      {activeProduct.isOrganic && (
                        <>
                          <span className="font-semibold text-[#157A45]">Organic</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Star className="h-3.5 w-3.5 fill-[#B26510] text-[#B26510]" />
                        <span className="font-semibold text-[#132219]">
                          {activeProduct.rating.toFixed(1)}
                        </span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3 w-3 text-[#157A45]" />
                        {selectedAddress.etaMinutes} min
                      </span>
                    </div>

                    <h2 className="font-display text-[22px] sm:text-[25px] font-bold tracking-[-0.02em] text-[#132219] leading-tight">
                      {activeProduct.name}
                    </h2>
                    {activeProduct.hindiName && (
                      <div className="text-[14px] font-medium text-[#526058] mt-0.5">
                        {activeProduct.hindiName}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowAdminConfig(true)}
                      title="Configure buying options"
                      aria-label="Configure buying options"
                      className="inline-flex items-center gap-1.5 h-9 px-2.5 rounded-xl bg-[#F5F3EB] text-[#526058] hover:text-[#157A45] hover:bg-[#E9F4EE] text-[12px] font-semibold transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Options</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveProduct(null)}
                      aria-label="Close product details"
                      className="hidden md:flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5F3EB] text-[#526058] hover:text-[#132219] hover:bg-[#ECE8DA] transition-colors cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Current Price + Available Stock */}
                <div className="mt-3 pb-4 border-b border-[#E6E1D3] space-y-1.5">
                  {activeOffer && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px]">
                      <span className="font-semibold text-[#157A45]">
                        {activeOffer.label}
                      </span>
                      <span aria-hidden="true" className="text-[#B8B19D]">·</span>
                      <span className="font-semibold text-[#0F5C33] tabular-nums">
                        Save {formatRupees(activeOffer.savingsPerUnit)}/{cfg.baseUnit}
                      </span>
                      {activeOfferWindow && (
                        <>
                          <span aria-hidden="true" className="text-[#B8B19D]">·</span>
                          <span className="text-[#526058] tabular-nums">
                            {activeOfferWindow}
                          </span>
                        </>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-2 tabular-nums">
                      <span className="font-display text-[22px] font-bold text-[#157A45]">
                        {formatBasePriceLabel(activeProduct)}
                      </span>
                      {cfg.mrpPerUnit > cfg.pricePerUnit && (
                        <span className="text-[13px] text-[#738079] line-through">
                          {formatRupees(cfg.mrpPerUnit)}
                        </span>
                      )}
                      {discountPct > 0 && (
                        <span className="text-[12px] font-semibold text-[#B26510]">
                          {discountPct}% off
                        </span>
                      )}
                    </div>

                  <div
                    className={`text-[12px] font-semibold tabular-nums ${
                      remainingStock <= 0
                        ? 'text-[#B42318]'
                        : isLowStock
                          ? 'text-[#B26510]'
                          : 'text-[#157A45]'
                    }`}
                  >
                    {remainingStock <= 0
                      ? 'Max stock in cart'
                      : usedInCart > 0
                        ? `${formatUnitQty(remainingStock, cfg.baseUnit)} left (${formatUnitQty(usedInCart, cfg.baseUnit)} in cart)`
                        : formatAvailableStock(activeProduct)}
                  </div>
                  </div>
                </div>

                {/* Buying Mode Selector (Only renders Admin-enabled modes) */}
                {availableModes.length > 1 && (
                  <div className="mt-4">
                    <div className="text-[12px] font-semibold text-[#526058] mb-2">
                      How would you like to buy?
                    </div>
                    <div className="grid grid-cols-2 sm:flex gap-1.5 p-1 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3]">
                      {availableModes.map((m) => {
                        const active = mode === m;
                        const label =
                          m === 'weight'
                            ? 'By weight'
                            : m === 'price'
                              ? 'By price (₹)'
                              : 'By unit';
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setMode(m);
                              setPackCount(1);
                            }}
                            className={`flex-1 h-9 px-3 rounded-lg text-[13px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-white text-[#157A45] shadow-xs'
                                : 'text-[#526058] hover:text-[#132219]'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* ---- WEIGHT BUYING MODE ---- */}
                {mode === 'weight' && (
                  <div className="mt-4 space-y-4">
                    <div>
                      <div className="text-[12px] font-semibold text-[#526058] mb-2">
                        Choose weight
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                        {cfg.enabledWeightsGrams.map((grams) => {
                          const calc = calculateByWeight(
                            activeProduct,
                            grams,
                            1,
                            remainingStock
                          );
                          const isSelected =
                            customWeightStr.trim() === '' && selectedGrams === grams;
                          const disabled = calc.exceedsStock;
                          return (
                            <button
                              key={grams}
                              type="button"
                              disabled={disabled}
                              onClick={() => {
                                setCustomWeightStr('');
                                setSelectedGrams(grams);
                              }}
                              className={`flex flex-col items-center justify-center rounded-xl py-2 px-1 border text-center transition-all tabular-nums ${
                                disabled
                                  ? 'border-[#ECE8DA] bg-[#F5F3EB]/60 text-[#9CA39E] cursor-not-allowed line-through'
                                  : isSelected
                                    ? 'border-[#157A45] bg-[#E9F4EE] text-[#0F5C33] ring-1 ring-[#157A45] cursor-pointer'
                                    : 'border-[#E6E1D3] bg-white text-[#132219] hover:bg-[#F5F3EB] cursor-pointer'
                              }`}
                            >
                              <span className="text-[13px] font-bold">
                                {formatWeight(grams)}
                              </span>
                              <span className="text-[11px] font-medium text-[#526058]">
                                {formatRupees(calc.totalPrice)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {cfg.enableCustomWeight && (
                      <div>
                        <label
                          htmlFor="custom-weight-input"
                          className="block text-[12px] font-semibold text-[#526058] mb-1.5"
                        >
                          Or enter custom weight
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="custom-weight-input"
                            type="number"
                            min={1}
                            step={customWeightUnit === 'kg' ? '0.1' : '10'}
                            value={customWeightStr}
                            onChange={(e) => setCustomWeightStr(e.target.value)}
                            placeholder={
                              customWeightUnit === 'g' ? 'e.g. 350' : 'e.g. 1.5'
                            }
                            className="flex-1 h-10 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] font-medium text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                          />
                          <div className="flex rounded-xl border border-[#E6E1D3] bg-[#F5F3EB] p-1 shrink-0">
                            {(['g', 'kg'] as const).map((u) => (
                              <button
                                key={u}
                                type="button"
                                onClick={() => setCustomWeightUnit(u)}
                                className={`h-8 px-3 rounded-lg text-[12px] font-bold cursor-pointer transition-colors ${
                                  customWeightUnit === u
                                    ? 'bg-white text-[#157A45] shadow-xs'
                                    : 'text-[#526058] hover:text-[#132219]'
                                }`}
                              >
                                {u}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ---- PRICE-BASED BUYING MODE ---- */}
                {mode === 'price' && (
                  <div className="mt-4 space-y-4">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-[12px] font-semibold text-[#526058]">
                          Choose budget amount
                        </span>
                        <span className="text-[11px] text-[#526058] tabular-nums">
                          Based on {formatRupees(pricePerKg)}/kg
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {cfg.enabledPrices.map((amount) => {
                          const calc = calculateByPrice(
                            activeProduct,
                            amount,
                            1,
                            remainingStock
                          );
                          const isSelected =
                            customPriceStr.trim() === '' && selectedPrice === amount;
                          const disabled = calc.exceedsStock;
                          return (
                            <button
                              key={amount}
                              type="button"
                              disabled={disabled}
                              onClick={() => {
                                setCustomPriceStr('');
                                setSelectedPrice(amount);
                              }}
                              className={`flex flex-col items-center justify-center rounded-xl py-2.5 px-2 border text-center transition-all tabular-nums ${
                                disabled
                                  ? 'border-[#ECE8DA] bg-[#F5F3EB]/60 text-[#9CA39E] cursor-not-allowed line-through'
                                  : isSelected
                                    ? 'border-[#157A45] bg-[#E9F4EE] text-[#0F5C33] ring-1 ring-[#157A45] cursor-pointer'
                                    : 'border-[#E6E1D3] bg-white text-[#132219] hover:bg-[#F5F3EB] cursor-pointer'
                              }`}
                            >
                              <span className="text-[15px] font-bold">
                                ₹{amount}
                              </span>
                              <span className="text-[11px] font-medium text-[#526058]">
                                ≈ {formatWeight(calc.selection.grams ?? 0)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {cfg.enableCustomPrice && (
                      <div>
                        <label
                          htmlFor="custom-price-input"
                          className="block text-[12px] font-semibold text-[#526058] mb-1.5"
                        >
                          Or enter custom amount (₹)
                        </label>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[14px] font-bold text-[#526058]">
                            ₹
                          </span>
                          <input
                            id="custom-price-input"
                            type="number"
                            min={1}
                            step="1"
                            value={customPriceStr}
                            onChange={(e) => setCustomPriceStr(e.target.value)}
                            placeholder={`e.g. 40 (= ${formatWeight(Math.round((40 / pricePerKg) * 1000))})`}
                            className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white pl-8 pr-3.5 text-[14px] font-medium text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* ---- UNIT SELECTION MODE ---- */}
                {mode === 'unit' && (
                  <div className="mt-4 space-y-3">
                    <div className="text-[12px] font-semibold text-[#526058]">
                      Select unit
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {cfg.enabledUnits.map((u) => {
                        const active = selectedUnit === u;
                        return (
                          <button
                            key={u}
                            type="button"
                            onClick={() => {
                              setSelectedUnit(u);
                              setPackCount(1);
                            }}
                            className={`h-10 px-4 rounded-xl border text-[13px] font-semibold transition-all cursor-pointer ${
                              active
                                ? 'border-[#157A45] bg-[#E9F4EE] text-[#0F5C33] ring-1 ring-[#157A45]'
                                : 'border-[#E6E1D3] bg-white text-[#132219] hover:bg-[#F5F3EB]'
                            }`}
                          >
                            {UNIT_LABELS[u]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Pack / Quantity Multiplier */}
                <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] px-4 py-3">
                  <div>
                    <div className="text-[13px] font-semibold text-[#132219]">
                      {mode === 'unit' ? 'Quantity' : 'Number of packs'}
                    </div>
                    <div className="text-[11px] text-[#526058] tabular-nums">
                      {activeCalculation.selection.label} each
                    </div>
                  </div>
                  <div className="inline-flex items-center h-10 rounded-xl bg-white border border-[#DFD9C7] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setPackCount((c) => Math.max(1, c - 1))}
                      aria-label="Decrease quantity"
                      className="flex h-full w-10 items-center justify-center text-[#132219] hover:bg-[#F5F3EB] cursor-pointer"
                    >
                      <Minus className="h-4 w-4" strokeWidth={2.3} />
                    </button>
                    <span className="w-10 text-center text-[15px] font-bold text-[#132219] tabular-nums">
                      {packCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextPack = packCount + 1;
                        const nextCalc =
                          mode === 'weight'
                            ? calculateByWeight(
                                activeProduct,
                                activeCalculation.selection.grams ?? selectedGrams,
                                nextPack,
                                remainingStock
                              )
                            : mode === 'price'
                              ? calculateByPrice(
                                  activeProduct,
                                  activeCalculation.selection.requestedAmount ?? selectedPrice,
                                  nextPack,
                                  remainingStock
                                )
                              : calculateByUnit(
                                  activeProduct,
                                  selectedUnit,
                                  nextPack,
                                  remainingStock
                                );
                        if (!nextCalc.exceedsStock) {
                          setPackCount(nextPack);
                        } else {
                          showToast(
                            nextCalc.validationError ?? 'Exceeds available stock.',
                            'error'
                          );
                        }
                      }}
                      aria-label="Increase quantity"
                      className="flex h-full w-10 items-center justify-center text-[#132219] hover:bg-[#F5F3EB] cursor-pointer"
                    >
                      <Plus className="h-4 w-4" strokeWidth={2.3} />
                    </button>
                  </div>
                </div>

                {/* Stock Validation Warning */}
                {activeCalculation.validationError && (
                  <div className="mt-3 flex items-start justify-between gap-3 rounded-xl bg-[#FDF2F2] border border-[#F3CACA] px-3.5 py-2.5 text-[12px] text-[#B42318]">
                    <span className="inline-flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{activeCalculation.validationError}</span>
                    </span>
                    {remainingStock > 0 && activeCalculation.exceedsStock && (
                      <button
                        type="button"
                        onClick={handleUseMax}
                        className="font-bold underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Use max
                      </button>
                    )}
                  </div>
                )}

                {/* Mobile Origin & Storage Info */}
                <div className="md:hidden mt-4 pt-3 border-t border-[#E6E1D3] space-y-1.5 text-[12px] text-[#435249]">
                  <div>
                    <strong className="font-semibold text-[#132219]">Origin:</strong>{' '}
                    {activeProduct.origin} · {activeProduct.harvestNote}
                  </div>
                  <div>{activeProduct.storageTip}</div>
                </div>
              </>
            )}
          </div>

          {/* Sticky Final Estimate & Add to Cart Footer */}
          {!showAdminConfig && (
            <div className="border-t border-[#E6E1D3] bg-white px-4 sm:px-5 pt-3.5 pb-safe-modal shrink-0 flex items-center justify-between gap-3 sm:gap-4">
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#526058]">
                  Estimated quantity ·{' '}
                  <span className="font-bold text-[#132219] tabular-nums">
                    {estimatedQtyText}
                  </span>
                </div>
                <div className="flex items-baseline gap-2 tabular-nums mt-0.5">
                  <span className="font-display text-[22px] font-bold text-[#132219] leading-none">
                    {formatRupees(activeCalculation.totalPrice)}
                  </span>
                  {activeCalculation.totalMrp > activeCalculation.totalPrice + 0.01 && (
                    <>
                      <span className="text-[12px] text-[#738079] line-through">
                        {formatRupees(activeCalculation.totalMrp)}
                      </span>
                      <span className="text-[11px] font-semibold text-[#157A45]">
                        Save {formatRupees(activeCalculation.totalMrp - activeCalculation.totalPrice)}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={!canAdd}
                onClick={handleAddToCart}
                className={`h-12 px-6 sm:px-7 rounded-xl text-[14px] font-semibold transition-all whitespace-nowrap shrink-0 ${
                  canAdd
                    ? 'bg-[#157A45] text-white hover:bg-[#0F5C33] active:scale-[0.98] shadow-sm shadow-[#157A45]/20 cursor-pointer'
                    : 'bg-[#E6E1D3] text-[#738079] cursor-not-allowed'
                }`}
              >
                {remainingStock <= 0 ? 'Out of stock' : 'Add to cart'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
