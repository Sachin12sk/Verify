import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  CalendarClock,
  Check,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  Scale,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useAppUpdate } from '../context/AppUpdateContext';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import {
  AFTER_HOURS_CONFIRMATION_NOTICE_HI,
} from '../services/businessHours';
import {
  buildDeliverySchedule,
  CANCELLATION_LOCK_NOTICE_HI,
  DELIVERY_TIMING_NOTICE_HI,
  formatISTDateTime,
} from '../services/deliverySchedule';
import { formatRupees } from '../services/pricingEngine';
import { countCustomerOfferUsage } from '../services/promotionEngine';
import {
  buildWhatsAppOrderMessage,
  formatPaymentLabel,
  formatWeightKg,
} from '../services/whatsappOrder';
import {
  AppUpdateRequiredError,
  PriceChangedError,
  storeApi,
} from '../services/apiClient';
import { SavedCustomerAddress } from '../types/customer';
import {
  CartPriceChange,
  DeliverySlot,
  OrderRecord,
  PaymentMethod,
} from '../types/store';
import { FreshImage } from './FreshImage';

type DrawerStep =
  | 'cart'
  | 'auth-gate'
  | 'first-profile'
  | 'checkout'
  | 'invoice'
  | 'confirm-whatsapp';

export const CartDrawer: React.FC = () => {
  const {
    isCartOpen,
    setIsCartOpen,
    cartLines,
    cartCount,
    cartSubtotal,
    productSavings,
    appliedPromo,
    activeCouponOffers,
    promoDiscount,
    totalWeightKg,
    deliveryBreakdown,
    deliveryFee,
    grandTotal,
    updateCartLineQuantity,
    removeCartLine,
    applyPromoCode,
    removePromoCode,
    selectedAddress,
    setActiveProduct,
    placeOrderPersisted,
    syncCartPricesFromServer,
    markOrderWhatsAppOpened,
    setIsOrdersOpen,
    settings,
    schedule,
    businessHours,
    refreshSchedule,
    showToast,
  } = useStore();
  const {
    firebaseUser,
    profile,
    savedAddresses,
    defaultAddress,
    customerOrders,
    signInWithGoogle,
    authLoading,
    profileLoading,
    authError,
    clearAuthError,
    setIsAccountOpen,
    saveProfile,
    saveAddress,
    recordOrderInFirestore,
    markOrderWaInFirestore,
  } = useAuth();
  const {
    isForceUpdateBlocked,
    recheckNow: recheckAppUpdateNow,
    applyServerUpdateRequirement,
  } = useAppUpdate();

  const [step, setStep] = useState<DrawerStep>('cart');
  const [promoInput, setPromoInput] = useState('');
  const [promoFeedback, setPromoFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [areaMohalla, setAreaMohalla] = useState('');
  const [fullAddress, setFullAddress] = useState('');
  const [cityName, setCityName] = useState('');
  const [deliveryInstructions, setDeliveryInstructions] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState<string | null>(null);
  const [saveDetailsToProfile, setSaveDetailsToProfile] = useState(true);
  const [savingFirstProfile, setSavingFirstProfile] = useState(false);
  const [formError, setFormError] = useState('');
  const [pendingPriceChanges, setPendingPriceChanges] = useState<CartPriceChange[]>([]);

  const [preparedOrder, setPreparedOrder] = useState<OrderRecord | null>(null);
  const [whatsappOpened, setWhatsappOpened] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const lastPrefilledUidRef = React.useRef<string | null>(null);

  const isProfileComplete = useMemo(() => {
    if (!firebaseUser) return false;
    const hasAddressDoc = savedAddresses.length > 0;
    const hasName = Boolean(
      (profile?.fullName || defaultAddress?.recipientName || '').trim()
    );
    const hasPhone =
      (
        profile?.mobileNumber ||
        defaultAddress?.mobileNumber ||
        ''
      ).replace(/\D/g, '').length >= 10;
    const hasAddress = Boolean(
      (
        profile?.defaultAddress ||
        defaultAddress?.fullAddress ||
        ''
      ).trim()
    );
    const hasArea = Boolean(
      (
        profile?.areaMohalla ||
        defaultAddress?.areaMohalla ||
        ''
      ).trim()
    );
    return hasName && hasPhone && (hasAddressDoc || (hasAddress && hasArea));
  }, [firebaseUser, profile, savedAddresses.length, defaultAddress]);

  // Immediately clear all personal checkout fields on logout or account switch
  useEffect(() => {
    const uid = firebaseUser?.uid ?? null;
    if (lastPrefilledUidRef.current !== uid) {
      setCustomerName('');
      setCustomerPhone('');
      setAreaMohalla('');
      setFullAddress('');
      setCityName('');
      setDeliveryInstructions('');
      setSelectedSavedAddressId(null);
      setPreparedOrder(null);
      setFormError('');
      setStep((prev) =>
        prev === 'first-profile' ||
        prev === 'checkout' ||
        prev === 'invoice' ||
        prev === 'confirm-whatsapp'
          ? 'cart'
          : prev
      );
      lastPrefilledUidRef.current = uid;
    }
  }, [firebaseUser?.uid]);

  // After Google Sign-In finishes inside auth-gate, wait for Firestore profile load and route automatically
  useEffect(() => {
    if (step !== 'auth-gate' || !firebaseUser || profileLoading) return;
    setFormError('');
    setStep(isProfileComplete ? 'checkout' : 'first-profile');
  }, [step, firebaseUser, profileLoading, isProfileComplete]);

  // Clear stale saved address selection if the customer deletes that address
  useEffect(() => {
    if (
      selectedSavedAddressId &&
      !savedAddresses.some((a) => a.id === selectedSavedAddressId)
    ) {
      setSelectedSavedAddressId(null);
    }
  }, [savedAddresses, selectedSavedAddressId]);

  // Auto-fill checkout fields from the signed-in customer's private profile / default address
  useEffect(() => {
    if (!firebaseUser) return;
    if (defaultAddress && !selectedSavedAddressId) {
      setSelectedSavedAddressId(defaultAddress.id);
      setCustomerName((prev) => prev || defaultAddress.recipientName || profile?.fullName || firebaseUser.displayName || '');
      setCustomerPhone((prev) => prev || defaultAddress.mobileNumber || profile?.mobileNumber || '');
      setAreaMohalla((prev) => prev || defaultAddress.areaMohalla);
      setFullAddress((prev) => prev || defaultAddress.fullAddress);
      setCityName((prev) => prev || defaultAddress.city);
      return;
    }
    if (profile) {
      setCustomerName((prev) => prev || profile.fullName || firebaseUser.displayName || '');
      setCustomerPhone((prev) => prev || profile.mobileNumber || '');
      setAreaMohalla((prev) => prev || profile.areaMohalla || '');
      setFullAddress((prev) => prev || profile.defaultAddress || '');
      setCityName((prev) => prev || profile.city || '');
    }
  }, [firebaseUser, profile, defaultAddress, selectedSavedAddressId]);

  const applySavedAddress = (addr: SavedCustomerAddress) => {
    setSelectedSavedAddressId(addr.id);
    if (addr.recipientName) setCustomerName(addr.recipientName);
    if (addr.mobileNumber) setCustomerPhone(addr.mobileNumber);
    setAreaMohalla(addr.areaMohalla);
    setFullAddress(addr.fullAddress);
    setCityName(addr.city);
    setFormError('');
  };

  // Sync live IST slot defaults when drawer opens
  useEffect(() => {
    if (!isCartOpen) {
      setStep((prev) => (prev === 'confirm-whatsapp' ? 'cart' : prev));
      setPromoFeedback(null);
      setFormError('');
      setCopiedMessage(false);
      return;
    }
    refreshSchedule();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCartOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isCartOpen, setIsCartOpen, refreshSchedule]);

  // Ensure selectedSlotId always points to an available slot
  const selectedSlot: DeliverySlot | null = useMemo(() => {
    const match = schedule.slots.find(
      (s) => s.id === selectedSlotId && s.available
    );
    return match ?? schedule.defaultSlot;
  }, [schedule.slots, schedule.defaultSlot, selectedSlotId]);

  useEffect(() => {
    if (selectedSlot && selectedSlot.id !== selectedSlotId) {
      setSelectedSlotId(selectedSlot.id);
    }
  }, [selectedSlot, selectedSlotId]);

  // Group slots for crisp scanning
  const groupedSlots = useMemo(() => {
    const groups: Array<{ key: string; label: string; items: DeliverySlot[] }> =
      [];
    const express = schedule.slots.filter((s) => s.kind === 'express');
    if (express.length > 0) {
      groups.push({ key: 'express', label: 'Express delivery', items: express });
    }
    const dayMap = new Map<string, { label: string; items: DeliverySlot[] }>();
    schedule.slots
      .filter((s) => s.kind === 'scheduled')
      .forEach((slot) => {
        const existing = dayMap.get(slot.dateKey);
        if (existing) {
          existing.items.push(slot);
        } else {
          dayMap.set(slot.dateKey, { label: slot.dayLabel, items: [slot] });
        }
      });
    dayMap.forEach((val, key) => groups.push({ key, label: val.label, items: val.items }));
    return groups;
  }, [schedule.slots]);

  if (!isCartOpen) return null;

  const handlePromoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = applyPromoCode(promoInput);
    setPromoFeedback(res);
    if (res.ok) setPromoInput('');
  };

  const handleProceedToCheckout = () => {
    clearAuthError();
    setFormError('');
    if (!firebaseUser) {
      setStep('auth-gate');
      return;
    }
    if (profileLoading) {
      setStep('auth-gate');
      return;
    }
    setStep(isProfileComplete ? 'checkout' : 'first-profile');
  };

  const handleSaveFirstProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setStep('auth-gate');
      return;
    }
    const name = customerName.trim();
    const digits = customerPhone.replace(/\D/g, '').slice(-10);
    const area = areaMohalla.trim();
    const addr = fullAddress.trim();
    const city = cityName.trim() || selectedAddress.city;
    if (!name) {
      setFormError('Please enter your full name.');
      return;
    }
    if (digits.length < 10) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!area) {
      setFormError('Please enter your Area / Mohalla.');
      return;
    }
    if (!addr) {
      setFormError('Please enter your full delivery address.');
      return;
    }
    setFormError('');
    setSavingFirstProfile(true);
    try {
      await saveProfile({
        fullName: name,
        mobileNumber: digits,
        defaultAddressId: profile?.defaultAddressId,
        defaultAddress: addr,
        areaMohalla: area,
        city,
        gpsLat: profile?.gpsLat,
        gpsLng: profile?.gpsLng,
      });
      const newAddrId = await saveAddress({
        label: 'Home',
        recipientName: name,
        mobileNumber: digits,
        fullAddress: addr,
        areaMohalla: area,
        city,
        isDefault: true,
      });
      setSelectedSavedAddressId(newAddrId);
      setCityName(city);
      showToast('Profile saved securely to your Google account', 'success');
      setStep('checkout');
    } catch {
      setFormError('Could not save your profile right now. Please try again.');
    } finally {
      setSavingFirstProfile(false);
    }
  };

  const handleReviewInvoice = (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setStep('auth-gate');
      return;
    }
    if (!customerName.trim()) {
      setFormError('Please enter your full name.');
      return;
    }
    const digits = customerPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      setFormError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!areaMohalla.trim()) {
      setFormError('Please enter your Area / Mohalla.');
      return;
    }
    if (!fullAddress.trim()) {
      setFormError('Please enter your full delivery address.');
      return;
    }
    if (!selectedSlot || !selectedSlot.available) {
      setFormError('Please choose an available IST delivery slot.');
      return;
    }
    if (
      appliedPromo &&
      appliedPromo.perCustomerLimit &&
      appliedPromo.perCustomerLimit > 0
    ) {
      const used = countCustomerOfferUsage(
        customerOrders,
        appliedPromo.code,
        digits
      );
      if (used >= appliedPromo.perCustomerLimit) {
        setFormError(
          `You have already used ${appliedPromo.code} the maximum (${appliedPromo.perCustomerLimit}) times. Please remove the promo code to continue.`
        );
        return;
      }
    }
    setFormError('');
    setStep('invoice');
  };

  const handleConfirmPrepareOrder = async () => {
    if (isPlacingOrder) return;
    if (!firebaseUser) {
      setStep('auth-gate');
      return;
    }
    refreshSchedule();
    const freshSchedule = buildDeliverySchedule(settings, new Date());
    const validSlot =
      freshSchedule.slots.find((s) => s.id === selectedSlot?.id && s.available) ??
      freshSchedule.defaultSlot;
    if (!validSlot) {
      showToast('No delivery slots are currently available. Please try again.', 'error');
      setStep('checkout');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showToast(
        'You are offline. Please reconnect to verify live prices & stock before confirming your order.',
        'error'
      );
      return;
    }
    const digits = customerPhone.replace(/\D/g, '').slice(-10);
    setIsPlacingOrder(true);
    try {
      // Security Gate: re-check Android app version before confirming any new order
      const updateCheck = await recheckAppUpdateNow();
      if (updateCheck.isBlocked) {
        showToast(
          'VEGIFY ऐप अपडेट करना जरूरी है। जब तक आप ऐप अपडेट नहीं करेंगे, नया ऑर्डर कन्फर्म नहीं होगा।',
          'error'
        );
        return;
      }

      // Pre-confirm authoritative server prices & stock before creating an order
      const checkPayload = cartLines.map((line) => ({
        productId: line.product.id,
        name: line.product.name,
        hindiName: line.product.hindiName,
        variantLabel: line.selection.label,
        quantity: line.quantity,
        unitPrice: line.selection.unitPrice,
        selection: line.selection,
      }));
      let priceCheck;
      try {
        priceCheck = await storeApi.validateOrderPrices(checkPayload);
      } catch {
        showToast(
          'Unable to verify current vegetable prices right now. Please check your connection and try again.',
          'error'
        );
        return;
      }
      if (!priceCheck.valid && priceCheck.changes.length > 0) {
        setPendingPriceChanges(priceCheck.changes);
        showToast(
          'Vegetable prices updated while you were shopping. Please confirm the updated total.',
          'info'
        );
        return;
      }
      if (priceCheck.stockValid === false && priceCheck.shortages && priceCheck.shortages.length > 0) {
        const first = priceCheck.shortages[0];
        showToast(
          `${first.productName}: ${first.reason} Please update your cart before confirming.`,
          'error'
        );
        return;
      }

      const order = await placeOrderPersisted({
        customerName: customerName.trim(),
        customerPhone: digits,
        fullAddress: fullAddress.trim(),
        areaMohalla: areaMohalla.trim(),
        deliveryInstructions: deliveryInstructions.trim() || undefined,
        paymentMethod,
        deliverySlot: validSlot,
      });

      if (firebaseUser) {
        // Store private copy under customers/{uid}/orders/{orderId}
        recordOrderInFirestore(order).catch(() => {
          showToast('Order saved for store, but cloud history sync had a hiccup.', 'info');
        });

        // Optionally persist updated profile/address back to Firestore
        if (saveDetailsToProfile) {
          const cleanCity = cityName.trim() || profile?.city || selectedAddress.city;
          saveProfile({
            fullName: customerName.trim(),
            mobileNumber: digits,
            defaultAddressId: selectedSavedAddressId ?? profile?.defaultAddressId,
            defaultAddress: fullAddress.trim(),
            areaMohalla: areaMohalla.trim(),
            city: cleanCity,
            gpsLat: profile?.gpsLat,
            gpsLng: profile?.gpsLng,
          }).catch(() => {});

          if (savedAddresses.length === 0) {
            saveAddress({
              label: 'Home',
              recipientName: customerName.trim(),
              mobileNumber: digits,
              fullAddress: fullAddress.trim(),
              areaMohalla: areaMohalla.trim(),
              city: cleanCity,
              isDefault: true,
            }).catch(() => {});
          }
        }
      }

      setPendingPriceChanges([]);
      setPreparedOrder(order);
      setWhatsappOpened(false);
      setCopiedMessage(false);
      setStep('confirm-whatsapp');
    } catch (err) {
      if (err instanceof AppUpdateRequiredError) {
        applyServerUpdateRequirement(err.updateConfig);
        showToast(
          err.message ||
            'VEGIFY ऐप अपडेट करना जरूरी है। कृपया ऐप अपडेट करें।',
          'error'
        );
        return;
      }
      if (err instanceof PriceChangedError && err.changes.length > 0) {
        setPendingPriceChanges(err.changes);
        showToast(
          'Prices changed just now. Please review and confirm the updated total.',
          'info'
        );
        return;
      }
      showToast('Could not prepare your order. Please try again.', 'error');
    } finally {
      setIsPlacingOrder(false);
    }
  };

  const handleAcceptUpdatedPrices = () => {
    if (pendingPriceChanges.length === 0) return;
    syncCartPricesFromServer(pendingPriceChanges);
    setPendingPriceChanges([]);
    showToast(
      'Cart updated with the latest market prices. Review your updated total and confirm.',
      'success'
    );
  };

  const handleCopyMessage = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessage(true);
      showToast('Order message copied to clipboard', 'success');
      window.setTimeout(() => setCopiedMessage(false), 2000);
    } catch {
      showToast('Could not copy automatically — please select the text', 'info');
    }
  };

  const handleBack = () => {
    setFormError('');
    clearAuthError();
    if (step === 'auth-gate' || step === 'first-profile' || step === 'checkout') {
      setStep('cart');
    } else if (step === 'invoice') {
      setStep('checkout');
    }
  };

  const invoicePreviewMessage =
    step === 'invoice' && selectedSlot
      ? buildWhatsAppOrderMessage({
          orderId: 'PREVIEW',
          createdAtIso: new Date().toISOString(),
          customerName: customerName.trim(),
          customerPhone: customerPhone.replace(/\D/g, '').slice(-10),
          fullAddress: fullAddress.trim(),
          areaMohalla: areaMohalla.trim(),
          deliveryInstructions: deliveryInstructions.trim() || undefined,
          paymentMethod,
          lines: cartLines,
          subtotal: cartSubtotal,
          discount: promoDiscount,
          promoCode: appliedPromo?.code,
          deliveryBreakdown,
          grandTotal,
          settings,
          deliverySlot: selectedSlot,
          estimatedDeliveryText: selectedSlot.shortLabel,
        })
      : '';

  const headerTitle =
    step === 'cart'
      ? 'Your basket'
      : step === 'auth-gate'
        ? 'Sign in to checkout'
        : step === 'first-profile'
          ? 'Complete your profile'
          : step === 'checkout'
            ? 'Delivery & slot'
            : step === 'invoice'
              ? 'Review invoice'
              : 'Confirm & send order';

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#132219]/45 backdrop-blur-xs animate-fade-in"
      onClick={() => setIsCartOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart and WhatsApp checkout"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] h-dvh flex flex-col bg-[#FCFCFA] shadow-2xl border-l border-[#E6E1D3] animate-slide-left"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 pt-safe min-h-[60px] border-b border-[#E6E1D3] shrink-0 bg-white">
          <div className="flex items-center gap-2.5">
            {(step === 'auth-gate' ||
              step === 'first-profile' ||
              step === 'checkout' ||
              step === 'invoice') && (
              <button
                type="button"
                onClick={handleBack}
                aria-label="Go back"
                className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[#F5F3EB] text-[#132219] cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <h2 className="font-display text-[18px] font-bold text-[#132219]">
              {headerTitle}
            </h2>
            {step === 'cart' && cartCount > 0 && (
              <span className="text-[13px] font-medium text-[#526058] tabular-nums">
                ({cartCount} {cartCount === 1 ? 'item' : 'items'})
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setIsCartOpen(false)}
            aria-label="Close cart"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5F3EB] text-[#526058] hover:text-[#132219] hover:bg-[#ECE8DA] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* STEP 4: Honest WhatsApp Confirmation Screen (BEFORE opening WhatsApp) */}
        {step === 'confirm-whatsapp' && preparedOrder ? (
          <>
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-5 space-y-4">
              {(() => {
                const isAfterHoursOrder =
                  preparedOrder.status === 'Awaiting Confirmation' ||
                  Boolean(preparedOrder.placedOutsideHours);
                return (
                  <div
                    className={`rounded-2xl border p-4 text-center ${
                      isAfterHoursOrder
                        ? 'bg-[#FEF3C7] border-[#FCD34D]'
                        : 'bg-[#E9F4EE] border-[#D3E8DC]'
                    }`}
                  >
                    <span
                      className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white mb-2.5 shadow-xs ${
                        isAfterHoursOrder ? 'text-[#B45309]' : 'text-[#157A45]'
                      }`}
                    >
                      {isAfterHoursOrder ? (
                        <Clock className="h-6 w-6" strokeWidth={2} />
                      ) : (
                        <MessageCircle className="h-6 w-6" strokeWidth={2} />
                      )}
                    </span>
                    <div
                      className={`text-[11px] font-bold uppercase tracking-wider ${
                        isAfterHoursOrder ? 'text-[#92400E]' : 'text-[#0F5C33]'
                      }`}
                    >
                      Status: {preparedOrder.status}
                      {whatsappOpened
                        ? ' · WhatsApp opened'
                        : ' · WhatsApp not sent'}
                    </div>
                    <h3 className="font-display text-[20px] font-bold text-[#132219] mt-0.5 tabular-nums">
                      Order {preparedOrder.id} saved
                    </h3>
                    {isAfterHoursOrder ? (
                      <p className="text-[13px] font-semibold text-[#78350F] mt-2 leading-relaxed bg-white/75 rounded-xl px-3 py-2.5 border border-[#FCD34D]">
                        {AFTER_HOURS_CONFIRMATION_NOTICE_HI}
                      </p>
                    ) : (
                      <p className="text-[13px] text-[#435249] mt-1 leading-relaxed">
                        {whatsappOpened
                          ? `WhatsApp was opened for ${settings.whatsappDisplayNumber}. Please wait for the store to confirm your order.`
                          : `Tap below to open WhatsApp and send your formatted order to ${settings.whatsappDisplayNumber}.`}
                      </p>
                    )}
                    {isAfterHoursOrder && (
                      <p className="text-[11.5px] text-[#92400E] mt-2 leading-relaxed">
                        {whatsappOpened
                          ? `WhatsApp was opened for ${settings.whatsappDisplayNumber}. Our team will review your order after 9:00 AM IST.`
                          : `You can still send this order on WhatsApp (${settings.whatsappDisplayNumber}) now. It will NOT be marked Confirmed until reviewed after 9:00 AM IST.`}
                      </p>
                    )}
                  </div>
                );
              })()}

              {/* Delivery Timing & Cancellation Notices */}
              <div className="rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-3.5 space-y-1.5 text-[12px] text-[#2C3A32]">
                <div className="flex items-start gap-2">
                  <Clock className="h-4 w-4 text-[#157A45] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-[#132219]">
                      {preparedOrder.estimatedDeliveryText}
                    </div>
                    {preparedOrder.deliverySlot.kind === 'express' && (
                      <div className="text-[#157A45] mt-0.5">
                        {DELIVERY_TIMING_NOTICE_HI}
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-[11px] text-[#526058] pt-1.5 border-t border-[#E6E1D3]">
                  {CANCELLATION_LOCK_NOTICE_HI}
                </div>
              </div>

              <div className="rounded-2xl bg-[#FFF8EB] border border-[#F2DFB6] p-3.5 flex items-start gap-2.5 text-[12px] text-[#7A4B0E] leading-relaxed">
                <Info className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Opening WhatsApp does <strong>not</strong> confirm acceptance in the store system. Send the pre-filled message so our team can verify stock and accept your order.
                </span>
              </div>

              {/* Quick Summary */}
              <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-2 text-[13px]">
                <div className="flex justify-between">
                  <span className="text-[#526058]">WhatsApp recipient</span>
                  <span className="font-semibold text-[#132219] tabular-nums">
                    {settings.whatsappDisplayNumber}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#526058]">Total weight</span>
                  <span className="font-semibold text-[#132219] tabular-nums">
                    {formatWeightKg(preparedOrder.totalWeightKg)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#526058]">Delivery charge</span>
                  <span className="font-semibold text-[#132219] tabular-nums">
                    {preparedOrder.deliveryFee === 0
                      ? 'Free'
                      : formatRupees(preparedOrder.deliveryFee)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#EFECE2] tabular-nums">
                  <span className="font-semibold text-[#132219]">
                    Final payable
                  </span>
                  <span className="font-display text-[16px] font-bold text-[#157A45]">
                    {formatRupees(preparedOrder.total)}
                  </span>
                </div>
              </div>

              {/* Message Preview */}
              <div className="rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#132219]">
                    Pre-filled WhatsApp message
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyMessage(preparedOrder.whatsappMessage)
                    }
                    className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#157A45] hover:underline cursor-pointer"
                  >
                    {copiedMessage ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy text
                      </>
                    )}
                  </button>
                </div>
                <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-white border border-[#E6E1D3] p-3 text-[11px] leading-relaxed text-[#2C3A32] font-sans">
                  {preparedOrder.whatsappMessage}
                </pre>
              </div>
            </div>

            <div className="p-4 border-t border-[#E6E1D3] bg-white pb-safe shrink-0 space-y-2">
              <a
                href={preparedOrder.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  markOrderWhatsAppOpened(preparedOrder.id);
                  if (firebaseUser) {
                    markOrderWaInFirestore(preparedOrder.id);
                  }
                  setWhatsappOpened(true);
                }}
                className="w-full h-12 rounded-xl bg-[#157A45] text-white text-[14px] font-semibold hover:bg-[#0F5C33] transition-colors flex items-center justify-center gap-2 shadow-sm shadow-[#157A45]/20"
              >
                <MessageCircle className="h-4 w-4" strokeWidth={2.2} />
                Open WhatsApp & send order
                <ExternalLink className="h-3.5 w-3.5 opacity-80" />
              </a>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsCartOpen(false);
                    setIsOrdersOpen(true);
                  }}
                  className="h-11 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] text-[#132219] text-[13px] font-semibold hover:bg-[#ECE8DA] transition-colors cursor-pointer"
                >
                  View in Orders
                </button>
                <button
                  type="button"
                  onClick={() => setIsCartOpen(false)}
                  className="h-11 rounded-xl bg-white border border-[#E6E1D3] text-[#526058] text-[13px] font-semibold hover:text-[#132219] transition-colors cursor-pointer"
                >
                  Continue shopping
                </button>
              </div>
            </div>
          </>
        ) : cartLines.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] text-[#157A45] mb-4">
              <ShoppingBag className="h-8 w-8" strokeWidth={1.7} />
            </span>
            <h3 className="font-display text-[19px] font-bold text-[#132219]">
              Your basket is empty
            </h3>
            <p className="text-[14px] text-[#526058] mt-1 max-w-xs mb-6">
              Operating hours: {schedule.operatingHoursLabel}. Delivery starts at{' '}
              {formatRupees(settings.deliveryBaseFee)} up to{' '}
              {settings.deliveryBaseWeightKg} kg.
            </p>
            <button
              type="button"
              onClick={() => setIsCartOpen(false)}
              className="h-11 px-6 rounded-xl bg-[#157A45] text-white text-[14px] font-semibold hover:bg-[#0F5C33] transition-colors cursor-pointer"
            >
              Browse fresh produce
            </button>
          </div>
        ) : step === 'cart' ? (
          /* STEP 1: Basket & Automatic Weight Billing */
          <>
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-4">
              {/* Weight-based Delivery & IST Schedule Bar */}
              <div className="rounded-2xl bg-[#E9F4EE] border border-[#D3E8DC] p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-[#0F5C33]">
                  <span className="inline-flex items-center gap-1.5">
                    <Truck className="h-4 w-4 shrink-0" strokeWidth={2} />
                    Delivery fee:{' '}
                    {deliveryFee === 0 ? 'Free' : formatRupees(deliveryFee)}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums text-[12px]">
                    <Scale className="h-3.5 w-3.5" />
                    {formatWeightKg(totalWeightKg)}
                  </span>
                </div>
                <p className="text-[12px] text-[#157A45] leading-snug">
                  {deliveryBreakdown.explanation} · Base:{' '}
                  {formatRupees(settings.deliveryBaseFee)} up to{' '}
                  {settings.deliveryBaseWeightKg} kg, +
                  {formatRupees(settings.deliveryExtraFeePerKg)} per extra kg
                </p>
                <div className="flex items-start gap-1.5 pt-1.5 border-t border-[#CBE5D6] text-[12px] text-[#0F5C33]">
                  <Clock className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">
                      {schedule.sameDayExpressAvailable
                        ? DELIVERY_TIMING_NOTICE_HI
                        : schedule.estimatedSummary}
                    </div>
                    <div className="text-[11px] text-[#157A45]">
                      Hours: {schedule.operatingHoursLabel} · Now:{' '}
                      {schedule.nowFormattedIST}
                    </div>
                  </div>
                </div>
              </div>

              {/* Cart Items */}
              <div className="rounded-2xl bg-white border border-[#E6E1D3] divide-y divide-[#EFECE2]">
                {cartLines.map(
                  ({ key, product, selection, quantity, lineTotal, lineMrp }) => (
                    <div key={key} className="flex items-start gap-3 p-3">
                      <FreshImage
                        image={product.image}
                        className="h-16 w-16 rounded-xl shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-[13px] font-semibold text-[#132219] truncate">
                          {product.name}
                          {product.hindiName && (
                            <span className="text-[#526058] font-normal ml-1">
                              ({product.hindiName})
                            </span>
                          )}
                        </div>
                        <div className="text-[12px] text-[#526058] tabular-nums mt-0.5">
                          {selection.label}
                          {selection.mode === 'price' && ' · By price'}
                        </div>
                        <div className="flex items-center gap-2 mt-1.5 tabular-nums">
                          <span className="text-[14px] font-bold text-[#132219]">
                            {formatRupees(lineTotal)}
                          </span>
                          {lineMrp > lineTotal + 0.01 && (
                            <span className="text-[11px] text-[#738079] line-through">
                              {formatRupees(lineMrp)}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setIsCartOpen(false);
                            setActiveProduct(product);
                          }}
                          className="text-[11px] font-semibold text-[#157A45] hover:underline mt-1 cursor-pointer"
                        >
                          Change weight / option
                        </button>
                      </div>

                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <div className="inline-flex items-center h-8 rounded-lg bg-[#157A45] text-white overflow-hidden">
                          <button
                            type="button"
                            onClick={() =>
                              updateCartLineQuantity(key, quantity - 1)
                            }
                            aria-label={`Decrease ${product.name}`}
                            className="flex h-full w-7 items-center justify-center hover:bg-[#0F5C33] cursor-pointer"
                          >
                            <Minus className="h-3 w-3" strokeWidth={2.5} />
                          </button>
                          <span className="w-6 text-center text-[12px] font-bold tabular-nums">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateCartLineQuantity(key, quantity + 1)
                            }
                            aria-label={`Increase ${product.name}`}
                            className="flex h-full w-7 items-center justify-center hover:bg-[#0F5C33] cursor-pointer"
                          >
                            <Plus className="h-3 w-3" strokeWidth={2.5} />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeCartLine(key)}
                          className="inline-flex items-center gap-1 text-[11px] text-[#66736C] hover:text-[#B42318] transition-colors cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                          Remove
                        </button>
                      </div>
                    </div>
                  )
                )}
              </div>

              {/* Promo Code */}
              <div className="rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-3.5">
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#132219] mb-2">
                  <Tag className="h-3.5 w-3.5 text-[#157A45]" strokeWidth={2.2} />
                  <span>Promo code</span>
                </div>

                {appliedPromo ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-white border border-[#D3E8DC] px-3 py-2">
                    <div>
                      <div className="text-[13px] font-bold text-[#157A45]">
                        {appliedPromo.code} applied
                      </div>
                      <div className="text-[11px] text-[#526058]">
                        {appliedPromo.title}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={removePromoCode}
                      className="text-[12px] font-semibold text-[#526058] hover:text-[#132219] cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <>
                    <form onSubmit={handlePromoSubmit} className="flex gap-2">
                      <input
                        type="text"
                        value={promoInput}
                        onChange={(e) => {
                          setPromoInput(e.target.value.toUpperCase());
                          setPromoFeedback(null);
                        }}
                        placeholder="Enter FRESH25"
                        className="flex-1 h-9 rounded-xl border border-[#DFD9C7] bg-white px-3 text-[13px] text-[#132219] placeholder:text-[#738079] focus:border-[#157A45] focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="h-9 px-4 rounded-xl bg-[#132219] text-white text-[12px] font-semibold hover:bg-[#157A45] transition-colors cursor-pointer"
                      >
                        Apply
                      </button>
                    </form>
                    {promoFeedback && (
                      <p
                        className={`text-[12px] mt-1.5 ${
                          promoFeedback.ok ? 'text-[#157A45]' : 'text-[#B26510]'
                        }`}
                      >
                        {promoFeedback.message}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {activeCouponOffers.map((offer) => (
                        <button
                          key={offer.id}
                          type="button"
                          onClick={() => {
                            const res = applyPromoCode(offer.code);
                            setPromoFeedback(res);
                          }}
                          className="text-[11px] font-semibold text-[#157A45] bg-white border border-[#DFD9C7] rounded-lg px-2 py-1 hover:border-[#157A45] transition-colors cursor-pointer"
                        >
                          Use {offer.code}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {/* Automatic Bill Summary */}
              <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-2 text-[13px]">
                <h3 className="font-display text-[14px] font-bold text-[#132219] mb-2">
                  Automatic bill summary
                </h3>
                <div className="flex justify-between text-[#526058] tabular-nums">
                  <span>Total vegetable weight</span>
                  <span className="text-[#132219] font-medium">
                    {formatWeightKg(totalWeightKg)}
                  </span>
                </div>
                <div className="flex justify-between text-[#526058] tabular-nums">
                  <span>Subtotal</span>
                  <span className="text-[#132219] font-medium">
                    {formatRupees(cartSubtotal)}
                  </span>
                </div>
                {productSavings > 0 && (
                  <div className="flex justify-between text-[#157A45] tabular-nums">
                    <span>Market savings</span>
                    <span className="font-semibold">
                      −{formatRupees(productSavings)}
                    </span>
                  </div>
                )}
                {promoDiscount > 0 && (
                  <div className="flex justify-between text-[#157A45] tabular-nums">
                    <span>Promo ({appliedPromo?.code})</span>
                    <span className="font-semibold">
                      −{formatRupees(promoDiscount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-3 text-[#526058] tabular-nums">
                  <div>
                    <span>Delivery charge</span>
                    <div className="text-[11px] text-[#738079]">
                      {deliveryBreakdown.explanation}
                    </div>
                  </div>
                  <span
                    className={
                      deliveryFee === 0
                        ? 'font-semibold text-[#157A45] shrink-0'
                        : 'text-[#132219] font-medium shrink-0'
                    }
                  >
                    {deliveryFee === 0 ? 'Free' : formatRupees(deliveryFee)}
                  </span>
                </div>
                <div className="flex justify-between pt-2.5 mt-1 border-t border-[#E6E1D3] tabular-nums">
                  <span className="font-semibold text-[#132219]">
                    Final payable amount
                  </span>
                  <span className="font-display text-[17px] font-bold text-[#132219]">
                    {formatRupees(grandTotal)}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-[#E6E1D3] bg-white pb-safe shrink-0">
              <button
                type="button"
                onClick={handleProceedToCheckout}
                className="w-full flex items-center justify-between h-12 px-5 rounded-xl bg-[#157A45] text-white font-semibold hover:bg-[#0F5C33] active:scale-[0.99] transition-all cursor-pointer shadow-sm shadow-[#157A45]/20"
              >
                <span className="tabular-nums font-display text-[16px] font-bold">
                  {formatRupees(grandTotal)}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[14px]">
                  {firebaseUser ? 'Choose slot & checkout' : 'Sign in to checkout'}
                  <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
                </span>
              </button>
              {!firebaseUser && (
                <p className="text-[11px] text-[#526058] text-center mt-2">
                  Your {cartCount} {cartCount === 1 ? 'item' : 'items'} stay saved while you sign in with Google.
                </p>
              )}
            </div>
          </>
        ) : step === 'auth-gate' ? (
          /* STEP 1B: Mandatory Google Sign-In Gate (Guest Cart Preserved) */
          <div className="flex-1 flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-8 flex flex-col items-center justify-center text-center space-y-5">
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E9F4EE] border border-[#CBE5D6] text-[#157A45]">
                <ShieldCheck className="h-8 w-8" strokeWidth={1.9} />
              </span>

              <div className="space-y-1.5 max-w-xs">
                <h3 className="font-display text-[21px] font-bold text-[#132219]">
                  Sign in with Google to checkout
                </h3>
                <p className="text-[13px] text-[#526058] leading-relaxed">
                  Your shopping basket stays saved during login. Each Google account gets its own private profile, saved addresses, and order history.
                </p>
              </div>

              <div className="w-full max-w-xs rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-3.5 text-left space-y-1.5">
                <div className="flex items-center justify-between text-[12px] text-[#526058]">
                  <span>Saved guest basket</span>
                  <span className="font-semibold text-[#132219] tabular-nums">
                    {cartCount} {cartCount === 1 ? 'item' : 'items'}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[13px] font-bold text-[#132219] tabular-nums">
                  <span>Order total</span>
                  <span className="text-[#157A45]">{formatRupees(grandTotal)}</span>
                </div>
                {appliedPromo && (
                  <div className="text-[11px] font-medium text-[#157A45]">
                    Promo {appliedPromo.code} preserved
                  </div>
                )}
              </div>

              {(authError || formError) && (
                <p className="w-full max-w-xs text-[12px] font-medium text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] rounded-xl px-3 py-2">
                  {formError || authError}
                </p>
              )}

              {firebaseUser && profileLoading ? (
                <div className="flex items-center gap-2 text-[13px] font-medium text-[#157A45]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Restoring your private profile...
                </div>
              ) : (
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={async () => {
                    setFormError('');
                    clearAuthError();
                    const ok = await signInWithGoogle();
                    if (ok) {
                      showToast('Signed in — your basket is ready!', 'success');
                    }
                  }}
                  className="w-full max-w-xs h-12 rounded-xl bg-[#157A45] text-white text-[14px] font-semibold hover:bg-[#0F5C33] disabled:opacity-70 transition-colors flex items-center justify-center gap-2.5 cursor-pointer shadow-sm shadow-[#157A45]/20"
                >
                  {authLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#157A45] text-[12px] font-bold">
                      G
                    </span>
                  )}
                  {authLoading ? 'Signing in...' : 'Continue with Google'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setStep('cart')}
                className="text-[13px] font-semibold text-[#526058] hover:text-[#132219] cursor-pointer"
              >
                Back to basket
              </button>
            </div>
          </div>
        ) : step === 'first-profile' && firebaseUser ? (
          /* STEP 1C: First-Time Customer Profile Setup */
          <form
            onSubmit={handleSaveFirstProfile}
            className="flex-1 flex flex-col min-h-0"
          >
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-5 space-y-4">
              <div className="rounded-2xl bg-[#E9F4EE] border border-[#CBE5D6] p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#0F5C33]">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  Welcome to VEGIFY!
                </div>
                <p className="text-[12px] text-[#157A45] leading-snug">
                  Enter your name, mobile number, and delivery address once. We&apos;ll save it privately to your Google account and prefill every future checkout automatically.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                    Google account (private)
                  </label>
                  <input
                    type="email"
                    readOnly
                    value={firebaseUser.email || ''}
                    className="w-full h-11 rounded-xl border border-[#EFECE2] bg-[#F5F3EB] px-3.5 text-[13px] text-[#526058]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="first-name"
                    className="block text-[12px] font-semibold text-[#526058] mb-1"
                  >
                    Full name *
                  </label>
                  <input
                    id="first-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                  />
                </div>
                <div>
                  <label
                    htmlFor="first-phone"
                    className="block text-[12px] font-semibold text-[#526058] mb-1"
                  >
                    Mobile number *
                  </label>
                  <input
                    id="first-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="first-area"
                      className="block text-[12px] font-semibold text-[#526058] mb-1"
                    >
                      Area / Mohalla *
                    </label>
                    <input
                      id="first-area"
                      type="text"
                      required
                      value={areaMohalla}
                      onChange={(e) => setAreaMohalla(e.target.value)}
                      placeholder="e.g. Civil Lines"
                      className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="first-city"
                      className="block text-[12px] font-semibold text-[#526058] mb-1"
                    >
                      City *
                    </label>
                    <input
                      id="first-city"
                      type="text"
                      required
                      value={cityName}
                      onChange={(e) => setCityName(e.target.value)}
                      placeholder="Your city"
                      className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="first-address"
                    className="block text-[12px] font-semibold text-[#526058] mb-1"
                  >
                    Full delivery address *
                  </label>
                  <textarea
                    id="first-address"
                    rows={2}
                    autoComplete="street-address"
                    required
                    value={fullAddress}
                    onChange={(e) => setFullAddress(e.target.value)}
                    placeholder="House / Flat no., Street, Landmark"
                    className="w-full rounded-xl border border-[#E6E1D3] bg-white px-3.5 py-2.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15 resize-none"
                  />
                </div>
              </div>

              {formError && (
                <p className="text-[12px] font-medium text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] rounded-xl px-3 py-2">
                  {formError}
                </p>
              )}
            </div>

            <div className="p-4 border-t border-[#E6E1D3] bg-white pb-safe shrink-0">
              <button
                type="submit"
                disabled={savingFirstProfile}
                className="w-full h-12 rounded-xl bg-[#157A45] text-white text-[14px] font-semibold hover:bg-[#0F5C33] disabled:opacity-70 transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm shadow-[#157A45]/20"
              >
                {savingFirstProfile ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
                )}
                {savingFirstProfile
                  ? 'Saving profile...'
                  : 'Save & continue to checkout'}
              </button>
            </div>
          </form>
        ) : step === 'checkout' && firebaseUser ? (
          /* STEP 2: Customer Details + IST Delivery Slot Picker */
          <form
            onSubmit={handleReviewInvoice}
            className="flex-1 flex flex-col min-h-0"
          >
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-4">
              {/* IST Delivery Timing Notice Banner */}
              <div
                className={`rounded-2xl border p-3.5 space-y-1 text-[12px] ${
                  schedule.sameDayExpressAvailable
                    ? 'bg-[#E9F4EE] border-[#D3E8DC] text-[#0F5C33]'
                    : 'bg-[#FFF8EB] border-[#F2DFB6] text-[#8A560E]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarClock className="h-4 w-4 shrink-0" />
                    {schedule.sameDayExpressAvailable
                      ? 'Estimated delivery: ~1 hour'
                      : schedule.isAfterClose
                        ? 'After 9 PM IST — Next-day scheduling'
                        : 'Scheduled delivery (IST)'}
                  </span>
                  <span className="text-[11px] font-normal tabular-nums opacity-85">
                    {schedule.operatingHoursLabel}
                  </span>
                </div>
                <p className="font-medium leading-snug">
                  {schedule.sameDayExpressAvailable
                    ? DELIVERY_TIMING_NOTICE_HI
                    : schedule.estimatedSummary}
                </p>
                <p className="text-[11px] opacity-85 tabular-nums">
                  Current IST time: {schedule.nowFormattedIST}
                </p>
              </div>

              {!businessHours.isOpen && (
                <div className="rounded-2xl bg-[#FEF3C7] border border-[#FCD34D] p-3.5 text-[12px] text-[#78350F] leading-relaxed flex items-start gap-2">
                  <Clock className="h-4 w-4 shrink-0 mt-0.5 text-[#B45309]" />
                  <div>
                    <div className="font-semibold">
                      {AFTER_HOURS_CONFIRMATION_NOTICE_HI}
                    </div>
                    <div className="text-[11px] text-[#92400E] mt-0.5">
                      Confirmation window: 9:00 AM – 9:00 PM IST · Opens{' '}
                      {businessHours.nextChangeLabel}
                    </div>
                  </div>
                </div>
              )}

              {/* Delivery Slot Selection (Unavailable slots strictly disabled) */}
              <div className="space-y-2.5">
                <div className="text-[12px] font-semibold text-[#132219]">
                  Select delivery slot (IST) *
                </div>
                {groupedSlots.map((group) => (
                  <div key={group.key} className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#526058]">
                      {group.label}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {group.items.map((slot) => {
                        const isSelected = selectedSlot?.id === slot.id;
                        const disabled = !slot.available;
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            disabled={disabled}
                            aria-disabled={disabled}
                            title={disabled ? slot.unavailableReason : slot.shortLabel}
                            onClick={() => {
                              if (slot.available) setSelectedSlotId(slot.id);
                            }}
                            className={`rounded-xl border px-2.5 py-2 text-left transition-all text-[12px] ${
                              slot.kind === 'express' ? 'col-span-2' : ''
                            } ${
                              disabled
                                ? 'border-[#EFECE2] bg-[#F5F3EB]/60 text-[#9AA59F] cursor-not-allowed line-through'
                                : isSelected
                                  ? 'border-[#157A45] bg-[#E9F4EE] text-[#0F5C33] ring-1 ring-[#157A45] cursor-pointer'
                                  : 'border-[#E6E1D3] bg-white text-[#132219] hover:border-[#157A45]/60 cursor-pointer'
                            }`}
                          >
                            <div className="font-semibold leading-tight tabular-nums">
                              {slot.kind === 'express'
                                ? `Express · ${slot.timeLabel}`
                                : slot.timeLabel.replace(' IST', '')}
                            </div>
                            {slot.kind === 'express' && (
                              <div className="text-[11px] text-[#157A45] mt-0.5 font-normal">
                                {DELIVERY_TIMING_NOTICE_HI}
                              </div>
                            )}
                            {disabled && slot.unavailableReason && (
                              <div className="text-[10px] no-underline text-[#9AA59F] mt-0.5 font-normal">
                                {slot.unavailableReason}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Smart Checkout: Private Google Profile & Saved Addresses */}
              <div className="rounded-2xl bg-[#E9F4EE]/70 border border-[#CBE5D6] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#0F5C33] min-w-0">
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      Signed in as {profile?.fullName || firebaseUser.email}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAccountOpen(true)}
                    className="text-[11px] font-semibold text-[#157A45] hover:underline shrink-0 cursor-pointer"
                  >
                    Edit profile
                  </button>
                </div>
                {savedAddresses.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {savedAddresses.map((addr) => {
                      const active = selectedSavedAddressId === addr.id;
                      return (
                        <button
                          key={addr.id}
                          type="button"
                          onClick={() => applySavedAddress(addr)}
                          className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#157A45] text-white border-[#157A45]'
                              : 'bg-white text-[#132219] border-[#CBE5D6] hover:border-[#157A45]'
                          }`}
                        >
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span>{addr.label}</span>
                          <span className="opacity-80">· {addr.areaMohalla}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="checkout-name"
                    className="block text-[12px] font-semibold text-[#526058] mb-1"
                  >
                    Customer name *
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                  />
                </div>
                <div>
                  <label
                    htmlFor="checkout-phone"
                    className="block text-[12px] font-semibold text-[#526058] mb-1"
                  >
                    Mobile number *
                  </label>
                  <input
                    id="checkout-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="checkout-area"
                      className="block text-[12px] font-semibold text-[#526058] mb-1"
                    >
                      Area / Mohalla *
                    </label>
                    <input
                      id="checkout-area"
                      type="text"
                      required
                      value={areaMohalla}
                      onChange={(e) => setAreaMohalla(e.target.value)}
                      placeholder="e.g. Civil Lines"
                      className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="checkout-city"
                      className="block text-[12px] font-semibold text-[#526058] mb-1"
                    >
                      City
                    </label>
                    <input
                      id="checkout-city"
                      type="text"
                      value={cityName}
                      onChange={(e) => setCityName(e.target.value)}
                      placeholder="e.g. Lucknow"
                      className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                    />
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="checkout-address"
                    className="block text-[12px] font-semibold text-[#526058] mb-1"
                  >
                    Full delivery address *
                  </label>
                  <textarea
                    id="checkout-address"
                    rows={2}
                    autoComplete="street-address"
                    required
                    value={fullAddress}
                    onChange={(e) => setFullAddress(e.target.value)}
                    placeholder="House / Flat no., Street, Landmark"
                    className="w-full rounded-xl border border-[#E6E1D3] bg-white px-3.5 py-2.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15 resize-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="checkout-instructions"
                    className="block text-[12px] font-semibold text-[#526058] mb-1"
                  >
                    Delivery instructions (optional)
                  </label>
                  <input
                    id="checkout-instructions"
                    type="text"
                    value={deliveryInstructions}
                    onChange={(e) => setDeliveryInstructions(e.target.value)}
                    placeholder="e.g. Ring bell once, call on arrival"
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                  />
                </div>

                {firebaseUser && (
                  <label className="flex items-center gap-2 text-[12px] font-medium text-[#2C3A32] cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={saveDetailsToProfile}
                      onChange={(e) => setSaveDetailsToProfile(e.target.checked)}
                      className="accent-[#157A45] h-4 w-4 rounded"
                    />
                    Save updated details to my private profile
                  </label>
                )}
              </div>

              <div>
                <div className="text-[12px] font-semibold text-[#526058] mb-2">
                  Payment method
                </div>
                <div className="space-y-2">
                  {(
                    [
                      {
                        id: 'cod',
                        title: 'Cash on Delivery',
                        desc: 'Pay cleanly with cash after inspecting freshness',
                        icon: <Banknote className="h-4 w-4" />,
                      },
                      {
                        id: 'upi',
                        title: 'UPI on Delivery',
                        desc: 'Pay via GPay, PhonePe or Paytm at your door',
                        icon: <Smartphone className="h-4 w-4" />,
                      },
                      {
                        id: 'card',
                        title: 'Card on Delivery',
                        desc: 'Tap or swipe debit/credit card at doorstep',
                        icon: <CreditCard className="h-4 w-4" />,
                      },
                    ] as const
                  ).map((method) => {
                    const selected = paymentMethod === method.id;
                    return (
                      <button
                        key={method.id}
                        type="button"
                        onClick={() => setPaymentMethod(method.id)}
                        className={`w-full flex items-center gap-3 rounded-xl p-3 border text-left transition-all cursor-pointer ${
                          selected
                            ? 'border-[#157A45] bg-[#E9F4EE] ring-1 ring-[#157A45]'
                            : 'border-[#E6E1D3] bg-white hover:bg-[#F5F3EB]'
                        }`}
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                            selected
                              ? 'bg-[#157A45] text-white'
                              : 'bg-[#F5F3EB] text-[#526058]'
                          }`}
                        >
                          {method.icon}
                        </span>
                        <div>
                          <div className="text-[13px] font-semibold text-[#132219]">
                            {method.title}
                          </div>
                          <div className="text-[12px] text-[#526058]">
                            {method.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Cancellation Rule Notice */}
              <div className="rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] px-3 py-2.5 text-[11px] text-[#526058] leading-relaxed">
                {CANCELLATION_LOCK_NOTICE_HI}
              </div>

              {formError && (
                <p className="text-[13px] font-medium text-[#B42318]">
                  {formError}
                </p>
              )}
            </div>

            <div className="p-4 border-t border-[#E6E1D3] bg-white pb-safe shrink-0">
              <button
                type="submit"
                disabled={!selectedSlot}
                className="w-full h-12 rounded-xl bg-[#157A45] text-white text-[14px] font-semibold hover:bg-[#0F5C33] disabled:opacity-50 active:scale-[0.99] transition-all cursor-pointer shadow-sm shadow-[#157A45]/20 flex items-center justify-center gap-2"
              >
                <FileText className="h-4 w-4" />
                Review full invoice
              </button>
            </div>
          </form>
        ) : (
          /* STEP 3: Complete Invoice Preview BEFORE Confirming Order */
          <>
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-4">
              <div className="rounded-2xl bg-white border border-[#E6E1D3] p-4 space-y-4">
                <div className="flex items-start justify-between border-b border-[#EFECE2] pb-3">
                  <div>
                    <div className="font-display text-[17px] font-bold text-[#132219]">
                      {settings.storeName} Order Invoice
                    </div>
                    <div className="text-[12px] text-[#526058] mt-0.5 tabular-nums">
                      {formatISTDateTime(new Date())}
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-[#7A4B0E] bg-[#FFF8EB] border border-[#F2DFB6] px-2 py-0.5 rounded-md">
                    Not placed yet
                  </span>
                </div>

                {/* Estimated / Scheduled Delivery Slot */}
                {selectedSlot && (
                  <div className="rounded-xl bg-[#E9F4EE] border border-[#D3E8DC] px-3 py-2.5 text-[12px] text-[#0F5C33] space-y-0.5">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      <span>Estimated delivery: {selectedSlot.shortLabel}</span>
                    </div>
                    {selectedSlot.kind === 'express' && (
                      <div className="text-[#157A45] pl-5">
                        {DELIVERY_TIMING_NOTICE_HI}
                      </div>
                    )}
                  </div>
                )}

                {/* Customer & Address Block */}
                <div className="text-[12px] space-y-1 text-[#435249]">
                  <div className="font-semibold text-[#132219] text-[13px]">
                    {customerName.trim()} ·{' '}
                    <span className="tabular-nums">
                      {customerPhone.replace(/\D/g, '').slice(-10)}
                    </span>
                  </div>
                  <div>
                    <span className="font-medium text-[#526058]">
                      Area / Mohalla:{' '}
                    </span>
                    {areaMohalla.trim()}
                  </div>
                  <div>
                    <span className="font-medium text-[#526058]">Address: </span>
                    {fullAddress.trim()}
                  </div>
                  {deliveryInstructions.trim() && (
                    <div>
                      <span className="font-medium text-[#526058]">
                        Instructions:{' '}
                      </span>
                      {deliveryInstructions.trim()}
                    </div>
                  )}
                  <div>
                    <span className="font-medium text-[#526058]">Payment: </span>
                    {formatPaymentLabel(paymentMethod)}
                  </div>
                </div>

                {/* Itemized Table */}
                <div className="border-t border-[#EFECE2] pt-3">
                  <div className="grid grid-cols-[1fr_auto_auto] gap-2 text-[11px] font-semibold uppercase tracking-wide text-[#738079] pb-1.5">
                    <span>Vegetable</span>
                    <span className="text-right">Qty / Wt</span>
                    <span className="text-right w-16">Price</span>
                  </div>
                  <div className="divide-y divide-[#F5F3EB] text-[12px]">
                    {cartLines.map((line) => (
                      <div
                        key={line.key}
                        className="grid grid-cols-[1fr_auto_auto] gap-2 py-2 items-start"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#132219]">
                            {line.product.name}
                          </div>
                          {line.product.hindiName && (
                            <div className="text-[11px] text-[#526058]">
                              {line.product.hindiName}
                            </div>
                          )}
                        </div>
                        <div className="text-right text-[#435249] tabular-nums whitespace-nowrap">
                          {line.selection.label}
                          {line.quantity > 1 && ` × ${line.quantity}`}
                        </div>
                        <div className="text-right font-semibold text-[#132219] tabular-nums w-16">
                          {formatRupees(line.lineTotal)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Totals */}
                <div className="border-t border-[#E6E1D3] pt-3 space-y-1.5 text-[13px] tabular-nums">
                  <div className="flex justify-between text-[#526058]">
                    <span>Total vegetable weight</span>
                    <span className="font-medium text-[#132219]">
                      {formatWeightKg(totalWeightKg)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#526058]">
                    <span>Subtotal</span>
                    <span className="font-medium text-[#132219]">
                      {formatRupees(cartSubtotal)}
                    </span>
                  </div>
                  {promoDiscount > 0 && (
                    <div className="flex justify-between text-[#157A45]">
                      <span>Discount ({appliedPromo?.code})</span>
                      <span className="font-semibold">
                        −{formatRupees(promoDiscount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2 text-[#526058]">
                    <div>
                      <span>Delivery charge</span>
                      <div className="text-[11px] text-[#738079]">
                        {deliveryBreakdown.explanation}
                      </div>
                    </div>
                    <span className="font-medium text-[#132219] shrink-0">
                      {deliveryFee === 0 ? 'Free' : formatRupees(deliveryFee)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2.5 border-t border-[#E6E1D3]">
                    <span className="font-bold text-[#132219]">
                      Final payable amount
                    </span>
                    <span className="font-display text-[18px] font-bold text-[#157A45]">
                      {formatRupees(grandTotal)}
                    </span>
                  </div>
                </div>
              </div>

              {pendingPriceChanges.length > 0 && (
                <div className="rounded-2xl bg-[#FFF8EB] border border-[#F2DFB6] p-4 space-y-3">
                  <div className="flex items-start gap-2 text-[#8A560E]">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#B45309]" />
                    <div className="text-[12px] leading-snug">
                      <strong className="block text-[13px] text-[#7C2D12]">
                        Market prices updated while you were shopping
                      </strong>
                      Please review the updated item prices below before confirming your order.
                    </div>
                  </div>
                  <div className="space-y-1.5 text-[12px]">
                    {pendingPriceChanges.map((change) => (
                      <div
                        key={`${change.productId}-${change.selectionLabel}`}
                        className="flex items-center justify-between gap-2 rounded-xl bg-white border border-[#F2DFB6] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#132219] truncate">
                            {change.productName}
                            {change.selectionLabel ? ` (${change.selectionLabel})` : ''}
                          </div>
                          {change.newUnitPrice <= 0 && (
                            <div className="text-[11px] text-[#B91C1C]">
                              No longer available — will be removed
                            </div>
                          )}
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <span className="text-[#738079] line-through mr-1.5">
                            {formatRupees(change.oldLineTotal)}
                          </span>
                          <span className="font-bold text-[#132219]">
                            {change.newUnitPrice > 0
                              ? formatRupees(change.newLineTotal)
                              : 'Removed'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleAcceptUpdatedPrices}
                      className="flex-1 h-9 rounded-xl bg-[#157A45] text-white text-[12px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
                    >
                      Accept Updated Prices
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingPriceChanges([]);
                        setStep('cart');
                      }}
                      className="h-9 px-3 rounded-xl bg-white border border-[#E6D5AF] text-[#132219] text-[12px] font-semibold cursor-pointer"
                    >
                      Back to Basket
                    </button>
                  </div>
                </div>
              )}

              <div
                className={`rounded-2xl border p-3.5 text-[12px] leading-relaxed space-y-1.5 ${
                  !businessHours.isOpen
                    ? 'bg-[#FEF3C7] border-[#FCD34D] text-[#78350F]'
                    : 'bg-[#F5F3EB] border-[#E6E1D3] text-[#435249]'
                }`}
              >
                {!businessHours.isOpen ? (
                  <>
                    <div className="font-semibold">
                      {AFTER_HOURS_CONFIRMATION_NOTICE_HI}
                    </div>
                    <div>
                      Your order will be saved immediately as{' '}
                      <strong>Awaiting Confirmation</strong> and prepared for
                      WhatsApp{' '}
                      <strong className="tabular-nums">
                        {settings.whatsappDisplayNumber}
                      </strong>
                      .
                    </div>
                  </>
                ) : (
                  <div>
                    Next step: Your order will be saved as{' '}
                    <strong>Order Received</strong> and prepared for WhatsApp{' '}
                    <strong className="text-[#132219] tabular-nums">
                      {settings.whatsappDisplayNumber}
                    </strong>
                    . You will see a confirmation screen before WhatsApp opens.
                  </div>
                )}
                <div className="text-[11px] opacity-85">
                  {CANCELLATION_LOCK_NOTICE_HI}
                </div>
              </div>
              {invoicePreviewMessage && (
                <details className="text-[12px] text-[#526058]">
                  <summary className="cursor-pointer font-medium hover:text-[#132219]">
                    Preview WhatsApp text format
                  </summary>
                  <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-white border border-[#E6E1D3] p-3 text-[11px] font-sans text-[#2C3A32]">
                    {invoicePreviewMessage}
                  </pre>
                </details>
              )}
            </div>

            <div className="p-4 border-t border-[#E6E1D3] bg-white pb-safe shrink-0 space-y-2">
              <button
                type="button"
                onClick={handleConfirmPrepareOrder}
                disabled={
                  isPlacingOrder ||
                  isForceUpdateBlocked ||
                  pendingPriceChanges.length > 0
                }
                className="w-full h-12 rounded-xl bg-[#157A45] text-white text-[14px] font-semibold hover:bg-[#0F5C33] disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.99] transition-all cursor-pointer shadow-sm shadow-[#157A45]/20 flex items-center justify-center gap-2 tabular-nums"
              >
                <MessageCircle className="h-4 w-4" strokeWidth={2.2} />
                {isForceUpdateBlocked
                  ? 'ऐप अपडेट जरूरी है · Update Required'
                  : isPlacingOrder
                    ? 'Checking prices & saving...'
                    : pendingPriceChanges.length > 0
                      ? 'Review updated prices above'
                      : `Confirm order · ${formatRupees(grandTotal)}`}
              </button>
              <button
                type="button"
                onClick={() => setStep('checkout')}
                className="w-full h-10 rounded-xl bg-[#F5F3EB] text-[#435249] text-[13px] font-semibold hover:text-[#132219] transition-colors cursor-pointer"
              >
                Edit details & slot
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
