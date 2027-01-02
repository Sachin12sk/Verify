import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DEFAULT_ADDRESSES } from '../data/catalog';
import {
  AppUpdateRequiredError,
  BulkPublishResponse,
  getActiveAdminToken,
  PriceChangedError,
  PublicStoreSnapshot,
  RestorePriceResponse,
  setActiveAdminToken,
  storeApi,
} from '../services/apiClient';
import { getInstalledAppInfo } from '../services/nativeShell';
import { applyPriceChangeToProduct } from '../services/priceUtils';
import {
  getBusinessHoursStatus,
  BusinessHoursStatus,
} from '../services/businessHours';
import {
  publishLivePricesToFirestore,
  subscribeLivePrices,
} from '../services/priceSyncService';
import { bannerRepository } from '../services/bannerRepository';
import { catalogRepository } from '../services/catalogRepository';
import { expenseRepository } from '../services/expenseRepository';
import { offerRepository } from '../services/offerRepository';
import {
  buildDeliverySchedule,
  canCustomerCancelOrder,
  CANCELLATION_LOCK_NOTICE_EN,
  CANCELLATION_LOCK_NOTICE_HI,
  CANCELLATION_REQUEST_APPROVED_HI,
  CANCELLATION_REQUEST_RECEIVED_HI,
  CANCELLATION_REQUEST_REJECTED_HI,
  DeliveryScheduleSnapshot,
} from '../services/deliverySchedule';
import { mirrorCancellationDecisionToFirestore } from '../services/customerProfileService';
import {
  buildCartKey,
  buildDefaultSelection,
  formatUnitQty,
  getRemainingStock,
  roundMoney,
} from '../services/pricingEngine';
import { searchCatalog, SearchMatch } from '../services/searchEngine';
import { settingsRepository } from '../services/settingsRepository';
import { storeStorage } from '../services/storage';
import {
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  calculateDeliveryBreakdown,
  estimateLineWeightKg,
} from '../services/whatsappOrder';
import {
  applyOfferToProduct,
  countCustomerOfferUsage,
  formatOfferDateShort,
  getOfferLifecycleStatus,
  isOfferLive,
  parseOfferDateMs,
  resolveBestProductOffer,
} from '../services/promotionEngine';
import {
  BannerItem,
  BulkPriceUpdateItem,
  BusinessExpense,
  CancellationRequestRecord,
  CartItem,
  CartLineDetail,
  CartPriceChange,
  CartSelectionMeta,
  Category,
  DeliveryAddress,
  DeliveryBreakdown,
  DeliverySlot,
  MobileTab,
  OrderRecord,
  OrderStatus,
  PaymentMethod,
  PriceHistoryEntry,
  PriceHistorySource,
  Product,
  ProductCollection,
  ProductOfferResolution,
  PromoOffer,
  SortOption,
  StorefrontView,
  StoreSettings,
  ToastMessage,
} from '../types/store';

interface PlaceOrderInput {
  customerName: string;
  customerPhone: string;
  fullAddress: string;
  areaMohalla: string;
  deliveryInstructions?: string;
  paymentMethod: PaymentMethod;
  deliverySlot: DeliverySlot;
}

interface CartActionResult {
  ok: boolean;
  message?: string;
}

interface StoreContextValue {
  // Manageable catalog (Admin-ready)
  categories: Category[];
  allCategories: Category[];
  products: Product[];
  allProducts: Product[];
  saveCategory: (category: Category) => void;
  deleteCategory: (categoryId: string) => void;
  saveProduct: (product: Product) => void;
  saveProductsBulk: (products: Product[]) => void;
  deleteProduct: (productId: string) => void;
  resetCatalog: () => void;

  // Dynamic banners & offers (Admin-managed)
  allBanners: BannerItem[];
  activeBanners: BannerItem[];
  saveBanner: (banner: BannerItem) => void;
  deleteBanner: (bannerId: string) => void;
  resetBanners: () => void;
  allOffers: PromoOffer[];
  activeOffers: PromoOffer[];
  activeCouponOffers: PromoOffer[];
  offerClockMs: number;
  getProductOffer: (productId: string) => ProductOfferResolution | null;
  getRawProduct: (productId: string) => Product | null;
  saveOffer: (offer: PromoOffer) => void;
  deleteOffer: (offerId: string) => void;
  resetOffers: () => void;

  // Store settings (Admin-configurable delivery, schedule & WhatsApp)
  settings: StoreSettings;
  updateSettings: (partial: Partial<StoreSettings>) => StoreSettings;
  resetSettings: () => StoreSettings;
  schedule: DeliveryScheduleSnapshot;
  refreshSchedule: () => void;

  // Routing & navigation
  view: StorefrontView;
  goHome: () => void;
  openCategoryPage: (categoryId: string) => void;
  openCollectionPage: (collection: ProductCollection) => void;

  // Search, sort & dynamic selectors
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  recentSearches: string[];
  recordRecentSearch: (query: string) => void;
  removeRecentSearch: (query: string) => void;
  clearRecentSearches: () => void;
  sortBy: SortOption;
  setSortBy: (sort: SortOption) => void;
  searchMatches: SearchMatch[];
  searchResults: Product[];
  getProductsByCategory: (categoryId: string) => Product[];
  getProductsByCollection: (collection: ProductCollection) => Product[];
  sortProducts: (list: Product[], option?: SortOption) => Product[];
  favorites: string[];
  toggleFavorite: (productId: string) => void;

  // Cart & pricing (with dynamic stock checks)
  cartItems: CartItem[];
  cartLines: CartLineDetail[];
  cartCount: number;
  cartSubtotal: number;
  cartMrpTotal: number;
  productSavings: number;
  appliedPromo: PromoOffer | null;
  promoDiscount: number;
  totalWeightKg: number;
  deliveryBreakdown: DeliveryBreakdown;
  deliveryFee: number;
  grandTotal: number;
  getLineQuantity: (key: string) => number;
  getDefaultLineKey: (product: Product) => string;
  addSelectionToCart: (
    productId: string,
    selection: CartSelectionMeta,
    packCount?: number
  ) => CartActionResult;
  addDefaultToCart: (productId: string) => CartActionResult;
  updateCartLineQuantity: (key: string, quantity: number) => CartActionResult;
  removeCartLine: (key: string) => void;
  clearCart: () => void;
  applyPromoCode: (code: string) => { ok: boolean; message: string };
  removePromoCode: () => void;

  // Addresses
  addresses: DeliveryAddress[];
  selectedAddress: DeliveryAddress;
  selectAddress: (id: string) => void;
  addAddress: (address: Omit<DeliveryAddress, 'id' | 'etaMinutes'>) => DeliveryAddress;

  // Orders
  orders: OrderRecord[];
  cancellationRequests: CancellationRequestRecord[];
  latestOrder: OrderRecord | null;
  serverClockOffsetMs: number;
  lastOrdersSyncAt: string | null;
  businessHours: BusinessHoursStatus;
  placeOrder: (input: PlaceOrderInput) => OrderRecord;
  placeOrderPersisted: (input: PlaceOrderInput) => Promise<OrderRecord>;
  markOrderWhatsAppOpened: (orderId: string) => void;
  approveOrder: (orderId: string) => Promise<CartActionResult>;
  requestOrderPriceApproval: (
    orderId: string,
    note?: string
  ) => Promise<{ ok: boolean; order?: OrderRecord; message?: string }>;
  submitCustomerPriceDecision: (
    orderId: string,
    phone: string,
    decision: 'approve' | 'reject',
    reason?: string
  ) => Promise<{ ok: boolean; order?: OrderRecord; message?: string }>;
  cancelOrderByAdmin: (orderId: string, reason?: string) => Promise<CartActionResult>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => Promise<CartActionResult>;
  refreshAdminOrders: (options?: { silent?: boolean }) => Promise<void>;
  refreshAdminCancellationRequests: (options?: { silent?: boolean }) => Promise<void>;
  approveCancellationRequest: (
    requestId: string,
    adminRemark?: string,
    adminId?: string
  ) => Promise<{ ok: boolean; message?: string; request?: CancellationRequestRecord; order?: OrderRecord }>;
  rejectCancellationRequest: (
    requestId: string,
    adminRemark?: string,
    adminId?: string
  ) => Promise<{ ok: boolean; message?: string; request?: CancellationRequestRecord; order?: OrderRecord }>;
  refreshCustomerOrders: (extraIds?: string[]) => Promise<void>;
  requestOrderCancellation: (
    orderId: string,
    reason: string,
    options?: { customerRemarks?: string; phone?: string; ownerUid?: string; requestId?: string }
  ) => Promise<{
    ok: boolean;
    message?: string;
    request?: CancellationRequestRecord;
    order?: OrderRecord;
  }>;
  rescheduleOrderDelivery: (orderId: string, slot: DeliverySlot) => void;
  reorderPastOrder: (order: OrderRecord) => void;

  // Shared server database sync state
  isInitialSyncDone: boolean;
  isDbConnected: boolean;
  syncAdminSnapshot: (token: string) => Promise<void>;
  clearAdminSessionToken: () => void;

  // Recorded business & delivery expenses (Admin analytics)
  expenses: BusinessExpense[];
  saveExpense: (expense: BusinessExpense) => void;
  deleteExpense: (id: string) => void;

  // Bulk price management & live Firestore price sync
  priceHistory: PriceHistoryEntry[];
  refreshPriceHistory: (token: string, productId?: string) => Promise<PriceHistoryEntry[]>;
  publishBulkPrices: (
    token: string,
    updates: BulkPriceUpdateItem[],
    source: PriceHistorySource,
    adminLabel?: string
  ) => Promise<{
    result: BulkPublishResponse;
    firestoreSynced: boolean;
    firestoreReason?: string;
  }>;
  restoreProductPrice: (
    token: string,
    historyId: string,
    adminLabel?: string,
    note?: string
  ) => Promise<{
    result: RestorePriceResponse;
    firestoreSynced: boolean;
    firestoreReason?: string;
  }>;
  syncCartPricesFromServer: (changes: CartPriceChange[]) => void;

  // UI overlays & navigation
  mobileTab: MobileTab;
  setMobileTab: (tab: MobileTab) => void;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  isLocationOpen: boolean;
  setIsLocationOpen: (open: boolean) => void;
  isOrdersOpen: boolean;
  setIsOrdersOpen: (open: boolean) => void;
  isSettingsOpen: boolean;
  setIsSettingsOpen: (open: boolean) => void;
  activeProduct: Product | null;
  setActiveProduct: (product: Product | null) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  showToast: (
    message: string,
    tone?: ToastMessage['tone'],
    actionLabel?: string,
    onAction?: () => void
  ) => void;
}

function parseHashRoute(validCategoryIds: string[]): StorefrontView {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash.startsWith('category/')) {
    const id = hash.slice('category/'.length);
    if (validCategoryIds.includes(id)) {
      return { kind: 'category', categoryId: id };
    }
  }
  if (hash.startsWith('collection/')) {
    const col = hash.slice('collection/'.length) as ProductCollection;
    if (['popular', 'bestsellers', 'deals', 'fresh-arrivals'].includes(col)) {
      return { kind: 'collection', collection: col };
    }
  }
  return { kind: 'home' };
}

function writeHashRoute(view: StorefrontView): void {
  const target =
    view.kind === 'home'
      ? '#/'
      : view.kind === 'category'
        ? `#/category/${view.categoryId}`
        : `#/collection/${view.collection}`;
  if (window.location.hash !== target) {
    window.history.pushState(null, '', target);
  }
}

const StoreContext = createContext<StoreContextValue | null>(null);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [allCategories, setAllCategories] = useState<Category[]>(() =>
    catalogRepository.listCategories()
  );
  const [allProducts, setAllProducts] = useState<Product[]>(() =>
    catalogRepository.listProducts()
  );
  const [allBanners, setAllBanners] = useState<BannerItem[]>(() =>
    bannerRepository.list()
  );
  const [allOffers, setAllOffers] = useState<PromoOffer[]>(() =>
    offerRepository.list()
  );
  const [expenses, setExpenses] = useState<BusinessExpense[]>(() =>
    expenseRepository.list()
  );
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [cancellationRequests, setCancellationRequests] = useState<
    CancellationRequestRecord[]
  >([]);
  const categories = useMemo(
    () => allCategories.filter((c) => c.isActive),
    [allCategories]
  );
  const activeBanners = useMemo(
    () => allBanners.filter((b) => b.isActive),
    [allBanners]
  );
  const [scheduleTick, setScheduleTick] = useState<number>(() => Date.now());
  const activeOffers = useMemo(
    () => allOffers.filter((o) => isOfferLive(o, scheduleTick)),
    [allOffers, scheduleTick]
  );
  const activeCouponOffers = useMemo(
    () => activeOffers.filter((o) => Boolean(o.code && o.code.trim().length > 0)),
    [activeOffers]
  );
  const rawActiveProducts = useMemo(
    () => allProducts.filter((p) => p.isActive),
    [allProducts]
  );
  const products = useMemo(
    () =>
      rawActiveProducts.map(
        (p) => applyOfferToProduct(p, activeOffers, scheduleTick).product
      ),
    [rawActiveProducts, activeOffers, scheduleTick]
  );
  const getProductOffer = useCallback(
    (productId: string): ProductOfferResolution | null => {
      const raw = rawActiveProducts.find((p) => p.id === productId);
      if (!raw) return null;
      return resolveBestProductOffer(raw, activeOffers, scheduleTick);
    },
    [rawActiveProducts, activeOffers, scheduleTick]
  );
  const getRawProduct = useCallback(
    (productId: string): Product | null =>
      allProducts.find((p) => p.id === productId) ?? null,
    [allProducts]
  );
  const [settings, setSettings] = useState<StoreSettings>(() =>
    settingsRepository.load()
  );

  const [view, setView] = useState<StorefrontView>(() =>
    parseHashRoute(
      catalogRepository
        .listCategories()
        .filter((c) => c.isActive)
        .map((c) => c.id)
    )
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    storeStorage.loadRecentSearches()
  );
  const [sortBy, setSortBy] = useState<SortOption>('featured');

  const [cartItems, setCartItems] = useState<CartItem[]>(() =>
    storeStorage.loadCart()
  );
  const [addresses, setAddresses] = useState<DeliveryAddress[]>(() =>
    storeStorage.loadAddresses(DEFAULT_ADDRESSES)
  );
  const [selectedAddressId, setSelectedAddressId] = useState<string>(() => {
    const saved = storeStorage.loadSelectedAddressId();
    const initialList = storeStorage.loadAddresses(DEFAULT_ADDRESSES);
    if (saved && initialList.some((a) => a.id === saved)) return saved;
    return initialList[0]?.id ?? DEFAULT_ADDRESSES[0].id;
  });
  const [orders, setOrders] = useState<OrderRecord[]>(() =>
    storeStorage.loadOrders()
  );
  const [favorites, setFavorites] = useState<string[]>(() =>
    storeStorage.loadFavorites()
  );
  const [promoCode, setPromoCode] = useState<string | null>(() =>
    storeStorage.loadPromoCode()
  );

  const [mobileTab, setMobileTab] = useState<MobileTab>('home');
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isLocationOpen, setIsLocationOpen] = useState(false);
  const [isOrdersOpen, setIsOrdersOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isInitialSyncDone, setIsInitialSyncDone] = useState(false);
  const [isDbConnected, setIsDbConnected] = useState(true);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [lastOrdersSyncAt, setLastOrdersSyncAt] = useState<string | null>(null);
  const serverVersionRef = useRef<number>(0);
  const syncChannelRef = useRef<BroadcastChannel | null>(null);
  const ordersRef = useRef<OrderRecord[]>(orders);
  ordersRef.current = orders;

  const applyServerClock = useCallback((serverTimeIso?: string) => {
    if (!serverTimeIso) return;
    const ms = Date.parse(serverTimeIso);
    if (Number.isFinite(ms)) {
      setServerClockOffsetMs(ms - Date.now());
    }
  }, []);

  const notifyOtherTabs = useCallback((version: number) => {
    try {
      syncChannelRef.current?.postMessage({ type: 'vegify-sync', version });
    } catch {
      // BroadcastChannel unavailable in older webviews
    }
  }, []);

  const applyPublicSnapshot = useCallback((snap: PublicStoreSnapshot) => {
    if (snap.version > 0) {
      serverVersionRef.current = snap.version;
    }
    if (Array.isArray(snap.categories) && snap.categories.length > 0) {
      setAllCategories(catalogRepository.saveCategories(snap.categories));
    }
    if (Array.isArray(snap.products) && snap.products.length > 0) {
      setAllProducts(catalogRepository.saveProducts(snap.products));
    }
    if (Array.isArray(snap.banners)) {
      setAllBanners(bannerRepository.save(snap.banners));
    }
    if (Array.isArray(snap.offers)) {
      setAllOffers(offerRepository.save(snap.offers));
    }
    if (snap.settings) {
      setSettings(settingsRepository.save(snap.settings));
    }
  }, []);

  const syncAdminSnapshot = useCallback(
    async (token: string) => {
      setActiveAdminToken(token);
      try {
        const snap = await storeApi.getAdminSnapshot(token);
        applyPublicSnapshot(snap);
        applyServerClock(snap.serverTimeIso);
        if (Array.isArray(snap.orders)) {
          setOrders(snap.orders);
          storeStorage.saveOrders(snap.orders);
          setLastOrdersSyncAt(snap.serverTimeIso ?? new Date().toISOString());
        }
        if (Array.isArray(snap.cancellationRequests)) {
          setCancellationRequests(snap.cancellationRequests);
        }
        if (Array.isArray(snap.expenses)) {
          setExpenses(expenseRepository.replaceAll(snap.expenses));
        }
        if (Array.isArray(snap.priceHistory)) {
          setPriceHistory(snap.priceHistory);
        }
        setIsDbConnected(true);
      } catch {
        // Keep local cache if offline
        setIsDbConnected(false);
      }
    },
    [applyPublicSnapshot, applyServerClock]
  );

  // Scoped real-time Firestore live price subscription:
  // Attach ONLY while Cart/Checkout is open or inside an active Admin session so
  // idle browsing guests consume zero persistent Firestore listener reads/updates.
  const isAdminSessionActive = Boolean(getActiveAdminToken());
  useEffect(() => {
    if (!isCartOpen && !isAdminSessionActive) return;
    const unsubscribe = subscribeLivePrices(
      (liveDocs) => {
        if (liveDocs.length === 0) return;
        const liveMap = new Map(liveDocs.map((d) => [d.productId, d]));
        setAllProducts((prev) => {
          let changed = false;
          const next = prev.map((prod) => {
            const live = liveMap.get(prod.id);
            if (!live) return prod;
            const localMs = prod.priceUpdatedAt ? Date.parse(prod.priceUpdatedAt) : 0;
            const isNewer =
              !Number.isFinite(localMs) || live.updatedAtMs > localMs + 500;
            const priceDiffers =
              Math.abs(prod.buyingConfig.pricePerUnit - live.pricePerUnit) >= 0.005 ||
              Math.abs(prod.buyingConfig.mrpPerUnit - live.mrpPerUnit) >= 0.005;
            if (!isNewer || !priceDiffers) return prod;
            changed = true;
            return applyPriceChangeToProduct(
              prod,
              live.pricePerUnit,
              live.mrpPerUnit,
              new Date(live.updatedAtMs).toISOString()
            );
          });
          if (!changed) return prev;
          return catalogRepository.saveProducts(next);
        });
      },
      () => {
        // Gracefully fall back to ETag-cached Express server sync when Firestore stream is unreachable
      }
    );
    return () => unsubscribe();
  }, [isCartOpen, isAdminSessionActive]);

  const clearAdminSessionToken = useCallback(() => {
    setActiveAdminToken(null);
  }, []);

  // Hydrate storefront from shared server database on boot & seed once if brand new
  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      try {
        const snap = await storeApi.getPublicSnapshot();
        if (!active) return;
        if (!snap.initialized) {
          const seeded = await storeApi.seedOnce({
            categories: catalogRepository.listCategories(),
            products: catalogRepository.listProducts(),
            banners: bannerRepository.list(),
            offers: offerRepository.list(),
            settings: settingsRepository.load(),
          });
          if (!active) return;
          applyPublicSnapshot(seeded);
        } else {
          applyPublicSnapshot(snap);
        }
        // Sync status updates for any orders placed from this customer device
        const localIds = ordersRef.current.map((o) => o.id).slice(0, 50);
        if (localIds.length > 0 && !getActiveAdminToken()) {
          const res = await storeApi.lookupOrders(localIds).catch(() => null);
          if (active && res && Array.isArray(res.orders) && res.orders.length > 0) {
            const updateMap = new Map(res.orders.map((u) => [u.id, u]));
            setOrders((prev) =>
              prev.map((order) => {
                const u = updateMap.get(order.id);
                return u ? { ...order, ...u } : order;
              })
            );
          }
        }
        setIsDbConnected(true);
      } catch {
        if (active) setIsDbConnected(false);
      } finally {
        if (active) setIsInitialSyncDone(true);
      }
    };
    bootstrap();
    return () => {
      active = false;
    };
  }, [applyPublicSnapshot]);

  // Cross-tab BroadcastChannel + periodic server version polling for live updates
  useEffect(() => {
    let active = true;
    const pullLatest = async (force = false) => {
      if (!active) return;
      try {
        const ver = await storeApi.getVersion();
        if (!active) return;
        setIsDbConnected(true);
        const token = getActiveAdminToken();
        if (force || ver.version !== serverVersionRef.current) {
          if (token) {
            await syncAdminSnapshot(token);
          } else if (ver.initialized) {
            const snap = await storeApi.getPublicSnapshot();
            if (active) applyPublicSnapshot(snap);
          }
        }
        // Always refresh customer's own placed order statuses
        if (!token) {
          const localIds = ordersRef.current.map((o) => o.id).slice(0, 50);
          if (localIds.length > 0) {
            const res = await storeApi.lookupOrders(localIds).catch(() => null);
            if (active && res && Array.isArray(res.orders) && res.orders.length > 0) {
              applyServerClock(res.serverTimeIso);
              const updateMap = new Map(res.orders.map((u) => [u.id, u]));
              const prevSnapshot = ordersRef.current;
              const notices: Array<{ msg: string; tone: ToastMessage['tone'] }> = [];
              for (const order of prevSnapshot) {
                const u = updateMap.get(order.id);
                if (!u) continue;
                // Cancellation request decision notifications
                if (
                  u.cancellationRequestStatus === 'approved' &&
                  order.cancellationRequestStatus !== 'approved'
                ) {
                  const remarkSuffix = u.cancellationAdminRemark
                    ? ` Admin remark: ${u.cancellationAdminRemark}`
                    : '';
                  notices.push({
                    msg: `${CANCELLATION_REQUEST_APPROVED_HI}${remarkSuffix}`,
                    tone: 'info',
                  });
                  continue;
                }
                if (
                  u.cancellationRequestStatus === 'rejected' &&
                  order.cancellationRequestStatus !== 'rejected'
                ) {
                  const remarkSuffix = u.cancellationAdminRemark
                    ? ` Admin remark: ${u.cancellationAdminRemark}`
                    : '';
                  notices.push({
                    msg: `${CANCELLATION_REQUEST_REJECTED_HI}${remarkSuffix}`,
                    tone: 'error',
                  });
                  continue;
                }
                if (u.status === order.status) continue;
                if (u.status === 'Confirmed' || u.status === 'Approved') {
                  notices.push({
                    msg: `Order ${order.id} has been confirmed by the store!`,
                    tone: 'success',
                  });
                } else if (u.status === 'Awaiting Price Approval') {
                  notices.push({
                    msg: `Price update awaiting your approval for Order ${order.id}.`,
                    tone: 'info',
                  });
                } else if (u.status === 'Cancelled' && u.cancelledBy === 'admin') {
                  notices.push({
                    msg: `Order ${order.id} was cancelled${u.cancellationReason ? `: ${u.cancellationReason}` : '.'}`,
                    tone: 'error',
                  });
                }
              }
              setOrders((prev) =>
                prev.map((order) => {
                  const u = updateMap.get(order.id);
                  return u ? { ...order, ...u } : order;
                })
              );
              for (const n of notices) {
                showToast(n.msg, n.tone);
              }
            }
          }
        }
      } catch {
        if (active) setIsDbConnected(false);
      }
    };

    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('vegify_sync_v1');
      syncChannelRef.current = ch;
      ch.onmessage = () => {
        pullLatest(true);
      };
    }

    // Adaptive visibility-aware polling: pause when tab is hidden, 15s when tracking active orders/admin, 45s idle browsing
    let pollTimer: number | null = null;
    const scheduleNextPoll = () => {
      if (!active) return;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      const hasActiveOrder = ordersRef.current.some(
        (o) => o.status !== 'Delivered' && o.status !== 'Cancelled'
      );
      const isHighInterest =
        Boolean(getActiveAdminToken()) || hasActiveOrder || isOrdersOpen;
      const delayMs = isHighInterest ? 15000 : 45000;
      pollTimer = window.setTimeout(async () => {
        if (typeof document !== 'undefined' && document.hidden) {
          scheduleNextPoll();
          return;
        }
        await pullLatest(false);
        scheduleNextPoll();
      }, delayMs);
    };

    scheduleNextPoll();
    const onFocus = () => pullLatest(false);
    const onOnline = () => pullLatest(true);
    const onVisibility = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        pullLatest(false);
        scheduleNextPoll();
      }
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      syncChannelRef.current?.close();
      syncChannelRef.current = null;
    };
  }, [applyPublicSnapshot, syncAdminSnapshot, isOrdersOpen]);

  // Refresh IST delivery slots automatically every 30 seconds
  useEffect(() => {
    const timer = window.setInterval(() => setScheduleTick(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Automatically wake up at the exact next scheduled offer start or expiry timestamp
  useEffect(() => {
    const now = Date.now();
    let nextBoundary: number | null = null;
    for (const offer of allOffers) {
      if (offer.isActive === false) continue;
      for (const raw of [offer.startAt, offer.endAt]) {
        const ms = parseOfferDateMs(raw);
        if (ms !== null && ms > now) {
          if (nextBoundary === null || ms < nextBoundary) {
            nextBoundary = ms;
          }
        }
      }
    }
    if (nextBoundary === null) return;
    // Cap timeout at ~24h to avoid 32-bit timer overflow
    const delay = Math.min(nextBoundary - now + 250, 24 * 60 * 60 * 1000);
    const timeoutId = window.setTimeout(() => setScheduleTick(Date.now()), delay);
    return () => window.clearTimeout(timeoutId);
  }, [allOffers, scheduleTick]);

  const refreshSchedule = useCallback(() => setScheduleTick(Date.now()), []);

  const schedule = useMemo(
    () => buildDeliverySchedule(settings, new Date(scheduleTick)),
    [settings, scheduleTick]
  );

  // Derive activeProduct dynamically from products so Admin edits update live!
  const activeProduct = useMemo(
    () =>
      activeProductId
        ? products.find((p) => p.id === activeProductId) ?? null
        : null,
    [activeProductId, products]
  );

  const setActiveProduct = useCallback((product: Product | null) => {
    setActiveProductId(product ? product.id : null);
  }, []);

  useEffect(() => {
    const onPop = () => {
      setView(parseHashRoute(categories.map((c) => c.id)));
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [categories]);

  useEffect(() => storeStorage.saveCart(cartItems), [cartItems]);
  // Privacy: never write customer addresses or orders to shared localStorage
  useEffect(() => {
    storeStorage.clearPrivateCustomerStorage();
  }, []);
  useEffect(() => {
    const onAuthCleared = () => {
      if (getActiveAdminToken()) return;
      setOrders([]);
      setAddresses(DEFAULT_ADDRESSES);
      setSelectedAddressId(DEFAULT_ADDRESSES[0].id);
      storeStorage.clearPrivateCustomerStorage();
    };
    window.addEventListener('vegify:customer-auth-cleared', onAuthCleared);
    return () =>
      window.removeEventListener('vegify:customer-auth-cleared', onAuthCleared);
  }, []);
  useEffect(() => storeStorage.saveFavorites(favorites), [favorites]);
  useEffect(() => storeStorage.savePromoCode(promoCode), [promoCode]);
  useEffect(
    () => storeStorage.saveRecentSearches(recentSearches),
    [recentSearches]
  );

  const recordRecentSearch = useCallback((raw: string) => {
    const clean = raw.trim();
    if (clean.length < 1) return;
    setRecentSearches((prev) => {
      const normalized = clean.toLowerCase();
      const filtered = prev.filter((item) => item.toLowerCase() !== normalized);
      return [clean, ...filtered].slice(0, 8);
    });
  }, []);

  const removeRecentSearch = useCallback((target: string) => {
    setRecentSearches((prev) => prev.filter((item) => item !== target));
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (
      message: string,
      tone: ToastMessage['tone'] = 'success',
      actionLabel?: string,
      onAction?: () => void
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [
        ...prev.slice(-2),
        { id, message, tone, actionLabel, onAction },
      ]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 2800);
    },
    []
  );

  const pushAdminSync = useCallback(
    (action: (token: string) => Promise<{ version: number }>, failMsg: string) => {
      const token = getActiveAdminToken();
      if (!token) return;
      action(token)
        .then((res) => {
          serverVersionRef.current = res.version;
          setIsDbConnected(true);
          notifyOtherTabs(res.version);
        })
        .catch(() => {
          setIsDbConnected(false);
          showToast(failMsg, 'error');
        });
    },
    [notifyOtherTabs, showToast]
  );

  // Admin-ready CRUD handlers (persisted immediately to local cache + shared server DB)
  const saveCategory = useCallback(
    (category: Category) => {
      const next = catalogRepository.upsertCategory(category);
      setAllCategories(next);
      pushAdminSync(
        (t) => storeApi.saveCategories(t, next),
        'Saved locally, but failed to sync categories to server.'
      );
    },
    [pushAdminSync]
  );

  const deleteCategory = useCallback(
    (categoryId: string) => {
      const next = catalogRepository.deleteCategory(categoryId);
      setAllCategories(next);
      pushAdminSync(
        (t) => storeApi.saveCategories(t, next),
        'Deleted locally, but failed to sync categories to server.'
      );
    },
    [pushAdminSync]
  );

  const saveProduct = useCallback(
    (product: Product) => {
      const next = catalogRepository.upsertProduct(product);
      setAllProducts(next);
      pushAdminSync(
        (t) => storeApi.saveProducts(t, next),
        'Saved locally, but failed to sync products to server.'
      );
    },
    [pushAdminSync]
  );

  const saveProductsBulk = useCallback(
    (productsList: Product[]) => {
      const next = catalogRepository.saveProducts(productsList);
      setAllProducts(next);
      pushAdminSync(
        (t) => storeApi.saveProducts(t, next),
        'Saved locally, but failed to sync bulk products to server.'
      );
    },
    [pushAdminSync]
  );

  const deleteProduct = useCallback(
    (productId: string) => {
      const next = catalogRepository.deleteProduct(productId);
      setAllProducts(next);
      pushAdminSync(
        (t) => storeApi.saveProducts(t, next),
        'Deleted locally, but failed to sync products to server.'
      );
    },
    [pushAdminSync]
  );

  const resetCatalog = useCallback(() => {
    const seed = catalogRepository.resetToSeed();
    setAllCategories(seed.categories);
    setAllProducts(seed.products);
    pushAdminSync(
      (t) => storeApi.saveCategories(t, seed.categories),
      'Failed to sync reset categories to server.'
    );
    pushAdminSync(
      (t) => storeApi.saveProducts(t, seed.products),
      'Failed to sync reset products to server.'
    );
  }, [pushAdminSync]);

  const saveBanner = useCallback(
    (banner: BannerItem) => {
      const next = bannerRepository.upsert(banner);
      setAllBanners(next);
      pushAdminSync(
        (t) => storeApi.saveBanners(t, next),
        'Saved locally, but failed to sync banners to server.'
      );
    },
    [pushAdminSync]
  );

  const deleteBanner = useCallback(
    (bannerId: string) => {
      const next = bannerRepository.remove(bannerId);
      setAllBanners(next);
      pushAdminSync(
        (t) => storeApi.saveBanners(t, next),
        'Deleted locally, but failed to sync banners to server.'
      );
    },
    [pushAdminSync]
  );

  const resetBanners = useCallback(() => {
    const next = bannerRepository.reset();
    setAllBanners(next);
    pushAdminSync(
      (t) => storeApi.saveBanners(t, next),
      'Failed to sync reset banners to server.'
    );
  }, [pushAdminSync]);

  const saveOffer = useCallback(
    (offer: PromoOffer) => {
      const next = offerRepository.upsert(offer);
      setAllOffers(next);
      pushAdminSync(
        (t) => storeApi.saveOffers(t, next),
        'Saved locally, but failed to sync offers to server.'
      );
    },
    [pushAdminSync]
  );

  const deleteOffer = useCallback(
    (offerId: string) => {
      const next = offerRepository.remove(offerId);
      setAllOffers(next);
      pushAdminSync(
        (t) => storeApi.saveOffers(t, next),
        'Deleted locally, but failed to sync offers to server.'
      );
    },
    [pushAdminSync]
  );

  const resetOffers = useCallback(() => {
    const next = offerRepository.reset();
    setAllOffers(next);
    pushAdminSync(
      (t) => storeApi.saveOffers(t, next),
      'Failed to sync reset offers to server.'
    );
  }, [pushAdminSync]);

  const saveExpense = useCallback(
    (expense: BusinessExpense) => {
      const next = expenseRepository.upsert(expense);
      setExpenses(next);
      pushAdminSync(
        (t) => storeApi.saveExpenses(t, next),
        'Saved locally, but failed to sync expenses to server.'
      );
    },
    [pushAdminSync]
  );

  const deleteExpense = useCallback(
    (id: string) => {
      const next = expenseRepository.remove(id);
      setExpenses(next);
      pushAdminSync(
        (t) => storeApi.saveExpenses(t, next),
        'Deleted locally, but failed to sync expenses to server.'
      );
    },
    [pushAdminSync]
  );

  const refreshPriceHistory = useCallback(
    async (token: string, productId?: string): Promise<PriceHistoryEntry[]> => {
      const res = await storeApi.getPriceHistory(token, productId, 1000);
      if (!productId) {
        setPriceHistory(res.history);
      }
      return res.history;
    },
    []
  );

  const publishBulkPrices = useCallback(
    async (
      token: string,
      updates: BulkPriceUpdateItem[],
      source: PriceHistorySource,
      adminLabel?: string
    ) => {
      const result = await storeApi.publishBulkPrices(
        token,
        updates,
        source,
        adminLabel
      );
      serverVersionRef.current = result.version;
      applyServerClock(result.serverTimeIso);
      setAllProducts(catalogRepository.saveProducts(result.products));
      if (result.historyEntries.length > 0) {
        setPriceHistory((prev) =>
          [...result.historyEntries, ...prev].slice(0, 5000)
        );
      }
      notifyOtherTabs(result.version);

      let firestoreSynced = false;
      let firestoreReason: string | undefined;
      try {
        const fsRes = await publishLivePricesToFirestore(
          result.livePrices,
          result.historyEntries,
          adminLabel || 'admin'
        );
        firestoreSynced = fsRes.synced;
        firestoreReason = fsRes.reason;
      } catch {
        firestoreSynced = false;
        firestoreReason =
          'Saved to store database, but Firestore real-time push failed. Open tabs will sync on refresh.';
      }
      return { result, firestoreSynced, firestoreReason };
    },
    [applyServerClock, notifyOtherTabs]
  );

  const restoreProductPrice = useCallback(
    async (
      token: string,
      historyId: string,
      adminLabel?: string,
      note?: string
    ) => {
      const result = await storeApi.restoreProductPrice(
        token,
        historyId,
        adminLabel,
        note
      );
      serverVersionRef.current = result.version;
      applyServerClock(result.serverTimeIso);
      setAllProducts(catalogRepository.saveProducts(result.products));
      setPriceHistory((prev) =>
        [result.historyEntry, ...prev].slice(0, 5000)
      );
      notifyOtherTabs(result.version);

      let firestoreSynced = false;
      let firestoreReason: string | undefined;
      try {
        const fsRes = await publishLivePricesToFirestore(
          [result.livePrice],
          [result.historyEntry],
          adminLabel || 'admin'
        );
        firestoreSynced = fsRes.synced;
        firestoreReason = fsRes.reason;
      } catch {
        firestoreSynced = false;
        firestoreReason =
          'Restored in store database, but Firestore real-time push failed.';
      }
      return { result, firestoreSynced, firestoreReason };
    },
    [applyServerClock, notifyOtherTabs]
  );

  const syncCartPricesFromServer = useCallback(
    (changes: CartPriceChange[]) => {
      if (!Array.isArray(changes) || changes.length === 0) return;
      const byProduct = new Map(changes.map((c) => [c.productId, c]));
      setCartItems((prev) =>
        prev
          .map((item) => {
            const change = byProduct.get(item.productId);
            if (!change) return item;
            if (change.newUnitPrice <= 0) {
              return null;
            }
            const nextUnitPrice = roundMoney(change.newUnitPrice);
            return {
              ...item,
              selection: {
                ...item.selection,
                unitPrice: nextUnitPrice,
                unitMrp: Math.max(item.selection.unitMrp, nextUnitPrice),
              },
            };
          })
          .filter((item): item is CartItem => item !== null)
      );
      // Pull fresh storefront snapshot so catalog cards immediately show updated prices
      storeApi
        .getPublicSnapshot()
        .then((snap) => {
          applyPublicSnapshot(snap);
        })
        .catch(() => {});
    },
    [applyPublicSnapshot]
  );

  const updateSettings = useCallback(
    (partial: Partial<StoreSettings>) => {
      const saved = settingsRepository.save({ ...settings, ...partial });
      setSettings(saved);
      pushAdminSync(
        (t) => storeApi.saveSettings(t, saved),
        'Saved locally, but failed to sync settings to server.'
      );
      showToast('Store delivery & WhatsApp settings saved', 'success');
      return saved;
    },
    [settings, pushAdminSync, showToast]
  );

  const resetSettings = useCallback(() => {
    const defaults = settingsRepository.reset();
    setSettings(defaults);
    pushAdminSync(
      (t) => storeApi.saveSettings(t, defaults),
      'Failed to sync default settings to server.'
    );
    showToast('Restored default delivery & WhatsApp rules', 'info');
    return defaults;
  }, [pushAdminSync, showToast]);

  // Navigation
  const goHome = useCallback(() => {
    const next: StorefrontView = { kind: 'home' };
    setView(next);
    writeHashRoute(next);
    setSearchQuery('');
    setSortBy('featured');
    setMobileTab('home');
    setIsCartOpen(false);
    setIsOrdersOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openCategoryPage = useCallback((categoryId: string) => {
    const next: StorefrontView = { kind: 'category', categoryId };
    setView(next);
    writeHashRoute(next);
    setSearchQuery('');
    setSortBy('featured');
    setMobileTab('categories');
    setIsCartOpen(false);
    setIsOrdersOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openCollectionPage = useCallback((collection: ProductCollection) => {
    const next: StorefrontView = { kind: 'collection', collection };
    setView(next);
    writeHashRoute(next);
    setSearchQuery('');
    setSortBy('featured');
    setIsCartOpen(false);
    setIsOrdersOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const sortProducts = useCallback(
    (list: Product[], option: SortOption = sortBy) => {
      const sorted = [...list];
      sorted.sort((a, b) => {
        const da = buildDefaultSelection(a);
        const db = buildDefaultSelection(b);
        if (option === 'price-asc') return da.unitPrice - db.unitPrice;
        if (option === 'price-desc') return db.unitPrice - da.unitPrice;
        if (option === 'discount') {
          const pctA = da.unitMrp > 0 ? (da.unitMrp - da.unitPrice) / da.unitMrp : 0;
          const pctB = db.unitMrp > 0 ? (db.unitMrp - db.unitPrice) / db.unitMrp : 0;
          return pctB - pctA;
        }
        return a.sortOrder - b.sortOrder;
      });
      return sorted;
    },
    [sortBy]
  );

  const getProductsByCategory = useCallback(
    (categoryId: string) =>
      products
        .filter(
          (p) =>
            p.categoryId === categoryId ||
            p.secondaryCategoryIds?.includes(categoryId)
        )
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [products]
  );

  const getProductsByCollection = useCallback(
    (collection: ProductCollection) =>
      products
        .filter((p) => p.collections.includes(collection))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [products]
  );

  const searchMatches = useMemo<SearchMatch[]>(() => {
    if (!searchQuery.trim()) return [];
    const matched = searchCatalog(products, searchQuery);
    if (sortBy === 'featured') return matched;
    const sortedProducts = sortProducts(
      matched.map((m) => m.product),
      sortBy
    );
    const lookup = new Map(matched.map((m) => [m.product.id, m]));
    return sortedProducts
      .map((p) => lookup.get(p.id))
      .filter((m): m is SearchMatch => Boolean(m));
  }, [products, searchQuery, sortBy, sortProducts]);

  const searchResults = useMemo(
    () => searchMatches.map((m) => m.product),
    [searchMatches]
  );

  const selectedAddress = useMemo(() => {
    return (
      addresses.find((a) => a.id === selectedAddressId) ??
      addresses[0] ??
      DEFAULT_ADDRESSES[0]
    );
  }, [addresses, selectedAddressId]);

  const selectAddress = useCallback(
    (id: string) => {
      setSelectedAddressId(id);
      const found = addresses.find((a) => a.id === id);
      if (found) {
        showToast(
          `Delivering to ${found.area} in ${found.etaMinutes} mins`,
          'info'
        );
      }
      setIsLocationOpen(false);
    },
    [addresses, showToast]
  );

  const addAddress = useCallback(
    (input: Omit<DeliveryAddress, 'id' | 'etaMinutes'>) => {
      const newAddress: DeliveryAddress = {
        ...input,
        id: `addr-${Date.now()}`,
        etaMinutes: 12 + (addresses.length % 5),
      };
      setAddresses((prev) => [newAddress, ...prev]);
      setSelectedAddressId(newAddress.id);
      showToast(`Saved ${newAddress.label} address (${newAddress.area})`, 'success');
      return newAddress;
    },
    [addresses.length, showToast]
  );

  // Cart lines & totals
  const cartLines = useMemo<CartLineDetail[]>(() => {
    return cartItems
      .map((item) => {
        const product = products.find((p) => p.id === item.productId);
        if (!product) return null;
        const lineTotal = roundMoney(item.selection.unitPrice * item.quantity);
        const lineMrp = roundMoney(item.selection.unitMrp * item.quantity);
        return {
          key: item.key,
          product,
          selection: item.selection,
          quantity: item.quantity,
          lineTotal,
          lineMrp,
          lineBaseQty: item.selection.quantityInBase * item.quantity,
        };
      })
      .filter((x): x is CartLineDetail => Boolean(x));
  }, [cartItems, products]);

  const cartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const cartSubtotal = useMemo(
    () => roundMoney(cartLines.reduce((sum, line) => sum + line.lineTotal, 0)),
    [cartLines]
  );

  const cartMrpTotal = useMemo(
    () => roundMoney(cartLines.reduce((sum, line) => sum + line.lineMrp, 0)),
    [cartLines]
  );

  const productSavings = Math.max(0, roundMoney(cartMrpTotal - cartSubtotal));

  const appliedPromo = useMemo<PromoOffer | null>(() => {
    if (!promoCode) return null;
    const found = activeCouponOffers.find(
      (offer) => offer.code.toUpperCase() === promoCode.toUpperCase()
    );
    if (!found) return null;
    if (cartSubtotal < found.minOrder) return null;
    return found;
  }, [promoCode, cartSubtotal, activeCouponOffers]);

  const promoDiscount = useMemo(() => {
    if (!appliedPromo) return 0;
    if (appliedPromo.discountType === 'percent') {
      const raw = Math.round((cartSubtotal * appliedPromo.discountValue) / 100);
      return appliedPromo.maxDiscount
        ? Math.min(raw, appliedPromo.maxDiscount)
        : raw;
    }
    if (appliedPromo.discountType === 'flat') {
      return Math.min(appliedPromo.discountValue, cartSubtotal);
    }
    return 0;
  }, [appliedPromo, cartSubtotal]);

  const totalWeightKg = useMemo(
    () =>
      Math.round(
        cartLines.reduce((sum, line) => sum + estimateLineWeightKg(line), 0) *
          1000
      ) / 1000,
    [cartLines]
  );

  const deliveryBreakdown = useMemo(
    () =>
      calculateDeliveryBreakdown(
        totalWeightKg,
        cartCount,
        settings,
        appliedPromo?.discountType === 'free-delivery'
      ),
    [totalWeightKg, cartCount, settings, appliedPromo]
  );

  const deliveryFee = deliveryBreakdown.finalFee;

  const grandTotal = Math.max(
    0,
    roundMoney(cartSubtotal - promoDiscount + deliveryFee)
  );

  const getLineQuantity = useCallback(
    (key: string) => cartItems.find((i) => i.key === key)?.quantity ?? 0,
    [cartItems]
  );

  const getDefaultLineKey = useCallback(
    (product: Product) => buildCartKey(product.id, buildDefaultSelection(product)),
    []
  );

  const addSelectionToCart = useCallback(
    (
      productId: string,
      selection: CartSelectionMeta,
      packCount = 1
    ): CartActionResult => {
      const product = products.find((p) => p.id === productId);
      if (!product || !product.inStock) {
        return { ok: false, message: 'This item is currently out of stock.' };
      }

      const remaining = getRemainingStock(product, cartItems);
      const requiredBase = selection.quantityInBase * packCount;

      if (requiredBase > remaining + 1e-6) {
        const msg =
          remaining <= 0
            ? `All available stock (${formatUnitQty(product.buyingConfig.availableStock, product.buyingConfig.baseUnit)}) is already in your cart.`
            : `Only ${formatUnitQty(remaining, product.buyingConfig.baseUnit)} left in stock.`;
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }

      const activeOffer = getProductOffer(productId);
      const stampedSelection: CartSelectionMeta =
        selection.appliedOfferId || !activeOffer
          ? selection
          : {
              ...selection,
              appliedOfferId: activeOffer.offer.id,
              appliedOfferLabel: activeOffer.label,
            };

      const key = buildCartKey(productId, stampedSelection);
      setCartItems((prev) => {
        const idx = prev.findIndex((i) => i.key === key);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = {
            ...next[idx],
            quantity: next[idx].quantity + packCount,
            selection: stampedSelection,
          };
          return next;
        }
        return [
          ...prev,
          {
            key,
            productId,
            variantId: key,
            quantity: packCount,
            selection: stampedSelection,
          },
        ];
      });
      return { ok: true };
    },
    [products, cartItems, getProductOffer, showToast]
  );

  const addDefaultToCart = useCallback(
    (productId: string): CartActionResult => {
      const product = products.find((p) => p.id === productId);
      if (!product) return { ok: false, message: 'Product not found.' };
      return addSelectionToCart(productId, buildDefaultSelection(product), 1);
    },
    [products, addSelectionToCart]
  );

  const updateCartLineQuantity = useCallback(
    (key: string, quantity: number): CartActionResult => {
      if (quantity <= 0) {
        setCartItems((prev) => prev.filter((i) => i.key !== key));
        return { ok: true };
      }

      const existing = cartItems.find((i) => i.key === key);
      if (!existing) return { ok: false, message: 'Item not found in cart.' };

      const product = products.find((p) => p.id === existing.productId);
      if (!product) return { ok: false, message: 'Product not found.' };

      const deltaPacks = quantity - existing.quantity;
      if (deltaPacks > 0) {
        const remaining = getRemainingStock(product, cartItems);
        const needed = existing.selection.quantityInBase * deltaPacks;
        if (needed > remaining + 1e-6) {
          const msg = `Only ${formatUnitQty(remaining, product.buyingConfig.baseUnit)} more available in stock.`;
          showToast(msg, 'error');
          return { ok: false, message: msg };
        }
      }

      setCartItems((prev) =>
        prev.map((i) => (i.key === key ? { ...i, quantity } : i))
      );
      return { ok: true };
    },
    [cartItems, products, showToast]
  );

  const removeCartLine = useCallback((key: string) => {
    setCartItems((prev) => prev.filter((i) => i.key !== key));
  }, []);

  const clearCart = useCallback(() => {
    setCartItems([]);
    setPromoCode(null);
  }, []);

  const applyPromoCode = useCallback(
    (code: string) => {
      const clean = code.trim().toUpperCase();
      if (!clean) {
        return { ok: false, message: 'Enter a promo code to apply.' };
      }
      const offer = allOffers.find(
        (o) => o.code && o.code.trim().toUpperCase() === clean
      );
      if (!offer) {
        return { ok: false, message: `Code "${clean}" was not found.` };
      }
      const status = getOfferLifecycleStatus(offer, scheduleTick);
      if (status === 'paused') {
        return { ok: false, message: `Code ${offer.code} is currently paused.` };
      }
      if (status === 'scheduled') {
        return {
          ok: false,
          message: `Code ${offer.code} starts ${formatOfferDateShort(offer.startAt)} IST.`,
        };
      }
      if (status === 'expired') {
        return { ok: false, message: `Code ${offer.code} has expired.` };
      }
      if (status === 'limit-reached') {
        return {
          ok: false,
          message: `Code ${offer.code} has reached its maximum usage limit.`,
        };
      }
      if (offer.perCustomerLimit && offer.perCustomerLimit > 0) {
        const phone = selectedAddress.phone ?? '';
        if (
          phone &&
          countCustomerOfferUsage(orders, offer.code, phone) >=
            offer.perCustomerLimit
        ) {
          return {
            ok: false,
            message: `You have already used ${offer.code} the maximum number of times.`,
          };
        }
      }
      if (cartSubtotal < offer.minOrder) {
        const diff = Math.ceil(offer.minOrder - cartSubtotal);
        return {
          ok: false,
          message: `Add ₹${diff} more to unlock ${offer.code}.`,
        };
      }
      setPromoCode(offer.code);
      showToast(`Applied ${offer.code} to your basket`, 'success');
      return { ok: true, message: `${offer.code} applied!` };
    },
    [allOffers, scheduleTick, selectedAddress.phone, orders, cartSubtotal, showToast]
  );

  const removePromoCode = useCallback(() => {
    setPromoCode(null);
    showToast('Promo code removed', 'info');
  }, [showToast]);

  const toggleFavorite = useCallback(
    (productId: string) => {
      setFavorites((prev) => {
        const exists = prev.includes(productId);
        showToast(
          exists ? 'Removed from saved produce' : 'Saved for quick reorder',
          'info'
        );
        return exists
          ? prev.filter((id) => id !== productId)
          : [...prev, productId];
      });
    },
    [showToast]
  );

  const placeOrder = useCallback(
    (input: PlaceOrderInput): OrderRecord => {
      const orderNum = 1040 + orders.length + 1;
      const orderId = `VGF-${orderNum}`;
      const createdAt = new Date().toISOString();
      const customerName = input.customerName.trim();
      const customerPhone = input.customerPhone.trim();
      const fullAddress = input.fullAddress.trim();
      const areaMohalla = input.areaMohalla.trim();
      const deliveryInstructions = input.deliveryInstructions?.trim() || undefined;

      const orderAddress: DeliveryAddress = {
        ...selectedAddress,
        street: fullAddress,
        area: areaMohalla || selectedAddress.area,
        recipientName: customerName,
        phone: customerPhone,
      };

      const slot = input.deliverySlot;
      const estimatedDeliveryText = slot.shortLabel;

      const whatsappMessage = buildWhatsAppOrderMessage({
        orderId,
        createdAtIso: createdAt,
        customerName,
        customerPhone,
        fullAddress,
        areaMohalla: orderAddress.area,
        deliveryInstructions,
        paymentMethod: input.paymentMethod,
        lines: cartLines,
        subtotal: cartSubtotal,
        discount: promoDiscount,
        promoCode: appliedPromo?.code,
        deliveryBreakdown,
        grandTotal,
        settings,
        deliverySlot: slot,
        estimatedDeliveryText,
      });

      const whatsappUrl = buildWhatsAppUrl(
        settings.whatsappNumber,
        whatsappMessage
      );

      const newOrder: OrderRecord = {
        id: orderId,
        createdAt,
        status: 'Order Received',
        statusUpdatedAt: createdAt,
        etaMinutes:
          slot.kind === 'express' ? settings.estimatedDeliveryMinutes : 0,
        items: cartLines.map((line) => ({
          productId: line.product.id,
          name: line.product.name,
          hindiName: line.product.hindiName,
          variantLabel: line.selection.label,
          quantity: line.quantity,
          unitPrice: line.selection.unitPrice,
          lineTotal: line.lineTotal,
          weightKg: estimateLineWeightKg(line),
          image: line.product.image,
          selection: line.selection,
        })),
        address: orderAddress,
        areaMohalla: orderAddress.area,
        deliveryInstructions,
        paymentMethod: input.paymentMethod,
        totalWeightKg,
        subtotal: cartSubtotal,
        discount: promoDiscount,
        deliveryFee,
        deliveryBreakdown,
        total: grandTotal,
        promoCode: appliedPromo?.code,
        customerName,
        customerPhone,
        whatsappMessage,
        whatsappUrl,
        deliverySlot: slot,
        estimatedDeliveryText,
      };

      const usedOfferIds: string[] = [];
      if (appliedPromo) usedOfferIds.push(appliedPromo.id);
      cartLines.forEach((line) => {
        if (line.selection.appliedOfferId) {
          usedOfferIds.push(line.selection.appliedOfferId);
        }
      });

      setOrders((prev) => [newOrder, ...prev]);
      if (usedOfferIds.length > 0) {
        const updatedOffers = offerRepository.incrementUsageBulk(usedOfferIds);
        setAllOffers(updatedOffers);
      }
      setCartItems([]);
      setPromoCode(null);

      // Persist asynchronously to shared server DB
      storeApi
        .createOrder(newOrder, usedOfferIds)
        .then((res) => {
          serverVersionRef.current = res.version;
          setIsDbConnected(true);
          setOrders((prev) =>
            prev.map((o) => (o.id === newOrder.id ? res.order : o))
          );
          if (Array.isArray(res.offers) && res.offers.length > 0) {
            setAllOffers(offerRepository.save(res.offers));
          }
          notifyOtherTabs(res.version);
        })
        .catch(() => {
          setIsDbConnected(false);
        });

      return newOrder;
    },
    [
      orders.length,
      selectedAddress,
      cartLines,
      cartSubtotal,
      promoDiscount,
      deliveryFee,
      deliveryBreakdown,
      totalWeightKg,
      grandTotal,
      appliedPromo,
      settings,
      notifyOtherTabs,
    ]
  );

  const placeOrderPersisted = useCallback(
    async (input: PlaceOrderInput): Promise<OrderRecord> => {
      const orderNum = 1040 + orders.length + 1;
      const tempOrderId = `VGF-${orderNum}`;
      const createdAt = new Date().toISOString();
      const customerName = input.customerName.trim();
      const customerPhone = input.customerPhone.trim();
      const fullAddress = input.fullAddress.trim();
      const areaMohalla = input.areaMohalla.trim();
      const deliveryInstructions = input.deliveryInstructions?.trim() || undefined;

      const orderAddress: DeliveryAddress = {
        ...selectedAddress,
        street: fullAddress,
        area: areaMohalla || selectedAddress.area,
        recipientName: customerName,
        phone: customerPhone,
      };

      const slot = input.deliverySlot;
      const estimatedDeliveryText = slot.shortLabel;

      const whatsappMessage = buildWhatsAppOrderMessage({
        orderId: tempOrderId,
        createdAtIso: createdAt,
        customerName,
        customerPhone,
        fullAddress,
        areaMohalla: orderAddress.area,
        deliveryInstructions,
        paymentMethod: input.paymentMethod,
        lines: cartLines,
        subtotal: cartSubtotal,
        discount: promoDiscount,
        promoCode: appliedPromo?.code,
        deliveryBreakdown,
        grandTotal,
        settings,
        deliverySlot: slot,
        estimatedDeliveryText,
      });

      const whatsappUrl = buildWhatsAppUrl(
        settings.whatsappNumber,
        whatsappMessage
      );

      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const liveBh = getBusinessHoursStatus(
        Date.now() + serverClockOffsetMs,
        settings.operatingOpenHour,
        settings.operatingCloseHour
      );
      const candidate: OrderRecord = {
        id: tempOrderId,
        createdAt,
        status: liveBh.isOpen ? 'Order Received' : 'Awaiting Confirmation',
        approvalStage: liveBh.isOpen ? 'main' : 'pending_confirmation',
        placedOutsideHours: !liveBh.isOpen,
        confirmationEligibleAt: liveBh.isOpen ? createdAt : liveBh.nextChangeIso,
        customerPriceApprovalStatus: 'none',
        statusUpdatedAt: createdAt,
        idempotencyKey,
        etaMinutes:
          slot.kind === 'express' ? settings.estimatedDeliveryMinutes : 0,
        items: cartLines.map((line) => ({
          productId: line.product.id,
          name: line.product.name,
          hindiName: line.product.hindiName,
          variantLabel: line.selection.label,
          quantity: line.quantity,
          unitPrice: line.selection.unitPrice,
          lineTotal: line.lineTotal,
          weightKg: estimateLineWeightKg(line),
          image: line.product.image,
          selection: line.selection,
        })),
        address: orderAddress,
        areaMohalla: orderAddress.area,
        deliveryInstructions,
        paymentMethod: input.paymentMethod,
        totalWeightKg,
        subtotal: cartSubtotal,
        discount: promoDiscount,
        deliveryFee,
        deliveryBreakdown,
        total: grandTotal,
        promoCode: appliedPromo?.code,
        customerName,
        customerPhone,
        whatsappMessage,
        whatsappUrl,
        deliverySlot: slot,
        estimatedDeliveryText,
      };

      const usedOfferIds: string[] = [];
      if (appliedPromo) usedOfferIds.push(appliedPromo.id);
      cartLines.forEach((line) => {
        if (line.selection.appliedOfferId) {
          usedOfferIds.push(line.selection.appliedOfferId);
        }
      });

      let finalOrder = candidate;
      try {
        const appInfo = await getInstalledAppInfo();
        const res = await storeApi.createOrder(candidate, usedOfferIds, {
          clientPlatform: appInfo.platform,
          clientVersionCode: appInfo.versionCode,
          clientVersionName: appInfo.versionName,
        });
        finalOrder = res.order;
        serverVersionRef.current = res.version;
        applyServerClock(res.serverTimeIso);
        setIsDbConnected(true);
        if (Array.isArray(res.offers) && res.offers.length > 0) {
          setAllOffers(offerRepository.save(res.offers));
        }
        notifyOtherTabs(res.version);
      } catch (err) {
        if (
          err instanceof PriceChangedError ||
          err instanceof AppUpdateRequiredError
        ) {
          // Never bypass price change or mandatory app update checks silently
          throw err;
        }
        setIsDbConnected(false);
        if (usedOfferIds.length > 0) {
          const updatedOffers = offerRepository.incrementUsageBulk(usedOfferIds);
          setAllOffers(updatedOffers);
        }
      }

      setOrders((prev) => [finalOrder, ...prev.filter((o) => o.id !== finalOrder.id)]);
      setCartItems([]);
      setPromoCode(null);
      return finalOrder;
    },
    [
      orders.length,
      selectedAddress,
      cartLines,
      cartSubtotal,
      promoDiscount,
      deliveryFee,
      deliveryBreakdown,
      totalWeightKg,
      grandTotal,
      appliedPromo,
      settings,
      notifyOtherTabs,
      applyServerClock,
    ]
  );

  const markOrderWhatsAppOpened = useCallback((orderId: string) => {
    // Opening WhatsApp never auto-accepts an order; we only record the timestamp.
    const target = ordersRef.current.find((o) => o.id === orderId);
    const nowIso = new Date().toISOString();
    setOrders((prev) =>
      prev.map((order) =>
        order.id === orderId
          ? {
              ...order,
              whatsappOpenedAt: order.whatsappOpenedAt ?? nowIso,
            }
          : order
      )
    );
    if (target?.customerPhone) {
      storeApi.markOrderWhatsAppOpened(orderId, target.customerPhone).catch(() => {
        // Ignore network hiccups
      });
    }
  }, []);

  const refreshAdminOrders = useCallback(
    async (options?: { silent?: boolean }) => {
      const token = getActiveAdminToken();
      if (!token) return;
      try {
        const res = await storeApi.reconcileAdminOrders(token);
        serverVersionRef.current = res.version;
        applyServerClock(res.serverTimeIso);
        setOrders(res.orders);
        storeStorage.saveOrders(res.orders);
        setLastOrdersSyncAt(res.serverTimeIso);
        setIsDbConnected(true);
        if (res.reconciledCount > 0) {
          notifyOtherTabs(res.version);
          if (!options?.silent) {
            showToast(
              `Moved ${res.reconciledCount} overdue order(s) to Pending Approval`,
              'info'
            );
          }
        } else if (!options?.silent) {
          showToast('Orders synchronized with server', 'success');
        }
      } catch (err) {
        setIsDbConnected(false);
        if (!options?.silent) {
          showToast(
            err instanceof Error ? err.message : 'Failed to sync orders.',
            'error'
          );
        }
      }
    },
    [applyServerClock, notifyOtherTabs, showToast]
  );

  const refreshCustomerOrders = useCallback(
    async (extraIds?: string[]) => {
      if (getActiveAdminToken()) return;
      const mergedIds = Array.from(
        new Set([...(extraIds ?? []), ...ordersRef.current.map((o) => o.id)])
      ).slice(0, 50);
      if (mergedIds.length === 0) return;
      try {
        const res = await storeApi.lookupOrders(mergedIds);
        applyServerClock(res.serverTimeIso);
        if (Array.isArray(res.orders) && res.orders.length > 0) {
          const updateMap = new Map(res.orders.map((u) => [u.id, u]));
          setOrders((prev) => {
            const seen = new Set<string>();
            const updated = prev.map((order) => {
              seen.add(order.id);
              const u = updateMap.get(order.id);
              return u ? { ...order, ...u } : order;
            });
            for (const u of res.orders) {
              if (!seen.has(u.id)) {
                updated.push(u as OrderRecord);
              }
            }
            return updated;
          });
        }
        setIsDbConnected(true);
      } catch {
        // Keep in-memory state if offline
      }
    },
    [applyServerClock]
  );

  const approveOrder = useCallback(
    async (orderId: string): Promise<CartActionResult> => {
      const token = getActiveAdminToken();
      if (!token) {
        const msg = 'Admin session expired. Please sign in again.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
      try {
        const res = await storeApi.approveOrder(token, orderId);
        serverVersionRef.current = res.version;
        applyServerClock(res.serverTimeIso);
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? res.order : o))
        );
        setIsDbConnected(true);
        notifyOtherTabs(res.version);
        showToast(`Order ${orderId} confirmed! Moved to Approved Orders.`, 'success');
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not confirm order.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
    },
    [applyServerClock, notifyOtherTabs, showToast]
  );

  const businessHours = useMemo<BusinessHoursStatus>(
    () =>
      getBusinessHoursStatus(
        scheduleTick + serverClockOffsetMs,
        settings.operatingOpenHour,
        settings.operatingCloseHour
      ),
    [scheduleTick, serverClockOffsetMs, settings.operatingOpenHour, settings.operatingCloseHour]
  );

  const requestOrderPriceApproval = useCallback(
    async (
      orderId: string,
      note?: string
    ): Promise<{ ok: boolean; order?: OrderRecord; message?: string }> => {
      const token = getActiveAdminToken();
      if (!token) {
        const msg = 'Admin session expired. Please sign in again.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
      try {
        const res = await storeApi.requestPriceApproval(token, orderId, note);
        serverVersionRef.current = res.version;
        applyServerClock(res.serverTimeIso);
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? res.order : o))
        );
        notifyOtherTabs(res.version);
        showToast(
          `Sent revised price request for ${orderId} to the customer.`,
          'success'
        );
        return { ok: true, order: res.order };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not send revised price request.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
    },
    [applyServerClock, notifyOtherTabs, showToast]
  );

  const submitCustomerPriceDecision = useCallback(
    async (
      orderId: string,
      phone: string,
      decision: 'approve' | 'reject',
      reason?: string
    ): Promise<{ ok: boolean; order?: OrderRecord; message?: string }> => {
      try {
        const res = await storeApi.submitOrderPriceDecision(
          orderId,
          phone,
          decision,
          reason
        );
        serverVersionRef.current = res.version;
        applyServerClock(res.serverTimeIso);
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? res.order : o))
        );
        notifyOtherTabs(res.version);
        showToast(
          decision === 'approve'
            ? `Revised total approved for ${orderId}. Awaiting final store confirmation.`
            : `Order ${orderId} cancelled per your decision.`,
          decision === 'approve' ? 'success' : 'info'
        );
        return { ok: true, order: res.order };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not record your price decision.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
    },
    [applyServerClock, notifyOtherTabs, showToast]
  );

  const cancelOrderByAdmin = useCallback(
    async (orderId: string, reason?: string): Promise<CartActionResult> => {
      const token = getActiveAdminToken();
      if (!token) {
        const msg = 'Admin session expired. Please sign in again.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
      try {
        const res = await storeApi.cancelOrderByAdmin(token, orderId, reason);
        serverVersionRef.current = res.version;
        applyServerClock(res.serverTimeIso);
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? res.order : o))
        );
        if (Array.isArray(res.cancellationRequests)) {
          setCancellationRequests(res.cancellationRequests);
        }
        setIsDbConnected(true);
        notifyOtherTabs(res.version);
        showToast(
          `Order ${orderId} cancelled and moved to Cancelled Orders.`,
          'info'
        );
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not cancel order.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
    },
    [applyServerClock, notifyOtherTabs, showToast]
  );

  const refreshAdminCancellationRequests = useCallback(
    async (options?: { silent?: boolean }) => {
      const token = getActiveAdminToken();
      if (!token) return;
      try {
        const res = await storeApi.getAdminCancellationRequests(token);
        serverVersionRef.current = Math.max(serverVersionRef.current, res.version);
        applyServerClock(res.serverTimeIso);
        setCancellationRequests(res.requests);
        setIsDbConnected(true);
      } catch (err) {
        if (!options?.silent) {
          showToast(
            err instanceof Error
              ? err.message
              : 'Could not refresh cancellation requests.',
            'error'
          );
        }
      }
    },
    [applyServerClock, showToast]
  );

  const approveCancellationRequest = useCallback(
    async (requestId: string, adminRemark?: string, adminId?: string) => {
      const token = getActiveAdminToken();
      if (!token) {
        const msg = 'Admin session expired. Please sign in again.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
      try {
        const res = await storeApi.approveCancellationRequest(
          token,
          requestId,
          adminRemark
        );
        serverVersionRef.current = res.version;
        applyServerClock(res.serverTimeIso);
        setCancellationRequests((prev) =>
          prev.map((r) => (r.id === requestId ? res.request : r))
        );
        setOrders((prev) =>
          prev.map((o) => (o.id === res.order.id ? res.order : o))
        );
        mirrorCancellationDecisionToFirestore(
          res.request,
          'approved',
          adminRemark || '',
          adminId || 'admin'
        ).catch(() => {});
        setIsDbConnected(true);
        notifyOtherTabs(res.version);
        showToast(
          `Cancellation approved for Order ${res.order.id}. Moved to Cancelled Orders.`,
          'info'
        );
        return { ok: true, request: res.request, order: res.order };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not approve cancellation request.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
    },
    [applyServerClock, notifyOtherTabs, showToast]
  );

  const rejectCancellationRequest = useCallback(
    async (requestId: string, adminRemark?: string, adminId?: string) => {
      const token = getActiveAdminToken();
      if (!token) {
        const msg = 'Admin session expired. Please sign in again.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
      try {
        const res = await storeApi.rejectCancellationRequest(
          token,
          requestId,
          adminRemark
        );
        serverVersionRef.current = res.version;
        applyServerClock(res.serverTimeIso);
        setCancellationRequests((prev) =>
          prev.map((r) => (r.id === requestId ? res.request : r))
        );
        setOrders((prev) =>
          prev.map((o) => (o.id === res.order.id ? res.order : o))
        );
        mirrorCancellationDecisionToFirestore(
          res.request,
          'rejected',
          adminRemark || '',
          adminId || 'admin'
        ).catch(() => {});
        setIsDbConnected(true);
        notifyOtherTabs(res.version);
        showToast(
          `Cancellation rejected for Order ${res.order.id}. Restored to ${res.order.status}.`,
          'success'
        );
        return { ok: true, request: res.request, order: res.order };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not reject cancellation request.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
    },
    [applyServerClock, notifyOtherTabs, showToast]
  );

  const updateOrderStatus = useCallback(
    async (orderId: string, status: OrderStatus): Promise<CartActionResult> => {
      const token = getActiveAdminToken();
      if (!token) {
        const msg = 'Admin session expired. Please sign in again.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
      try {
        const res = await storeApi.updateOrderStatus(token, orderId, status);
        serverVersionRef.current = res.version;
        applyServerClock(res.serverTimeIso);
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? res.order : o))
        );
        setIsDbConnected(true);
        notifyOtherTabs(res.version);
        showToast(`Order ${orderId} updated to ${status}`, 'info');
        return { ok: true };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : `Failed to update ${orderId} status.`;
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }
    },
    [applyServerClock, notifyOtherTabs, showToast]
  );

  const requestOrderCancellation = useCallback(
    async (
      orderId: string,
      reason: string,
      options?: {
        customerRemarks?: string;
        phone?: string;
        ownerUid?: string;
        requestId?: string;
      }
    ) => {
      const trimmedReason = reason.trim();
      if (!trimmedReason) {
        const msg = 'Please select or enter a cancellation reason.';
        showToast(msg, 'error');
        return { ok: false, message: msg };
      }

      const target = orders.find((o) => o.id === orderId);
      const phoneToSend = options?.phone || target?.customerPhone || '';

      if (target && !canCustomerCancelOrder(target.status)) {
        const msg =
          target.status === 'Cancellation Requested'
            ? CANCELLATION_REQUEST_RECEIVED_HI
            : target.status === 'Delivered'
              ? 'Delivered orders cannot be cancelled.'
              : target.status === 'Cancelled'
                ? 'This order is already cancelled.'
                : CANCELLATION_LOCK_NOTICE_EN;
        showToast(msg, target.status === 'Cancellation Requested' ? 'info' : 'error');
        return { ok: false, message: msg };
      }

      try {
        const res = await storeApi.submitCancellationRequest(orderId, {
          phone: phoneToSend,
          reason: trimmedReason,
          customerRemarks: options?.customerRemarks?.trim() || undefined,
          ownerUid: options?.ownerUid,
          requestId: options?.requestId,
        });
        serverVersionRef.current = res.version;
        applyServerClock(res.serverTimeIso);
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === orderId);
          return exists
            ? prev.map((o) => (o.id === orderId ? res.order : o))
            : [res.order, ...prev];
        });
        setCancellationRequests((prev) => [
          res.request,
          ...prev.filter((r) => r.id !== res.request.id),
        ]);
        notifyOtherTabs(res.version);
        showToast(res.noticeHi || CANCELLATION_REQUEST_RECEIVED_HI, 'info');
        return {
          ok: true,
          request: res.request,
          order: res.order,
          message: res.noticeHi || CANCELLATION_REQUEST_RECEIVED_HI,
        };
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not submit cancellation request.';
        if (
          msg === CANCELLATION_LOCK_NOTICE_EN ||
          msg === CANCELLATION_LOCK_NOTICE_HI
        ) {
          showToast(CANCELLATION_LOCK_NOTICE_EN, 'error');
          storeApi
            .lookupOrders([orderId])
            .then((res) => {
              const fresh = res.orders[0];
              if (fresh) {
                setOrders((prev) =>
                  prev.map((o) => (o.id === orderId ? { ...o, ...fresh } : o))
                );
              }
            })
            .catch(() => {});
        } else {
          showToast(msg, 'error');
        }
        return { ok: false, message: msg };
      }
    },
    [orders, applyServerClock, showToast, notifyOtherTabs]
  );

  const rescheduleOrderDelivery = useCallback(
    (orderId: string, slot: DeliverySlot) => {
      const nowIso = new Date().toISOString();
      setOrders((prev) =>
        prev.map((order) =>
          order.id === orderId
            ? {
                ...order,
                deliverySlot: slot,
                estimatedDeliveryText: slot.shortLabel,
                statusUpdatedAt: nowIso,
              }
            : order
        )
      );
      pushAdminSync(
        (t) => storeApi.rescheduleOrderSlot(t, orderId, slot),
        `Rescheduled locally, but failed to sync ${orderId} to server.`
      );
      showToast(`Order ${orderId} rescheduled to ${slot.shortLabel}`, 'success');
    },
    [pushAdminSync, showToast]
  );

  const reorderPastOrder = useCallback(
    (order: OrderRecord) => {
      let skipped = 0;
      setCartItems((prev) => {
        const next = [...prev];
        order.items.forEach((item) => {
          const prod = products.find((p) => p.id === item.productId);
          if (!prod) {
            skipped += 1;
            return;
          }
          const sel = item.selection ?? buildDefaultSelection(prod);
          const key = buildCartKey(prod.id, sel);
          const rem = getRemainingStock(prod, next);
          const needed = sel.quantityInBase * item.quantity;
          if (needed > rem + 1e-6) {
            skipped += 1;
            return;
          }
          const existingIdx = next.findIndex((x) => x.key === key);
          if (existingIdx >= 0) {
            next[existingIdx] = {
              ...next[existingIdx],
              quantity: next[existingIdx].quantity + item.quantity,
            };
          } else {
            next.push({
              key,
              productId: prod.id,
              variantId: key,
              quantity: item.quantity,
              selection: sel,
            });
          }
        });
        return next;
      });
      setIsOrdersOpen(false);
      setIsCartOpen(true);
      showToast(
        skipped > 0
          ? `Added available items (${skipped} skipped due to stock)`
          : `Added ${order.id} items back to your cart`,
        skipped > 0 ? 'info' : 'success'
      );
    },
    [products, showToast]
  );

  const latestOrder = orders[0] ?? null;

  const value: StoreContextValue = {
    categories,
    allCategories,
    products,
    allProducts,
    saveCategory,
    deleteCategory,
    saveProduct,
    saveProductsBulk,
    deleteProduct,
    resetCatalog,

    allBanners,
    activeBanners,
    saveBanner,
    deleteBanner,
    resetBanners,
    allOffers,
    activeOffers,
    activeCouponOffers,
    offerClockMs: scheduleTick,
    getProductOffer,
    getRawProduct,
    saveOffer,
    deleteOffer,
    resetOffers,
    expenses,
    saveExpense,
    deleteExpense,
    priceHistory,
    refreshPriceHistory,
    publishBulkPrices,
    restoreProductPrice,
    syncCartPricesFromServer,

    settings,
    updateSettings,
    resetSettings,
    schedule,
    refreshSchedule,

    view,
    goHome,
    openCategoryPage,
    openCollectionPage,

    searchQuery,
    setSearchQuery,
    recentSearches,
    recordRecentSearch,
    removeRecentSearch,
    clearRecentSearches,
    sortBy,
    setSortBy,
    searchMatches,
    searchResults,
    getProductsByCategory,
    getProductsByCollection,
    sortProducts,
    favorites,
    toggleFavorite,

    cartItems,
    cartLines,
    cartCount,
    cartSubtotal,
    cartMrpTotal,
    productSavings,
    appliedPromo,
    promoDiscount,
    totalWeightKg,
    deliveryBreakdown,
    deliveryFee,
    grandTotal,
    getLineQuantity,
    getDefaultLineKey,
    addSelectionToCart,
    addDefaultToCart,
    updateCartLineQuantity,
    removeCartLine,
    clearCart,
    applyPromoCode,
    removePromoCode,

    addresses,
    selectedAddress,
    selectAddress,
    addAddress,

    orders,
    cancellationRequests,
    latestOrder,
    serverClockOffsetMs,
    lastOrdersSyncAt,
    businessHours,
    placeOrder,
    placeOrderPersisted,
    markOrderWhatsAppOpened,
    approveOrder,
    requestOrderPriceApproval,
    submitCustomerPriceDecision,
    cancelOrderByAdmin,
    updateOrderStatus,
    refreshAdminOrders,
    refreshAdminCancellationRequests,
    approveCancellationRequest,
    rejectCancellationRequest,
    refreshCustomerOrders,
    requestOrderCancellation,
    rescheduleOrderDelivery,
    reorderPastOrder,

    isInitialSyncDone,
    isDbConnected,
    syncAdminSnapshot,
    clearAdminSessionToken,

    mobileTab,
    setMobileTab,
    isCartOpen,
    setIsCartOpen,
    isLocationOpen,
    setIsLocationOpen,
    isOrdersOpen,
    setIsOrdersOpen,
    isSettingsOpen,
    setIsSettingsOpen,
    activeProduct,
    setActiveProduct,
    toasts,
    dismissToast,
    showToast,
  };

  return (
    <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
  );
};

export function useStore(): StoreContextValue {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error('useStore must be used inside StoreProvider');
  }
  return ctx;
}
