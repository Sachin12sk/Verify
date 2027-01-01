import React, { useEffect, useState } from 'react';
import { Check, Clock, MapPin, Plus, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { savedAddressToDeliveryAddress } from '../types/customer';

export const LocationModal: React.FC = () => {
  const {
    isLocationOpen,
    setIsLocationOpen,
    addresses,
    selectedAddress,
    selectAddress,
    addAddress,
    showToast,
  } = useStore();
  const { firebaseUser, savedAddresses, saveAddress, markDefaultAddress, setIsAccountOpen } = useAuth();

  const [showAddForm, setShowAddForm] = useState(false);
  const [label, setLabel] = useState('Home');
  const [area, setArea] = useState('');
  const [street, setStreet] = useState('');
  const [postalCode, setPostalCode] = useState('');

  useEffect(() => {
    if (!isLocationOpen) {
      setShowAddForm(false);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsLocationOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isLocationOpen, setIsLocationOpen]);

  if (!isLocationOpen) return null;

  const handleSaveAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!area.trim() || !street.trim()) return;
    if (firebaseUser) {
      try {
        await saveAddress({
          label: label.trim() || 'Other',
          areaMohalla: area.trim(),
          fullAddress: street.trim(),
          city: 'Bengaluru',
          postalCode: postalCode.trim() || '',
          isDefault: savedAddresses.length === 0,
        });
        showToast('Address saved to your private account', 'success');
      } catch {
        showToast('Could not save address to your account.', 'error');
      }
    } else {
      addAddress({
        label: label.trim() || 'Other',
        area: area.trim(),
        street: street.trim(),
        city: 'Bengaluru',
        postalCode: postalCode.trim() || '560001',
      });
    }
    setArea('');
    setStreet('');
    setPostalCode('');
    setShowAddForm(false);
    setIsLocationOpen(false);
  };

  const displayAddresses =
    firebaseUser && savedAddresses.length > 0
      ? savedAddresses.map(savedAddressToDeliveryAddress)
      : addresses;

  const handleSelectAddress = async (id: string) => {
    if (firebaseUser && savedAddresses.length > 0) {
      const target = savedAddresses.find((a) => a.id === id);
      if (target) {
        try {
          await markDefaultAddress(target);
          showToast(`Default delivery address set to ${target.label}`, 'success');
        } catch {
          showToast('Could not update default address.', 'error');
        }
        setIsLocationOpen(false);
        return;
      }
    }
    selectAddress(id);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#132219]/45 backdrop-blur-xs p-0 sm:p-6 animate-fade-in"
      onClick={() => setIsLocationOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Choose delivery location"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#FCFCFA] border border-[#E6E1D3] px-4 sm:px-6 pt-3 sm:pt-6 pb-safe-modal shadow-2xl animate-slide-up max-h-[88dvh] overflow-y-auto overscroll-contain"
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden pb-2.5 flex justify-center">
          <span className="h-1.5 w-10 rounded-full bg-[#D9D3C3]" />
        </div>
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-display text-[20px] font-bold text-[#132219]">
              Delivery location
            </h2>
            <p className="text-[13px] text-[#526058]">
              Choose where we should deliver your fresh greens.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsLocationOpen(false)}
            aria-label="Close location selector"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F5F3EB] text-[#526058] hover:text-[#132219] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!showAddForm ? (
          <>
            {!firebaseUser && (
              <div className="mb-3 rounded-xl bg-[#E9F4EE]/70 border border-[#CBE5D6] px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-[#0F5C33]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  Sign in to sync saved addresses privately.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsLocationOpen(false);
                    setIsAccountOpen(true);
                  }}
                  className="font-bold underline shrink-0 cursor-pointer"
                >
                  Sign in
                </button>
              </div>
            )}
            <div className="space-y-2.5">
              {displayAddresses.map((addr) => {
                const active =
                  firebaseUser && savedAddresses.length > 0
                    ? Boolean(savedAddresses.find((s) => s.id === addr.id)?.isDefault)
                    : addr.id === selectedAddress.id;
                return (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => handleSelectAddress(addr.id)}
                    className={`w-full flex items-start gap-3 rounded-2xl p-3.5 border text-left transition-all cursor-pointer ${
                      active
                        ? 'border-[#157A45] bg-[#E9F4EE] ring-1 ring-[#157A45]'
                        : 'border-[#E6E1D3] bg-white hover:bg-[#F5F3EB]'
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl mt-0.5 ${
                        active
                          ? 'bg-[#157A45] text-white'
                          : 'bg-[#F5F3EB] text-[#526058]'
                      }`}
                    >
                      <MapPin className="h-4 w-4" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-bold text-[#132219]">
                          {addr.label} · {addr.area}
                        </span>
                        {active && (
                          <Check className="h-4 w-4 text-[#157A45] shrink-0" strokeWidth={2.5} />
                        )}
                      </div>
                      <div className="text-[12px] text-[#526058] truncate mt-0.5">
                        {addr.street}, {addr.city}
                      </div>
                      <div className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#157A45] mt-1 tabular-nums">
                        <Clock className="h-3 w-3" />
                        {addr.etaMinutes} min delivery
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="w-full mt-4 h-11 rounded-xl border border-dashed border-[#157A45] bg-[#E9F4EE]/50 text-[#157A45] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#E9F4EE] transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" strokeWidth={2.3} />
              Add a new address
            </button>
          </>
        ) : (
          <form onSubmit={handleSaveAddress} className="space-y-3">
            <div className="flex gap-2">
              {['Home', 'Work', 'Other'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setLabel(preset)}
                  className={`flex-1 h-9 rounded-xl text-[13px] font-semibold border transition-colors cursor-pointer ${
                    label === preset
                      ? 'bg-[#157A45] text-white border-[#157A45]'
                      : 'bg-white text-[#132219] border-[#E6E1D3] hover:bg-[#F5F3EB]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                Neighborhood / Area
              </label>
              <input
                type="text"
                required
                value={area}
                onChange={(e) => setArea(e.target.value)}
                placeholder="e.g. HSR Layout"
                className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                Street & Flat / House no.
              </label>
              <input
                type="text"
                required
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                placeholder="e.g. Flat 302, Greenview Apts, Sector 2"
                className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                Postal code
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="postal-code"
                value={postalCode}
                onChange={(e) => setPostalCode(e.target.value)}
                placeholder="e.g. 560102"
                className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-white px-3.5 text-[14px] text-[#132219] tabular-nums focus:border-[#157A45] focus:outline-none"
              />
            </div>
            <div className="flex gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="flex-1 h-11 rounded-xl bg-[#F5F3EB] text-[#132219] text-[13px] font-semibold hover:bg-[#ECE8DA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 h-11 rounded-xl bg-[#157A45] text-white text-[13px] font-semibold hover:bg-[#0F5C33] cursor-pointer"
              >
                Save & deliver here
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
