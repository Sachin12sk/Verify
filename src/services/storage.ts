import { CartItem, DeliveryAddress, OrderRecord } from '../types/store';

const STORAGE_KEYS = {
  cart: 'vegify_cart_v3',
  favorites: 'vegify_favorites_v1',
  promo: 'vegify_promo_code_v1',
  recentSearches: 'vegify_recent_searches_v1',
} as const;

// Legacy keys that previously stored customer PII in shared browser storage.
// These are purged on boot, logout, and account switch to guarantee privacy isolation.
const LEGACY_PII_KEYS = [
  'vegify_saved_addresses_v1',
  'vegify_selected_address_v1',
  'vegify_orders_v3',
] as const;

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJSON<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota or private browsing mode fallback
  }
}

function removeKey(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors
  }
}

export const storeStorage = {
  loadCart: () =>
    readJSON<CartItem[]>(STORAGE_KEYS.cart, []).filter(
      (item) => item && typeof item.key === 'string' && Boolean(item.selection)
    ),
  saveCart: (items: CartItem[]) => writeJSON(STORAGE_KEYS.cart, items),

  // Non-persistent stubs for private customer data — never written to shared localStorage
  loadSelectedAddressId: (): string | null => null,
  saveSelectedAddressId: (_id: string) => {
    removeKey('vegify_selected_address_v1');
  },

  loadAddresses: (fallback: DeliveryAddress[]) => fallback,
  saveAddresses: (_addresses: DeliveryAddress[]) => {
    removeKey('vegify_saved_addresses_v1');
  },

  loadOrders: (): OrderRecord[] => [],
  saveOrders: (_orders: OrderRecord[]) => {
    removeKey('vegify_orders_v3');
  },

  clearPrivateCustomerStorage: () => {
    for (const key of LEGACY_PII_KEYS) {
      removeKey(key);
    }
    try {
      window.sessionStorage.removeItem('vegify_customer_draft_v1');
    } catch {
      // Ignore storage access errors
    }
  },

  loadFavorites: () => readJSON<string[]>(STORAGE_KEYS.favorites, []),
  saveFavorites: (ids: string[]) => writeJSON(STORAGE_KEYS.favorites, ids),

  loadPromoCode: () => readJSON<string | null>(STORAGE_KEYS.promo, null),
  savePromoCode: (code: string | null) => writeJSON(STORAGE_KEYS.promo, code),

  loadRecentSearches: () => readJSON<string[]>(STORAGE_KEYS.recentSearches, []),
  saveRecentSearches: (queries: string[]) =>
    writeJSON(STORAGE_KEYS.recentSearches, queries),
};
