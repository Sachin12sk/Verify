import React, { useState } from 'react';
import {
  ArrowLeft,
  Bike,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { deliveryPartnerApi } from '../../services/deliveryPartnerApi';
import { DeliveryPartnerSession } from '../../types/deliveryPartner';
import { VegifyLogo } from '../VegifyLogo';

interface DeliveryPartnerLoginPageProps {
  onAuthenticated: (session: DeliveryPartnerSession) => void;
  onExitToStore: () => void;
}

export const DeliveryPartnerLoginPage: React.FC<DeliveryPartnerLoginPageProps> = ({
  onAuthenticated,
  onExitToStore,
}) => {
  const [partnerId, setPartnerId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanId = partnerId.trim().replace(/\s+/g, '').toUpperCase();
    if (!cleanId || !password) {
      setError('Please enter both Partner ID and password.');
      return;
    }
    setSubmitting(true);
    try {
      const session = await deliveryPartnerApi.login(cleanId, password);
      onAuthenticated(session);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to sign in. Please check your Partner ID and password.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-gradient-to-b from-[#E9F4EE] via-white to-[#F7FBF8] text-[#132219]">
      <header className="h-16 px-4 sm:px-6 flex items-center justify-between border-b border-[#D8EADF] bg-white/95 backdrop-blur-xs">
        <div className="flex items-center gap-2">
          <VegifyLogo />
          <span className="hidden sm:inline-block rounded-lg bg-[#E9F4EE] text-[#157A45] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
            Partner
          </span>
        </div>
        <button
          type="button"
          onClick={onExitToStore}
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#435249] hover:text-[#157A45] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to store
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:p-6">
        <div className="w-full max-w-[400px] rounded-3xl bg-white border border-[#D8EADF] shadow-lg shadow-[#157A45]/8 p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2.5">
            <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-[#157A45] text-white shadow-md shadow-[#157A45]/25 mx-auto">
              <Bike className="h-7 w-7" strokeWidth={2} />
            </div>
            <div>
              <h1 className="font-display text-[23px] font-bold tracking-[-0.02em] text-[#132219]">
                Delivery Partner Login
              </h1>
              <p className="text-[13px] text-[#526058] mt-1 leading-relaxed">
                Sign in with your unique Partner ID and password provided by Main Admin.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="partner-login-id"
                className="block text-[12px] font-semibold text-[#2C3A32] mb-1.5"
              >
                Partner ID
              </label>
              <input
                id="partner-login-id"
                type="text"
                autoComplete="username"
                autoCapitalize="characters"
                required
                value={partnerId}
                onChange={(e) => setPartnerId(e.target.value.toUpperCase())}
                placeholder="e.g. DEL-101"
                className="w-full h-12 rounded-xl border border-[#CBE5D6] bg-[#FCFCFA] px-4 text-[15px] font-mono text-[#132219] placeholder:font-sans placeholder:text-[#8A948E] focus:border-[#157A45] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
              />
            </div>

            <div>
              <label
                htmlFor="partner-login-password"
                className="block text-[12px] font-semibold text-[#2C3A32] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-[#738079] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="partner-login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-12 rounded-xl border border-[#CBE5D6] bg-[#FCFCFA] pl-10 pr-11 text-[15px] text-[#132219] focus:border-[#157A45] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#526058] hover:text-[#157A45] cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] px-3.5 py-2.5 text-[13px] font-medium text-[#B42318]"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-xl bg-[#157A45] text-white text-[15px] font-bold hover:bg-[#0F5C33] disabled:opacity-60 transition-colors cursor-pointer flex items-center justify-center gap-2 shadow-sm shadow-[#157A45]/25"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in…
                </>
              ) : (
                'Sign In as Partner'
              )}
            </button>
          </form>

          <div className="pt-4 border-t border-[#E6F0EA] text-center space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#526058]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#157A45]" />
              Separate secure partner access · Managed by Main Admin
            </div>
            <p className="text-[11px] text-[#738079]">
              Forgot your password? Contact VEGIFY Main Admin to reset it.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
};
