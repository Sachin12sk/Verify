import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  Eye,
  FileSpreadsheet,
  History,
  Loader2,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { useStore } from '../../../context/StoreContext';
import {
  BulkValidationResult,
  computeDailyPriceSummary,
  computeQuickPriceOperation,
  downloadPriceTemplateXlsx,
  exportCurrentPricesXlsx,
  formatISTDateTime,
  parsePriceSpreadsheetFile,
  ParsedPriceRow,
  QuickPriceOpKind,
  validateBulkPriceRows,
} from '../../../services/bulkPriceEngine';
import { formatRupees, roundMoney } from '../../../services/pricingEngine';
import {
  BulkPriceUpdateItem,
  PriceChangeDiff,
  PriceHistoryEntry,
  PriceHistorySource,
  Product,
} from '../../../types/store';

interface AdminBulkPriceManagerProps {
  adminToken: string;
  adminId: string;
}

const VERIFIED_ADMIN_EMAIL = 'ashuofficial2093@gmail.com';

type TableSort = 'order' | 'name-asc' | 'price-asc' | 'price-desc' | 'updated-desc';
type RowFilter = 'all' | 'modified' | 'increased' | 'decreased' | 'invalid';

interface PreviewState {
  title: string;
  subtitle: string;
  source: PriceHistorySource;
  validation: BulkValidationResult;
  skippedQuickOps?: { productId: string; productName: string; reason: string }[];
  canStageToTable?: boolean;
  uploadedFileName?: string;
}

const SOURCE_LABELS: Record<PriceHistorySource, string> = {
  'bulk-table': 'Bulk Table',
  'excel-import': 'Excel / CSV',
  'quick-op': 'Quick Op',
  restore: 'Restored',
  'product-edit': 'Product Edit',
};

export const AdminBulkPriceManager: React.FC<AdminBulkPriceManagerProps> = ({
  adminToken,
  adminId,
}) => {
  const {
    allProducts,
    allCategories,
    priceHistory,
    refreshPriceHistory,
    publishBulkPrices,
    restoreProductPrice,
    showToast,
  } = useStore();
  const { firebaseUser, signInWithGoogle } = useAuth();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Local editable price drafts keyed strictly by Product ID
  const [draftPrices, setDraftPrices] = useState<Record<string, string>>({});
  const [draftSources, setDraftSources] = useState<Record<string, PriceHistorySource>>({});
  const [recentlySavedIds, setRecentlySavedIds] = useState<Record<string, boolean>>({});

  // Filtering, searching, sorting, selection
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [rowFilter, setRowFilter] = useState<RowFilter>('all');
  const [sortBy, setSortBy] = useState<TableSort>('order');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Quick operations bar state
  const [quickScope, setQuickScope] = useState<'selected' | 'category' | 'all'>('selected');
  const [quickCategoryId, setQuickCategoryId] = useState<string>('all');
  const [quickOpKind, setQuickOpKind] = useState<QuickPriceOpKind>('increase-pct');
  const [quickValue, setQuickValue] = useState<string>('');
  const [quickRoundRupee, setQuickRoundRupee] = useState<boolean>(true);

  // Modals & async status
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);

  // Price history modal state
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyProductFilter, setHistoryProductFilter] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [confirmRestoreEntry, setConfirmRestoreEntry] = useState<PriceHistoryEntry | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  const isGoogleAdminConnected = Boolean(
    firebaseUser?.emailVerified &&
      firebaseUser.email?.toLowerCase() === VERIFIED_ADMIN_EMAIL
  );

  // Load authoritative price history from server when section mounts
  useEffect(() => {
    let active = true;
    setIsLoadingHistory(true);
    refreshPriceHistory(adminToken)
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingHistory(false);
      });
    return () => {
      active = false;
    };
  }, [adminToken, refreshPriceHistory]);

  const activeProducts = useMemo(
    () => allProducts.filter((p) => p.isActive !== false),
    [allProducts]
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of allCategories) {
      map.set(c.id, c.label);
    }
    return map;
  }, [allCategories]);

  const dailySummary = useMemo(
    () => computeDailyPriceSummary(allProducts, priceHistory),
    [allProducts, priceHistory]
  );

  // Build parsed inline draft rows for validation
  const evaluateInlineDraft = useMemo(() => {
    const changedKeys = Object.keys(draftPrices);
    const rows: ParsedPriceRow[] = changedKeys.map((pid, idx) => {
      const raw = (draftPrices[pid] ?? '').trim();
      const cleaned = raw.replace(/₹/g, '').replace(/,/g, '');
      const parsed =
        cleaned !== '' && /^-?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : null;
      return {
        rowNumber: idx + 1,
        productId: pid,
        rawPrice: raw,
        parsedPrice: parsed !== null && Number.isFinite(parsed) ? parsed : null,
      };
    });
    return validateBulkPriceRows(allProducts, allCategories, rows, 'bulk-table');
  }, [draftPrices, allProducts, allCategories]);

  const invalidById = useMemo(() => {
    const map = new Map<string, string>();
    for (const inv of evaluateInlineDraft.invalidRows) {
      map.set(inv.productId, inv.reason);
    }
    return map;
  }, [evaluateInlineDraft.invalidRows]);

  const diffById = useMemo(() => {
    const map = new Map<string, PriceChangeDiff>();
    for (const diff of evaluateInlineDraft.validChanges) {
      map.set(diff.productId, diff);
    }
    return map;
  }, [evaluateInlineDraft.validChanges]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeProducts.filter((p) => {
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) {
        return false;
      }
      if (q) {
        const hay = [
          p.id,
          p.name,
          p.hindiName ?? '',
          categoryMap.get(p.categoryId) ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const hasDraft = Object.prototype.hasOwnProperty.call(draftPrices, p.id);
      const diff = diffById.get(p.id);
      const isInvalid = invalidById.has(p.id);
      if (rowFilter === 'modified' && !diff && !isInvalid) return false;
      if (rowFilter === 'increased' && !(diff && diff.delta > 0)) return false;
      if (rowFilter === 'decreased' && !(diff && diff.delta < 0)) return false;
      if (rowFilter === 'invalid' && !(hasDraft && isInvalid)) return false;
      return true;
    });

    return list.sort((a, b) => {
      if (sortBy === 'name-asc') return a.name.localeCompare(b.name);
      if (sortBy === 'price-asc') {
        return a.buyingConfig.pricePerUnit - b.buyingConfig.pricePerUnit;
      }
      if (sortBy === 'price-desc') {
        return b.buyingConfig.pricePerUnit - a.buyingConfig.pricePerUnit;
      }
      if (sortBy === 'updated-desc') {
        const am = a.priceUpdatedAt ? Date.parse(a.priceUpdatedAt) : 0;
        const bm = b.priceUpdatedAt ? Date.parse(b.priceUpdatedAt) : 0;
        return bm - am;
      }
      return a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
    });
  }, [
    activeProducts,
    categoryFilter,
    categoryMap,
    draftPrices,
    diffById,
    invalidById,
    rowFilter,
    searchQuery,
    sortBy,
  ]);

  const allFilteredSelected =
    filteredProducts.length > 0 &&
    filteredProducts.every((p) => selectedIds.has(p.id));

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filteredProducts.forEach((p) => next.delete(p.id));
      } else {
        filteredProducts.forEach((p) => next.add(p.id));
      }
      return next;
    });
  };

  const toggleRowSelection = (productId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const handleInlinePriceChange = (product: Product, value: string) => {
    const trimmed = value.trim();
    const baseStr = String(roundMoney(product.buyingConfig.pricePerUnit));
    if (trimmed === '' || trimmed === baseStr) {
      setDraftPrices((prev) => {
        if (!Object.prototype.hasOwnProperty.call(prev, product.id)) return prev;
        if (trimmed === '') {
          return { ...prev, [product.id]: '' };
        }
        const next = { ...prev };
        delete next[product.id];
        return next;
      });
      if (trimmed === baseStr) {
        setDraftSources((prev) => {
          const next = { ...prev };
          delete next[product.id];
          return next;
        });
      }
      return;
    }
    setDraftPrices((prev) => ({ ...prev, [product.id]: value }));
    setDraftSources((prev) => ({ ...prev, [product.id]: 'bulk-table' }));
  };

  const handleResetRowDraft = (productId: string) => {
    setDraftPrices((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
    setDraftSources((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });
  };

  const handleDiscardAllDrafts = () => {
    setDraftPrices({});
    setDraftSources({});
    showToast('Cleared unsaved price edits', 'info');
  };

  const handleConnectGoogleSync = async () => {
    setIsConnectingGoogle(true);
    try {
      await signInWithGoogle();
    } catch {
      showToast('Google Sign-In could not complete. Try again.', 'error');
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleExcelFileSelected = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setIsUploading(true);
    try {
      const parsed = await parsePriceSpreadsheetFile(file);
      if (parsed.parseError) {
        showToast(parsed.parseError, 'error');
        return;
      }
      const validation = validateBulkPriceRows(
        allProducts,
        allCategories,
        parsed.rows,
        'excel-import'
      );
      setPreviewState({
        title: `Excel / CSV Import Preview`,
        subtitle: `File: ${file.name} · Sheet: ${parsed.sheetName} · ${parsed.totalRows} row(s) checked strictly by Product ID`,
        source: 'excel-import',
        validation,
        canStageToTable: validation.validChanges.length > 0,
        uploadedFileName: file.name,
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handlePreviewInlineChanges = () => {
    if (
      evaluateInlineDraft.validChanges.length === 0 &&
      evaluateInlineDraft.invalidRows.length === 0
    ) {
      showToast('Edit at least one product price or import an Excel/CSV file first.', 'info');
      return;
    }
    setPreviewState({
      title: 'Review Price Changes Before Publishing',
      subtitle: 'Verify every Old vs New price below. Changes go live only after you confirm.',
      source: 'bulk-table',
      validation: {
        ...evaluateInlineDraft,
        // For inline edits, don't alarm with missingCatalogProducts since user only edits a subset
        missingCatalogProducts: [],
      },
      canStageToTable: false,
    });
  };

  const handlePreviewQuickOperation = () => {
    const numVal = Number(quickValue);
    if (!Number.isFinite(numVal) || numVal <= 0) {
      showToast('Enter a positive number for the quick price operation.', 'error');
      return;
    }
    if ((quickOpKind === 'decrease-pct' || quickOpKind === 'increase-pct') && numVal > 90) {
      showToast('Percentage change cannot exceed 90% in one batch.', 'error');
      return;
    }

    let targets: string[] = [];
    let scopeLabel = '';
    if (quickScope === 'selected') {
      targets = Array.from(selectedIds);
      scopeLabel = `${targets.length} selected product(s)`;
      if (targets.length === 0) {
        showToast('Select at least one vegetable checkbox first, or switch scope to Category / All.', 'info');
        return;
      }
    } else if (quickScope === 'category') {
      const catId = quickCategoryId === 'all' ? categoryFilter : quickCategoryId;
      if (catId === 'all') {
        showToast('Pick a specific category for a category-wide update.', 'info');
        return;
      }
      targets = activeProducts
        .filter((p) => p.categoryId === catId)
        .map((p) => p.id);
      scopeLabel = `category "${categoryMap.get(catId) ?? catId}" (${targets.length} products)`;
    } else {
      targets = activeProducts.map((p) => p.id);
      scopeLabel = `all ${targets.length} active products`;
    }

    const preview = computeQuickPriceOperation(allProducts, allCategories, targets, {
      kind: quickOpKind,
      value: numVal,
      roundToRupee: quickRoundRupee,
    });

    if (preview.diffs.length === 0 && preview.skippedProducts.length === 0) {
      showToast('This operation did not change any prices.', 'info');
      return;
    }

    const opText =
      quickOpKind === 'increase-pct'
        ? `+${numVal}%`
        : quickOpKind === 'decrease-pct'
        ? `-${numVal}%`
        : quickOpKind === 'increase-fixed'
        ? `+₹${numVal}`
        : `-₹${numVal}`;

    setPreviewState({
      title: `Quick Price Preview (${opText})`,
      subtitle: `Applying ${opText} to ${scopeLabel}${quickRoundRupee ? ' · rounded to nearest ₹1' : ''}`,
      source: 'quick-op',
      validation: {
        validChanges: preview.diffs,
        invalidRows: [],
        unchangedIds: [],
        missingCatalogProducts: [],
        increasedCount: preview.diffs.filter((d) => d.delta > 0).length,
        decreasedCount: preview.diffs.filter((d) => d.delta < 0).length,
        totalChecked: targets.length,
      },
      skippedQuickOps: preview.skippedProducts,
      canStageToTable: true,
    });
  };

  const handleStagePreviewToTable = () => {
    if (!previewState) return;
    const nextDrafts = { ...draftPrices };
    const nextSources = { ...draftSources };
    for (const diff of previewState.validation.validChanges) {
      nextDrafts[diff.productId] = String(diff.newPrice);
      nextSources[diff.productId] = previewState.source;
    }
    setDraftPrices(nextDrafts);
    setDraftSources(nextSources);
    setPreviewState(null);
    showToast(
      `Loaded ${previewState.validation.validChanges.length} price edit(s) into the table. Review and click Publish All Changes when ready.`,
      'info'
    );
  };

  const handleConfirmPublish = async () => {
    if (!previewState || isPublishing) return;
    const changes = previewState.validation.validChanges;
    if (changes.length === 0) return;

    const updates: BulkPriceUpdateItem[] = changes.map((c) => ({
      productId: c.productId,
      newPrice: c.newPrice,
      newMrp: c.newMrp,
      source: draftSources[c.productId] ?? previewState.source,
      note: previewState.uploadedFileName
        ? `Imported from ${previewState.uploadedFileName}`
        : undefined,
    }));

    const adminLabel = isGoogleAdminConnected
      ? firebaseUser?.email || adminId
      : adminId;

    setIsPublishing(true);
    try {
      const { result, firestoreSynced, firestoreReason } = await publishBulkPrices(
        adminToken,
        updates,
        previewState.source,
        adminLabel
      );

      // Clear saved IDs from local draft
      setDraftPrices((prev) => {
        const next = { ...prev };
        for (const c of changes) delete next[c.productId];
        return next;
      });
      setDraftSources((prev) => {
        const next = { ...prev };
        for (const c of changes) delete next[c.productId];
        return next;
      });

      const savedBadges: Record<string, boolean> = {};
      for (const c of changes) savedBadges[c.productId] = true;
      setRecentlySavedIds((prev) => ({ ...prev, ...savedBadges }));
      window.setTimeout(() => {
        setRecentlySavedIds((prev) => {
          const next = { ...prev };
          for (const key of Object.keys(savedBadges)) delete next[key];
          return next;
        });
      }, 4500);

      setPreviewState(null);
      if (firestoreSynced) {
        showToast(
          `Published ${result.updatedCount} price(s) live to server & Firestore (web + Android APK synced)!`,
          'success'
        );
      } else {
        showToast(
          `Published ${result.updatedCount} price(s) to VEGIFY server. ${
            firestoreReason ? 'Connect Google Admin Sync above for instant Firestore push.' : ''
          }`,
          'success'
        );
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to publish price changes.',
        'error'
      );
    } finally {
      setIsPublishing(false);
    }
  };

  const openHistoryModal = async (productId: string | null) => {
    setHistoryProductFilter(productId);
    setHistorySearch('');
    setConfirmRestoreEntry(null);
    setHistoryModalOpen(true);
    setIsLoadingHistory(true);
    try {
      await refreshPriceHistory(adminToken);
    } catch {
      // Keep cached history
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return priceHistory.filter((entry) => {
      if (historyProductFilter && entry.productId !== historyProductFilter) {
        return false;
      }
      if (q) {
        const hay = [
          entry.productId,
          entry.productName,
          entry.hindiName ?? '',
          entry.changedBy,
          entry.source,
          entry.note ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [priceHistory, historyProductFilter, historySearch]);

  const handleConfirmRestore = async () => {
    if (!confirmRestoreEntry || isRestoring) return;
    setIsRestoring(true);
    try {
      const adminLabel = isGoogleAdminConnected
        ? firebaseUser?.email || adminId
        : adminId;
      const { firestoreSynced } = await restoreProductPrice(
        adminToken,
        confirmRestoreEntry.id,
        adminLabel
      );
      handleResetRowDraft(confirmRestoreEntry.productId);
      setConfirmRestoreEntry(null);
      showToast(
        firestoreSynced
          ? `Restored ${confirmRestoreEntry.productName} to ${formatRupees(
              confirmRestoreEntry.previousPrice
            )} & synced live!`
          : `Restored ${confirmRestoreEntry.productName} to ${formatRupees(
              confirmRestoreEntry.previousPrice
            )}.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Could not restore previous price.',
        'error'
      );
    } finally {
      setIsRestoring(false);
    }
  };

  const dirtyValidCount = evaluateInlineDraft.validChanges.length;
  const dirtyInvalidCount = evaluateInlineDraft.invalidRows.length;

  return (
    <div className="space-y-6">
      {/* Hidden Excel / CSV file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleExcelFileSelected}
        className="hidden"
      />

      {/* Feature 7: Daily Price Management Summary */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#738079]">
            Total Products
          </div>
          <div className="mt-1.5 font-display text-[24px] font-bold text-[#132219] tabular-nums">
            {dailySummary.totalProducts}
          </div>
          <div className="text-[11px] text-[#526058]">Active vegetables</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#738079]">
            Changed Today
          </div>
          <div className="mt-1.5 font-display text-[24px] font-bold text-[#157A45] tabular-nums">
            {dailySummary.pricesChangedToday}
          </div>
          <div className="text-[11px] text-[#526058]">Updated today (IST)</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#738079]">
            Increased
          </div>
          <div className="mt-1.5 font-display text-[24px] font-bold text-[#B45309] tabular-nums flex items-center gap-1">
            {dailySummary.pricesIncreasedToday}
            <ArrowUpRight className="h-4 w-4" />
          </div>
          <div className="text-[11px] text-[#526058]">Rate went up</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#738079]">
            Decreased
          </div>
          <div className="mt-1.5 font-display text-[24px] font-bold text-[#157A45] tabular-nums flex items-center gap-1">
            {dailySummary.pricesDecreasedToday}
            <ArrowDownRight className="h-4 w-4" />
          </div>
          <div className="text-[11px] text-[#526058]">Rate dropped</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#738079]">
            Unchanged
          </div>
          <div className="mt-1.5 font-display text-[24px] font-bold text-[#132219] tabular-nums">
            {dailySummary.unchangedToday}
          </div>
          <div className="text-[11px] text-[#526058]">Same as yesterday</div>
        </div>
        <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#738079]">
            Last Price Update
          </div>
          <div className="mt-2 text-[13px] font-bold text-[#132219] leading-snug tabular-nums">
            {dailySummary.lastUpdatedAtIso
              ? dailySummary.lastUpdatedFormattedIST
              : 'Not updated yet'}
          </div>
        </div>
      </div>

      {/* Feature 5: Firestore Live APK & Web Sync Banner */}
      <div
        className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
          isGoogleAdminConnected
            ? 'bg-[#E9F4EE] border-[#C5E3D2] text-[#134E2E]'
            : 'bg-[#FFF8EB] border-[#F2DFB6] text-[#8A560E]'
        }`}
      >
        <div className="flex items-start gap-2.5 text-[13px]">
          {isGoogleAdminConnected ? (
            <Cloud className="h-4 w-4 mt-0.5 shrink-0 text-[#157A45]" />
          ) : (
            <CloudOff className="h-4 w-4 mt-0.5 shrink-0 text-[#B45309]" />
          )}
          <div>
            {isGoogleAdminConnected ? (
              <span>
                <strong>Live Firestore Sync Active</strong> ({firebaseUser?.email}). Every published
                bulk price change pushes instantly to open website tabs and installed Android APKs.
              </span>
            ) : (
              <span>
                <strong>Connect Google Admin Sync</strong> ({VERIFIED_ADMIN_EMAIL}) to broadcast
                instant Firestore price updates to installed Android APKs and open browsers without
                rebuilds. Store database publishing works either way.
              </span>
            )}
          </div>
        </div>
        {!isGoogleAdminConnected && (
          <button
            type="button"
            onClick={handleConnectGoogleSync}
            disabled={isConnectingGoogle}
            className="h-9 px-3.5 rounded-xl bg-[#132219] text-white text-[12px] font-semibold hover:bg-[#1F3629] disabled:opacity-60 cursor-pointer shrink-0"
          >
            {isConnectingGoogle ? 'Connecting...' : 'Connect Google Sync'}
          </button>
        )}
      </div>

      {/* Feature 2: Excel / CSV Import & Publish Action Bar */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-[17px] font-bold text-[#132219] flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-[#157A45]" />
              Bulk Price Manager
            </h2>
            <p className="text-[12px] text-[#526058]">
              Update 100+ daily mandi prices directly in the table or via Excel / CSV matched strictly by Product ID. Existing orders keep their locked checkout price.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openHistoryModal(null)}
            className="h-9 px-3.5 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] text-[#132219] text-[12px] font-semibold hover:bg-[#ECE8DA] flex items-center gap-1.5 cursor-pointer"
          >
            <History className="h-3.5 w-3.5" />
            Price History ({priceHistory.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              downloadPriceTemplateXlsx(allProducts, allCategories);
              showToast('Downloaded Excel price template with all active Product IDs', 'success');
            }}
            className="h-10 px-3.5 rounded-xl bg-white border border-[#D8D1BE] text-[#132219] text-[12px] font-semibold hover:bg-[#FAF8F2] flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="h-4 w-4 text-[#157A45]" />
            Download Excel Template
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="h-10 px-3.5 rounded-xl bg-white border border-[#D8D1BE] text-[#132219] text-[12px] font-semibold hover:bg-[#FAF8F2] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {isUploading ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#157A45]" />
            ) : (
              <Upload className="h-4 w-4 text-[#157A45]" />
            )}
            Upload Excel / CSV
          </button>

          <button
            type="button"
            onClick={() => {
              exportCurrentPricesXlsx(allProducts, allCategories);
              showToast('Exported current prices to Excel (.xlsx)', 'success');
            }}
            className="h-10 px-3.5 rounded-xl bg-white border border-[#D8D1BE] text-[#132219] text-[12px] font-semibold hover:bg-[#FAF8F2] flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="h-4 w-4 text-[#526058]" />
            Export Current Prices
          </button>

          <div className="flex-1" />

          {dirtyValidCount + dirtyInvalidCount > 0 && (
            <button
              type="button"
              onClick={handleDiscardAllDrafts}
              className="h-10 px-3 rounded-xl text-[#738079] text-[12px] font-semibold hover:text-[#132219] hover:bg-[#F5F3EB] cursor-pointer"
            >
              Discard ({dirtyValidCount + dirtyInvalidCount})
            </button>
          )}

          <button
            type="button"
            onClick={handlePreviewInlineChanges}
            className="h-10 px-4 rounded-xl bg-[#F5F3EB] border border-[#D8D1BE] text-[#132219] text-[12px] font-semibold hover:bg-[#ECE8DA] flex items-center gap-1.5 cursor-pointer"
          >
            <Eye className="h-4 w-4" />
            Preview Changes
            {dirtyValidCount > 0 && (
              <span className="ml-1 px-1.5 py-0.5 rounded-md bg-[#157A45] text-white text-[11px] tabular-nums">
                {dirtyValidCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handlePreviewInlineChanges}
            disabled={dirtyValidCount === 0 && dirtyInvalidCount === 0}
            className="h-10 px-4 rounded-xl bg-[#157A45] text-white text-[12px] font-semibold hover:bg-[#0F5C33] disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-1.5 cursor-pointer shadow-sm shadow-[#157A45]/20"
          >
            <Save className="h-4 w-4" />
            Publish All Changes
            {dirtyValidCount > 0 ? ` (${dirtyValidCount})` : ''}
          </button>
        </div>
      </div>

      {/* Feature 3: Quick Price Operations */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13px] font-bold text-[#132219] flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-[#157A45]" />
            Quick Price Operations
          </div>
          <span className="text-[11px] text-[#738079]">
            Always shows a side-by-side preview before applying
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-semibold text-[#526058] mb-1">
              Target Products
            </label>
            <select
              value={quickScope}
              onChange={(e) =>
                setQuickScope(e.target.value as 'selected' | 'category' | 'all')
              }
              className="w-full h-10 rounded-xl border border-[#D8D1BE] bg-[#FAF8F2] px-3 text-[13px] text-[#132219] focus:outline-none focus:border-[#157A45]"
            >
              <option value="selected">Selected rows ({selectedIds.size})</option>
              <option value="category">Specific category</option>
              <option value="all">All active products ({activeProducts.length})</option>
            </select>
          </div>

          {quickScope === 'category' && (
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-[#526058] mb-1">
                Category
              </label>
              <select
                value={quickCategoryId}
                onChange={(e) => setQuickCategoryId(e.target.value)}
                className="w-full h-10 rounded-xl border border-[#D8D1BE] bg-[#FAF8F2] px-3 text-[13px] text-[#132219] focus:outline-none focus:border-[#157A45]"
              >
                <option value="all">Choose category...</option>
                {allCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className={quickScope === 'category' ? 'lg:col-span-3' : 'lg:col-span-4'}>
            <label className="block text-[11px] font-semibold text-[#526058] mb-1">
              Operation
            </label>
            <select
              value={quickOpKind}
              onChange={(e) => setQuickOpKind(e.target.value as QuickPriceOpKind)}
              className="w-full h-10 rounded-xl border border-[#D8D1BE] bg-[#FAF8F2] px-3 text-[13px] text-[#132219] focus:outline-none focus:border-[#157A45]"
            >
              <option value="increase-pct">Increase by percentage (%)</option>
              <option value="decrease-pct">Decrease by percentage (%)</option>
              <option value="increase-fixed">Increase by fixed amount (₹)</option>
              <option value="decrease-fixed">Decrease by fixed amount (₹)</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-semibold text-[#526058] mb-1">
              Amount ({quickOpKind.includes('pct') ? '%' : '₹'})
            </label>
            <input
              type="number"
              min="0.5"
              step="0.5"
              value={quickValue}
              onChange={(e) => setQuickValue(e.target.value)}
              placeholder={quickOpKind.includes('pct') ? 'e.g. 10' : 'e.g. 5'}
              className="w-full h-10 rounded-xl border border-[#D8D1BE] bg-[#FAF8F2] px-3 text-[13px] text-[#132219] tabular-nums focus:outline-none focus:border-[#157A45]"
            />
          </div>

          <div className={quickScope === 'category' ? 'lg:col-span-2' : 'lg:col-span-3'}>
            <button
              type="button"
              onClick={handlePreviewQuickOperation}
              className="w-full h-10 px-4 rounded-xl bg-[#132219] text-white text-[12px] font-semibold hover:bg-[#1E3527] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Eye className="h-4 w-4" />
              Preview Operation
            </button>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-[12px] text-[#526058] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={quickRoundRupee}
            onChange={(e) => setQuickRoundRupee(e.target.checked)}
            className="h-4 w-4 rounded accent-[#157A45]"
          />
          Round calculated prices to nearest whole ₹1
        </label>
      </div>

      {/* Feature 1: Bulk Editable Price Table */}
      <div className="rounded-2xl bg-white border border-[#E6E1D3] overflow-hidden">
        <div className="p-4 border-b border-[#E6E1D3] flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-[#738079] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Product ID, English or Hindi name..."
              className="w-full h-10 rounded-xl border border-[#D8D1BE] bg-[#FAF8F2] pl-9 pr-3 text-[13px] text-[#132219] focus:outline-none focus:border-[#157A45]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="h-10 rounded-xl border border-[#D8D1BE] bg-[#FAF8F2] px-3 text-[12px] font-medium text-[#132219] focus:outline-none focus:border-[#157A45]"
          >
            <option value="all">All Categories</option>
            {allCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={rowFilter}
            onChange={(e) => setRowFilter(e.target.value as RowFilter)}
            aria-label="Filter by edit status"
            className="h-10 rounded-xl border border-[#D8D1BE] bg-[#FAF8F2] px-3 text-[12px] font-medium text-[#132219] focus:outline-none focus:border-[#157A45]"
          >
            <option value="all">All Rows</option>
            <option value="modified">Modified ({dirtyValidCount + dirtyInvalidCount})</option>
            <option value="increased">Increased ({evaluateInlineDraft.increasedCount})</option>
            <option value="decreased">Decreased ({evaluateInlineDraft.decreasedCount})</option>
            <option value="invalid">Invalid ({dirtyInvalidCount})</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as TableSort)}
            aria-label="Sort products"
            className="h-10 rounded-xl border border-[#D8D1BE] bg-[#FAF8F2] px-3 text-[12px] font-medium text-[#132219] focus:outline-none focus:border-[#157A45]"
          >
            <option value="order">Sort: Default Order</option>
            <option value="name-asc">Sort: Name (A–Z)</option>
            <option value="price-asc">Sort: Price Low–High</option>
            <option value="price-desc">Sort: Price High–Low</option>
            <option value="updated-desc">Sort: Recently Updated</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left border-collapse">
            <thead>
              <tr className="bg-[#FAF8F2] border-b border-[#E6E1D3] text-[11px] font-bold uppercase tracking-wider text-[#526058]">
                <th className="py-3 px-3 w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label="Select all visible products"
                    className="h-4 w-4 rounded accent-[#157A45]"
                  />
                </th>
                <th className="py-3 px-3">Product ID</th>
                <th className="py-3 px-3">Hindi Name</th>
                <th className="py-3 px-3">English Name</th>
                <th className="py-3 px-3">Category</th>
                <th className="py-3 px-3 text-right">Previous Price</th>
                <th className="py-3 px-3 w-36">New Price (₹)</th>
                <th className="py-3 px-3">Unit</th>
                <th className="py-3 px-3">Last Updated</th>
                <th className="py-3 px-3">Save Status</th>
                <th className="py-3 px-3 text-right">History</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE2] text-[13px]">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td
                    colSpan={11}
                    className="py-10 text-center text-[13px] text-[#738079]"
                  >
                    No active products match your current filters.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((product) => {
                  const currentPrice = roundMoney(product.buyingConfig.pricePerUnit);
                  const draftValue = Object.prototype.hasOwnProperty.call(
                    draftPrices,
                    product.id
                  )
                    ? draftPrices[product.id]
                    : String(currentPrice);
                  const diff = diffById.get(product.id);
                  const invalidMsg = invalidById.get(product.id);
                  const justSaved = Boolean(recentlySavedIds[product.id]);
                  const isSelected = selectedIds.has(product.id);

                  return (
                    <tr
                      key={product.id}
                      className={`transition-colors ${
                        invalidMsg
                          ? 'bg-[#FEF2F2]/70'
                          : diff
                          ? 'bg-[#F0F9F3]'
                          : isSelected
                          ? 'bg-[#FAF8F2]'
                          : 'hover:bg-[#FAF8F2]/70'
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleRowSelection(product.id)}
                          aria-label={`Select ${product.name}`}
                          className="h-4 w-4 rounded accent-[#157A45]"
                        />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] font-semibold text-[#526058]">
                        {product.id}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#132219]">
                        {product.hindiName || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[#132219]">
                        {product.name}
                      </td>
                      <td className="py-2.5 px-3 text-[12px] text-[#526058]">
                        {categoryMap.get(product.categoryId) ?? product.categoryId}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#526058] font-medium">
                        {formatRupees(
                          product.previousPricePerUnit ?? currentPrice
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={draftValue}
                            onChange={(e) =>
                              handleInlinePriceChange(product, e.target.value)
                            }
                            aria-label={`New price for ${product.name}`}
                            className={`w-24 h-9 rounded-lg border px-2.5 text-[13px] font-semibold tabular-nums focus:outline-none ${
                              invalidMsg
                                ? 'border-[#DC2626] bg-white text-[#991B1B]'
                                : diff
                                ? 'border-[#157A45] bg-white text-[#132219]'
                                : 'border-[#D8D1BE] bg-white text-[#132219] focus:border-[#157A45]'
                            }`}
                          />
                          {(diff || invalidMsg) && (
                            <button
                              type="button"
                              onClick={() => handleResetRowDraft(product.id)}
                              title="Reset row"
                              className="h-7 w-7 rounded-lg text-[#738079] hover:text-[#132219] hover:bg-white flex items-center justify-center cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        {invalidMsg && (
                          <div className="mt-1 text-[10px] font-medium text-[#B91C1C]">
                            {invalidMsg}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[12px] text-[#526058]">
                        {product.buyingConfig.baseUnit}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] text-[#526058] tabular-nums whitespace-nowrap">
                        {product.priceUpdatedAt
                          ? formatISTDateTime(product.priceUpdatedAt)
                          : 'Default'}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {invalidMsg ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#B91C1C]">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Invalid
                          </span>
                        ) : diff ? (
                          <span
                            className={`inline-flex items-center gap-0.5 text-[11px] font-bold tabular-nums ${
                              diff.delta > 0 ? 'text-[#B45309]' : 'text-[#157A45]'
                            }`}
                          >
                            {diff.delta > 0 ? (
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowDownRight className="h-3.5 w-3.5" />
                            )}
                            {diff.delta > 0 ? '+' : ''}
                            {formatRupees(diff.delta)} ({diff.deltaPercent > 0 ? '+' : ''}
                            {diff.deltaPercent}%)
                          </span>
                        ) : justSaved ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#157A45]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Saved
                          </span>
                        ) : (
                          <span className="text-[11px] text-[#738079]">
                            Current ({formatRupees(currentPrice)})
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => openHistoryModal(product.id)}
                          title={`View price history for ${product.name}`}
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-[#F5F3EB] text-[#435249] hover:text-[#132219] hover:bg-[#E6E1D3] cursor-pointer"
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview & Validation Confirmation Modal */}
      {previewState && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-3xl border border-[#E6E1D3] shadow-2xl max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E6E1D3] flex items-start justify-between gap-4 shrink-0">
              <div>
                <h3 className="font-display text-[18px] font-bold text-[#132219]">
                  {previewState.title}
                </h3>
                <p className="text-[12px] text-[#526058] mt-0.5">
                  {previewState.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewState(null)}
                className="h-9 w-9 rounded-xl bg-[#F5F3EB] text-[#526058] hover:text-[#132219] flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              {/* Summary strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
                <div className="rounded-xl bg-[#E9F4EE] p-3">
                  <div className="text-[18px] font-bold text-[#157A45] tabular-nums">
                    {previewState.validation.validChanges.length}
                  </div>
                  <div className="text-[11px] font-medium text-[#134E2E]">
                    Prices Changing
                  </div>
                </div>
                <div className="rounded-xl bg-[#FFF8EB] p-3">
                  <div className="text-[18px] font-bold text-[#B45309] tabular-nums">
                    {previewState.validation.increasedCount}
                  </div>
                  <div className="text-[11px] font-medium text-[#8A560E]">
                    Increased
                  </div>
                </div>
                <div className="rounded-xl bg-[#E9F4EE] p-3">
                  <div className="text-[18px] font-bold text-[#157A45] tabular-nums">
                    {previewState.validation.decreasedCount}
                  </div>
                  <div className="text-[11px] font-medium text-[#134E2E]">
                    Decreased
                  </div>
                </div>
                <div className="rounded-xl bg-[#F5F3EB] p-3">
                  <div className="text-[18px] font-bold text-[#526058] tabular-nums">
                    {previewState.validation.unchangedIds.length}
                  </div>
                  <div className="text-[11px] font-medium text-[#526058]">
                    Unchanged
                  </div>
                </div>
                <div
                  className={`rounded-xl p-3 ${
                    previewState.validation.invalidRows.length > 0
                      ? 'bg-[#FEF2F2]'
                      : 'bg-[#F5F3EB]'
                  }`}
                >
                  <div
                    className={`text-[18px] font-bold tabular-nums ${
                      previewState.validation.invalidRows.length > 0
                        ? 'text-[#B91C1C]'
                        : 'text-[#526058]'
                    }`}
                  >
                    {previewState.validation.invalidRows.length}
                  </div>
                  <div
                    className={`text-[11px] font-medium ${
                      previewState.validation.invalidRows.length > 0
                        ? 'text-[#991B1B]'
                        : 'text-[#526058]'
                    }`}
                  >
                    Invalid Rows
                  </div>
                </div>
              </div>

              {/* Invalid rows warning */}
              {previewState.validation.invalidRows.length > 0 && (
                <div className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#FEE2E2] text-[#991B1B] text-[12px] font-bold flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {previewState.validation.invalidRows.length} invalid row(s) detected. Review and fix before publishing.
                  </div>
                  <div className="max-h-44 overflow-y-auto">
                    <table className="w-full text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-[#FECACA] text-[#7F1D1D] text-[11px] uppercase">
                          <th className="py-2 px-3">Row #</th>
                          <th className="py-2 px-3">Product ID</th>
                          <th className="py-2 px-3">Entered</th>
                          <th className="py-2 px-3">Error</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#FECACA]">
                        {previewState.validation.invalidRows.map((inv, i) => (
                          <tr key={`${inv.productId}-${i}`}>
                            <td className="py-2 px-3 font-mono tabular-nums text-[#991B1B]">
                              {inv.rowNumber ?? '—'}
                            </td>
                            <td className="py-2 px-3 font-mono font-semibold text-[#132219]">
                              {inv.productId}
                            </td>
                            <td className="py-2 px-3 tabular-nums text-[#991B1B]">
                              {inv.rawValue || '(blank)'}
                            </td>
                            <td className="py-2 px-3 text-[#7F1D1D]">{inv.reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Quick op skipped rows */}
              {previewState.skippedQuickOps &&
                previewState.skippedQuickOps.length > 0 && (
                  <div className="rounded-2xl border border-[#F2DFB6] bg-[#FFF8EB] p-3.5 text-[12px] text-[#8A560E]">
                    <strong>Skipped {previewState.skippedQuickOps.length} product(s):</strong>{' '}
                    {previewState.skippedQuickOps
                      .map((s) => `${s.productName} (${s.reason})`)
                      .join('; ')}
                  </div>
                )}

              {/* Missing catalog products notice for Excel/CSV imports */}
              {previewState.validation.missingCatalogProducts.length > 0 && (
                <div className="rounded-2xl border border-[#F2DFB6] bg-[#FFF8EB] p-3.5 text-[12px] text-[#8A560E] space-y-1">
                  <div className="font-bold">
                    {previewState.validation.missingCatalogProducts.length} active catalog product(s) were not in this spreadsheet (their current prices will stay unchanged):
                  </div>
                  <div className="max-h-20 overflow-y-auto text-[11px] font-mono">
                    {previewState.validation.missingCatalogProducts
                      .map((p) => `${p.id} (${p.name})`)
                      .join(', ')}
                  </div>
                </div>
              )}

              {/* Old vs New side-by-side preview table */}
              {previewState.validation.validChanges.length > 0 ? (
                <div className="rounded-2xl border border-[#E6E1D3] overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#FAF8F2] border-b border-[#E6E1D3] text-[12px] font-bold text-[#132219]">
                    Side-by-Side Price Comparison ({previewState.validation.validChanges.length} item(s))
                  </div>
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-[12px]">
                      <thead>
                        <tr className="border-b border-[#E6E1D3] bg-[#FAF8F2]/60 text-[11px] font-bold uppercase text-[#526058]">
                          <th className="py-2 px-3">Product ID</th>
                          <th className="py-2 px-3">Product</th>
                          <th className="py-2 px-3">Unit</th>
                          <th className="py-2 px-3 text-right">Old Price</th>
                          <th className="py-2 px-3 text-right">New Price</th>
                          <th className="py-2 px-3 text-right">Change</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFECE2]">
                        {previewState.validation.validChanges.map((diff) => (
                          <tr key={diff.productId}>
                            <td className="py-2 px-3 font-mono text-[11px] text-[#526058]">
                              {diff.productId}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-[#132219]">
                                {diff.productName}
                              </div>
                              {diff.hindiName && (
                                <div className="text-[11px] text-[#738079]">
                                  {diff.hindiName}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-[#526058]">{diff.unit}</td>
                            <td className="py-2 px-3 text-right tabular-nums text-[#738079] line-through">
                              {formatRupees(diff.previousPrice)}
                            </td>
                            <td className="py-2 px-3 text-right tabular-nums font-bold text-[#132219]">
                              {formatRupees(diff.newPrice)}
                            </td>
                            <td
                              className={`py-2 px-3 text-right tabular-nums font-bold ${
                                diff.delta > 0 ? 'text-[#B45309]' : 'text-[#157A45]'
                              }`}
                            >
                              {diff.delta > 0 ? '+' : ''}
                              {formatRupees(diff.delta)} ({diff.deltaPercent > 0 ? '+' : ''}
                              {diff.deltaPercent}%)
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#E6E1D3] p-6 text-center text-[13px] text-[#526058]">
                  No valid price changes were found to publish.
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-[#E6E1D3] bg-[#FAF8F2] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="text-[11px] text-[#526058]">
                {previewState.validation.invalidRows.length > 0
                  ? 'Fix invalid rows in the spreadsheet or confirm publishing only valid rows.'
                  : 'Existing customer orders remain locked at their checkout prices.'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewState(null)}
                  className="h-10 px-4 rounded-xl bg-white border border-[#D8D1BE] text-[#132219] text-[12px] font-semibold hover:bg-[#F5F3EB] cursor-pointer"
                >
                  Cancel
                </button>
                {previewState.canStageToTable &&
                  previewState.validation.validChanges.length > 0 && (
                    <button
                      type="button"
                      onClick={handleStagePreviewToTable}
                      className="h-10 px-4 rounded-xl bg-[#132219] text-white text-[12px] font-semibold hover:bg-[#1E3527] cursor-pointer"
                    >
                      Load into Table
                    </button>
                  )}
                <button
                  type="button"
                  onClick={handleConfirmPublish}
                  disabled={
                    isPublishing ||
                    previewState.validation.validChanges.length === 0 ||
                    (previewState.source !== 'excel-import' &&
                      previewState.validation.invalidRows.length > 0)
                  }
                  className="h-10 px-5 rounded-xl bg-[#157A45] text-white text-[12px] font-semibold hover:bg-[#0F5C33] disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-1.5 cursor-pointer"
                >
                  {isPublishing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Publishing...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-4 w-4" />
                      Confirm & Publish ({previewState.validation.validChanges.length})
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Feature 4: Price History & Restore Modal */}
      {historyModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-3xl border border-[#E6E1D3] shadow-2xl max-w-4xl w-full max-h-[86vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E6E1D3] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="font-display text-[18px] font-bold text-[#132219] flex items-center gap-2">
                  <History className="h-5 w-5 text-[#157A45]" />
                  {historyProductFilter
                    ? `Price History: ${
                        allProducts.find((p) => p.id === historyProductFilter)?.name ??
                        historyProductFilter
                      }`
                    : 'All Price Change History'}
                </h3>
                <p className="text-[12px] text-[#526058]">
                  Track every update with date, time (IST), admin, and source. Restore any earlier price in one click.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModalOpen(false)}
                className="h-9 w-9 rounded-xl bg-[#F5F3EB] text-[#526058] hover:text-[#132219] flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 border-b border-[#E6E1D3] flex flex-wrap items-center gap-2 shrink-0">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="h-4 w-4 text-[#738079] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Filter by product, ID, admin, or source..."
                  className="w-full h-9 rounded-xl border border-[#D8D1BE] bg-[#FAF8F2] pl-9 pr-3 text-[12px] focus:outline-none focus:border-[#157A45]"
                />
              </div>
              {historyProductFilter && (
                <button
                  type="button"
                  onClick={() => setHistoryProductFilter(null)}
                  className="h-9 px-3 rounded-xl bg-[#F5F3EB] text-[12px] font-semibold text-[#132219] cursor-pointer"
                >
                  Show All Products
                </button>
              )}
            </div>

            {confirmRestoreEntry && (
              <div className="mx-4 mt-4 rounded-2xl bg-[#FFF8EB] border border-[#F2DFB6] p-3.5 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[#8A560E]">
                <span>
                  Restore <strong>{confirmRestoreEntry.productName}</strong> back to{' '}
                  <strong>{formatRupees(confirmRestoreEntry.previousPrice)}</strong>/{confirmRestoreEntry.unit}?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmRestoreEntry(null)}
                    className="h-8 px-3 rounded-lg bg-white border border-[#E6D5AF] text-[#132219] font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmRestore}
                    disabled={isRestoring}
                    className="h-8 px-3 rounded-lg bg-[#157A45] text-white font-semibold disabled:opacity-60 cursor-pointer flex items-center gap-1"
                  >
                    {isRestoring ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                    Confirm Restore
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-y-auto flex-1 p-4">
              {isLoadingHistory ? (
                <div className="py-12 flex items-center justify-center gap-2 text-[13px] text-[#526058]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#157A45]" />
                  Loading price history...
                </div>
              ) : filteredHistory.length === 0 ? (
                <div className="py-12 text-center text-[13px] text-[#738079]">
                  No price changes recorded yet. Updates published from Bulk Price Manager or Product Management appear here automatically.
                </div>
              ) : (
                <table className="w-full min-w-[700px] text-left text-[12px] border-collapse">
                  <thead>
                    <tr className="bg-[#FAF8F2] border-b border-[#E6E1D3] text-[11px] font-bold uppercase text-[#526058]">
                      <th className="py-2.5 px-3">Date & Time (IST)</th>
                      <th className="py-2.5 px-3">Product</th>
                      <th className="py-2.5 px-3">Change</th>
                      <th className="py-2.5 px-3">Source</th>
                      <th className="py-2.5 px-3">Admin</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE2]">
                    {filteredHistory.map((entry) => (
                      <tr key={entry.id} className="hover:bg-[#FAF8F2]/60">
                        <td className="py-2.5 px-3 tabular-nums text-[#526058] whitespace-nowrap">
                          {formatISTDateTime(entry.changedAtIso)}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-[#132219]">
                            {entry.productName}
                          </div>
                          <div className="font-mono text-[10px] text-[#738079]">
                            {entry.productId}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                          <span className="text-[#738079] line-through">
                            {formatRupees(entry.previousPrice)}
                          </span>{' '}
                          →{' '}
                          <span className="font-bold text-[#132219]">
                            {formatRupees(entry.newPrice)}
                          </span>
                          <span className="text-[11px] text-[#738079]">
                            /{entry.unit}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="inline-block rounded-md bg-[#F5F3EB] border border-[#E6E1D3] px-2 py-0.5 text-[11px] font-medium text-[#435249]">
                            {SOURCE_LABELS[entry.source] ?? entry.source}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[#526058]">
                          {entry.changedBy}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {entry.previousPrice > 0 && (
                            <button
                              type="button"
                              onClick={() => setConfirmRestoreEntry(entry)}
                              className="h-8 px-2.5 rounded-lg bg-[#E9F4EE] text-[#157A45] text-[11px] font-bold hover:bg-[#D5ECDF] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Restore {formatRupees(entry.previousPrice)}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
