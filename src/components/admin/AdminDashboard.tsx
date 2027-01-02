import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Ban,
  BarChart3,
  Bike,
  Boxes,
  ExternalLink,
  FileSpreadsheet,
  FolderKanban,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Percent,
  Radio,
  Settings,
  ShoppingBag,
  Smartphone,
  Tag,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { adminApi } from '../../services/adminApi';
import { AdminSection } from '../../types/store';
import { VegifyLogo } from '../VegifyLogo';
import { AdminLoginPage, AuthenticatedAdmin } from './AdminLoginPage';
import { AdminBannersSection } from './sections/AdminBannersSection';
import { AdminCancellationRequestsSection } from './sections/AdminCancellationRequestsSection';
import { AdminBusinessSettingsSection } from './sections/AdminBusinessSettingsSection';
import { AdminCategoriesSection } from './sections/AdminCategoriesSection';
import { AdminCustomersSection } from './sections/AdminCustomersSection';
import { AdminDeliverySection } from './sections/AdminDeliverySection';
import { AdminInventorySection } from './sections/AdminInventorySection';
import { AdminOffersSection } from './sections/AdminOffersSection';
import { AdminOrdersSection } from './sections/AdminOrdersSection';
import { AdminOverviewSection } from './sections/AdminOverviewSection';
import { AdminPricingSection } from './sections/AdminPricingSection';
import { AdminProductsSection } from './sections/AdminProductsSection';

const AdminBulkPriceManager = lazy(() =>
  import('./sections/AdminBulkPriceManager').then((m) => ({
    default: m.AdminBulkPriceManager,
  }))
);
const AdminReportsSection = lazy(() =>
  import('./sections/AdminReportsSection').then((m) => ({
    default: m.AdminReportsSection,
  }))
);
const AdminDeliveryPartnersSection = lazy(() =>
  import('./sections/AdminDeliveryPartnersSection').then((m) => ({
    default: m.AdminDeliveryPartnersSection,
  }))
);
const AdminLiveTrackingSection = lazy(() =>
  import('./sections/AdminLiveTrackingSection').then((m) => ({
    default: m.AdminLiveTrackingSection,
  }))
);
const AdminAppUpdateSection = lazy(() =>
  import('./sections/AdminAppUpdateSection').then((m) => ({
    default: m.AdminAppUpdateSection,
  }))
);

interface AdminAppProps {
  onExitToStore: () => void;
}

const NAV_ITEMS: {
  id: AdminSection;
  label: string;
  icon: React.ReactNode;
}[] = [
  { id: 'overview', label: 'Dashboard Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: 'products', label: 'Product Management', icon: <Package className="h-4 w-4" /> },
  { id: 'categories', label: 'Category Management', icon: <FolderKanban className="h-4 w-4" /> },
  { id: 'orders', label: 'Order Management', icon: <ShoppingBag className="h-4 w-4" /> },
  {
    id: 'cancellation-requests',
    label: 'CANCELLATION REQUESTS',
    icon: <Ban className="h-4 w-4" />,
  },
  { id: 'customers', label: 'Customer Management', icon: <Users className="h-4 w-4" /> },
  { id: 'inventory', label: 'Inventory / Stock', icon: <Boxes className="h-4 w-4" /> },
  { id: 'pricing', label: 'Pricing Management', icon: <Tag className="h-4 w-4" /> },
  { id: 'bulk-pricing', label: 'Bulk Price Manager', icon: <FileSpreadsheet className="h-4 w-4" /> },
  { id: 'delivery', label: 'Delivery Settings', icon: <Truck className="h-4 w-4" /> },
  {
    id: 'delivery-partners',
    label: 'Delivery Partner Management',
    icon: <Bike className="h-4 w-4" />,
  },
  {
    id: 'live-tracking',
    label: 'Live Delivery Tracking',
    icon: <Radio className="h-4 w-4" />,
  },
  { id: 'banners', label: 'Banner Management', icon: <ImageIcon className="h-4 w-4" /> },
  { id: 'offers', label: 'Offers & Discounts', icon: <Percent className="h-4 w-4" /> },
  { id: 'reports', label: 'Analytics & Reports', icon: <BarChart3 className="h-4 w-4" /> },
  {
    id: 'app-update',
    label: 'APP UPDATE MANAGEMENT',
    icon: <Smartphone className="h-4 w-4" />,
  },
  { id: 'settings', label: 'Business Settings', icon: <Settings className="h-4 w-4" /> },
];

export const AdminApp: React.FC<AdminAppProps> = ({ onExitToStore }) => {
  const {
    schedule,
    orders,
    cancellationRequests,
    showToast,
    syncAdminSnapshot,
    clearAdminSessionToken,
  } = useStore();
  // Session token kept strictly in JS/React memory (never stored in localStorage/sessionStorage)
  const [session, setSession] = useState<AuthenticatedAdmin | null>(null);
  const [section, setSection] = useState<AdminSection>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Sync URL hash cleanly between #/admin/login and #/admin/<section>
  useEffect(() => {
    const targetHash = session
      ? section === 'overview'
        ? '#/admin'
        : `#/admin/${section}`
      : '#/admin/login';
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
  }, [session, section]);

  // Periodically verify session validity against server
  useEffect(() => {
    if (!session) return;
    let active = true;
    adminApi
      .me(session.token)
      .then((me) => {
        if (!active) return;
        setSession((prev) =>
          prev
            ? {
                ...prev,
                adminId: me.adminId,
                expiresAt: me.expiresAt,
                source: me.source,
                isTemporary: me.isTemporary,
              }
            : null
        );
      })
      .catch(() => {
        if (active) {
          clearAdminSessionToken();
          setSession(null);
          showToast('Admin session expired. Please sign in again.', 'info');
        }
      });
    return () => {
      active = false;
    };
  }, [session?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync full persistent server database whenever Admin session starts or refreshes
  useEffect(() => {
    if (!session) {
      clearAdminSessionToken();
      return;
    }
    syncAdminSnapshot(session.token);
  }, [session?.token, syncAdminSnapshot, clearAdminSessionToken]);

  const handleLogout = async () => {
    if (session) {
      try {
        await adminApi.logout(session.token);
      } catch {
        // Ignore network errors during logout
      }
    }
    clearAdminSessionToken();
    setSession(null);
    setSection('overview');
    showToast('Signed out of Admin Dashboard', 'info');
  };

  // Protected route gate: unauthenticated users ONLY see AdminLoginPage
  if (!session) {
    return (
      <AdminLoginPage
        onAuthenticated={(sess) => {
          setSession(sess);
          setSection('overview');
          showToast('Signed in to VEGIFY Admin', 'success');
        }}
        onExitToStore={onExitToStore}
      />
    );
  }

  const activeNav =
    NAV_ITEMS.find((n) => n.id === section) ?? NAV_ITEMS[0];
  const pendingOrdersCount = orders.filter(
    (o) =>
      o.status === 'Order Received' ||
      o.status === 'Awaiting Confirmation' ||
      o.status === 'Awaiting Price Approval' ||
      o.status === 'Pending Approval'
  ).length;
  const pendingCancellationsCount = cancellationRequests.filter(
    (r) => r.status === 'pending'
  ).length;

  const renderSection = () => {
    switch (section) {
      case 'overview':
        return <AdminOverviewSection onNavigate={setSection} />;
      case 'products':
        return <AdminProductsSection adminToken={session.token} />;
      case 'categories':
        return <AdminCategoriesSection adminToken={session.token} />;
      case 'orders':
        return (
          <AdminOrdersSection
            onNavigate={setSection}
            adminToken={session.token}
          />
        );
      case 'cancellation-requests':
        return <AdminCancellationRequestsSection adminId={session.adminId} />;
      case 'customers':
        return <AdminCustomersSection />;
      case 'inventory':
        return <AdminInventorySection />;
      case 'pricing':
        return <AdminPricingSection />;
      case 'bulk-pricing':
        return (
          <AdminBulkPriceManager
            adminToken={session.token}
            adminId={session.adminId}
          />
        );
      case 'delivery':
        return <AdminDeliverySection />;
      case 'delivery-partners':
        return <AdminDeliveryPartnersSection adminToken={session.token} />;
      case 'live-tracking':
        return <AdminLiveTrackingSection adminToken={session.token} />;
      case 'banners':
        return <AdminBannersSection adminToken={session.token} />;
      case 'offers':
        return <AdminOffersSection adminToken={session.token} />;
      case 'reports':
        return <AdminReportsSection onNavigate={setSection} />;
      case 'app-update':
        return (
          <AdminAppUpdateSection
            adminToken={session.token}
            adminId={session.adminId}
          />
        );
      case 'settings':
        return (
          <AdminBusinessSettingsSection
            session={session}
            onSessionRefreshed={setSession}
          />
        );
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 border-b border-[#E6E1D3] flex items-center justify-between shrink-0">
        <div>
          <VegifyLogo />
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#157A45] -mt-0.5 pl-9">
            Admin Console
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden h-8 w-8 rounded-lg bg-[#F5F3EB] text-[#526058] flex items-center justify-center cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav
        aria-label="Admin dashboard navigation"
        className="flex-1 overflow-y-auto p-3 space-y-0.5"
      >
        {NAV_ITEMS.map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSection(item.id);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#157A45] text-white font-semibold'
                  : 'text-[#435249] hover:bg-[#F5F3EB] hover:text-[#132219]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0 truncate">
                {item.icon}
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'orders' && pendingOrdersCount > 0 && (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-[#FFF8EB] text-[#8A560E]'
                  }`}
                >
                  {pendingOrdersCount}
                </span>
              )}
              {item.id === 'cancellation-requests' &&
                pendingCancellationsCount > 0 && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-[#FFF1F2] text-[#BE123C]'
                    }`}
                  >
                    {pendingCancellationsCount}
                  </span>
                )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[#E6E1D3] space-y-1.5 shrink-0">
        <button
          type="button"
          onClick={onExitToStore}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium text-[#435249] hover:bg-[#F5F3EB] cursor-pointer"
        >
          <ExternalLink className="h-4 w-4 text-[#157A45]" />
          View Storefront
        </button>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium text-[#B42318] hover:bg-[#FEF3F2] cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh flex bg-[#F5F3EB]/70 text-[#132219]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 bg-white border-r border-[#E6E1D3] flex-col sticky top-0 h-dvh">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-[#132219]/45 backdrop-blur-xs"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-72 max-w-[85vw] h-full bg-white border-r border-[#E6E1D3] shadow-2xl"
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-6 lg:px-8 border-b border-[#E6E1D3] bg-[#FCFCFA] sticky top-0 z-30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open admin menu"
              className="lg:hidden h-9 w-9 rounded-xl bg-[#F5F3EB] text-[#132219] flex items-center justify-center cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="font-display text-[18px] sm:text-[20px] font-bold text-[#132219] truncate">
              {activeNav.label}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-[12px] text-[#526058] tabular-nums">
              {schedule.nowFormattedIST}
            </span>
            <span className="hidden sm:inline rounded-lg bg-[#E9F4EE] text-[#157A45] px-2.5 py-1 text-[11px] font-semibold">
              {session.adminId}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto space-y-5">
          {session.isTemporary && section !== 'settings' && (
            <div className="rounded-2xl bg-[#FFF8EB] border border-[#F2DFB6] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#8A560E]">
              <span>
                You are signed in with a temporary/short password. Update it before public deployment.
              </span>
              <button
                type="button"
                onClick={() => setSection('settings')}
                className="text-[12px] font-bold underline cursor-pointer"
              >
                Change Password
              </button>
            </div>
          )}

          <Suspense
            fallback={
              <div className="rounded-2xl bg-white border border-[#E6E1D3] p-8 text-center text-[13px] text-[#526058]">
                Loading module…
              </div>
            }
          >
            {renderSection()}
          </Suspense>
        </main>
      </div>
    </div>
  );
};
