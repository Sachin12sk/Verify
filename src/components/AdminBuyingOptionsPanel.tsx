import React from 'react';
import { RotateCcw } from 'lucide-react';
import {
  ALL_PRICE_PRESETS,
  ALL_UNIT_TYPES,
  ALL_WEIGHT_PRESETS_GRAMS,
  formatWeight,
  UNIT_LABELS,
} from '../services/pricingEngine';
import { Product, ProductBuyingConfig, UnitType } from '../types/store';

interface AdminBuyingOptionsPanelProps {
  product: Product;
  onUpdate: (next: Product) => void;
  onDone: () => void;
}

export const AdminBuyingOptionsPanel: React.FC<AdminBuyingOptionsPanelProps> = ({
  product,
  onUpdate,
  onDone,
}) => {
  const [keywordDraft, setKeywordDraft] = React.useState('');
  const cfg = product.buyingConfig;

  const patchConfig = (partial: Partial<ProductBuyingConfig>) => {
    const nextCfg: ProductBuyingConfig = { ...cfg, ...partial };
    onUpdate({
      ...product,
      inStock: nextCfg.availableStock > 0,
      buyingConfig: nextCfg,
    });
  };

  const addKeywords = () => {
    const entries = keywordDraft
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (entries.length === 0) return;
    const existing = product.keywords ?? [];
    const merged = Array.from(new Set([...existing, ...entries]));
    onUpdate({ ...product, keywords: merged });
    setKeywordDraft('');
  };

  const removeKeyword = (kw: string) => {
    onUpdate({
      ...product,
      keywords: (product.keywords ?? []).filter((item) => item !== kw),
    });
  };

  const toggleWeightPreset = (grams: number) => {
    const has = cfg.enabledWeightsGrams.includes(grams);
    const next = has
      ? cfg.enabledWeightsGrams.filter((g) => g !== grams)
      : [...cfg.enabledWeightsGrams, grams].sort((a, b) => a - b);
    patchConfig({ enabledWeightsGrams: next });
  };

  const togglePricePreset = (amount: number) => {
    const has = cfg.enabledPrices.includes(amount);
    const next = has
      ? cfg.enabledPrices.filter((p) => p !== amount)
      : [...cfg.enabledPrices, amount].sort((a, b) => a - b);
    patchConfig({ enabledPrices: next });
  };

  const toggleUnit = (unit: UnitType) => {
    const has = cfg.enabledUnits.includes(unit);
    if (has && cfg.enabledUnits.length === 1) return;
    const next = has
      ? cfg.enabledUnits.filter((u) => u !== unit)
      : [...cfg.enabledUnits, unit];
    patchConfig({ enabledUnits: next });
  };

  const handleBaseUnitChange = (baseUnit: UnitType) => {
    const weightBased = baseUnit === 'kg' || baseUnit === 'g';
    patchConfig({
      baseUnit,
      enabledUnits: weightBased ? ['kg', 'g'] : [baseUnit],
      enableWeightMode: weightBased,
      enableCustomWeight: weightBased,
      enabledWeightsGrams: weightBased ? [...ALL_WEIGHT_PRESETS_GRAMS] : [],
      enablePriceMode: weightBased,
      enableCustomPrice: weightBased,
      enabledPrices: weightBased ? [...ALL_PRICE_PRESETS] : [],
      enableUnitMode: !weightBased,
      defaultMode: weightBased ? 'weight' : 'unit',
    });
  };

  return (
    <div className="space-y-4 text-[13px] animate-fade-in">
      <div className="flex items-center justify-between border-b border-[#E6E1D3] pb-3">
        <div>
          <h3 className="font-display text-[16px] font-bold text-[#132219]">
            Manage buying options
          </h3>
          <p className="text-[12px] text-[#526058]">
            Changes apply immediately for this product.
          </p>
        </div>
        <button
          type="button"
          onClick={onDone}
          className="h-8 px-3 rounded-lg bg-[#157A45] text-white text-[12px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
        >
          Done
        </button>
      </div>

      {/* Bilingual Search Names & Alternative Keywords */}
      <div className="space-y-2.5 rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-3">
        <div className="text-[11px] font-semibold text-[#526058]">
          Bilingual names &amp; search keywords
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="block">
            <span className="block text-[11px] font-medium text-[#526058] mb-1">
              English name
            </span>
            <input
              type="text"
              value={product.name}
              onChange={(e) => onUpdate({ ...product, name: e.target.value })}
              className="w-full h-9 rounded-xl border border-[#DFD9C7] bg-white px-3 text-[13px] font-medium text-[#132219] focus:border-[#157A45] focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] font-medium text-[#526058] mb-1">
              Hindi name (हिन्दी)
            </span>
            <input
              type="text"
              value={product.hindiName ?? ''}
              onChange={(e) =>
                onUpdate({ ...product, hindiName: e.target.value })
              }
              placeholder="e.g. आलू"
              className="w-full h-9 rounded-xl border border-[#DFD9C7] bg-white px-3 text-[13px] font-medium text-[#132219] focus:border-[#157A45] focus:outline-none"
            />
          </label>
        </div>

        <div>
          <span className="block text-[11px] font-medium text-[#526058] mb-1">
            Alternative keywords (comma-separated)
          </span>
          <div className="flex gap-2">
            <input
              type="text"
              value={keywordDraft}
              onChange={(e) => setKeywordDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addKeywords();
                }
              }}
              placeholder="e.g. aloo, batata, aalu"
              className="flex-1 h-9 rounded-xl border border-[#DFD9C7] bg-white px-3 text-[12px] text-[#132219] focus:border-[#157A45] focus:outline-none"
            />
            <button
              type="button"
              onClick={addKeywords}
              className="h-9 px-3 rounded-xl bg-[#132219] text-white text-[12px] font-semibold hover:bg-[#157A45] transition-colors cursor-pointer"
            >
              Add
            </button>
          </div>
          {(product.keywords ?? []).length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {(product.keywords ?? []).map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-white border border-[#DFD9C7] text-[11px] font-medium text-[#132219]"
                >
                  <span>{kw}</span>
                  <button
                    type="button"
                    onClick={() => removeKeyword(kw)}
                    aria-label={`Remove keyword ${kw}`}
                    className="text-[#738079] hover:text-[#B42318] cursor-pointer leading-none"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Price & Stock */}
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-[11px] font-semibold text-[#526058] mb-1">
            Current price (₹/{cfg.baseUnit})
          </span>
          <input
            type="number"
            min={1}
            step="1"
            value={cfg.pricePerUnit}
            onChange={(e) => {
              const val = Math.max(1, Number(e.target.value) || 1);
              patchConfig({
                pricePerUnit: val,
                mrpPerUnit: Math.max(cfg.mrpPerUnit, val),
              });
            }}
            className="w-full h-9 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] font-semibold tabular-nums focus:border-[#157A45] focus:outline-none"
          />
        </label>

        <label className="block">
          <span className="block text-[11px] font-semibold text-[#526058] mb-1">
            Available stock ({cfg.baseUnit})
          </span>
          <input
            type="number"
            min={0}
            step={cfg.baseUnit === 'kg' ? '0.5' : '1'}
            value={cfg.availableStock}
            onChange={(e) => {
              const val = Math.max(0, Number(e.target.value) || 0);
              patchConfig({ availableStock: val });
            }}
            className="w-full h-9 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] font-semibold tabular-nums focus:border-[#157A45] focus:outline-none"
          />
        </label>
      </div>

      {/* Base Selling Unit */}
      <div>
        <div className="text-[11px] font-semibold text-[#526058] mb-1.5">
          Base unit
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ALL_UNIT_TYPES.map((unit) => (
            <button
              key={unit}
              type="button"
              onClick={() => handleBaseUnitChange(unit)}
              className={`h-8 px-2.5 rounded-lg text-[12px] font-semibold border transition-colors cursor-pointer ${
                cfg.baseUnit === unit
                  ? 'bg-[#157A45] text-white border-[#157A45]'
                  : 'bg-white text-[#132219] border-[#E6E1D3] hover:bg-[#F5F3EB]'
              }`}
            >
              {UNIT_LABELS[unit]}
            </button>
          ))}
        </div>
      </div>

      {/* Mode Toggles */}
      <div className="space-y-2 rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-3">
        <div className="text-[11px] font-semibold text-[#526058]">
          Enabled buying modes
        </div>
        {(
          [
            {
              key: 'enableWeightMode',
              label: 'Weight options (100g – 5kg)',
              disabled: cfg.baseUnit !== 'kg' && cfg.baseUnit !== 'g',
            },
            {
              key: 'enableCustomWeight',
              label: 'Custom weight input',
              disabled: !cfg.enableWeightMode || (cfg.baseUnit !== 'kg' && cfg.baseUnit !== 'g'),
            },
            {
              key: 'enablePriceMode',
              label: 'Price-based buying (₹10 – ₹100)',
              disabled: cfg.baseUnit !== 'kg' && cfg.baseUnit !== 'g',
            },
            {
              key: 'enableCustomPrice',
              label: 'Custom rupee amount input',
              disabled: !cfg.enablePriceMode || (cfg.baseUnit !== 'kg' && cfg.baseUnit !== 'g'),
            },
            {
              key: 'enableUnitMode',
              label: 'Unit / count selector',
              disabled: false,
            },
          ] as const
        ).map((item) => (
          <label
            key={item.key}
            className={`flex items-center justify-between gap-2 py-0.5 ${
              item.disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
            }`}
          >
            <span className="text-[12px] font-medium text-[#132219]">
              {item.label}
            </span>
            <input
              type="checkbox"
              disabled={item.disabled}
              checked={Boolean(cfg[item.key])}
              onChange={(e) => patchConfig({ [item.key]: e.target.checked })}
              className="h-4 w-4 accent-[#157A45] cursor-pointer"
            />
          </label>
        ))}
      </div>

      {/* Individual Weight Presets */}
      {(cfg.baseUnit === 'kg' || cfg.baseUnit === 'g') && cfg.enableWeightMode && (
        <div>
          <div className="text-[11px] font-semibold text-[#526058] mb-1.5">
            Active weight options
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_WEIGHT_PRESETS_GRAMS.map((grams) => {
              const active = cfg.enabledWeightsGrams.includes(grams);
              return (
                <button
                  key={grams}
                  type="button"
                  onClick={() => toggleWeightPreset(grams)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border tabular-nums cursor-pointer ${
                    active
                      ? 'bg-[#E9F4EE] text-[#0F5C33] border-[#157A45]'
                      : 'bg-white text-[#738079] border-[#E6E1D3]'
                  }`}
                >
                  {formatWeight(grams)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Individual Price Presets */}
      {(cfg.baseUnit === 'kg' || cfg.baseUnit === 'g') && cfg.enablePriceMode && (
        <div>
          <div className="text-[11px] font-semibold text-[#526058] mb-1.5">
            Active rupee amounts
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_PRICE_PRESETS.map((amount) => {
              const active = cfg.enabledPrices.includes(amount);
              return (
                <button
                  key={amount}
                  type="button"
                  onClick={() => togglePricePreset(amount)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border tabular-nums cursor-pointer ${
                    active
                      ? 'bg-[#E9F4EE] text-[#0F5C33] border-[#157A45]'
                      : 'bg-white text-[#738079] border-[#E6E1D3]'
                  }`}
                >
                  ₹{amount}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Enabled Units */}
      <div>
        <div className="text-[11px] font-semibold text-[#526058] mb-1.5">
          Selectable units
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ALL_UNIT_TYPES.map((unit) => {
            const active = cfg.enabledUnits.includes(unit);
            return (
              <button
                key={unit}
                type="button"
                onClick={() => toggleUnit(unit)}
                className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  active
                    ? 'bg-[#E9F4EE] text-[#0F5C33] border-[#157A45]'
                    : 'bg-white text-[#738079] border-[#E6E1D3]'
                }`}
              >
                {UNIT_LABELS[unit]}
              </button>
            );
          })}
        </div>
      </div>

      <button
        type="button"
        onClick={() =>
          patchConfig({
            enableWeightMode: cfg.baseUnit === 'kg' || cfg.baseUnit === 'g',
            enableCustomWeight: cfg.baseUnit === 'kg' || cfg.baseUnit === 'g',
            enabledWeightsGrams:
              cfg.baseUnit === 'kg' || cfg.baseUnit === 'g'
                ? [...ALL_WEIGHT_PRESETS_GRAMS]
                : [],
            enablePriceMode: cfg.baseUnit === 'kg' || cfg.baseUnit === 'g',
            enableCustomPrice: cfg.baseUnit === 'kg' || cfg.baseUnit === 'g',
            enabledPrices:
              cfg.baseUnit === 'kg' || cfg.baseUnit === 'g'
                ? [...ALL_PRICE_PRESETS]
                : [],
            enableUnitMode: true,
          })
        }
        className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#526058] hover:text-[#157A45] cursor-pointer"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        Enable all options for this unit
      </button>
    </div>
  );
};
