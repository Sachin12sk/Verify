export type ProductCollection =
  | 'popular'
  | 'bestsellers'
  | 'deals'
  | 'fresh-arrivals';

export type UnitType = 'kg' | 'g' | 'piece' | 'bunch' | 'packet';

export type BuyingMode = 'weight' | 'price' | 'unit';

export type SortOption = 'featured' | 'price-asc' | 'price-desc' | 'discount';

export type PaymentMethod = 'cod' | 'upi' | 'card';

export type MobileTab = 'home' | 'categories' | 'cart' | 'orders' | 'profile';

export type AdminSection =
  | 'overview'
  | 'products'
  | 'categories'
  | 'orders'
  | 'cancellation-requests'
  | 'customers'
  | 'inventory'
  | 'pricing'
  | 'bulk-pricing'
  | 'delivery'
  | 'delivery-partners'
  | 'live-tracking'
  | 'banners'
  | 'offers'
  | 'reports'
  | 'app-update'
  | 'settings';

export type OrderStatus =
  | 'Order Received'
  | 'Awaiting Confirmation'
  | 'Pending Approval'
  | 'Awaiting Price Approval'
  | 'Confirmed'
  | 'Approved'
  | 'Order Accepted'
  | 'Preparing Order'
  | 'Accepted by Delivery Partner'
  | 'Cancellation Requested'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Cancelled';

export type CancellationRequestStatus = 'pending' | 'approved' | 'rejected';

export interface CancellationRequestItemSnapshot {
  productId: string;
  name: string;
  hindiName?: string;
  variantLabel: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface CancellationRequestRecord {
  id: string;
  orderId: string;
  ownerUid?: string;
  customerName: string;
  customerPhone: string;
  orderAmount: number;
  paymentMethod?: PaymentMethod;
  estimatedDeliveryText?: string;
  previousOrderStatus: OrderStatus;
  previousApprovalStage: OrderApprovalStage;
  currentOrderStatus: OrderStatus;
  items: CancellationRequestItemSnapshot[];
  reason: string;
  customerRemarks?: string;
  status: CancellationRequestStatus;
  requestedAt: string;
  adminRemark?: string;
  decidedAt?: string;
  decidedBy?: string;
  customerNotificationHi?: string;
  requestedByRole?: 'customer' | 'delivery_partner';
  requestedByPartnerId?: string;
  requestedByPartnerName?: string;
  updatedAt: string;
}

export type OrderApprovalStage =
  | 'pending_confirmation'
  | 'main'
  | 'pending_approval'
  | 'approved'
  | 'cancelled';

export type CustomerPriceApprovalStatus =
  | 'none'
  | 'pending'
  | 'approved'
  | 'rejected';

export interface AssignedPartnerDetails {
  partnerId: string;
  fullName: string;
  phone?: string;
  vehicleInfo?: string;
  area?: string;
  dutyStatus?: 'on_duty' | 'off_duty';
}

export interface OrderItemPriceComparison {
  productId: string;
  name: string;
  hindiName?: string;
  variantLabel: string;
  quantity: number;
  originalUnitPrice: number;
  revisedUnitPrice: number;
  originalLineTotal: number;
  revisedLineTotal: number;
  priceChanged: boolean;
  available: boolean;
  unavailableReason?: string;
  delta: number;
  deltaPercent: number;
}

export interface OrderPriceRevision {
  calculatedAtIso: string;
  originalSubtotal: number;
  revisedSubtotal: number;
  originalTotal: number;
  revisedTotal: number;
  discount: number;
  deliveryFee: number;
  hasPriceChanges: boolean;
  hasUnavailableItems: boolean;
  items: OrderItemPriceComparison[];
  note?: string;
}

export interface DeliverySlot {
  id: string;
  kind: 'express' | 'scheduled';
  dateKey: string;
  dayLabel: string;
  timeLabel: string;
  shortLabel: string;
  startIso?: string;
  endIso?: string;
  estimatedIso: string;
  available: boolean;
  unavailableReason?: string;
}

export interface StoreSettings {
  storeName: string;
  whatsappNumber: string;
  whatsappDisplayNumber: string;
  deliveryBaseWeightKg: number;
  deliveryBaseFee: number;
  deliveryExtraFeePerKg: number;
  deliveryExtraRounding: 'ceil' | 'exact';
  /** IST operating hours (24h integers, default 9 to 21 = 9:00 AM – 9:00 PM IST) */
  operatingOpenHour: number;
  operatingCloseHour: number;
  /** Earliest slot hour for orders placed outside operating hours (default 10 = 10:00 AM IST) */
  afterHoursFirstSlotHour: number;
  /** Express delivery ETA in minutes during operating hours (default 60 = ~1 hour) */
  estimatedDeliveryMinutes: number;
  /** Admin override to pause same-day ~1 hour express delivery */
  pauseSameDayExpress: boolean;
  /** Business profile & inventory alert settings */
  supportPhone: string;
  supportEmail: string;
  storeAddress: string;
  businessHoursNote: string;
  taxOrLicenseNote: string;
  lowStockThreshold: number;
}

export interface BannerItem {
  id: string;
  kind: 'hero' | 'promo';
  title: string;
  subtitle: string;
  badgeText?: string;
  ctaLabel: string;
  targetCategoryId?: string;
  promoCode?: string;
  imageUrl: string;
  accent: 'green' | 'cream';
  isActive: boolean;
  sortOrder: number;
}

export interface DeliveryBreakdown {
  totalWeightKg: number;
  extraWeightKg: number;
  billableExtraKg: number;
  baseWeightKg: number;
  baseFee: number;
  extraFeePerKg: number;
  extraFeeTotal: number;
  rawFee: number;
  finalFee: number;
  waivedByPromo: boolean;
  explanation: string;
}

export type StorefrontView =
  | { kind: 'home' }
  | { kind: 'category'; categoryId: string }
  | { kind: 'collection'; collection: ProductCollection };

export interface ImageFocalCrop {
  src: string;
  x: number;
  y: number;
  zoom: number;
  alt: string;
}

export interface ProductVariant {
  id: string;
  label: string;
  price: number;
  mrp: number;
}

/**
 * Per-product Admin-manageable buying option configuration.
 * Enables/disables weight presets, custom weight, price-based buying,
 * custom rupee amount, and discrete unit purchasing per vegetable.
 */
export interface ProductBuyingConfig {
  /** Base unit used for pricing and stock tracking */
  baseUnit: UnitType;
  /** Current selling price per 1 baseUnit (e.g. ₹40 per kg, ₹15 per bunch) */
  pricePerUnit: number;
  /** Optional wholesale/mandi purchase cost per 1 baseUnit for profit reports */
  costPrice?: number;
  /** Original MRP per 1 baseUnit */
  mrpPerUnit: number;
  /** Available stock expressed in baseUnit (e.g. 12.5 kg or 25 bunches) */
  availableStock: number;
  /** Which units a customer may pick in this product */
  enabledUnits: UnitType[];

  /** Weight-based buying (only meaningful when baseUnit is kg or g) */
  enableWeightMode: boolean;
  enableCustomWeight: boolean;
  enabledWeightsGrams: number[];

  /** Price-based buying (auto-calculates weight from pricePerUnit) */
  enablePriceMode: boolean;
  enableCustomPrice: boolean;
  enabledPrices: number[];

  /** Discrete unit/count buying (piece, bunch, packet, or whole kg/g) */
  enableUnitMode: boolean;

  /** Default buying mode when opening the product */
  defaultMode: BuyingMode;
  /** Default weight in grams (for weight-based products) */
  defaultWeightGrams?: number;
  /** Default quantity for unit-based products */
  defaultUnitQty?: number;

  minWeightGrams: number;
  minPrice: number;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  hindiName?: string;
  /** Alternative names, Hinglish transliterations, regional names, and common spellings */
  keywords?: string[];
  categoryId: string;
  secondaryCategoryIds?: string[];
  collections: ProductCollection[];
  origin: string;
  harvestNote: string;
  storageTip: string;
  description: string;
  isOrganic?: boolean;
  inStock: boolean;
  isActive: boolean;
  sortOrder: number;
  rating: number;
  image: ImageFocalCrop;
  variants: ProductVariant[];
  defaultVariantId: string;
  buyingConfig: ProductBuyingConfig;
  priceUpdatedAt?: string;
  previousPricePerUnit?: number;
}

export interface Category {
  id: string;
  slug: string;
  label: string;
  shortLabel: string;
  description: string;
  sortOrder: number;
  isActive: boolean;
  iconKey:
    | 'basket'
    | 'leaf'
    | 'sprout'
    | 'carrot'
    | 'sun'
    | 'sparkles';
  image: ImageFocalCrop;
}

export interface CollectionMeta {
  id: ProductCollection;
  title: string;
  subtitle: string;
  badgeText?: string;
}

export type PromotionType =
  | 'todays-best-deals'
  | 'special-vegetable-offers'
  | 'limited-time-deals'
  | 'combo-offers'
  | 'best-seller-discounts'
  | 'weekend-offers'
  | 'seasonal-offers';

export type PromotionDiscountType =
  | 'percent'
  | 'flat'
  | 'fixed-price'
  | 'free-delivery';

export type PromotionLifecycleStatus =
  | 'live'
  | 'scheduled'
  | 'expired'
  | 'paused'
  | 'limit-reached';

export interface ProductDiscountOverride {
  productId: string;
  discountType: 'percent' | 'flat' | 'fixed-price';
  discountValue: number;
}

export interface PromoOffer {
  id: string;
  /** Optional coupon code customers can also apply in the cart (blank for auto-applied deals) */
  code: string;
  /** Campaign category (1 of 7 core VEGIFY promotional groups) */
  type: PromotionType;
  /** Banner heading shown on homepage & offer cards */
  title: string;
  /** Detailed offer description shown on homepage banner & offer drawer */
  subtitle: string;
  /** Uploaded or selected promotional banner image */
  bannerImage?: string;
  /** Call-to-action label for the campaign banner */
  ctaLabel?: string;
  /** Short label shown on matching product cards (e.g. "Weekend Deal", "Combo Offer") */
  productLabel?: string;
  /** Minimum order subtotal (₹) required to unlock coupon/offer */
  minOrder: number;
  discountType: PromotionDiscountType;
  discountValue: number;
  /** Optional maximum ₹ discount cap for percentage offers */
  maxDiscount?: number;
  /** Optional category target (applies offer to all products in category) */
  categoryId?: string;
  /** Optional specific product targets (applies product-specific discount or combo bundle) */
  targetProductIds?: string[];
  /** Optional per-product custom discount overrides inside this offer */
  productOverrides?: ProductDiscountOverride[];
  /** Optional ISO / IST datetime when offer becomes active */
  startAt?: string;
  /** Optional ISO / IST datetime when offer expires */
  endAt?: string;
  /** Total maximum order redemptions allowed (undefined = unlimited) */
  usageLimit?: number;
  /** Maximum times a single customer (by phone) may use this offer */
  perCustomerLimit?: number;
  /** Tracked redemption count incremented when an order uses this offer */
  usedCount?: number;
  /** Whether to showcase banner prominently on customer homepage */
  showOnHomepage?: boolean;
  /** Display priority (lower numbers appear first) */
  priority?: number;
  accent: 'green' | 'cream';
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProductOfferResolution {
  offer: PromoOffer;
  originalPricePerUnit: number;
  discountedPricePerUnit: number;
  savingsPerUnit: number;
  discountPercent: number;
  label: string;
}

export interface DeliveryAddress {
  id: string;
  label: string;
  area: string;
  street: string;
  city: string;
  postalCode: string;
  etaMinutes: number;
  recipientName?: string;
  phone?: string;
}

export interface CartSelectionMeta {
  mode: BuyingMode;
  label: string;
  unit: UnitType;
  /** Exact amount of baseUnit consumed per 1 pack of this cart line */
  quantityInBase: number;
  /** Selling price per 1 pack */
  unitPrice: number;
  /** MRP per 1 pack */
  unitMrp: number;
  /** Exact grams if bought by weight or price */
  grams?: number;
  /** Original rupee amount requested when bought by price */
  requestedAmount?: number;
  /** Optional ID of an auto-applied product offer or combo deal used on this line */
  appliedOfferId?: string;
  /** Optional short label for the applied offer */
  appliedOfferLabel?: string;
}

export interface CartItem {
  key: string;
  productId: string;
  variantId: string;
  quantity: number;
  selection: CartSelectionMeta;
}

export interface CartLineDetail {
  key: string;
  product: Product;
  selection: CartSelectionMeta;
  quantity: number;
  lineTotal: number;
  lineMrp: number;
  lineBaseQty: number;
}

export interface OrderRecord {
  id: string;
  createdAt: string;
  status: OrderStatus;
  whatsappOpenedAt?: string;
  etaMinutes: number;
  items: {
    productId: string;
    name: string;
    hindiName?: string;
    variantLabel: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    weightKg: number;
    image: ImageFocalCrop;
    selection?: CartSelectionMeta;
    snapshotProductName?: string;
    snapshotUnitPrice?: number;
    snapshotQuantity?: number;
    snapshotLineTotal?: number;
    snapshotAt?: string;
    priceLocked?: boolean;
  }[];
  address: DeliveryAddress;
  areaMohalla: string;
  deliveryInstructions?: string;
  paymentMethod: PaymentMethod;
  totalWeightKg: number;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  deliveryBreakdown: DeliveryBreakdown;
  total: number;
  promoCode?: string;
  customerName: string;
  customerPhone: string;
  whatsappMessage: string;
  whatsappUrl: string;
  deliverySlot: DeliverySlot;
  estimatedDeliveryText: string;
  approvalStage?: OrderApprovalStage;
  pendingApprovalDueAt?: string;
  movedToPendingAt?: string;
  approvedAt?: string;
  approvedBy?: string;
  cancellationRequestId?: string;
  cancellationRequestStatus?: CancellationRequestStatus;
  cancellationRequested?: boolean;
  cancellationRequestedAt?: string;
  cancellationReason?: string;
  cancellationCustomerRemarks?: string;
  cancellationAdminRemark?: string;
  cancellationDecidedAt?: string;
  cancellationDecidedBy?: string;
  cancellationNotificationHi?: string;
  cancellationNotificationAt?: string;
  previousOrderStatus?: OrderStatus;
  previousApprovalStage?: OrderApprovalStage;
  cancelledAt?: string;
  cancelledBy?: 'customer' | 'admin';
  customerNotifiedAt?: string;
  statusUpdatedAt?: string;
  idempotencyKey?: string;
  ownerUid?: string;
  placedOutsideHours?: boolean;
  confirmationEligibleAt?: string;
  confirmedAt?: string;
  confirmedPriceSnapshot?: {
    confirmedAtIso: string;
    confirmedBy: string;
    subtotal: number;
    discount: number;
    deliveryFee: number;
    total: number;
    items: Array<{
      productId: string;
      name: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }>;
  };
  priceRevision?: OrderPriceRevision;
  priceRevisionRequestedAt?: string;
  customerPriceApprovalStatus?: CustomerPriceApprovalStatus;
  customerPriceDecisionAt?: string;
  assignedPartnerId?: string;
  assignedPartnerName?: string;
  assignedPartnerDetails?: AssignedPartnerDetails;
  assignedAt?: string;
  partnerAcceptedAt?: string;
  partnerStartedAt?: string;
  deliveredAt?: string;
  deliveryHistory?: Array<{
    at: string;
    actor: string;
    actorRole: 'admin' | 'delivery_partner' | 'customer' | 'system';
    action: string;
    status: string;
    note?: string;
  }>;
}

export type ExpenseCategory =
  | 'delivery'
  | 'packaging'
  | 'transport'
  | 'spoilage'
  | 'marketing'
  | 'operations'
  | 'other';

export interface BusinessExpense {
  id: string;
  /** Date string in YYYY-MM-DD (IST) */
  date: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  note?: string;
  createdAt: string;
}

export type PriceHistorySource =
  | 'bulk-table'
  | 'excel-import'
  | 'quick-op'
  | 'restore'
  | 'product-edit';

export interface PriceHistoryEntry {
  id: string;
  productId: string;
  productName: string;
  hindiName?: string;
  unit: string;
  previousPrice: number;
  newPrice: number;
  previousMrp?: number;
  newMrp?: number;
  changedAtIso: string;
  changedAtMs: number;
  changedBy: string;
  source: PriceHistorySource;
  batchId?: string;
  note?: string;
}

export interface BulkPriceUpdateItem {
  productId: string;
  newPrice: number;
  newMrp?: number;
  source?: PriceHistorySource;
  note?: string;
}

export interface PriceChangeDiff {
  productId: string;
  productName: string;
  hindiName: string;
  categoryId: string;
  categoryLabel: string;
  unit: UnitType;
  previousPrice: number;
  newPrice: number;
  previousMrp: number;
  newMrp: number;
  delta: number;
  deltaPercent: number;
  rowNumber?: number;
  source: PriceHistorySource;
}

export interface BulkPriceInvalidRow {
  rowNumber?: number;
  productId: string;
  productName?: string;
  rawValue: string;
  reason: string;
}

export interface LivePriceDoc {
  productId: string;
  pricePerUnit: number;
  mrpPerUnit: number;
  unit: UnitType;
  updatedAtMs: number;
  updatedBy?: string;
}

export interface DailyPriceSummary {
  totalProducts: number;
  pricesChangedToday: number;
  pricesIncreasedToday: number;
  pricesDecreasedToday: number;
  unchangedToday: number;
  lastUpdatedAtIso: string | null;
  lastUpdatedFormattedIST: string;
}

export interface CartPriceChange {
  productId: string;
  productName: string;
  hindiName?: string;
  selectionLabel: string;
  quantity: number;
  oldUnitPrice: number;
  newUnitPrice: number;
  oldLineTotal: number;
  newLineTotal: number;
  unit: UnitType;
  reason?: string;
}

export interface ToastMessage {
  id: string;
  message: string;
  tone: 'success' | 'info' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}
