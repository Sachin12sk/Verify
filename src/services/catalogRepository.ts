import { SEED_CATEGORIES, SEED_PRODUCTS } from '../data/catalog';
import { Category, Product } from '../types/store';

const CATALOG_KEYS = {
  categories: 'vegify_catalog_categories_v4',
  products: 'vegify_catalog_products_v4',
} as const;

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    if (!Array.isArray(parsed) || parsed.length === 0) return fallback;
    return parsed;
  } catch {
    return fallback;
  }
}

function writeJSON<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

/**
 * Ensures any persisted product always contains valid buyingConfig and keywords.
 */
function hydrateProduct(product: Product): Product {
  const seed = SEED_PRODUCTS.find((p) => p.id === product.id);
  return {
    ...product,
    buyingConfig: product.buyingConfig ?? seed?.buyingConfig,
    keywords: product.keywords ?? seed?.keywords ?? [],
  };
}

export const catalogRepository = {
  listCategories(): Category[] {
    return readJSON<Category[]>(CATALOG_KEYS.categories, SEED_CATEGORIES)
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder);
  },

  saveCategories(categories: Category[]): Category[] {
    const sorted = categories.slice().sort((a, b) => a.sortOrder - b.sortOrder);
    writeJSON(CATALOG_KEYS.categories, sorted);
    return sorted;
  },

  upsertCategory(category: Category): Category[] {
    const current = this.listCategories();
    const idx = current.findIndex((c) => c.id === category.id);
    const next =
      idx >= 0
        ? current.map((c) => (c.id === category.id ? category : c))
        : [...current, category];
    return this.saveCategories(next);
  },

  deleteCategory(categoryId: string): Category[] {
    const next = this.listCategories().filter((c) => c.id !== categoryId);
    return this.saveCategories(next);
  },

  listProducts(): Product[] {
    return readJSON<Product[]>(CATALOG_KEYS.products, SEED_PRODUCTS)
      .map(hydrateProduct)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  },

  saveProducts(products: Product[]): Product[] {
    const sorted = products.slice().sort((a, b) => a.sortOrder - b.sortOrder);
    writeJSON(CATALOG_KEYS.products, sorted);
    return sorted;
  },

  upsertProduct(product: Product): Product[] {
    const current = this.listProducts();
    const idx = current.findIndex((p) => p.id === product.id);
    const next =
      idx >= 0
        ? current.map((p) => (p.id === product.id ? product : p))
        : [...current, product];
    return this.saveProducts(next);
  },

  deleteProduct(productId: string): Product[] {
    const next = this.listProducts().filter((p) => p.id !== productId);
    return this.saveProducts(next);
  },

  resetToSeed(): { categories: Category[]; products: Product[] } {
    writeJSON(CATALOG_KEYS.categories, SEED_CATEGORIES);
    writeJSON(CATALOG_KEYS.products, SEED_PRODUCTS);
    return {
      categories: SEED_CATEGORIES.slice().sort((a, b) => a.sortOrder - b.sortOrder),
      products: SEED_PRODUCTS.slice().sort((a, b) => a.sortOrder - b.sortOrder),
    };
  },
};
