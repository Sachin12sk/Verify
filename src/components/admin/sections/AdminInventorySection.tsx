import React, { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Search } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { formatUnitQty } from '../../../services/pricingEngine';
import { Product } from '../../../types/store';

export const AdminInventorySection: React.FC = () => {
  const { allProducts, settings, saveProduct, showToast } = useStore();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'low' | 'out'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allProducts.filter((p) => {
      const stock = p.buyingConfig.availableStock;
      const isOut = !p.inStock || stock <= 0;
      const isLow = p.inStock && stock > 0 && stock <= settings.lowStockThreshold;
      if (filter === 'low' && !isLow) return false;
      if (filter === 'out' && !isOut) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.hindiName ?? '').toLowerCase().includes(q)
      );
    });
  }, [allProducts, query, filter, settings.lowStockThreshold]);

  const updateStock = (prod: Product, nextStock: number) => {
    const clean = Math.max(0, Math.round(nextStock * 100) / 100);
    saveProduct({
      ...prod,
      inStock: clean > 0,
      buyingConfig: {
        ...prod.buyingConfig,
        availableStock: clean,
      },
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="h-4 w-4 text-[#738079] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search vegetable..."
            className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white pl-9 pr-3 text-[13px] focus:border-[#157A45] focus:outline-none"
          />
        </div>
        <div className="flex gap-1.5">
          {(
            [
              { id: 'all', label: `All (${allProducts.length})` },
              { id: 'low', label: `Low ≤ ${settings.lowStockThreshold}` },
              { id: 'out', label: 'Out of Stock' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`h-9 px-3 rounded-xl border text-[12px] font-semibold cursor-pointer ${
                filter === f.id
                  ? 'bg-[#132219] text-white border-[#132219]'
                  : 'bg-white text-[#526058] border-[#E6E1D3]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-[#FCFCFA] text-[11px] uppercase tracking-wide text-[#738079] border-b border-[#EFECE2]">
              <tr>
                <th className="px-4 py-3">Vegetable</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Stock Quantity</th>
                <th className="px-4 py-3 text-right">Quick Restock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE2]">
              {filtered.map((prod) => {
                const stock = prod.buyingConfig.availableStock;
                const isOut = !prod.inStock || stock <= 0;
                const isLow =
                  prod.inStock && stock > 0 && stock <= settings.lowStockThreshold;
                return (
                  <tr key={prod.id} className="hover:bg-[#FCFCFA]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#132219]">
                        {prod.name}
                      </div>
                      <div className="text-[11px] text-[#526058]">
                        {prod.hindiName || prod.buyingConfig.baseUnit}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {isOut ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#FEF3F2] text-[#B42318] px-2 py-0.5 text-[11px] font-semibold">
                          Out of stock
                        </span>
                      ) : isLow ? (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#FFF8EB] text-[#8A560E] px-2 py-0.5 text-[11px] font-semibold">
                          <AlertTriangle className="h-3 w-3" /> Low (
                          {formatUnitQty(stock, prod.buyingConfig.baseUnit)})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-[#E9F4EE] text-[#157A45] px-2 py-0.5 text-[11px] font-semibold">
                          In stock
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="inline-flex items-center gap-2">
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={stock}
                          onChange={(e) =>
                            updateStock(prod, Number(e.target.value) || 0)
                          }
                          className="w-24 h-9 rounded-lg border border-[#E6E1D3] px-2.5 text-[13px] tabular-nums focus:border-[#157A45] focus:outline-none"
                        />
                        <span className="text-[12px] text-[#526058]">
                          {prod.buyingConfig.baseUnit}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            updateStock(prod, stock + 5);
                            showToast(`Added +5 ${prod.buyingConfig.baseUnit} to ${prod.name}`, 'success');
                          }}
                          className="inline-flex items-center gap-0.5 h-8 px-2.5 rounded-lg bg-[#E9F4EE] text-[#157A45] text-[11px] font-semibold hover:bg-[#157A45] hover:text-white cursor-pointer tabular-nums"
                        >
                          <Plus className="h-3 w-3" /> 5
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            updateStock(prod, stock + 10);
                            showToast(`Added +10 ${prod.buyingConfig.baseUnit} to ${prod.name}`, 'success');
                          }}
                          className="inline-flex items-center gap-0.5 h-8 px-2.5 rounded-lg bg-[#F5F3EB] text-[#132219] text-[11px] font-semibold hover:bg-[#132219] hover:text-white cursor-pointer tabular-nums"
                        >
                          <Plus className="h-3 w-3" /> 10
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            saveProduct({ ...prod, inStock: !prod.inStock });
                          }}
                          className="h-8 px-2.5 rounded-lg border border-[#E6E1D3] text-[11px] font-semibold text-[#526058] hover:text-[#132219] cursor-pointer"
                        >
                          {prod.inStock ? 'Mark Out' : 'Mark In'}
                        </button>
                      </div>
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
