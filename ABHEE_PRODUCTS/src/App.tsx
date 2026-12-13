import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { StoreProvider } from './context/StoreContext';
import { SiteLayout } from './components/layout/SiteLayout';
import { CustomCursor } from './components/ui/CustomCursor';
import { HomePage } from './pages/HomePage';
import { useVisitorHeartbeat } from './lib/useVisitorHeartbeat';

// The home page ships with the first download; every other page loads when it is first opened,
// and the pages people usually visit next are fetched quietly in the background.
const loadShopPage = () => import('./pages/ShopPage').then((m) => ({ default: m.ShopPage }));
const loadCategoryPage = () => import('./pages/CategoryPage').then((m) => ({ default: m.CategoryPage }));
const loadProductDetailPage = () => import('./pages/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage }));
const loadCartPage = () => import('./pages/CartPage').then((m) => ({ default: m.CartPage }));
const loadCheckoutPage = () => import('./pages/CheckoutPage').then((m) => ({ default: m.CheckoutPage }));
const loadAboutPage = () => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage }));
const loadContactPage = () => import('./pages/ContactPage').then((m) => ({ default: m.ContactPage }));
const loadPrivacyPage = () => import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage }));
const loadCancellationRefundPage = () => import('./pages/CancellationRefundPage').then((m) => ({ default: m.CancellationRefundPage }));
const ShopPage = lazy(loadShopPage);
const CategoryPage = lazy(loadCategoryPage);
const ProductDetailPage = lazy(loadProductDetailPage);
const CartPage = lazy(loadCartPage);
const CheckoutPage = lazy(loadCheckoutPage);
const AboutPage = lazy(loadAboutPage);
const ContactPage = lazy(loadContactPage);
const PrivacyPage = lazy(loadPrivacyPage);
const CancellationRefundPage = lazy(loadCancellationRefundPage);

function usePrefetchPages() {
  useEffect(() => {
    const run = () => {
      void loadShopPage();
      void loadProductDetailPage();
      void loadCartPage();
      void loadCheckoutPage();
      void loadCategoryPage();
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number };
    const id = w.requestIdleCallback ? w.requestIdleCallback(run) : window.setTimeout(run, 1500);
    return () => {
      if (!w.requestIdleCallback) window.clearTimeout(id);
    };
  }, []);
}

function VisitorHeartbeat() {
  useVisitorHeartbeat();
  return null;
}

function PageFallback() {
  return <div className="min-h-[60vh]" aria-busy="true" />;
}

export default function App() {
  usePrefetchPages();
  return (
    <BrowserRouter>
      <StoreProvider>
        <CustomCursor />
        <VisitorHeartbeat />
        <SiteLayout>
          <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/shop" element={<ShopPage />} />
            <Route path="/category/:slug" element={<CategoryPage />} />
            <Route path="/product/:slug" element={<ProductDetailPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/cancellation-refund" element={<CancellationRefundPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
        </SiteLayout>
      </StoreProvider>
    </BrowserRouter>
  );
}
