import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth';
import { AdminLayout } from './Layout';
import { Spinner } from './ui';
import { LoginPage } from './pages/LoginPage';
import { ForcePasswordPage } from './pages/ForcePasswordPage';
import { DashboardPage } from './pages/DashboardPage';
import { OrdersPage } from './pages/OrdersPage';
import { OrderDetailPage } from './pages/OrderDetailPage';
import { ProductsPage } from './pages/ProductsPage';
import { ProductEditorPage } from './pages/ProductEditorPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { MessagesPage } from './pages/MessagesPage';
import { SettingsPage } from './pages/SettingsPage';
import { AccountPage } from './pages/AccountPage';
import { TeamPage } from './pages/TeamPage';

const LabelsPage = lazy(() => import('./pages/LabelsPage').then((m) => ({ default: m.LabelsPage })));
const IngredientsPage = lazy(() => import('./pages/IngredientsPage').then((m) => ({ default: m.IngredientsPage })));
const RecipesPage = lazy(() => import('./pages/RecipesPage').then((m) => ({ default: m.RecipesPage })));
const RecipeEditorPage = lazy(() => import('./pages/RecipeEditorPage').then((m) => ({ default: m.RecipeEditorPage })));
const ExpensesPage = lazy(() => import('./pages/ExpensesPage').then((m) => ({ default: m.ExpensesPage })));
const DeliveryLabelsPage = lazy(() => import('./pages/DeliveryLabelsPage').then((m) => ({ default: m.DeliveryLabelsPage })));

function Gate() {
  const { admin, checking } = useAuth();
  if (checking) return <Spinner label="Checking your session…" />;
  if (!admin) return <LoginPage />;
  if (admin.mustChangePassword) return <ForcePasswordPage />;
  return (
    <AdminLayout>
      <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/orders/:id" element={<OrderDetailPage />} />
        <Route path="/products" element={<ProductsPage />} />
        <Route path="/products/new" element={<ProductEditorPage />} />
        <Route path="/products/:id" element={<ProductEditorPage />} />
        <Route path="/categories" element={<CategoriesPage />} />
        <Route path="/messages" element={<MessagesPage />} />
        <Route path="/labels" element={<LabelsPage />} />
        <Route path="/delivery-labels" element={<DeliveryLabelsPage />} />
        <Route path="/ingredients" element={<IngredientsPage />} />
        <Route path="/costing" element={<RecipesPage />} />
        <Route path="/costing/:id" element={<RecipeEditorPage />} />
        <Route path="/expenses" element={<ExpensesPage />} />
        <Route path="/settings" element={admin.role === 'owner' ? <SettingsPage /> : <Navigate to="/" replace />} />
        <Route path="/team" element={admin.role === 'owner' ? <TeamPage /> : <Navigate to="/" replace />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </AdminLayout>
  );
}

export default function AdminApp() {
  return (
    <BrowserRouter basename="/control-panel">
      <AuthProvider>
        <div className="min-h-screen bg-abhee-cream text-abhee-ink font-[family-name:var(--font-body)]">
          <Gate />
        </div>
      </AuthProvider>
    </BrowserRouter>
  );
}
