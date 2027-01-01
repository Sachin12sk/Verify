import * as XLSX from 'xlsx';
import {
  BulkPriceInvalidRow,
  Category,
  DailyPriceSummary,
  PriceChangeDiff,
  PriceHistoryEntry,
  PriceHistorySource,
  Product,
  UnitType,
} from '../types/store';
import { roundMoney } from './pricingEngine';

export const MAX_ALLOWED_PRICE = 500000;

export interface ParsedPriceRow {
  rowNumber: number;
  productId: string;
  rawPrice: string;
  parsedPrice: number | null;
  rawMrp?: string;
  parsedMrp?: number | null;
  spreadsheetName?: string;
}

export interface ParsedSpreadsheetResult {
  rows: ParsedPriceRow[];
  sheetName: string;
  totalRows: number;
  parseError?: string;
}

export interface BulkValidationResult {
  validChanges: PriceChangeDiff[];
  invalidRows: BulkPriceInvalidRow[];
  unchangedIds: string[];
  missingCatalogProducts: Product[];
  increasedCount: number;
  decreasedCount: number;
  totalChecked: number;
}

export type QuickPriceOpKind =
  | 'increase-pct'
  | 'decrease-pct'
  | 'increase-fixed'
  | 'decrease-fixed';

export interface QuickPriceOperation {
  kind: QuickPriceOpKind;
  value: number;
  roundToRupee?: boolean;
}

export interface QuickOpPreviewResult {
  diffs: PriceChangeDiff[];
  skippedProducts: { productId: string; productName: string; reason: string }[];
}

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula injection when exporting strings to Excel/CSV.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  const str = String(value ?? '');
  if (!str) return '';
  return FORMULA_PREFIX_RE.test(str) ? `'${str}` : str;
}

export function formatISTDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not updated yet';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Not updated yet';
  try {
    return (
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(new Date(ms)) + ' IST'
    );
  } catch {
    return new Date(ms).toISOString();
  }
}

export function getISTDateKey(date: Date | number | string): string {
  const d =
    date instanceof Date
      ? date
      : typeof date === 'number'
      ? new Date(date)
      : new Date(Date.parse(date));
  if (!Number.isFinite(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

function normalizeHeaderKey(header: string): string {
  return String(header ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_()-]+/g, ' ')
    .replace(/\u20b9/g, '')
    .trim();
}

function parseNumericCell(raw: unknown): { numeric: number | null; rawStr: string } {
  if (raw === null || raw === undefined) {
    return { numeric: null, rawStr: '' };
  }
  if (typeof raw === 'number') {
    return {
      numeric: Number.isFinite(raw) ? raw : null,
      rawStr: Number.isFinite(raw) ? String(raw) : '',
    };
  }
  const cleaned = String(raw)
    .trim()
    .replace(/₹/g, '')
    .replace(/,/g, '')
    .replace(/\s+/g, '');
  if (!cleaned) return { numeric: null, rawStr: '' };
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    return { numeric: null, rawStr: String(raw).trim() };
  }
  const num = Number(cleaned);
  return {
    numeric: Number.isFinite(num) ? num : null,
    rawStr: String(raw).trim(),
  };
}

function getCategoryMap(categories: Category[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const cat of categories) {
    map.set(cat.id, cat.label);
  }
  return map;
}

/**
 * Generates and downloads an Excel (.xlsx) template pre-filled with all active Product IDs
 * so Admin can safely update 100+ daily mandi prices without risking ID mismatches.
 */
export function buildPriceTemplateWorkbook(
  products: Product[],
  categories: Category[],
  includeCurrentAsNew: boolean
): XLSX.WorkBook {
  const catMap = getCategoryMap(categories);
  const activeProducts = products
    .filter((p) => p.isActive !== false)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  const rows = activeProducts.map((p) => ({
    'Product ID': sanitizeSpreadsheetCell(p.id),
    'Hindi Product Name': sanitizeSpreadsheetCell(p.hindiName ?? ''),
    'English Product Name': sanitizeSpreadsheetCell(p.name),
    Category: sanitizeSpreadsheetCell(catMap.get(p.categoryId) ?? p.categoryId),
    'Previous Price': roundMoney(p.buyingConfig.pricePerUnit),
    'New Price': includeCurrentAsNew ? roundMoney(p.buyingConfig.pricePerUnit) : '',
    MRP: roundMoney(Math.max(p.buyingConfig.mrpPerUnit, p.buyingConfig.pricePerUnit)),
    Unit: sanitizeSpreadsheetCell(p.buyingConfig.baseUnit),
    'Last Updated': sanitizeSpreadsheetCell(formatISTDateTime(p.priceUpdatedAt)),
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 24 },
    { wch: 20 },
    { wch: 24 },
    { wch: 20 },
    { wch: 15 },
    { wch: 14 },
    { wch: 12 },
    { wch: 10 },
    { wch: 24 },
  ];

  const notes = [
    ['VEGIFY Bulk Price Manager Instructions'],
    ['1. Do NOT modify or delete values in the "Product ID" column. Matching uses Product ID only.'],
    ['2. Enter positive numeric values in "New Price" (no currency symbols or commas needed).'],
    ['3. Blank "New Price" cells are safely skipped during import.'],
    ['4. Negative, zero, duplicate, or invalid Product ID rows are rejected during preview.'],
    ['5. Optional "MRP" column is raised automatically if New Price exceeds existing MRP.'],
  ];
  const notesWs = XLSX.utils.aoa_to_sheet(notes);
  notesWs['!cols'] = [{ wch: 90 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'VEGIFY Prices');
  XLSX.utils.book_append_sheet(wb, notesWs, 'Instructions');
  return wb;
}

export function downloadPriceTemplateXlsx(
  products: Product[],
  categories: Category[]
): void {
  const wb = buildPriceTemplateWorkbook(products, categories, false);
  const dateKey = getISTDateKey(new Date());
  XLSX.writeFile(wb, `vegify-price-template-${dateKey}.xlsx`);
}

export function exportCurrentPricesXlsx(
  products: Product[],
  categories: Category[]
): void {
  const wb = buildPriceTemplateWorkbook(products, categories, true);
  const dateKey = getISTDateKey(new Date());
  XLSX.writeFile(wb, `vegify-current-prices-${dateKey}.xlsx`);
}

/**
 * Parses an uploaded .xlsx, .xls, or .csv buffer strictly reading Product ID and New Price columns.
 */
export function parsePriceSpreadsheetBuffer(
  buffer: ArrayBuffer | Uint8Array
): ParsedSpreadsheetResult {
  try {
    const wb = XLSX.read(buffer, { type: 'array' });
    const sheetName = wb.SheetNames[0];
    if (!sheetName) {
      return {
        rows: [],
        sheetName: '',
        totalRows: 0,
        parseError: 'Spreadsheet does not contain any readable sheets.',
      };
    }

    const ws = wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      raw: true,
    });

    if (matrix.length < 2) {
      return {
        rows: [],
        sheetName,
        totalRows: 0,
        parseError: 'Spreadsheet must include a header row and at least one product row.',
      };
    }

    const headerRow = (matrix[0] ?? []).map((cell) => normalizeHeaderKey(String(cell ?? '')));
    const findCol = (candidates: string[]): number =>
      headerRow.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

    const idCol = findCol(['product id', 'productid', 'sku', 'id']);
    let newPriceCol = findCol(['new price', 'newprice', 'updated price', 'selling price', 'price per unit']);
    if (newPriceCol === -1) {
      newPriceCol = headerRow.findIndex((h) => h === 'price');
    }
    const mrpCol = findCol(['new mrp', 'mrp per unit', 'mrp']);
    const nameCol = findCol(['english product name', 'product name', 'english name', 'name']);

    if (idCol === -1) {
      return {
        rows: [],
        sheetName,
        totalRows: 0,
        parseError:
          'Missing required "Product ID" column. Please use the VEGIFY Excel Template so rows match strictly by Product ID.',
      };
    }
    if (newPriceCol === -1) {
      return {
        rows: [],
        sheetName,
        totalRows: 0,
        parseError:
          'Missing required "New Price" column. Please include a "New Price" column or download the VEGIFY template.',
      };
    }

    const rows: ParsedPriceRow[] = [];
    for (let i = 1; i < matrix.length; i += 1) {
      const line = matrix[i] ?? [];
      const rawId = String(line[idCol] ?? '').trim();
      const rawPriceCell = line[newPriceCol];
      const rawMrpCell = mrpCol >= 0 ? line[mrpCol] : undefined;
      const spreadsheetName =
        nameCol >= 0 ? String(line[nameCol] ?? '').trim() : undefined;

      // Ignore completely blank trailing rows
      if (!rawId && String(rawPriceCell ?? '').trim() === '') {
        continue;
      }

      const { numeric: parsedPrice, rawStr: rawPrice } = parseNumericCell(rawPriceCell);
      const mrpInfo =
        mrpCol >= 0
          ? parseNumericCell(rawMrpCell)
          : { numeric: null, rawStr: '' };

      rows.push({
        rowNumber: i + 1, // 1-indexed Excel row number
        productId: rawId,
        rawPrice,
        parsedPrice,
        rawMrp: mrpInfo.rawStr || undefined,
        parsedMrp: mrpCol >= 0 && mrpInfo.rawStr ? mrpInfo.numeric : undefined,
        spreadsheetName: spreadsheetName || undefined,
      });
    }

    return {
      rows,
      sheetName,
      totalRows: rows.length,
    };
  } catch (err) {
    return {
      rows: [],
      sheetName: '',
      totalRows: 0,
      parseError:
        err instanceof Error
          ? `Could not read spreadsheet: ${err.message}`
          : 'Could not read spreadsheet file.',
    };
  }
}

export async function parsePriceSpreadsheetFile(
  file: File
): Promise<ParsedSpreadsheetResult> {
  const name = file.name.toLowerCase();
  if (!name.endsWith('.xlsx') && !name.endsWith('.xls') && !name.endsWith('.csv')) {
    return {
      rows: [],
      sheetName: '',
      totalRows: 0,
      parseError: 'Please upload a valid .xlsx, .xls, or .csv file.',
    };
  }
  const buffer = await file.arrayBuffer();
  return parsePriceSpreadsheetBuffer(buffer);
}

/**
 * Validates spreadsheet or inline draft edits strictly by unique Product ID.
 */
export function validateBulkPriceRows(
  products: Product[],
  categories: Category[],
  rows: ParsedPriceRow[],
  source: PriceHistorySource
): BulkValidationResult {
  const productMap = new Map<string, Product>();
  const activeProducts = products.filter((p) => p.isActive !== false);
  for (const p of products) {
    productMap.set(p.id, p);
  }
  const catMap = getCategoryMap(categories);

  const validChanges: PriceChangeDiff[] = [];
  const invalidRows: BulkPriceInvalidRow[] = [];
  const unchangedIds: string[] = [];
  const seenIds = new Map<string, number>();

  for (const row of rows) {
    const id = row.productId.trim();
    if (!id) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        productId: '(blank)',
        productName: row.spreadsheetName,
        rawValue: row.rawPrice,
        reason: 'Missing Product ID — rows are matched strictly by Product ID.',
      });
      continue;
    }

    if (seenIds.has(id)) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        productId: id,
        productName: row.spreadsheetName,
        rawValue: row.rawPrice,
        reason: `Duplicate Product ID (already appeared on row ${seenIds.get(id)}).`,
      });
      continue;
    }
    seenIds.set(id, row.rowNumber);

    const product = productMap.get(id);
    if (!product) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        productId: id,
        productName: row.spreadsheetName,
        rawValue: row.rawPrice,
        reason: 'Product ID not found in VEGIFY catalog.',
      });
      continue;
    }

    // Blank new price cells in spreadsheet imports are safely skipped (not modified)
    if (source === 'excel-import' && row.rawPrice.trim() === '') {
      unchangedIds.push(id);
      continue;
    }

    if (row.parsedPrice === null || !Number.isFinite(row.parsedPrice)) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        productId: id,
        productName: product.name,
        rawValue: row.rawPrice,
        reason: 'New price must be a valid number.',
      });
      continue;
    }

    if (row.parsedPrice <= 0) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        productId: id,
        productName: product.name,
        rawValue: row.rawPrice,
        reason: 'Price must be greater than ₹0 (negative and zero prices are rejected).',
      });
      continue;
    }

    if (row.parsedPrice > MAX_ALLOWED_PRICE) {
      invalidRows.push({
        rowNumber: row.rowNumber,
        productId: id,
        productName: product.name,
        rawValue: row.rawPrice,
        reason: `Price cannot exceed ₹${MAX_ALLOWED_PRICE.toLocaleString('en-IN')}.`,
      });
      continue;
    }

    const newPrice = roundMoney(row.parsedPrice);
    const previousPrice = roundMoney(product.buyingConfig.pricePerUnit);
    const previousMrp = roundMoney(Math.max(product.buyingConfig.mrpPerUnit, previousPrice));

    let newMrp = Math.max(previousMrp, newPrice);
    if (row.rawMrp !== undefined && row.rawMrp.trim() !== '') {
      if (row.parsedMrp === null || row.parsedMrp === undefined || row.parsedMrp <= 0) {
        invalidRows.push({
          rowNumber: row.rowNumber,
          productId: id,
          productName: product.name,
          rawValue: row.rawMrp,
          reason: 'Optional MRP must be a positive number.',
        });
        continue;
      }
      if (row.parsedMrp < newPrice) {
        invalidRows.push({
          rowNumber: row.rowNumber,
          productId: id,
          productName: product.name,
          rawValue: row.rawMrp,
          reason: `MRP (₹${row.parsedMrp}) cannot be lower than New Price (₹${newPrice}).`,
        });
        continue;
      }
      if (row.parsedMrp > MAX_ALLOWED_PRICE) {
        invalidRows.push({
          rowNumber: row.rowNumber,
          productId: id,
          productName: product.name,
          rawValue: row.rawMrp,
          reason: `MRP cannot exceed ₹${MAX_ALLOWED_PRICE.toLocaleString('en-IN')}.`,
        });
        continue;
      }
      newMrp = roundMoney(row.parsedMrp);
    }

    if (Math.abs(newPrice - previousPrice) < 0.005 && Math.abs(newMrp - previousMrp) < 0.005) {
      unchangedIds.push(id);
      continue;
    }

    const delta = roundMoney(newPrice - previousPrice);
    const deltaPercent =
      previousPrice > 0 ? Math.round((delta / previousPrice) * 1000) / 10 : 0;

    validChanges.push({
      productId: product.id,
      productName: product.name,
      hindiName: product.hindiName ?? '',
      categoryId: product.categoryId,
      categoryLabel: catMap.get(product.categoryId) ?? product.categoryId,
      unit: product.buyingConfig.baseUnit as UnitType,
      previousPrice,
      newPrice,
      previousMrp,
      newMrp,
      delta,
      deltaPercent,
      rowNumber: row.rowNumber,
      source,
    });
  }

  const missingCatalogProducts = activeProducts.filter((p) => !seenIds.has(p.id));
  const increasedCount = validChanges.filter((c) => c.delta > 0).length;
  const decreasedCount = validChanges.filter((c) => c.delta < 0).length;

  return {
    validChanges,
    invalidRows,
    unchangedIds,
    missingCatalogProducts,
    increasedCount,
    decreasedCount,
    totalChecked: rows.length,
  };
}

/**
 * Computes preview diffs for quick batch operations without mutating any product.
 */
export function computeQuickPriceOperation(
  products: Product[],
  categories: Category[],
  targetIds: string[],
  op: QuickPriceOperation
): QuickOpPreviewResult {
  const catMap = getCategoryMap(categories);
  const targetSet = new Set(targetIds);
  const diffs: PriceChangeDiff[] = [];
  const skippedProducts: { productId: string; productName: string; reason: string }[] = [];

  if (!Number.isFinite(op.value) || op.value <= 0) {
    return { diffs, skippedProducts };
  }

  for (const product of products) {
    if (!targetSet.has(product.id)) continue;
    const prev = roundMoney(product.buyingConfig.pricePerUnit);
    const prevMrp = roundMoney(Math.max(product.buyingConfig.mrpPerUnit, prev));
    let next = prev;

    if (op.kind === 'increase-pct') {
      next = prev * (1 + op.value / 100);
    } else if (op.kind === 'decrease-pct') {
      next = prev * (1 - op.value / 100);
    } else if (op.kind === 'increase-fixed') {
      next = prev + op.value;
    } else if (op.kind === 'decrease-fixed') {
      next = prev - op.value;
    }

    if (op.roundToRupee) {
      next = Math.round(next);
    } else {
      next = roundMoney(next);
    }

    if (next <= 0) {
      skippedProducts.push({
        productId: product.id,
        productName: product.name,
        reason: `Operation would reduce price below ₹1 (from ₹${prev}).`,
      });
      continue;
    }
    if (next > MAX_ALLOWED_PRICE) {
      skippedProducts.push({
        productId: product.id,
        productName: product.name,
        reason: `Operation exceeds ₹${MAX_ALLOWED_PRICE.toLocaleString('en-IN')}.`,
      });
      continue;
    }

    const delta = roundMoney(next - prev);
    if (Math.abs(delta) < 0.005) continue;

    diffs.push({
      productId: product.id,
      productName: product.name,
      hindiName: product.hindiName ?? '',
      categoryId: product.categoryId,
      categoryLabel: catMap.get(product.categoryId) ?? product.categoryId,
      unit: product.buyingConfig.baseUnit,
      previousPrice: prev,
      newPrice: next,
      previousMrp: prevMrp,
      newMrp: Math.max(prevMrp, next),
      delta,
      deltaPercent: prev > 0 ? Math.round((delta / prev) * 1000) / 10 : 0,
      source: 'quick-op',
    });
  }

  return { diffs, skippedProducts };
}

/**
 * Computes automatic daily IST price management KPI summary from real catalog & history records.
 */
export function computeDailyPriceSummary(
  products: Product[],
  history: PriceHistoryEntry[],
  nowDate: Date = new Date()
): DailyPriceSummary {
  const activeProducts = products.filter((p) => p.isActive !== false);
  const activeIdSet = new Set(activeProducts.map((p) => p.id));
  const todayIST = getISTDateKey(nowDate);

  // Track the earliest previousPrice and latest newPrice per product changed today (IST)
  const sortedToday = history
    .filter(
      (entry) =>
        activeIdSet.has(entry.productId) &&
        getISTDateKey(entry.changedAtIso || entry.changedAtMs) === todayIST
    )
    .sort((a, b) => a.changedAtMs - b.changedAtMs);

  const byProduct = new Map<string, { startPrice: number; endPrice: number }>();
  for (const entry of sortedToday) {
    const existing = byProduct.get(entry.productId);
    if (!existing) {
      byProduct.set(entry.productId, {
        startPrice: entry.previousPrice,
        endPrice: entry.newPrice,
      });
    } else {
      existing.endPrice = entry.newPrice;
    }
  }

  let increased = 0;
  let decreased = 0;
  for (const summary of byProduct.values()) {
    if (summary.endPrice > summary.startPrice + 0.005) increased += 1;
    else if (summary.endPrice < summary.startPrice - 0.005) decreased += 1;
  }

  const changedToday = byProduct.size;
  const unchangedToday = Math.max(0, activeProducts.length - changedToday);

  let lastUpdatedAtIso: string | null = null;
  let lastUpdatedMs = 0;
  for (const p of activeProducts) {
    if (p.priceUpdatedAt) {
      const ms = Date.parse(p.priceUpdatedAt);
      if (Number.isFinite(ms) && ms > lastUpdatedMs) {
        lastUpdatedMs = ms;
        lastUpdatedAtIso = p.priceUpdatedAt;
      }
    }
  }
  for (const h of history) {
    const ms = h.changedAtMs || Date.parse(h.changedAtIso);
    if (Number.isFinite(ms) && ms > lastUpdatedMs) {
      lastUpdatedMs = ms;
      lastUpdatedAtIso = h.changedAtIso;
    }
  }

  return {
    totalProducts: activeProducts.length,
    pricesChangedToday: changedToday,
    pricesIncreasedToday: increased,
    pricesDecreasedToday: decreased,
    unchangedToday,
    lastUpdatedAtIso,
    lastUpdatedFormattedIST: formatISTDateTime(lastUpdatedAtIso),
  };
}

export { applyPriceChangeToProduct } from './priceUtils';
