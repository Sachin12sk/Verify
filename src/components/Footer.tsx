import React from 'react';
import { Clock, Leaf, ShieldCheck } from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { PWAInstallButton } from './PWAInstallButton';
import { VegifyLogo } from './VegifyLogo';

interface FooterProps {
  onOpenAdminLogin: () => void;
  onOpenDeliveryLogin: () => void;
}

export const Footer: React.FC<FooterProps> = ({
  onOpenAdminLogin,
  onOpenDeliveryLogin,
}) => {
  const { categories, openCategoryPage, settings } = useStore();

  return (
    <footer className="mt-8 sm:mt-10 border-t border-[#E6E1D3] bg-[#F5F3EB] pb-36 md:pb-12">
      {/* Calm Quality Strip */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-9 sm:py-11 border-b border-[#E6E1D3]">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 sm:gap-8">
          <div className="flex items-start gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-[#E6E1D3] text-[#157A45]">
              <Leaf className="h-5 w-5" strokeWidth={1.9} />
            </span>
            <div>
              <h3 className="font-display text-[15px] font-bold text-[#132219]">
                Morning-picked harvest
              </h3>
              <p className="text-[13px] text-[#526058] mt-0.5 leading-relaxed">
                Sourced directly from partner farms before dawn for crisp crunch.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-[#E6E1D3] text-[#157A45]">
              <Clock className="h-5 w-5" strokeWidth={1.9} />
            </span>
            <div>
              <h3 className="font-display text-[15px] font-bold text-[#132219]">
                Fast scheduled delivery
              </h3>
              <p className="text-[13px] text-[#526058] mt-0.5 leading-relaxed">
                {settings.businessHoursNote} · Approx. 1 hour express delivery.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white border border-[#E6E1D3] text-[#157A45]">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.9} />
            </span>
            <div>
              <h3 className="font-display text-[15px] font-bold text-[#132219]">
                Freshness guarantee
              </h3>
              <p className="text-[13px] text-[#526058] mt-0.5 leading-relaxed">
                Instant replacement or refund if anything arrives less than crisp.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Directory */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div>
          <VegifyLogo />
          <p className="text-[13px] text-[#526058] mt-2">
            {settings.storeName} · {settings.businessHoursNote}
          </p>
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] font-medium text-[#435249]">
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => openCategoryPage(cat.id)}
              className="hover:text-[#157A45] transition-colors cursor-pointer"
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 mt-6 pt-4 border-t border-[#E6E1D3]/70 flex flex-wrap items-center justify-between gap-3 text-[12px] text-[#66736C]">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>
            © {new Date().getFullYear()} {settings.storeName} Fresh Foods
          </span>
          <span aria-hidden="true" className="text-[#C7C1B2]">·</span>
          <span>
            WhatsApp:{' '}
            <strong className="text-[#435249] font-medium tabular-nums">
              {settings.whatsappDisplayNumber}
            </strong>
          </span>
          <span aria-hidden="true" className="text-[#C7C1B2]">·</span>
          <span className="tabular-nums text-[#526058]" title="Current VEGIFY version">
            About · v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0'}
          </span>
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <PWAInstallButton variant="footer" />
          <button
            type="button"
            onClick={onOpenDeliveryLogin}
            className="text-[11px] font-medium text-[#526058] hover:text-[#157A45] transition-colors cursor-pointer"
          >
            Delivery Partner Login
          </button>
          {/* Discreet Admin Login link kept quietly at the very bottom */}
          <button
            type="button"
            onClick={onOpenAdminLogin}
            className="text-[11px] text-[#8A948E] hover:text-[#157A45] transition-colors cursor-pointer"
          >
            Admin Login
          </button>
        </div>
      </div>
    </footer>
  );
};
