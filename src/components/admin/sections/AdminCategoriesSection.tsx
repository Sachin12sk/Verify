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
import { Category } from '../../../types/store';

interface AdminCategoriesSectionProps {
  adminToken: string;
}

const ICON_OPTIONS: Category['iconKey'][] = [
  'basket',
  'leaf',
  'sprout',
  'carrot',
  'sun',
  'sparkles',
];

export const AdminCategoriesSection: React.FC<AdminCategoriesSectionProps> = ({
  adminToken,
}) => {
  const {
    allCategories,
    allProducts,
    saveCategory,
    deleteCategory,
    showToast,
  } = useStore();

  const [editing, setEditing] = useState<Category | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const openNew = () => {
    const id = `cat-${Date.now()}`;
    setEditing({
      id,
      slug: id,
      label: '',
      shortLabel: '',
      description: '',
      sortOrder: allCategories.length + 1,
      isActive: true,
      iconKey: 'sprout',
      image: {
        src: '/src/assets/images/cat_daily_essentials_1798261030423.jpg',
        x: 50,
        y: 50,
        zoom: 1,
        alt: 'Category',
      },
    });
  };

  const handleUpload = async (file: File) => {
    if (!editing) return;
    setUploading(true);
    try {
      const url = await adminApi.uploadImage(adminToken, file);
      setEditing({ ...editing, image: { ...editing.image, src: url } });
      showToast('Category image uploaded', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Upload failed', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.label.trim()) {
      showToast('Category name is required.', 'error');
      return;
    }
    const label = editing.label.trim();
    const slug =
      editing.slug.startsWith('cat-') && label
        ? label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)/g, '')
        : editing.slug;
    saveCategory({
      ...editing,
      label,
      shortLabel: editing.shortLabel.trim() || label,
      slug,
      image: {
        ...editing.image,
        src: isSafeImageUrl(editing.image.src)
          ? editing.image.src
          : '/src/assets/images/cat_daily_essentials_1798261030423.jpg',
        alt: label,
      },
    });
    setEditing(null);
    showToast(`Saved category "${label}"`, 'success');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-[#526058]">
          {allCategories.length} categories configured for the storefront.
        </p>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Add Category
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {allCategories.map((cat) => {
          const count = allProducts.filter((p) => p.categoryId === cat.id).length;
          return (
            <div
              key={cat.id}
              className={`rounded-2xl bg-white border border-[#E6E1D3] p-4 flex flex-col gap-3 ${
                !cat.isActive ? 'opacity-60' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <img
                  src={resolveAssetUrl(cat.image.src)}
                  alt={cat.label}
                  className="h-14 w-14 rounded-xl object-cover border border-[#EFECE2] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-display text-[15px] font-bold text-[#132219] truncate">
                    {cat.label}
                  </div>
                  <div className="text-[12px] text-[#526058] line-clamp-2 mt-0.5">
                    {cat.description || 'No description yet.'}
                  </div>
                  <div className="text-[11px] font-semibold text-[#157A45] mt-1 tabular-nums">
                    {count} products · Order #{cat.sortOrder}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-[#EFECE2]">
                <button
                  type="button"
                  onClick={() => {
                    saveCategory({ ...cat, isActive: !cat.isActive });
                    showToast(
                      `${cat.label} ${cat.isActive ? 'hidden' : 'shown'}`,
                      'info'
                    );
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    cat.isActive
                      ? 'bg-[#E9F4EE] text-[#157A45]'
                      : 'bg-[#F5F3EB] text-[#66736C]'
                  }`}
                >
                  {cat.isActive ? (
                    <>
                      <Eye className="h-3 w-3" /> Active
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3 w-3" /> Hidden
                    </>
                  )}
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setEditing({ ...cat })}
                    className="h-8 px-2.5 rounded-lg bg-[#F5F3EB] text-[#435249] hover:text-[#157A45] inline-flex items-center gap-1 text-[12px] font-semibold cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  {confirmDeleteId === cat.id ? (
                    <button
                      type="button"
                      onClick={() => {
                        deleteCategory(cat.id);
                        setConfirmDeleteId(null);
                        showToast(`Deleted ${cat.label}`, 'info');
                      }}
                      className="h-8 px-2 rounded-lg bg-[#B42318] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Confirm
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(cat.id)}
                      className="h-8 w-8 rounded-lg bg-[#FEF3F2] text-[#B42318] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-4"
          onClick={() => setEditing(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-[#FCFCFA] border border-[#E6E1D3] shadow-2xl overflow-hidden"
          >
            <div className="px-5 h-14 border-b border-[#E6E1D3] bg-white flex items-center justify-between">
              <h3 className="font-display text-[16px] font-bold text-[#132219]">
                {allCategories.some((c) => c.id === editing.id)
                  ? 'Edit Category'
                  : 'New Category'}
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
                  src={resolveAssetUrl(editing.image.src)}
                  alt={editing.label || 'Preview'}
                  className="h-14 w-14 rounded-xl object-cover border border-[#E6E1D3]"
                />
                <div>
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
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#E9F4EE] text-[#157A45] text-[12px] font-semibold cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {uploading ? 'Uploading…' : 'Upload Image'}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Category Name *
                </label>
                <input
                  type="text"
                  required
                  value={editing.label}
                  onChange={(e) =>
                    setEditing({ ...editing, label: e.target.value })
                  }
                  placeholder="e.g. Organic Combos"
                  className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 focus:border-[#157A45] focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Short Label
                  </label>
                  <input
                    type="text"
                    value={editing.shortLabel}
                    onChange={(e) =>
                      setEditing({ ...editing, shortLabel: e.target.value })
                    }
                    placeholder="Combos"
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 focus:border-[#157A45] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Sort Order
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={editing.sortOrder}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        sortOrder: Number(e.target.value) || 1,
                      })
                    }
                    className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 tabular-nums focus:border-[#157A45] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Icon Style
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ICON_OPTIONS.map((icon) => (
                    <button
                      key={icon}
                      type="button"
                      onClick={() => setEditing({ ...editing, iconKey: icon })}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold capitalize cursor-pointer ${
                        editing.iconKey === icon
                          ? 'bg-[#157A45] text-white border-[#157A45]'
                          : 'bg-white text-[#526058] border-[#E6E1D3]'
                      }`}
                    >
                      {icon}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Description
                </label>
                <textarea
                  rows={2}
                  value={editing.description}
                  onChange={(e) =>
                    setEditing({ ...editing, description: e.target.value })
                  }
                  className="w-full rounded-xl border border-[#E6E1D3] bg-white px-3 py-2 focus:border-[#157A45] focus:outline-none resize-none"
                />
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
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
