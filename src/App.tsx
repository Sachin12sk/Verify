import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AppBootScreen } from './components/AppBootScreen';
import { BottomNav } from './components/BottomNav';
import { CategoryRail } from './components/CategoryRail';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { HeroSection } from './components/HeroSection';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAUpdateBanner } from './components/PWAUpdateBanner';
import { ProductSection } from './components/ProductSection';
import { PromotionsSection } from './components/PromotionsSection';
import { ToastContainer } from './components/ToastContainer';
import { AuthProvider, useAuth } from './context/AuthContext';
import { StoreProvider, useStore } from './context/StoreContext';
import { COLLECTION_META } from './data/catalog';
import { MobileTab } from './types/store';

// Code-split heavy Admin console (keeps recharts, xlsx & 14 admin views out of customer bundle)
const AdminApp = lazy(() =>
  import('./components/admin/AdminDashboard').then((m) => ({ default: m.AdminApp }))
);
const DeliveryPartnerApp = lazy(() =>
  import('./components/delivery/DeliveryPartnerPanel').then((m) => ({
    default: m.DeliveryPartnerApp,
  }))
);
// Code-split secondary views & interactive overlays so initial homepage JS stays lean
const CategoryListingPage = lazy(() =>
  import('./components/CategoryListingPage').then((m) => ({
    default: m.CategoryListingPage,
  }))
);
const SearchResultsView = lazy(() =>
  import('./components/SearchResultsView').then((m) => ({
    default: m.SearchResultsView,
  }))
);
const ProductDetailSheet = lazy(() =>
  import('./components/ProductDetailSheet').then((m) => ({
    default: m.ProductDetailSheet,
  }))
);
const CartDrawer = lazy(() =>
  import('./components/CartDrawer').then((m) => ({ default: m.CartDrawer }))
);
const LocationModal = lazy(() =>
  import('./components/LocationModal').then((m) => ({ default: m.LocationModal }))
);
const OrdersDrawer = lazy(() =>
  import('./components/OrdersDrawer').then((m) => ({ default: m.OrdersDrawer }))
);
const CustomerAccountModal = lazy(() =>
  import('./components/CustomerAccountModal').then((m) => ({
    default: m.CustomerAccountModal,
  }))
);
const StoreSettingsModal = lazy(() =>
  import('./components/StoreSettingsModal').then((m) => ({
    default: m.StoreSettingsModal,
  }))
);

function getAppRouteMode(): 'store' | 'admin' | 'delivery' {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash === 'admin' || hash.startsWith('admin/')) return 'admin';
  if (hash === 'delivery' || hash.startsWith('delivery/')) return 'delivery';
  return 'store';
}

const StorefrontShell: React.FC<{
  onOpenAdminLogin: () => void;
  onOpenDeliveryLogin: () => void;
}> = ({ onOpenAdminLogin, onOpenDeliveryLogin }) => {
  const {
    view,
    goHome,
    openCategoryPage,
    openCollectionPage,
    searchQuery,
    getProductsByCollection,
    setMobileTab,
    isCartOpen,
    setIsCartOpen,
    isOrdersOpen,
    setIsOrdersOpen,
    isLocationOpen,
    isSettingsOpen,
    activeProduct,
  } = useStore();
  const { isAccountOpen } = useAuth();

  const popularProducts = useMemo(
    () => getProductsByCollection('popular'),
    [getProductsByCollection]
  );
  const bestSellerProducts = useMemo(
    () => getProductsByCollection('bestsellers'),
    [getProductsByCollection]
  );
  const dealProducts = useMemo(
    () => getProductsByCollection('deals'),
    [getProductsByCollection]
  );
  const freshArrivalProducts = useMemo(
    () => getProductsByCollection('fresh-arrivals'),
    [getProductsByCollection]
  );

  const scrollToPopular = useCallback(() => {
    if (view.kind !== 'home') {
      goHome();
      window.setTimeout(() => {
        document.getElementById('popular')?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return;
    }
    document.getElementById('popular')?.scrollIntoView({ behavior: 'smooth' });
  }, [view.kind, goHome]);

  const handleMobileTab = useCallback(
    (tab: MobileTab) => {
      setMobileTab(tab);
      if (tab === 'home') {
        goHome();
      } else if (tab === 'categories') {
        setIsCartOpen(false);
        setIsOrdersOpen(false);
        if (view.kind === 'home') {
          document.getElementById('categories')?.scrollIntoView({ behavior: 'smooth' });
        } else {
          openCategoryPage('daily-essentials');
        }
      } else if (tab === 'cart') {
        setIsOrdersOpen(false);
        setIsCartOpen(true);
      } else if (tab === 'orders') {
        setIsCartOpen(false);
        setIsOrdersOpen(true);
      }
    },
    [setMobileTab, goHome, setIsCartOpen, setIsOrdersOpen, view.kind, openCategoryPage]
  );

  const isSearching = searchQuery.trim().length > 0;

  return (
    <div className="min-h-dvh flex flex-col bg-[#FCFCFA] text-[#132219]">
      <Header onGoHome={goHome} />

      <main className="flex-1">
        {isSearching ? (
          <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-12 text-center text-[13px] text-[#526058]">Searching vegetables…</div>}>
            <SearchResultsView />
          </Suspense>
        ) : view.kind === 'category' ? (
          <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-12 text-center text-[13px] text-[#526058]">Loading category…</div>}>
            <CategoryListingPage categoryId={view.categoryId} />
          </Suspense>
        ) : view.kind === 'collection' ? (
          <Suspense fallback={<div className="mx-auto max-w-7xl px-4 py-12 text-center text-[13px] text-[#526058]">Loading collection…</div>}>
            <CategoryListingPage collection={view.collection} />
          </Suspense>
        ) : (
          <>
            <HeroSection
              onShopNow={scrollToPopular}
              onExploreCategory={(catId) => {
                if (catId) openCategoryPage(catId);
              }}
            />

            <CategoryRail />

            <PromotionsSection
              onShopNow={scrollToPopular}
              onExploreCategory={openCategoryPage}
            />

            <ProductSection
              id="popular"
              collection="popular"
              title={COLLECTION_META.popular.title}
              subtitle={COLLECTION_META.popular.subtitle}
              products={popularProducts}
              onSeeAll={openCollectionPage}
              layout="grid"
              maxItems={10}
            />

            <ProductSection
              id="bestsellers"
              collection="bestsellers"
              title={COLLECTION_META.bestsellers.title}
              subtitle={COLLECTION_META.bestsellers.subtitle}
              products={bestSellerProducts}
              onSeeAll={openCollectionPage}
              layout="row"
              maxItems={8}
            />

            <ProductSection
              id="deals"
              collection="deals"
              title={COLLECTION_META.deals.title}
              subtitle={COLLECTION_META.deals.subtitle}
              products={dealProducts}
              onSeeAll={openCollectionPage}
              layout="row"
              surface="cream"
              maxItems={8}
            />

            <ProductSection
              id="fresh-arrivals"
              collection="fresh-arrivals"
              title={COLLECTION_META['fresh-arrivals'].title}
              subtitle={COLLECTION_META['fresh-arrivals'].subtitle}
              products={freshArrivalProducts}
              onSeeAll={openCollectionPage}
              layout="row"
              maxItems={8}
            />
          </>
        )}
      </main>

      <Footer
        onOpenAdminLogin={onOpenAdminLogin}
        onOpenDeliveryLogin={onOpenDeliveryLogin}
      />

      <BottomNav onSelectTab={handleMobileTab} />

      {/* Lazy-mounted interactive overlays — zero cost until opened */}
      <Suspense fallback={null}>
        {activeProduct && <ProductDetailSheet />}
        {isCartOpen && <CartDrawer />}
        {isLocationOpen && <LocationModal />}
        {isOrdersOpen && <OrdersDrawer />}
        {isAccountOpen && <CustomerAccountModal />}
        {isSettingsOpen && <StoreSettingsModal />}
      </Suspense>
    </div>
  );
};

const RootRouter: React.FC = () => {
  const [routeMode, setRouteMode] = useState<'store' | 'admin' | 'delivery'>(() =>
    getAppRouteMode()
  );

  useEffect(() => {
    const sync = () => setRouteMode(getAppRouteMode());
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  const openAdminLogin = useCallback(() => {
    window.history.pushState(null, '', '#/admin/login');
    setRouteMode('admin');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const openDeliveryLogin = useCallback(() => {
    window.history.pushState(null, '', '#/delivery/login');
    setRouteMode('delivery');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const exitToStore = useCallback(() => {
    window.history.pushState(null, '', '#/');
    setRouteMode('store');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  return (
    <>
      {routeMode === 'admin' ? (
        <Suspense fallback={<AppBootScreen />}>
          <AdminApp onExitToStore={exitToStore} />
        </Suspense>
      ) : routeMode === 'delivery' ? (
        <Suspense fallback={<AppBootScreen />}>
          <DeliveryPartnerApp onExitToStore={exitToStore} />
        </Suspense>
      ) : (
        <StorefrontShell
          onOpenAdminLogin={openAdminLogin}
          onOpenDeliveryLogin={openDeliveryLogin}
        />
      )}
      <OfflineIndicator />
      <PWAUpdateBanner />
      <ToastContainer />
    </>
  );
};

export default function App() {
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  return (
    <StoreProvider>
      <AuthProvider>
        {mapsQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        <RootRouter />
      </AuthProvider>
    </StoreProvider>
  );
}
