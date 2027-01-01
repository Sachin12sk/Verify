import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { adminApi, AuthStatusResponse } from '../../services/adminApi';
import { VegifyLogo } from '../VegifyLogo';

export interface AuthenticatedAdmin {
  token: string;
  adminId: string;
  expiresAt: number;
  source: 'env' | 'claimed';
  isTemporary: boolean;
}

interface AdminLoginPageProps {
  onAuthenticated: (session: AuthenticatedAdmin) => void;
  onExitToStore: () => void;
}

export const AdminLoginPage: React.FC<AdminLoginPageProps> = ({
  onAuthenticated,
  onExitToStore,
}) => {
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [adminId, setAdminId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadStatus = useCallback(() => {
    setLoadingStatus(true);
    setError('');
    adminApi
      .getAuthStatus()
      .then((res) => {
        setStatus(res);
      })
      .catch((err: unknown) => {
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to reach authentication server. Please retry.'
        );
      })
      .finally(() => {
        setLoadingStatus(false);
      });
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const isConfigError = status?.source === 'env-error';
  const isSetupMode = Boolean(status && !status.configured && !isConfigError);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isConfigError) {
      setError(
        status?.configError ??
          'Admin environment secrets are incomplete. Configure both ADMIN_ID and ADMIN_PASSWORD on the server.'
      );
      return;
    }
    setError('');
    const cleanId = adminId.trim();
    if (!cleanId || !password) {
      setError('Please enter both Admin ID and password.');
      return;
    }

    if (isSetupMode) {
      if (password.length < 4) {
        setError('Password must be at least 4 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const sess = await adminApi.setupInitialAdmin(cleanId, password);
        onAuthenticated(sess);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Setup failed.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const sess = await adminApi.login(cleanId, password);
      onAuthenticated(sess);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[#F5F3EB] text-[#132219]">
      <header className="h-16 px-4 sm:px-8 flex items-center justify-between border-b border-[#E6E1D3] bg-[#FCFCFA]">
        <VegifyLogo />
        <button
          type="button"
          onClick={onExitToStore}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#526058] hover:text-[#157A45] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to store
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-[420px] rounded-3xl bg-white border border-[#E6E1D3] shadow-sm p-6 sm:p-8 space-y-6">
          <div className="space-y-2 text-center">
            <span
              className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl mx-auto ${
                isConfigError
                  ? 'bg-[#FEF3F2] text-[#B42318]'
                  : 'bg-[#E9F4EE] text-[#157A45]'
              }`}
            >
              {isConfigError ? (
                <AlertTriangle className="h-6 w-6" strokeWidth={2} />
              ) : isSetupMode ? (
                <UserCheck className="h-6 w-6" strokeWidth={2} />
              ) : (
                <Lock className="h-6 w-6" strokeWidth={2} />
              )}
            </span>
            <h1 className="font-display text-[22px] font-bold tracking-[-0.02em] text-[#132219]">
              {loadingStatus
                ? 'Checking access…'
                : isConfigError
                  ? 'Server Configuration Required'
                  : isSetupMode
                    ? 'Initial Admin Setup'
                    : 'Admin Sign In'}
            </h1>
            <p className="text-[13px] text-[#526058] leading-relaxed">
              {isConfigError
                ? 'Admin sign-in is paused until both server-side environment secrets are configured.'
                : isSetupMode
                  ? 'Set up your server-hashed Admin ID and password once. This setup locks automatically after saving.'
                  : 'Protected VEGIFY management console. Credentials are verified securely on the server.'}
            </p>
          </div>

          {!loadingStatus && isConfigError && (
            <div className="space-y-4">
              <div
                role="alert"
                className="rounded-2xl bg-[#FEF3F2] border border-[#FECDCA] p-4 text-[13px] text-[#912018] leading-relaxed space-y-2"
              >
                <p className="font-semibold">
                  {status?.configError ??
                    'Incomplete Admin environment configuration.'}
                </p>
                {status?.missingEnvVars && status.missingEnvVars.length > 0 && (
                  <p className="text-[12px] text-[#B42318]">
                    Missing secret{status.missingEnvVars.length > 1 ? 's' : ''}:{' '}
                    <span className="font-mono font-semibold">
                      {status.missingEnvVars.join(', ')}
                    </span>
                  </p>
                )}
                <p className="text-[12px] text-[#7A271A]">
                  Open your project&apos;s server <strong>Secrets / Environment</strong> settings, add both{' '}
                  <span className="font-mono">ADMIN_ID</span> and{' '}
                  <span className="font-mono">ADMIN_PASSWORD</span>, then restart the app.
                </p>
              </div>
              <button
                type="button"
                onClick={loadStatus}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] text-[13px] font-semibold text-[#132219] hover:border-[#157A45] hover:text-[#157A45] transition-colors cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                Check Configuration Again
              </button>
            </div>
          )}

          {!loadingStatus && !isConfigError && (
            <form onSubmit={handleSubmit} className="space-y-4">
              {isSetupMode && (
                <div className="rounded-2xl bg-[#FFF8EB] border border-[#F2DFB6] p-3 text-[12px] text-[#8A560E] leading-relaxed">
                  For development you may enter your credentials below, or set{' '}
                  <strong className="font-mono">ADMIN_ID</strong> and{' '}
                  <strong className="font-mono">ADMIN_PASSWORD</strong> in your server Secrets panel. Change to a strong 8+ character password before deploying publicly.
                </div>
              )}

              <div>
                <label
                  htmlFor="admin-login-id"
                  className="block text-[12px] font-semibold text-[#435249] mb-1.5"
                >
                  Admin ID (Phone or Email)
                </label>
                <input
                  id="admin-login-id"
                  type="text"
                  autoComplete="username"
                  required
                  value={adminId}
                  onChange={(e) => setAdminId(e.target.value)}
                  placeholder="Enter Admin ID"
                  className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-login-password"
                  className="block text-[12px] font-semibold text-[#435249] mb-1.5"
                >
                  {isSetupMode ? 'Choose Password' : 'Password'}
                </label>
                <div className="relative">
                  <input
                    id="admin-login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isSetupMode ? 'Create password' : 'Enter password'}
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] pl-3.5 pr-11 text-[14px] text-[#132219] focus:border-[#157A45] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#526058] hover:text-[#132219] cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {isSetupMode && (
                <div>
                  <label
                    htmlFor="admin-login-confirm"
                    className="block text-[12px] font-semibold text-[#435249] mb-1.5"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="admin-login-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full h-11 rounded-xl border border-[#E6E1D3] bg-[#FCFCFA] px-3.5 text-[14px] text-[#132219] focus:border-[#157A45] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#157A45]/15"
                  />
                </div>
              )}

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
                className="w-full h-12 rounded-xl bg-[#157A45] text-white text-[14px] font-semibold hover:bg-[#0F5C33] disabled:opacity-60 transition-colors cursor-pointer shadow-sm shadow-[#157A45]/20"
              >
                {submitting
                  ? 'Please wait…'
                  : isSetupMode
                    ? 'Save Admin Account & Enter'
                    : 'Sign In to Dashboard'}
              </button>
            </form>
          )}

          <div className="pt-4 border-t border-[#EFECE2] flex items-center justify-center gap-1.5 text-[11px] text-[#66736C]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#157A45]" />
            <span>
              Protected server-side session · No credentials stored in browser
            </span>
          </div>
        </div>
      </main>
    </div>
  );
};
