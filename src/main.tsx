import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { configureNativeShellOnBoot } from './services/nativeShell';
import { installGlobalTouchZoomGuard } from './services/touchZoomGuard';
import './index.css';

// Register Google Maps quota/auth error listener before React renders
// (Service worker registration is managed safely inside PWAUpdateBanner with prompted updates)
if (typeof window !== 'undefined') {
  configureNativeShellOnBoot();
  installGlobalTouchZoomGuard();
  (window as Window & { gm_authFailure?: () => void }).gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    origConsoleError.apply(console, args);
    const msg = args.map((a) => String(a)).join(' ');
    if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  };
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
