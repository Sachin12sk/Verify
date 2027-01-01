import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Loader2,
  LogOut,
  MapPin,
  Pencil,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { formatISTDateTime } from '../services/deliverySchedule';
import { SavedCustomerAddress } from '../types/customer';

type AccountTab = 'profile' | 'addresses';

export const CustomerAccountModal: React.FC = () => {
  const {
    firebaseUser,
    profile,
    savedAddresses,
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
  } = useAuth();
  const { showToast } = useStore();

  const [tab, setTab] = useState<AccountTab>('profile');

  // Profile form state
  const [fullName, setFullName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [defaultAddress, setDefaultAddress] = useState('');
  const [areaMohalla, setAreaMohalla] = useState('');
  const [city, setCity] = useState('');
  const [gpsLat, setGpsLat] = useState<number | undefined>(undefined);
  const [gpsLng, setGpsLng] = useState<number | undefined>(undefined);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [localError, setLocalError] = useState('');

  // Address form state
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [addrLabel, setAddrLabel] = useState('Home');
  const [addrRecipient, setAddrRecipient] = useState('');
  const [addrPhone, setAddrPhone] = useState('');
  const [addrStreet, setAddrStreet] = useState('');
  const [addrArea, setAddrArea] = useState('');
  const [addrCity, setAddrCity] = useState('');
  const [addrPostal, setAddrPostal] = useState('');
  const [addrIsDefault, setAddrIsDefault] = useState(true);
  const [addrGpsLat, setAddrGpsLat] = useState<number | undefined>(undefined);
  const [addrGpsLng, setAddrGpsLng] = useState<number | undefined>(undefined);
  const [savingAddress, setSavingAddress] = useState(false);

  useEffect(() => {
    if (!isAccountOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsAccountOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAccountOpen, setIsAccountOpen]);

  // Clear address editor draft state whenever UID changes or user signs out
  useEffect(() => {
    setTab('profile');
    setShowAddressForm(false);
    setEditingAddressId(null);
    setAddrLabel('Home');
    setAddrRecipient('');
    setAddrPhone('');
    setAddrStreet('');
    setAddrArea('');
    setAddrCity('');
    setAddrPostal('');
    setAddrGpsLat(undefined);
    setAddrGpsLng(undefined);
    setLocalError('');
  }, [firebaseUser?.uid]);

  // Populate form strictly from current signed-in user's profile
  useEffect(() => {
    if (!firebaseUser || !profile) {
      setFullName('');
      setMobileNumber('');
      setDefaultAddress('');
      setAreaMohalla('');
      setCity('');
      setGpsLat(undefined);
      setGpsLng(undefined);
      return;
    }
    setFullName(profile.fullName || firebaseUser.displayName || '');
    setMobileNumber(profile.mobileNumber || '');
    setDefaultAddress(profile.defaultAddress || '');
    setAreaMohalla(profile.areaMohalla || '');
    setCity(profile.city || '');
    setGpsLat(profile.gpsLat);
    setGpsLng(profile.gpsLng);
  }, [firebaseUser, profile]);

  if (!isAccountOpen) return null;

  const captureGps = (target: 'profile' | 'address') => {
    if (!navigator.geolocation) {
      setLocalError('GPS location is not supported in this browser.');
      return;
    }
    setGpsBusy(true);
    setLocalError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 1e6) / 1e6;
        const lng = Math.round(pos.coords.longitude * 1e6) / 1e6;
        if (target === 'profile') {
          setGpsLat(lat);
          setGpsLng(lng);
        } else {
          setAddrGpsLat(lat);
          setAddrGpsLng(lng);
        }
        setGpsBusy(false);
        showToast('GPS coordinates captured', 'success');
      },
      () => {
        setGpsBusy(false);
        setLocalError('Could not read GPS location. Please allow location permission.');
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    clearAuthError();
    if (!fullName.trim()) {
      setLocalError('Please enter your full name.');
      return;
    }
    const digits = mobileNumber.replace(/\D/g, '');
    if (mobileNumber.trim() && digits.length < 10) {
      setLocalError('Please enter a valid 10-digit mobile number.');
      return;
    }
    setSavingProfile(true);
    try {
      await saveProfile({
        fullName: fullName.trim(),
        mobileNumber: digits ? digits.slice(-10) : '',
        defaultAddressId: profile?.defaultAddressId,
        defaultAddress: defaultAddress.trim(),
        areaMohalla: areaMohalla.trim(),
        city: city.trim(),
        gpsLat,
        gpsLng,
      });
      showToast('Personal profile saved securely', 'success');
    } catch {
      setLocalError('Could not save your profile. Please try again.');
    } finally {
      setSavingProfile(false);
    }
  };

  const startNewAddress = () => {
    setEditingAddressId(null);
    setAddrLabel('Home');
    setAddrRecipient(profile?.fullName || firebaseUser?.displayName || '');
    setAddrPhone(profile?.mobileNumber || '');
    setAddrStreet('');
    setAddrArea('');
    setAddrCity(profile?.city || '');
    setAddrPostal('');
    setAddrIsDefault(savedAddresses.length === 0);
    setAddrGpsLat(undefined);
    setAddrGpsLng(undefined);
    setLocalError('');
    setShowAddressForm(true);
  };

  const startEditAddress = (addr: SavedCustomerAddress) => {
    setEditingAddressId(addr.id);
    setAddrLabel(addr.label);
    setAddrRecipient(addr.recipientName || '');
    setAddrPhone(addr.mobileNumber || '');
    setAddrStreet(addr.fullAddress);
    setAddrArea(addr.areaMohalla);
    setAddrCity(addr.city);
    setAddrPostal(addr.postalCode || '');
    setAddrIsDefault(addr.isDefault);
    setAddrGpsLat(addr.gpsLat);
    setAddrGpsLng(addr.gpsLng);
    setLocalError('');
    setShowAddressForm(true);
  };

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    if (!addrStreet.trim() || !addrArea.trim() || !addrCity.trim()) {
      setLocalError('Please fill address, area/mohalla, and city.');
      return;
    }
    const phoneDigits = addrPhone.replace(/\D/g, '');
    if (addrPhone.trim() && phoneDigits.length < 10) {
      setLocalError('Please enter a valid 10-digit mobile number.');
      return;
    }
    setSavingAddress(true);
    try {
      await saveAddress(
        {
          label: addrLabel.trim() || 'Home',
          recipientName: addrRecipient.trim(),
          mobileNumber: phoneDigits ? phoneDigits.slice(-10) : '',
          fullAddress: addrStreet.trim(),
          areaMohalla: addrArea.trim(),
          city: addrCity.trim(),
          postalCode: addrPostal.trim(),
          gpsLat: addrGpsLat,
          gpsLng: addrGpsLng,
          isDefault: addrIsDefault,
        },
        editingAddressId ?? undefined
      );
      setShowAddressForm(false);
      setEditingAddressId(null);
      showToast(editingAddressId ? 'Address updated' : 'Address saved', 'success');
    } catch {
      setLocalError('Could not save address. Please try again.');
    } finally {
      setSavingAddress(false);
    }
  };

  const handleDeleteAddress = async (id: string) => {
    try {
      await removeAddress(id);
      showToast('Address removed', 'info');
    } catch {
      setLocalError('Could not delete address.');
    }
  };

  const handleSetDefault = async (addr: SavedCustomerAddress) => {
    try {
      await markDefaultAddress(addr);
      showToast(`${addr.label} set as default delivery address`, 'success');
    } catch {
      setLocalError('Could not update default address.');
    }
  };

  const handleSignOut = async () => {
    await signOutCustomer();
    setIsAccountOpen(false);
    showToast('Signed out and cleared private data from this browser', 'info');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-0 sm:p-6 animate-fade-in"
      onClick={() => setIsAccountOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Personal customer account"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#FCFCFA] border border-[#E6E1D3] shadow-2xl max-h-[90dvh] flex flex-col overflow-hidden"
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center bg-white shrink-0">
          <span className="h-1.5 w-10 rounded-full bg-[#D9D3C3]" />
        </div>
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[#E6E1D3] bg-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {firebaseUser?.photoURL ? (
              <img
                src={firebaseUser.photoURL}
                alt={firebaseUser.displayName || 'Customer avatar'}
                className="h-10 w-10 rounded-full border border-[#E6E1D3] object-cover shrink-0"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E9F4EE] text-[#157A45] shrink-0">
                <User className="h-5 w-5" />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-[18px] font-bold text-[#132219] truncate">
                {firebaseUser ? profile?.fullName || firebaseUser.displayName || 'My Profile' : 'Customer Account'}
              </h2>
              <p className="text-[12px] text-[#526058] truncate">
                {firebaseUser
                  ? firebaseUser.email
                  : 'Private profile synced with your Google account'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsAccountOpen(false)}
            aria-label="Close account modal"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5F3EB] text-[#526058] hover:text-[#132219] cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 pb-safe-modal space-y-4">
          {!firebaseUser ? (
            <div className="py-6 text-center space-y-4">
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E9F4EE] text-[#157A45]">
                <ShieldCheck className="h-7 w-7" strokeWidth={1.9} />
              </span>
              <div className="space-y-1.5 max-w-sm mx-auto">
                <h3 className="font-display text-[20px] font-bold text-[#132219]">
                  Sign in with Google
                </h3>
                <p className="text-[13px] text-[#526058] leading-relaxed">
                  Keep your delivery addresses, phone number, and order history private and synced across your phone, browser, and Android app.
                </p>
              </div>

              {(authError || localError) && (
                <p className="text-[12px] font-medium text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] rounded-xl px-3 py-2">
                  {localError || authError}
                </p>
              )}

              <button
                type="button"
                disabled={authLoading}
                onClick={async () => {
                  setLocalError('');
                  const ok = await signInWithGoogle();
                  if (ok) showToast('Signed in with Google', 'success');
                }}
                className="w-full max-w-xs mx-auto h-12 rounded-xl bg-[#157A45] text-white text-[14px] font-semibold hover:bg-[#0F5C33] disabled:opacity-70 transition-colors flex items-center justify-center gap-2.5 cursor-pointer shadow-sm shadow-[#157A45]/20"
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

              <p className="text-[11px] text-[#738079] max-w-xs mx-auto leading-relaxed">
                Each Google account has its own private profile. Signing out immediately clears your personal details from this browser.
              </p>

              <div className="pt-3 border-t border-[#EFECE2]">
                <button
                  type="button"
                  onClick={() => {
                    setIsAccountOpen(false);
                    window.location.hash = '#/delivery/login';
                  }}
                  className="text-[12px] font-semibold text-[#157A45] hover:underline cursor-pointer"
                >
                  Delivery Partner Login →
                </button>
              </div>
            </div>
          ) : profileLoading ? (
            <div className="py-12 flex flex-col items-center justify-center text-[#526058] gap-2">
              <Loader2 className="h-6 w-6 animate-spin text-[#157A45]" />
              <span className="text-[13px]">Loading your private profile...</span>
            </div>
          ) : (
            <>
              {/* Privacy badge */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#E9F4EE] border border-[#D3E8DC] px-3 py-2 text-[11px] text-[#0F5C33]">
                <span className="inline-flex items-center gap-1.5 font-medium truncate">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  Private account · ID {firebaseUser.uid.slice(0, 8)}…
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={authLoading}
                  className="inline-flex items-center gap-1 font-semibold text-[#B42318] hover:underline shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3 w-3" />
                  Sign out
                </button>
              </div>

              {/* Tabs */}
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3]">
                <button
                  type="button"
                  onClick={() => {
                    setTab('profile');
                    setShowAddressForm(false);
                    setLocalError('');
                  }}
                  className={`h-9 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
                    tab === 'profile'
                      ? 'bg-white text-[#132219] shadow-xs'
                      : 'text-[#526058] hover:text-[#132219]'
                  }`}
                >
                  Personal Profile
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('addresses');
                    setLocalError('');
                  }}
                  className={`h-9 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
                    tab === 'addresses'
                      ? 'bg-white text-[#132219] shadow-xs'
                      : 'text-[#526058] hover:text-[#132219]'
                  }`}
                >
                  Saved Addresses ({savedAddresses.length})
                </button>
              </div>

              {(authError || localError) && (
                <p className="text-[12px] font-medium text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] rounded-xl px-3 py-2">
                  {localError || authError}
                </p>
              )}

              {tab === 'profile' ? (
                <form onSubmit={handleSaveProfile} className="space-y-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Your full name"
                      className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                      Google Email (locked)
                    </label>
                    <input
                      type="email"
                      readOnly
                      value={firebaseUser.email || ''}
                      className="w-full h-11 rounded-xl border border-[#EFECE2] bg-[#F5F3EB] px-3.5 text-[14px] text-[#526058]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                      Mobile Number
                    </label>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={mobileNumber}
                      onChange={(e) => setMobileNumber(e.target.value)}
                      placeholder="10-digit mobile number"
                      className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                      Default Delivery Address
                    </label>
                    <textarea
                      rows={2}
                      value={defaultAddress}
                      onChange={(e) => setDefaultAddress(e.target.value)}
                      placeholder="House / Flat no., Street, Landmark"
                      className="w-full rounded-xl border border-[#E6E1D3] bg-white px-3.5 py-2.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none resize-none"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                        Area / Mohalla
                      </label>
                      <input
                        type="text"
                        value={areaMohalla}
                        onChange={(e) => setAreaMohalla(e.target.value)}
                        placeholder="e.g. Civil Lines"
                        className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                        City
                      </label>
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Your city"
                        className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Optional GPS */}
                  <div className="rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] p-3 flex items-center justify-between gap-3">
                    <div className="text-[12px] text-[#435249] min-w-0">
                      <div className="font-semibold text-[#132219]">
                        GPS Coordinates (optional)
                      </div>
                      <div className="text-[11px] text-[#526058] tabular-nums truncate">
                        {typeof gpsLat === 'number' && typeof gpsLng === 'number'
                          ? `${gpsLat.toFixed(5)}, ${gpsLng.toFixed(5)}`
                          : 'Not saved yet'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={gpsBusy}
                      onClick={() => captureGps('profile')}
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-white border border-[#E6E1D3] text-[12px] font-semibold text-[#157A45] hover:border-[#157A45] shrink-0 cursor-pointer"
                    >
                      {gpsBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Compass className="h-3.5 w-3.5" />
                      )}
                      Use GPS
                    </button>
                  </div>

                  {(profile?.createdAt || profile?.updatedAt) && (
                    <div className="text-[11px] text-[#738079] space-y-0.5 tabular-nums">
                      {profile.createdAt && (
                        <div>Created: {formatISTDateTime(profile.createdAt)}</div>
                      )}
                      {profile.updatedAt && (
                        <div>Last updated: {formatISTDateTime(profile.updatedAt)}</div>
                      )}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="w-full h-11 rounded-xl bg-[#157A45] text-white text-[14px] font-semibold hover:bg-[#0F5C33] disabled:opacity-70 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {savingProfile ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    {savingProfile ? 'Saving profile...' : 'Save profile'}
                  </button>
                </form>
              ) : showAddressForm ? (
                <form onSubmit={handleSaveAddress} className="space-y-3">
                  <div className="flex gap-2">
                    {['Home', 'Work', 'Other'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAddrLabel(preset)}
                        className={`flex-1 h-9 rounded-xl text-[12px] font-semibold border cursor-pointer ${
                          addrLabel === preset
                            ? 'bg-[#157A45] text-white border-[#157A45]'
                            : 'bg-white text-[#132219] border-[#E6E1D3]'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={addrRecipient}
                      onChange={(e) => setAddrRecipient(e.target.value)}
                      placeholder="Recipient name"
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] focus:border-[#157A45] focus:outline-none"
                    />
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      value={addrPhone}
                      onChange={(e) => setAddrPhone(e.target.value)}
                      placeholder="10-digit mobile"
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] tabular-nums focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                  <textarea
                    rows={2}
                    required
                    value={addrStreet}
                    onChange={(e) => setAddrStreet(e.target.value)}
                    placeholder="House / Flat no., Street, Landmark *"
                    className="w-full rounded-xl border border-[#E6E1D3] bg-white px-3 py-2 text-[13px] focus:border-[#157A45] focus:outline-none resize-none"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={addrArea}
                      onChange={(e) => setAddrArea(e.target.value)}
                      placeholder="Area / Mohalla *"
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] focus:border-[#157A45] focus:outline-none"
                    />
                    <input
                      type="text"
                      required
                      value={addrCity}
                      onChange={(e) => setAddrCity(e.target.value)}
                      placeholder="City *"
                      className="w-full h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] focus:border-[#157A45] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="postal-code"
                      value={addrPostal}
                      onChange={(e) => setAddrPostal(e.target.value)}
                      placeholder="Postal code (optional)"
                      className="flex-1 h-10 rounded-xl border border-[#E6E1D3] bg-white px-3 text-[13px] tabular-nums focus:border-[#157A45] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={gpsBusy}
                      onClick={() => captureGps('address')}
                      className="inline-flex items-center gap-1 h-10 px-3 rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] text-[12px] font-semibold text-[#157A45] shrink-0 cursor-pointer"
                    >
                      <Compass className="h-3.5 w-3.5" />
                      {typeof addrGpsLat === 'number' ? 'GPS saved' : 'GPS'}
                    </button>
                  </div>
                  <label className="flex items-center gap-2 text-[12px] font-medium text-[#132219] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={addrIsDefault}
                      onChange={(e) => setAddrIsDefault(e.target.checked)}
                      className="accent-[#157A45] h-4 w-4"
                    />
                    Set as default delivery address
                  </label>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddressForm(false);
                        setEditingAddressId(null);
                      }}
                      className="flex-1 h-10 rounded-xl bg-[#F5F3EB] text-[#435249] text-[13px] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingAddress}
                      className="flex-1 h-10 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] disabled:opacity-70 cursor-pointer"
                    >
                      {savingAddress ? 'Saving...' : 'Save address'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-3">
                  {savedAddresses.length === 0 ? (
                    <div className="rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-6 text-center text-[13px] text-[#526058]">
                      No saved addresses yet. Add your home or work address for instant checkout.
                    </div>
                  ) : (
                    savedAddresses.map((addr) => (
                      <div
                        key={addr.id}
                        className={`rounded-2xl border p-3.5 space-y-2 ${
                          addr.isDefault
                            ? 'bg-[#E9F4EE]/70 border-[#157A45]'
                            : 'bg-white border-[#E6E1D3]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#132219]">
                              <MapPin className="h-3.5 w-3.5 text-[#157A45] shrink-0" />
                              <span>{addr.label}</span>
                              {addr.isDefault && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#0F5C33] bg-white border border-[#CBE5D6] px-1.5 py-0.5 rounded-md">
                                  <Star className="h-2.5 w-2.5 fill-[#157A45] text-[#157A45]" />
                                  Default
                                </span>
                              )}
                            </div>
                            <p className="text-[12px] text-[#435249] mt-0.5">
                              {addr.fullAddress}
                            </p>
                            <p className="text-[11px] text-[#526058]">
                              {addr.areaMohalla}, {addr.city}
                              {addr.postalCode ? ` – ${addr.postalCode}` : ''}
                            </p>
                            {(addr.recipientName || addr.mobileNumber) && (
                              <p className="text-[11px] text-[#526058] tabular-nums">
                                {addr.recipientName}
                                {addr.recipientName && addr.mobileNumber ? ' · ' : ''}
                                {addr.mobileNumber}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E6E1D3]/70">
                          {!addr.isDefault && (
                            <button
                              type="button"
                              onClick={() => handleSetDefault(addr)}
                              className="h-8 px-2.5 rounded-lg bg-white border border-[#E6E1D3] text-[11px] font-semibold text-[#157A45] hover:border-[#157A45] cursor-pointer"
                            >
                              Set default
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => startEditAddress(addr)}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white border border-[#E6E1D3] text-[11px] font-semibold text-[#132219] cursor-pointer"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteAddress(addr.id)}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-white border border-[#FECDCA] text-[11px] font-semibold text-[#B42318] cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        </div>
                      </div>
                    ))
                  )}

                  <button
                    type="button"
                    onClick={startNewAddress}
                    className="w-full h-11 rounded-xl border border-dashed border-[#157A45] bg-[#E9F4EE]/50 text-[#157A45] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#E9F4EE] transition-colors cursor-pointer"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2.3} />
                    Add new address
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
