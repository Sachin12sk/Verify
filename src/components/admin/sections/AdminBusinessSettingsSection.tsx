import React, { useState } from 'react';
import { KeyRound, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { useStore } from '../../../context/StoreContext';
import { adminApi } from '../../../services/adminApi';
import { formatWhatsAppDisplay } from '../../../services/settingsRepository';
import { AuthenticatedAdmin } from '../AdminLoginPage';

interface AdminBusinessSettingsSectionProps {
  session: AuthenticatedAdmin;
  onSessionRefreshed: (next: AuthenticatedAdmin) => void;
}

export const AdminBusinessSettingsSection: React.FC<
  AdminBusinessSettingsSectionProps
> = ({ session, onSessionRefreshed }) => {
  const {
    settings,
    updateSettings,
    resetCatalog,
    resetBanners,
    resetOffers,
    showToast,
  } = useStore();

  const [storeName, setStoreName] = useState(settings.storeName);
  const [waNumber, setWaNumber] = useState(settings.whatsappNumber);
  const [supportPhone, setSupportPhone] = useState(settings.supportPhone);
  const [supportEmail, setSupportEmail] = useState(settings.supportEmail);
  const [storeAddress, setStoreAddress] = useState(settings.storeAddress);
  const [hoursNote, setHoursNote] = useState(settings.businessHoursNote);
  const [taxNote, setTaxNote] = useState(settings.taxOrLicenseNote);
  const [lowStock, setLowStock] = useState(String(settings.lowStockThreshold));

  // Password rotation state
  const [newAdminId, setNewAdminId] = useState(session.adminId);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwStatus, setPwStatus] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const [changingPw, setChangingPw] = useState(false);

  const handleSaveBusiness = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = waNumber.replace(/\D/g, '');
    if (digits.length < 10) {
      showToast('Enter a valid WhatsApp number with country code.', 'error');
      return;
    }
    updateSettings({
      storeName: storeName.trim() || 'VEGIFY',
      whatsappNumber: digits,
      whatsappDisplayNumber: formatWhatsAppDisplay(digits),
      supportPhone: supportPhone.trim(),
      supportEmail: supportEmail.trim(),
      storeAddress: storeAddress.trim(),
      businessHoursNote: hoursNote.trim(),
      taxOrLicenseNote: taxNote.trim(),
      lowStockThreshold: Math.max(0, Number(lowStock) || 5),
    });
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwStatus(null);
    if (newPassword.length < 6) {
      setPwStatus({
        tone: 'error',
        text: 'New password must be at least 6 characters (8+ recommended).',
      });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwStatus({
        tone: 'error',
        text: 'New passwords do not match.',
      });
      return;
    }
    setChangingPw(true);
    try {
      const res = await adminApi.changePassword(session.token, {
        currentPassword,
        newPassword,
        newAdminId: newAdminId.trim(),
      });
      onSessionRefreshed({
        ...session,
        token: res.token,
        expiresAt: res.expiresAt,
        adminId: res.adminId,
        isTemporary: res.isTemporary,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwStatus({
        tone: 'success',
        text: 'Admin password updated and other sessions signed out.',
      });
    } catch (err) {
      setPwStatus({
        tone: 'error',
        text:
          err instanceof Error ? err.message : 'Unable to change password.',
      });
    } finally {
      setChangingPw(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      {/* Business Profile */}
      <form
        onSubmit={handleSaveBusiness}
        className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4 text-[13px]"
      >
        <h3 className="font-display text-[16px] font-bold text-[#132219]">
          Business Profile & WhatsApp Routing
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Store Name
            </label>
            <input
              type="text"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Main WhatsApp Order Number (with country code)
            </label>
            <input
              type="tel"
              value={waNumber}
              onChange={(e) => setWaNumber(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Support Phone
            </label>
            <input
              type="text"
              value={supportPhone}
              onChange={(e) => setSupportPhone(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Support Email
            </label>
            <input
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Store / Hub Address
            </label>
            <input
              type="text"
              value={storeAddress}
              onChange={(e) => setStoreAddress(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Display Hours Note
            </label>
            <input
              type="text"
              value={hoursNote}
              onChange={(e) => setHoursNote(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              Low Stock Alert Threshold
            </label>
            <input
              type="number"
              min="0"
              step="1"
              value={lowStock}
              onChange={(e) => setLowStock(e.target.value)}
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3 tabular-nums"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[12px] font-semibold text-[#526058] mb-1">
              GSTIN / FSSAI Registration Note (optional)
            </label>
            <input
              type="text"
              value={taxNote}
              onChange={(e) => setTaxNote(e.target.value)}
              placeholder="e.g. FSSAI: 12345678901234"
              className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-[#157A45] text-white font-semibold hover:bg-[#0F5C33] cursor-pointer"
          >
            <Save className="h-4 w-4" />
            Save Business Settings
          </button>
        </div>
      </form>

      {/* Admin Security & Password Change */}
      <form
        onSubmit={handleChangePassword}
        className="rounded-2xl bg-white border border-[#E6E1D3] p-5 space-y-4 text-[13px]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-[16px] font-bold text-[#132219] flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#157A45]" />
              Admin Security & Password
            </h3>
            <p className="text-[12px] text-[#526058] mt-0.5">
              Rotate any temporary password before sharing or deploying publicly.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-lg bg-[#E9F4EE] text-[#157A45] px-2 py-1 text-[11px] font-semibold shrink-0">
            <ShieldCheck className="h-3.5 w-3.5" />
            {session.source === 'env' ? 'Env Secret' : 'Hashed Auth'}
          </span>
        </div>

        {session.source === 'env' ? (
          <div className="rounded-xl bg-[#F5F3EB] border border-[#E6E1D3] p-3.5 text-[12px] text-[#435249]">
            Admin credentials are currently managed through your server&apos;s{' '}
            <strong>ADMIN_ID</strong> and <strong>ADMIN_PASSWORD</strong>{' '}
            environment variables. Update them in your hosting Secrets panel.
          </div>
        ) : (
          <>
            {session.isTemporary && (
              <div className="rounded-xl bg-[#FFF8EB] border border-[#F2DFB6] p-3 text-[12px] text-[#8A560E]">
                You are currently using a short/temporary password. Change it to a strong password (8+ characters) before going live.
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Admin ID
                </label>
                <input
                  type="text"
                  value={newAdminId}
                  onChange={(e) => setNewAdminId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Current Password *
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  New Password *
                </label>
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 6 chars (8+ recommended)"
                  className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#526058] mb-1">
                  Confirm New Password *
                </label>
                <input
                  type="password"
                  required
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full h-10 rounded-xl border border-[#E6E1D3] px-3"
                />
              </div>
            </div>

            {pwStatus && (
              <div
                className={`rounded-xl px-3.5 py-2.5 text-[12px] font-medium ${
                  pwStatus.tone === 'success'
                    ? 'bg-[#E9F4EE] text-[#0F5C33] border border-[#CBE5D6]'
                    : 'bg-[#FEF3F2] text-[#B42318] border border-[#FECDCA]'
                }`}
              >
                {pwStatus.text}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={changingPw}
                className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-[#132219] text-white font-semibold hover:bg-[#157A45] disabled:opacity-50 cursor-pointer"
              >
                <KeyRound className="h-4 w-4" />
                {changingPw ? 'Updating…' : 'Update Admin Password'}
              </button>
            </div>
          </>
        )}
      </form>

      {/* Maintenance Tools */}
      <div className="rounded-2xl bg-[#F5F3EB] border border-[#E6E1D3] p-5 space-y-3">
        <h3 className="font-display text-[15px] font-bold text-[#132219]">
          Reset Storefront Defaults
        </h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              resetCatalog();
              showToast('Catalog reset to default 28 products & 6 categories', 'info');
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white border border-[#E6E1D3] text-[12px] font-semibold text-[#435249] hover:text-[#132219] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Catalog
          </button>
          <button
            type="button"
            onClick={() => {
              resetBanners();
              showToast('Banners reset to default hero', 'info');
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white border border-[#E6E1D3] text-[12px] font-semibold text-[#435249] hover:text-[#132219] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Banners
          </button>
          <button
            type="button"
            onClick={() => {
              resetOffers();
              showToast('Offers reset to default promo codes', 'info');
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl bg-white border border-[#E6E1D3] text-[12px] font-semibold text-[#435249] hover:text-[#132219] cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Offers
          </button>
        </div>
      </div>
    </div>
  );
};
