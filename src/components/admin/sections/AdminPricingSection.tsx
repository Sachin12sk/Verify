import React, { useState } from 'react';
import { Percent, TrendingUp } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { formatRupees, roundMoney } from '../../../services/pricingEngine';
import { Product } from '../../../types/store';

export const AdminPricingSection: React.FC = () => {
  const { allProducts, saveProduct, saveProductsBulk, showToast } = useStore();
  const [bulkPct, setBulkPct] = useState('5');

  const updatePriceField = (
    prod: Product,
    field: 'costPrice' | 'pricePerUnit' | 'mrpPerUnit',
    value: number
  ) => {
    const clean = Math.max(0, roundMoney(value));
    const cfg = prod.buyingConfig;
    const nextPrice = field === 'pricePerUnit' ? Math.max(1, clean) : cfg.pricePerUnit;
    const nextMrp =
      field === 'mrpPerUnit' ? Math.max(nextPrice, clean) : Math.max(nextPrice, cfg.mrpPerUnit);
    saveProduct({
      ...prod,
      buyingConfig: {
        ...cfg,
        costPrice: field === 'costPrice' ? clean : cfg.costPrice,
        pricePerUnit: nextPrice,
        mrpPerUnit: nextMrp,
      },
    });
  };

  const applyBulkAdjustment = (direction: 1 | -1) => {
    const pct = Number(bulkPct);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 50) {
      showToast('Enter a percentage between 1 and 50.', 'error');
      return;
    }
    const factor = 1 + (direction * pct) / 100;
    const updated = allProducts.map((p) => {
      const nextSell = Math.max(1, Math.round(p.buyingConfig.pricePerUnit * factor));
      const nextMrp = Math.max(nextSell, Math.round(p.buyingConfig.mrpPerUnit * factor));
      return {
        ...p,
        buyingConfig: {
          ...p.buyingConfig,
          pricePerUnit: nextSell,
          mrpPerUnit: nextMrp,
        },
      };
    });
    saveProductsBulk(updated);
    showToast(
      `Adjusted all selling prices by ${direction > 0 ? '+' : '−'}${pct}%`,
      'success'
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-[#E9F4EE] border border-[#CBE5D6] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-[13px] text-[#0F5C33]">
          <TrendingUp className="h-5 w-5 shrink-0" />
          <div>
            <div className="font-semibold">Mandi Price Bulk Adjuster</div>
            <div className="text-[12px] text-[#157A45]">
              Update selling prices across your entire catalog in one click.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative w-20">
            <input
              type="number"
              min="1"
              max="50"
              value={bulkPct}
              onChange={(e) => setBulkPct(e.target.value)}
              className="w-full h-9 rounded-lg border border-[#CBE5D6] bg-white pl-2.5 pr-6 text-[13px] tabular-nums focus:outline-none"
            />
            <Percent className="h-3.5 w-3.5 text-[#526058] absolute right-2 top-1/2 -translate-y-1/2" />
          </div>
          <button
            type="button"
            onClick={() => applyBulkAdjustment(1)}
            className="h-9 px-3 rounded-lg bg-[#157A45] text-white text-[12px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
          >
            Increase
          </button>
          <button
            type="button"
            onClick={() => applyBulkAdjustment(-1)}
            className="h-9 px-3 rounded-lg bg-white border border-[#CBE5D6] text-[#132219] text-[12px] font-semibold hover:bg-[#F5F3EB] cursor-pointer"
          >
            Decrease
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-[#FCFCFA] text-[11px] uppercase tracking-wide text-[#738079] border-b border-[#EFECE2]">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Purchase Cost (₹)</th>
                <th className="px-4 py-3">Selling Price (₹)</th>
                <th className="px-4 py-3">MRP (₹)</th>
                <th className="px-4 py-3 text-right">Profit / Unit</th>
                <th className="px-4 py-3 text-right">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE2]">
              {allProducts.map((prod) => {
                const cost = prod.buyingConfig.costPrice ?? 0;
                const sell = prod.buyingConfig.pricePerUnit;
                const profit = prod.buyingConfig.costPrice !== undefined ? sell - cost : null;
                const margin =
                  profit !== null && sell > 0
                    ? Math.round((profit / sell) * 100)
                    : null;
                return (
                  <tr key={prod.id} className="hover:bg-[#FCFCFA]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#132219]">
                        {prod.name}
                      </div>
                      <div className="text-[11px] text-[#526058]">
                        per {prod.buyingConfig.baseUnit}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={prod.buyingConfig.costPrice ?? ''}
                        placeholder="0"
                        onChange={(e) =>
                          updatePriceField(
                            prod,
                            'costPrice',
                            Number(e.target.value) || 0
                          )
                        }
                        className="w-24 h-9 rounded-lg border border-[#E6E1D3] px-2.5 tabular-nums focus:border-[#157A45] focus:outline-none"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min="1"
                        step="0.5"
                        value={sell}
                        onChange={(e) =>
                          updatePriceField(
                            prod,
                            'pricePerUnit',
                            Number(e.target.value) || 1
                          )
                        }
                        className="w-24 h-9 rounded-lg border border-[#E6E1D3] px-2.5 font-semibold tabular-nums focus:border-[#157A45] focus:outline-none"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        type="number"
                        min="1"
                        step="0.5"
                        value={prod.buyingConfig.mrpPerUnit}
                        onChange={(e) =>
                          updatePriceField(
                            prod,
                            'mrpPerUnit',
                            Number(e.target.value) || sell
                          )
                        }
                        className="w-24 h-9 rounded-lg border border-[#E6E1D3] px-2.5 tabular-nums focus:border-[#157A45] focus:outline-none"
                      />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums font-semibold">
                      {profit === null ? (
                        <span className="text-[#9AA59F]">—</span>
                      ) : (
                        <span
                          className={
                            profit >= 0 ? 'text-[#157A45]' : 'text-[#B42318]'
                          }
                        >
                          {formatRupees(profit)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {margin === null ? (
                        <span className="text-[#9AA59F]">—</span>
                      ) : (
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            margin >= 15
                              ? 'bg-[#E9F4EE] text-[#157A45]'
                              : margin >= 0
                                ? 'bg-[#FFF8EB] text-[#8A560E]'
                                : 'bg-[#FEF3F2] text-[#B42318]'
                          }`}
                        >
                          {margin}%
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
