import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  Unsubscribe,
  User,
} from 'firebase/auth';
import {
  approveCustomerOrderPriceRevisionInFirestore,
  cancelCustomerOrderInFirestore,
  deleteCustomerAddress,
  ensureCustomerProfile,
  markCustomerOrderWhatsAppOpened,
  saveCustomerAddress,
  saveCustomerOrder,
  setDefaultCustomerAddress,
  subscribeCustomerAddresses,
  subscribeCustomerOrders,
  subscribeCustomerProfile,
  submitCustomerCancellationRequestInFirestore,
  updateCustomerProfile,
} from '../services/customerProfileService';
import { auth, googleProvider } from '../services/firebase';
import { getInstalledAppInfo } from '../services/nativeShell';
import { storeStorage } from '../services/storage';
import {
  CustomerProfile,
  CustomerProfileInput,
  SavedAddressInput,
  SavedCustomerAddress,
} from '../types/customer';
import { OrderRecord } from '../types/store';

function formatAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in was cancelled before finishing.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the Google sign-in popup. Please allow popups and try again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while signing in. Please check your internet connection.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not yet authorized for Google Sign-In in Firebase Console.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google Sign-In is not enabled in Firebase Authentication yet.';
  }
  if (err instanceof Error && err.message) {
    try {
      const parsed = JSON.parse(err.message) as { error?: string };
      if (parsed.error) return parsed.error;
    } catch {
      return err.message;
    }
  }
  return 'Could not sign in with Google. Please try again.';
}

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: CustomerProfile | null;
  savedAddresses: SavedCustomerAddress[];
  defaultAddress: SavedCustomerAddress | null;
  customerOrders: OrderRecord[];
  authLoading: boolean;
  profileLoading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  isAccountOpen: boolean;
  setIsAccountOpen: (open: boolean) => void;
  signInWithGoogle: () => Promise<boolean>;
  signOutCustomer: () => Promise<void>;
  saveProfile: (
    input: CustomerProfileInput,
    options?: { clearGps?: boolean }
  ) => Promise<void>;
  saveAddress: (input: SavedAddressInput, existingId?: string) => Promise<string>;
  removeAddress: (addressId: string) => Promise<void>;
  markDefaultAddress: (address: SavedCustomerAddress) => Promise<void>;
  recordOrderInFirestore: (order: OrderRecord) => Promise<void>;
  markOrderWaInFirestore: (orderId: string) => Promise<void>;
  approveOrderPriceRevisionInFirestore: (
    orderId: string,
    nextStatus: 'Pending Approval' | 'Awaiting Confirmation'
  ) => Promise<void>;
  cancelOrderInFirestore: (
    orderId: string,
    reason?: string,
    rejectedPriceRevision?: boolean
  ) => Promise<void>;
  submitCancellationRequestInFirestore: (
    order: OrderRecord,
    payload: {
      requestId: string;
      reason: string;
      customerRemarks?: string;
      requestedAtIso?: string;
    }
  ) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AUTH_CLEARED_EVENT = 'vegify:customer-auth-cleared';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [savedAddresses, setSavedAddresses] = useState<SavedCustomerAddress[]>([]);
  const [customerOrders, setCustomerOrders] = useState<OrderRecord[]>([]);
  const [authLoading, setAuthLoading] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isAccountOpen, setIsAccountOpen] = useState(false);

  const activeUidRef = useRef<string | null>(null);
  const unsubsRef = useRef<Unsubscribe[]>([]);

  const clearPrivateState = useCallback(() => {
    unsubsRef.current.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    });
    unsubsRef.current = [];
    setProfile(null);
    setSavedAddresses([]);
    setCustomerOrders([]);
    setProfileLoading(false);
    storeStorage.clearPrivateCustomerStorage();
    window.dispatchEvent(new CustomEvent(AUTH_CLEARED_EVENT));
  }, []);

  useEffect(() => {
    // Immediately purge any legacy PII left in localStorage from older builds
    storeStorage.clearPrivateCustomerStorage();

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      const prevUid = activeUidRef.current;
      const nextUid = user?.uid ?? null;

      if (prevUid !== nextUid) {
        clearPrivateState();
        activeUidRef.current = nextUid;
      }

      setFirebaseUser(user);
      setAuthError(null);

      if (!user) {
        setAuthReady(true);
        return;
      }

      setProfileLoading(true);
      try {
        const ensured = await ensureCustomerProfile(user);
        if (activeUidRef.current !== user.uid) return;
        setProfile(ensured);

        const unsubProfile = subscribeCustomerProfile(
          user.uid,
          (data) => {
            if (activeUidRef.current === user.uid) {
              setProfile(data);
            }
          },
          (err) => {
            if (activeUidRef.current === user.uid) {
              setAuthError(formatAuthError(err));
            }
          }
        );

        const unsubAddresses = subscribeCustomerAddresses(
          user.uid,
          (list) => {
            if (activeUidRef.current === user.uid) {
              setSavedAddresses(list);
            }
          },
          (err) => {
            if (activeUidRef.current === user.uid) {
              setAuthError(formatAuthError(err));
            }
          }
        );

        const unsubOrders = subscribeCustomerOrders(
          user.uid,
          (list) => {
            if (activeUidRef.current === user.uid) {
              setCustomerOrders(list);
            }
          },
          (err) => {
            if (activeUidRef.current === user.uid) {
              setAuthError(formatAuthError(err));
            }
          }
        );

        unsubsRef.current = [unsubProfile, unsubAddresses, unsubOrders];
      } catch (err) {
        if (activeUidRef.current === user.uid) {
          setAuthError(formatAuthError(err));
        }
      } finally {
        if (activeUidRef.current === user.uid) {
          setProfileLoading(false);
        }
        setAuthReady(true);
      }
    });

    return () => {
      unsubAuth();
      unsubsRef.current.forEach((unsub) => {
        try {
          unsub();
        } catch {
          // Ignore cleanup errors
        }
      });
      unsubsRef.current = [];
    };
  }, [clearPrivateState]);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      return true;
    } catch (err) {
      setAuthError(formatAuthError(err));
      return false;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const signOutCustomer = useCallback(async (): Promise<void> => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      clearPrivateState();
      activeUidRef.current = null;
      await signOut(auth);
      setFirebaseUser(null);
    } catch (err) {
      setAuthError(formatAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  }, [clearPrivateState]);

  const saveProfile = useCallback(
    async (input: CustomerProfileInput, options?: { clearGps?: boolean }) => {
      const uid = firebaseUser?.uid;
      if (!uid) throw new Error('Please sign in with Google first.');
      setAuthError(null);
      await updateCustomerProfile(uid, input, options);
    },
    [firebaseUser?.uid]
  );

  const saveAddress = useCallback(
    async (input: SavedAddressInput, existingId?: string): Promise<string> => {
      const uid = firebaseUser?.uid;
      if (!uid) throw new Error('Please sign in with Google first.');
      setAuthError(null);
      return saveCustomerAddress(uid, input, existingId);
    },
    [firebaseUser?.uid]
  );

  const removeAddress = useCallback(
    async (addressId: string) => {
      const uid = firebaseUser?.uid;
      if (!uid) throw new Error('Please sign in with Google first.');
      setAuthError(null);
      await deleteCustomerAddress(uid, addressId);
    },
    [firebaseUser?.uid]
  );

  const markDefaultAddress = useCallback(
    async (address: SavedCustomerAddress) => {
      const uid = firebaseUser?.uid;
      if (!uid) throw new Error('Please sign in with Google first.');
      setAuthError(null);
      await setDefaultCustomerAddress(uid, address);
    },
    [firebaseUser?.uid]
  );

  const recordOrderInFirestore = useCallback(
    async (order: OrderRecord) => {
      const uid = firebaseUser?.uid;
      if (!uid) return;
      const appInfo = await getInstalledAppInfo();
      await saveCustomerOrder(uid, order, {
        clientPlatform: appInfo.platform,
        clientVersionCode: appInfo.versionCode,
      });
    },
    [firebaseUser?.uid]
  );

  const markOrderWaInFirestore = useCallback(
    async (orderId: string) => {
      const uid = firebaseUser?.uid;
      if (!uid) return;
      try {
        await markCustomerOrderWhatsAppOpened(uid, orderId);
      } catch {
        // Non-blocking sync
      }
    },
    [firebaseUser?.uid]
  );

  const approveOrderPriceRevisionInFirestore = useCallback(
    async (
      orderId: string,
      nextStatus: 'Pending Approval' | 'Awaiting Confirmation'
    ) => {
      const uid = firebaseUser?.uid;
      if (!uid) return;
      await approveCustomerOrderPriceRevisionInFirestore(uid, orderId, nextStatus);
    },
    [firebaseUser?.uid]
  );

  const cancelOrderInFirestore = useCallback(
    async (
      orderId: string,
      reason?: string,
      rejectedPriceRevision = false
    ) => {
      const uid = firebaseUser?.uid;
      if (!uid) return;
      await cancelCustomerOrderInFirestore(
        uid,
        orderId,
        reason,
        rejectedPriceRevision
      );
    },
    [firebaseUser?.uid]
  );

  const submitCancellationRequestInFirestore = useCallback(
    async (
      order: OrderRecord,
      payload: {
        requestId: string;
        reason: string;
        customerRemarks?: string;
        requestedAtIso?: string;
      }
    ) => {
      const uid = firebaseUser?.uid;
      if (!uid) return;
      await submitCustomerCancellationRequestInFirestore(uid, order, payload);
    },
    [firebaseUser?.uid]
  );

  const defaultAddress = useMemo<SavedCustomerAddress | null>(() => {
    if (savedAddresses.length === 0) return null;
    if (profile?.defaultAddressId) {
      const byId = savedAddresses.find((a) => a.id === profile.defaultAddressId);
      if (byId) return byId;
    }
    return savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0] ?? null;
  }, [savedAddresses, profile?.defaultAddressId]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value: AuthContextValue = {
    authReady,
    firebaseUser,
    profile,
    savedAddresses,
    defaultAddress,
    customerOrders,
    authLoading,
    profileLoading,
    authError,
    clearAuthError,
    isAccountOpen,
    setIsAccountOpen,
    signInWithGoogle,
    signOutCustomer,
    saveProfile,
    saveAddress,
    removeAddress,
    markDefaultAddress,
    recordOrderInFirestore,
    markOrderWaInFirestore,
    approveOrderPriceRevisionInFirestore,
    cancelOrderInFirestore,
    submitCancellationRequestInFirestore,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
