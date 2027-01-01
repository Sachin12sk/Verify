import React, { useRef, useState } from 'react';
import {
  Check,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { adminApi, isSafeImageUrl } from '../../../services/adminApi';
import { resolveAssetUrl } from '../../../services/apiClient';
import { BannerItem } from '../../../types/store';

interface AdminBannersSectionProps {
  adminToken: string;
}

export const AdminBannersSection: React.FC<AdminBannersSectionProps> = ({
  adminToken,
}) => {
  const {
    allBanners,
    allCategories,
    allOffers,
    saveBanner,
    deleteBanner,
    showToast,
  } = useStore();

  const [editing, setEditing] = useState<BannerItem | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const openNew = () => {
    setEditing({
      id: `banner-${Date.now()}`,
      kind: 'promo',
      badgeText: 'Fresh Deal',
      title: '',
      subtitle: '',
      ctaLabel: 'Shop now',
      imageUrl: '/src/assets/images/hero_fresh_harvest_1798261028699.jpg',
      accent: 'green',
      isActive: true,
      sortOrder: allBanners.length + 1,
    });
  };

  const handleUpload = async (file: File) => {
    if (!editing) return;
    setUploading(true);
    try {
      const url = await adminApi.uploadImage(adminToken, file);
      setEditing({ ...editing, imageUrl: url });
      showToast('Banner image uploaded', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.title.trim()) {
      showToast('Banner title is required.', 'error');
      return;
    }
    saveBanner({
      ...editing,
      title: editing.title.trim(),
      subtitle: editing.subtitle.trim(),
      imageUrl: isSafeImageUrl(editing.imageUrl)
        ? editing.imageUrl.trim()
        : '/src/assets/images/hero_fresh_harvest_1798261028699.jpg',
    });
    setEditing(null);
    showToast('Banner saved live to homepage', 'success');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-[#526058]">
          Changes reflect live on the customer homepage.
        </p>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Add Banner
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {allBanners.map((banner) => (
          <div
            key={banner.id}
            className={`rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden flex flex-col ${
              !banner.isActive ? 'opacity-60' : ''
            }`}
          >
            <div className="relative h-36 bg-[#F5F3EB]">
              <img
                src={resolveAssetUrl(banner.imageUrl)}
                alt={banner.title}
                className="w-full h-full object-cover"
              />
              <span className="absolute top-3 left-3 rounded-lg bg-[#132219]/80 text-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                {banner.kind === 'hero' ? 'Main Hero' : 'Promo Strip'}
              </span>
            </div>
            <div className="p-4 flex-1 flex flex-col justify-between gap-3">
              <div>
                <div className="font-display text-[16px] font-bold text-[#132219]">
                  {banner.title}
                </div>
                <p className="text-[12px] text-[#526058] mt-0.5 line-clamp-2">
                  {banner.subtitle}
                </p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-[#EFECE2]">
                <button
                  type="button"
                  onClick={() =>
                    saveBanner({ ...banner, isActive: !banner.isActive })
                  }
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    banner.isActive
                      ? 'bg-[#E9F4EE] text-[#157A45]'
                      : 'bg-[#F5F3EB] text-[#66736C]'
                  }`}
                >
                  {banner.isActive ? (
                    <>
                      <Eye className="h-3 w-3" /> Active
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3 w-3" /> Hidden
                    </>
                  )}
                </button>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditing({ ...banner })}
                    className="h-8 px-2.5 rounded-lg bg-[#F5F3EB] text-[#435249] hover:text-[#157A45] inline-flex items-center gap-1 text-[12px] font-semibold cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  {banner.kind !== 'hero' && (
                    <button
                      type="button"
                      onClick={() => {
                        deleteBanner(banner.id);
                        showToast('Banner deleted', 'info');
                      }}
                      className="h-8 w-8 rounded-lg bg-[#FEF3F2] text-[#B42318] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-4"
          onClick={() => setEditing(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-3xl bg-[#FCFCFA] border border-[#E6E1D3] shadow-2xl overflow-hidden"
          >
            <div className="px-5 h-14 border-b border-[#E6E1D3] bg-white flex items-center justify-between">
              <h3 className="font-display text-[16px] font-bold text-[#132219]">
                Edit Banner
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-8 w-8 rounded-lg bg-[#F5F3EB] text-[#526058] flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3 text-[13px]">
              <div className="flex items-center gap-3">
                <img
                  src={resolveAssetUrl(editing.imageUrl)}
                  alt="Preview"
                  className="h-16 w-24 rounded-xl object-cover border border-[#E6E1D3]"
                />
                <div className="space-y-1.5 flex-1">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleUpload(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#E9F4EE] text-[#157A45] text-[12px] font-semibold cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {uploading ? 'Uploading…' : 'Upload Photo'}
                  </button>
                  <input
                    type="text"
                    value={editing.imageUrl}
                    onChange={(e) =>
                      setEditing({ ...editing, imageUrl: e.target.value })
                    }
                    placeholder="Or paste image URL"
                    className="w-full h-8 rounded-lg border border-[#E6E1D3] px-2.5 text-[11px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Type
                  </label>
                  <select
                    value={editing.kind}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        kind: e.target.value as 'hero' | 'promo',
                      })
                    }
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3"
                  >
                    <option value="hero">Main Hero</option>
                    <option value="promo">Promo Card</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Theme Color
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
                    <option value="cream">Warm Cream</option>
                    <option value="green">Fresh Green</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Headline *
                </label>
                <input
                  type="text"
                  required
                  value={editing.title}
                  onChange={(e) =>
                    setEditing({ ...editing, title: e.target.value })
                  }
                  className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Subtitle
                </label>
                <textarea
                  rows={2}
                  value={editing.subtitle}
                  onChange={(e) =>
                    setEditing({ ...editing, subtitle: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E6E1D3] bg-white px-3 py-2 resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Badge Text
                  </label>
                  <input
                    type="text"
                    value={editing.badgeText ?? ''}
                    onChange={(e) =>
                      setEditing({ ...editing, badgeText: e.target.value })
                    }
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Button Label
                  </label>
                  <input
                    type="text"
                    value={editing.ctaLabel}
                    onChange={(e) =>
                      setEditing({ ...editing, ctaLabel: e.target.value })
                    }
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Target Category
                  </label>
                  <select
                    value={editing.targetCategoryId ?? ''}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        targetCategoryId: e.target.value || undefined,
                      })
                    }
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3"
                  >
                    <option value="">All / Scroll to Popular</option>
                    {allCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Promo Code
                  </label>
                  <select
                    value={editing.promoCode ?? ''}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        promoCode: e.target.value || undefined,
                      })
                    }
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3"
                  >
                    <option value="">None</option>
                    {allOffers
                      .filter((o) => Boolean(o.code && o.code.trim().length > 0))
                      .map((o) => (
                        <option key={o.id} value={o.code}>
                          {o.code}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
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
                  Save Banner
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
