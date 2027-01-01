import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[128px] md:bottom-5 left-3 md:left-4 z-50 max-w-[calc(100vw-1.5rem)] sm:max-w-sm inline-flex items-start gap-2.5 rounded-xl bg-[#132219] text-white border border-white/10 px-3.5 py-2.5 text-[12px] leading-snug font-medium shadow-lg"
    >
      <WifiOff className="h-4 w-4 text-[#F59E0B] shrink-0 mt-0.5" />
      <span>
        Offline mode — showing saved catalog. Live prices and stock refresh online before ordering.
      </span>
    </div>
  );
};
