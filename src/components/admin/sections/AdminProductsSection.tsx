import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { adminApi, isSafeImageUrl } from '../../../services/adminApi';
import { resolveAssetUrl } from '../../../services/apiClient';
import { formatRupees, formatUnitQty } from '../../../services/pricingEngine';
import {
  BuyingMode,
  Product,
  ProductCollection,
  UnitType,
} from '../../../types/store';

interface AdminProductsSectionProps {
  adminToken: string;
}

const UNIT_OPTIONS: UnitType[] = ['kg', 'g', 'piece', 'bunch', 'packet'];
const COLLECTION_OPTIONS: { id: ProductCollection; label: string }[] = [
  { id: 'popular', label: 'Popular' },
  { id: 'bestsellers', label: 'Best Sellers' },
  { id: 'deals', label: "Today's Deals" },
  { id: 'fresh-arrivals', label: 'Fresh Arrivals' },
];
const WEIGHT_PRESETS = [100, 200, 250, 300, 400, 500, 750, 1000, 2000, 5000];
const PRICE_PRESETS = [10, 15, 20, 30, 50, 100];

function createBlankProduct(firstCategoryId: string, sortOrder: number): Product {
  const id = `veg-${Date.now()}`;
  return {
    id,
    slug: id,
    name: '',
    hindiName: '',
    keywords: [],
    categoryId: firstCategoryId || 'daily-essentials',
    collections: ['fresh-arrivals'],
    origin: 'Local partner farm',
    harvestNote: 'Picked fresh this morning',
    storageTip: 'Store cool and dry',
    description: 'Hand-sorted fresh vegetable packed daily.',
    isOrganic: false,
    inStock: true,
    isActive: true,
    sortOrder,
    rating: 4.7,
    image: {
      src: '/src/assets/images/cat_daily_essentials_1798261030423.jpg',
      x: 50,
      y: 50,
      zoom: 1,
      alt: 'Fresh vegetable',
    },
    variants: [{ id: `${id}-default`, label: '500 g', price: 20, mrp: 24 }],
    defaultVariantId: `${id}-default`,
    buyingConfig: {
      baseUnit: 'kg',
      pricePerUnit: 40,
      costPrice: 28,
      mrpPerUnit: 48,
      availableStock: 25,
      enabledUnits: ['kg', 'g'],
      enableWeightMode: true,
      enableCustomWeight: true,
      enabledWeightsGrams: [250, 500, 1000, 2000],
      enablePriceMode: true,
      enableCustomPrice: true,
      enabledPrices: [10, 20, 30, 50],
      enableUnitMode: false,
      defaultMode: 'weight',
      defaultWeightGrams: 500,
      minWeightGrams: 100,
      minPrice: 10,
    },
  };
}

export const AdminProductsSection: React.FC<AdminProductsSectionProps> = ({
  adminToken,
}) => {
  const { allProducts, allCategories, saveProduct, deleteProduct, showToast } =
    useStore();

  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [editing, setEditing] = useState<Product | null>(null);
  const [keywordsText, setKeywordsText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allProducts.filter((p) => {
      if (catFilter !== 'all' && p.categoryId !== catFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.hindiName ?? '').toLowerCase().includes(q) ||
        p.keywords?.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [allProducts, query, catFilter]);

  const openEditor = (prod: Product | null) => {
    if (prod) {
      setEditing(JSON.parse(JSON.stringify(prod)) as Product);
      setKeywordsText((prod.keywords ?? []).join(', '));
    } else {
      const blank = createBlankProduct(
        allCategories[0]?.id ?? 'daily-essentials',
        allProducts.length + 1
      );
      setEditing(blank);
      setKeywordsText('');
    }
  };

  const handleImageUpload = async (file: File) => {
    if (!editing) return;
    setUploading(true);
    try {
      const url = await adminApi.uploadImage(adminToken, file);
      setEditing({
        ...editing,
        image: { ...editing.image, src: url },
      });
      showToast('Image uploaded successfully', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Image upload failed',
        'error'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const cleanName = editing.name.trim();
    if (!cleanName) {
      showToast('English product name is required.', 'error');
      return;
    }
    const cfg = editing.buyingConfig;
    const safePrice = Math.max(0.01, Number(cfg.pricePerUnit) || 0);
    const safeMrp = Math.max(safePrice, Number(cfg.mrpPerUnit) || safePrice);
    const safeCost =
      cfg.costPrice === undefined || Number.isNaN(Number(cfg.costPrice))
        ? undefined
        : Math.max(0, Number(cfg.costPrice));
    const safeStock = Math.max(0, Number(cfg.availableStock) || 0);
    const imageSrc = isSafeImageUrl(editing.image.src)
      ? editing.image.src.trim()
      : '/src/assets/images/cat_daily_essentials_1798261030423.jpg';

    const keywords = keywordsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const slug =
      editing.slug ||
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');

    const nextProduct: Product = {
      ...editing,
      name: cleanName,
      hindiName: editing.hindiName?.trim() || undefined,
      slug,
      keywords,
      inStock: safeStock > 0 ? editing.inStock : false,
      image: {
        ...editing.image,
        src: imageSrc,
        alt: editing.image.alt?.trim() || cleanName,
      },
      buyingConfig: {
        ...cfg,
        pricePerUnit: safePrice,
        mrpPerUnit: safeMrp,
        costPrice: safeCost,
        availableStock: safeStock,
        enabledUnits:
          cfg.enabledUnits.length > 0 ? cfg.enabledUnits : [cfg.baseUnit],
        defaultMode: (['weight', 'price', 'unit'] as BuyingMode[]).includes(
          cfg.defaultMode
        )
          ? cfg.defaultMode
          : cfg.baseUnit === 'kg' || cfg.baseUnit === 'g'
            ? 'weight'
            : 'unit',
      },
    };

    saveProduct(nextProduct);
    setEditing(null);
    showToast(`Saved ${nextProduct.name}`, 'success');
  };

  const toggleActive = (prod: Product) => {
    saveProduct({ ...prod, isActive: !prod.isActive });
    showToast(
      `${prod.name} ${prod.isActive ? 'disabled' : 'enabled'}`,
      'info'
    );
  };

  const handleToggleArray = <T,>(arr: T[], item: T): T[] =>
    arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-1 gap-2">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-[#738079] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search English, Hindi, keyword..."
              className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white pl-9 pr-3 text-[13px] focus:border-[#157A45] focus:outline-none"
            />
          </div>
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] focus:border-[#157A45] focus:outline-none"
          >
            <option value="all">All categories</option>
            {allCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => openEditor(null)}
          className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] cursor-pointer shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Product
        </button>
      </div>

      {/* Products Table */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-[#FCFCFA] text-[11px] uppercase tracking-wide text-[#738079] border-b border-[#EFECE2]">
              <tr>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3 text-right">Cost</th>
                <th className="px-4 py-3 text-right">Sell / Unit</th>
                <th className="px-4 py-3 text-right">Stock</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE2]">
              {filtered.map((prod) => {
                const cat = allCategories.find((c) => c.id === prod.categoryId);
                return (
                  <tr
                    key={prod.id}
                    className={`hover:bg-[#FCFCFA] ${
                      !prod.isActive ? 'opacity-60' : ''
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <img
                          src={resolveAssetUrl(prod.image.src)}
                          alt={prod.name}
                          className="h-10 w-10 rounded-lg object-cover border border-[#EFECE2] shrink-0 bg-[#F5F3EB]"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-[#132219] truncate">
                            {prod.name}
                          </div>
                          <div className="text-[11px] text-[#526058] truncate">
                            {prod.hindiName || '—'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[#435249] whitespace-nowrap">
                      {cat?.label ?? prod.categoryId}
                    </td>
                    <td className="px-4 py-3 text-right text-[#526058] tabular-nums whitespace-nowrap">
                      {typeof prod.buyingConfig.costPrice === 'number'
                        ? formatRupees(prod.buyingConfig.costPrice)
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-[#132219] tabular-nums whitespace-nowrap">
                      {formatRupees(prod.buyingConfig.pricePerUnit)}/
                      {prod.buyingConfig.baseUnit}
                    </td>
                    <td className="px-4 py-3 text-right text-[#435249] tabular-nums whitespace-nowrap">
                      {formatUnitQty(
                        prod.buyingConfig.availableStock,
                        prod.buyingConfig.baseUnit
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleActive(prod)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                          prod.isActive
                            ? 'bg-[#E9F4EE] text-[#157A45]'
                            : 'bg-[#F5F3EB] text-[#66736C]'
                        }`}
                      >
                        {prod.isActive ? (
                          <>
                            <Eye className="h-3 w-3" /> Active
                          </>
                        ) : (
                          <>
                            <EyeOff className="h-3 w-3" /> Disabled
                          </>
                        )}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditor(prod)}
                          aria-label={`Edit ${prod.name}`}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-[#F5F3EB] text-[#435249] hover:text-[#157A45] cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {confirmDeleteId === prod.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              deleteProduct(prod.id);
                              setConfirmDeleteId(null);
                              showToast(`Deleted ${prod.name}`, 'info');
                            }}
                            className="h-8 px-2 rounded-lg bg-[#B42318] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Confirm
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(prod.id)}
                            aria-label={`Delete ${prod.name}`}
                            className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-[#FEF3F2] text-[#B42318] hover:bg-[#FDE2E0] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-[#526058]"
                  >
                    No products match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Product Editor Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-3 sm:p-6"
          onClick={() => setEditing(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[92dvh] flex flex-col rounded-3xl bg-[#FCFCFA] border border-[#E6E1D3] shadow-2xl overflow-hidden"
          >
            <div className="px-5 h-15 border-b border-[#E6E1D3] bg-white flex items-center justify-between shrink-0">
              <h3 className="font-display text-[17px] font-bold text-[#132219]">
                {allProducts.some((p) => p.id === editing.id)
                  ? `Edit ${editing.name || 'Product'}`
                  : 'Add New Product'}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-9 w-9 rounded-xl bg-[#F5F3EB] text-[#526058] flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={handleSave}
              className="flex-1 flex flex-col min-h-0"
            >
              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-[13px]">
                {/* Image Upload + URL */}
                <div className="flex flex-col sm:flex-row gap-4 items-start rounded-2xl bg-white border border-[#E6E1D3] p-4">
                  <img
                    src={resolveAssetUrl(
                      isSafeImageUrl(editing.image.src)
                        ? editing.image.src
                        : '/src/assets/images/cat_daily_essentials_1798261030423.jpg'
                    )}
                    alt={editing.name || 'Preview'}
                    className="h-24 w-24 rounded-2xl object-cover border border-[#EFECE2] bg-[#F5F3EB] shrink-0"
                  />
                  <div className="flex-1 w-full space-y-2">
                    <div className="font-semibold text-[#132219]">
                      Product Image
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleImageUpload(file);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#E9F4EE] text-[#157A45] text-[12px] font-semibold hover:bg-[#157A45] hover:text-white cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {uploading ? 'Uploading…' : 'Upload Photo'}
                      </button>
                      <span className="text-[11px] text-[#738079] self-center">
                        JPG, PNG, or WebP (max 3 MB)
                      </span>
                    </div>
                    <input
                      type="text"
                      value={editing.image.src}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          image: { ...editing.image, src: e.target.value },
                        })
                      }
                      placeholder="Or paste image URL (https://...)"
                      className="w-full h-9 rounded-lg border border-[#E6E1D3] px-3 text-[12px] focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Names & Category */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                      English Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={editing.name}
                      onChange={(e) =>
                        setEditing({ ...editing, name: e.target.value })
                      }
                      placeholder="e.g. Fresh Tomato"
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                      Hindi Name (हिन्दी)
                    </label>
                    <input
                      type="text"
                      value={editing.hindiName ?? ''}
                      onChange={(e) =>
                        setEditing({ ...editing, hindiName: e.target.value })
                      }
                      placeholder="e.g. टमाटर"
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                      Category
                    </label>
                    <select
                      value={editing.categoryId}
                      onChange={(e) =>
                        setEditing({ ...editing, categoryId: e.target.value })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 focus:border-[#157A45] focus:outline-none"
                    >
                      {allCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                      Base Unit
                    </label>
                    <select
                      value={editing.buyingConfig.baseUnit}
                      onChange={(e) => {
                        const unit = e.target.value as UnitType;
                        setEditing({
                          ...editing,
                          buyingConfig: {
                            ...editing.buyingConfig,
                            baseUnit: unit,
                            enabledUnits:
                              unit === 'kg' || unit === 'g'
                                ? ['kg', 'g']
                                : [unit],
                          },
                        });
                      }}
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 focus:border-[#157A45] focus:outline-none"
                    >
                      {UNIT_OPTIONS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Pricing & Stock */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      Purchase Cost (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={editing.buyingConfig.costPrice ?? ''}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          buyingConfig: {
                            ...editing.buyingConfig,
                            costPrice:
                              e.target.value === ''
                                ? undefined
                                : Number(e.target.value),
                          },
                        })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 tabular-nums focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      Selling Price (₹) *
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.5"
                      required
                      value={editing.buyingConfig.pricePerUnit}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          buyingConfig: {
                            ...editing.buyingConfig,
                            pricePerUnit: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 tabular-nums focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      MRP (₹)
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="0.5"
                      value={editing.buyingConfig.mrpPerUnit}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          buyingConfig: {
                            ...editing.buyingConfig,
                            mrpPerUnit: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 tabular-nums focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                      Stock ({editing.buyingConfig.baseUnit})
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={editing.buyingConfig.availableStock}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          buyingConfig: {
                            ...editing.buyingConfig,
                            availableStock: Number(e.target.value),
                          },
                        })
                      }
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 tabular-nums focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Search Keywords */}
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Alternative Search Keywords (Hindi / Hinglish / spellings, comma-separated)
                  </label>
                  <input
                    type="text"
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    placeholder="e.g. आलू, aloo, aalu, batata, potato"
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 focus:border-[#157A45] focus:outline-none"
                  />
                </div>

                {/* Collections & Visibility */}
                <div className="space-y-2">
                  <div className="text-[12px] font-semibold text-[#526058]">
                    Homepage Collections
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {COLLECTION_OPTIONS.map((col) => {
                      const active = editing.collections.includes(col.id);
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() =>
                            setEditing({
                              ...editing,
                              collections: handleToggleArray(
                                editing.collections,
                                col.id
                              ),
                            })
                          }
                          className={`h-8 px-3 rounded-lg border text-[12px] font-semibold cursor-pointer ${
                            active
                              ? 'bg-[#157A45] text-white border-[#157A45]'
                              : 'bg-white text-[#526058] border-[#E6E1D3]'
                          }`}
                        >
                          {col.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Weight & Price Options */}
                {(editing.buyingConfig.baseUnit === 'kg' ||
                  editing.buyingConfig.baseUnit === 'g') && (
                  <div className="rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-3.5 space-y-3">
                    <div className="flex flex-wrap gap-3 text-[12px]">
                      <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editing.buyingConfig.enableWeightMode}
                          onChange={(e) =>
                            setEditing({
                              ...editing,
                              buyingConfig: {
                                ...editing.buyingConfig,
                                enableWeightMode: e.target.checked,
                              },
                            })
                          }
                          className="accent-[#157A45]"
                        />
                        Weight buying
                      </label>
                      <label className="inline-flex items-center gap-1.5 font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editing.buyingConfig.enablePriceMode}
                          onChange={(e) =>
                            setEditing({
                              ...editing,
                              buyingConfig: {
                                ...editing.buyingConfig,
                                enablePriceMode: e.target.checked,
                              },
                            })
                          }
                          className="accent-[#157A45]"
                        />
                        Price-based buying
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {WEIGHT_PRESETS.map((g) => {
                        const active =
                          editing.buyingConfig.enabledWeightsGrams.includes(g);
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() =>
                              setEditing({
                                ...editing,
                                buyingConfig: {
                                  ...editing.buyingConfig,
                                  enabledWeightsGrams: handleToggleArray(
                                    editing.buyingConfig.enabledWeightsGrams,
                                    g
                                  ),
                                },
                              })
                            }
                            className={`px-2 py-1 rounded-md border text-[11px] font-semibold cursor-pointer tabular-nums ${
                              active
                                ? 'bg-[#132219] text-white border-[#132219]'
                                : 'bg-white text-[#526058] border-[#E6E1D3]'
                            }`}
                          >
                            {g >= 1000 ? `${g / 1000}kg` : `${g}g`}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {PRICE_PRESETS.map((p) => {
                        const active =
                          editing.buyingConfig.enabledPrices.includes(p);
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() =>
                              setEditing({
                                ...editing,
                                buyingConfig: {
                                  ...editing.buyingConfig,
                                  enabledPrices: handleToggleArray(
                                    editing.buyingConfig.enabledPrices,
                                    p
                                  ),
                                },
                              })
                            }
                            className={`px-2 py-1 rounded-md border text-[11px] font-semibold cursor-pointer tabular-nums ${
                              active
                                ? 'bg-[#157A45] text-white border-[#157A45]'
                                : 'bg-white text-[#526058] border-[#E6E1D3]'
                            }`}
                          >
                            ₹{p}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editing.isActive}
                      onChange={(e) =>
                        setEditing({ ...editing, isActive: e.target.checked })
                      }
                      className="accent-[#157A45]"
                    />
                    Visible in storefront
                  </label>
                  <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editing.inStock}
                      onChange={(e) =>
                        setEditing({ ...editing, inStock: e.target.checked })
                      }
                      className="accent-[#157A45]"
                    />
                    In stock
                  </label>
                  <label className="inline-flex items-center gap-2 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editing.isOrganic)}
                      onChange={(e) =>
                        setEditing({ ...editing, isOrganic: e.target.checked })
                      }
                      className="accent-[#157A45]"
                    />
                    Organic badge
                  </label>
                </div>
              </div>

              <div className="px-5 py-3.5 border-t border-[#E6E1D3] bg-white flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="h-10 px-4 rounded-xl bg-[#F5F3EB] text-[#435249] text-[13px] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  Save Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
