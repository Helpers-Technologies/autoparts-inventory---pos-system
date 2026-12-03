import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./store/AuthContext";
import { ProtectedShell } from "./components/layout/ProtectedShell";
import { PageLoading } from "./components/layout/PageLoading";

import { LoginPage } from "./pages/LoginPage";
import { ActivationPage } from "./pages/ActivationPage";
import { FirstRunSetupPage } from "./pages/FirstRunSetupPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ProductDetailPage } from "./pages/ProductDetailPage";
import { SuppliersPage } from "./pages/SuppliersPage";
import { SupplierDetailPage } from "./pages/SupplierDetailPage";
import { CustomersPage } from "./pages/CustomersPage";
import { CustomerDetailPage } from "./pages/CustomerDetailPage";
import { PurchaseInvoicesPage } from "./pages/PurchaseInvoicesPage";
import { PurchaseInvoiceDetailPage } from "./pages/PurchaseInvoiceDetailPage";
import { PurchaseInvoiceEditPage } from "./pages/PurchaseInvoiceEditPage";
import { PurchaseInvoicePrintPage } from "./pages/PurchaseInvoicePrintPage";
import { ProductBarcodePrintPage } from "./pages/ProductBarcodePrintPage";
import { SalesInvoicesPage } from "./pages/SalesInvoicesPage";
import { SalesInvoiceEditPage } from "./pages/SalesInvoiceEditPage";
import { SalesInvoiceDetailPage } from "./pages/SalesInvoiceDetailPage";
import { SalesInvoicePrintPage } from "./pages/SalesInvoicePrintPage";
import { AlertsPage } from "./pages/AlertsPage";
import { QuotationsPage } from "./pages/QuotationsPage";
import { StocktakesPage } from "./pages/StocktakesPage";
import { BackupAndRestorePage } from "./pages/BackupAndRestorePage";
import { LicenseAndUpdatesPage } from "./pages/LicenseAndUpdatesPage";
import { StocktakeDetailPage } from "./pages/StocktakeDetailPage";
import { QuotationNewPage } from "./pages/QuotationNewPage";
import { QuotationEditPage } from "./pages/QuotationEditPage";
import { QuotationDetailPage } from "./pages/QuotationDetailPage";
import { QuotationPrintPage } from "./pages/QuotationPrintPage";
import { DuesPage } from "./pages/DuesPage";
import { EmployeeReportPage } from "./pages/EmployeeReportPage";
import { UsersPage } from "./pages/UsersPage";
import { ReturnsPage } from "./pages/ReturnsPage";
import { DriversPage } from "./pages/DriversPage";
import { DriverDetailPage } from "./pages/DriverDetailPage";
import { DriverStatementPrintPage } from "./pages/DriverStatementPrintPage";
import { EmployeeProfilePage } from "./pages/EmployeeProfilePage";
import { HelpPage } from "./pages/HelpPage";
import { AuditLogPage } from "./pages/AuditLogPage";
import { CustomerStatementPrintPage } from "./pages/CustomerStatementPrintPage";
import { SupplierStatementPrintPage } from "./pages/SupplierStatementPrintPage";
import { SalesInvoiceReceiptPrintPage } from "./pages/SalesInvoiceReceiptPrintPage";
import { CustomerGaragePage } from "./pages/CustomerGaragePage";
import { PartAlternativesPage } from "./pages/PartAlternativesPage";
import { WarrantyCenterPage } from "./pages/WarrantyCenterPage";
import { PurchasingAssistantPage } from "./pages/PurchasingAssistantPage";
import { BranchesPage } from "./pages/BranchesPage";
import { PricingRulesPage } from "./pages/PricingRulesPage";
import { DiscountCodesPage } from "./pages/DiscountCodesPage";
import { MarketingPage } from "./pages/MarketingPage";
import { ShiftsPage } from "./pages/ShiftsPage";
import { EmployeesPage } from "./pages/EmployeesPage";
import { useCollectionHydration, type DeferredCollection } from "./store/HydrationContext";
import { AppBootScreen } from "./components/layout/AppBootScreen";
import { ProjectionUpgradeGate } from "./components/layout/ProjectionUpgradeGate";

const ProductsPage = lazy(() => import("./pages/ProductsPage").then(module => ({ default: module.ProductsPage })));
const InventoryPage = lazy(() => import("./pages/InventoryPage").then(module => ({ default: module.InventoryPage })));
const PurchaseInvoiceNewPage = lazy(() => import("./pages/PurchaseInvoiceNewPage").then(module => ({ default: module.PurchaseInvoiceNewPage })));
const SalesInvoiceNewPage = lazy(() => import("./pages/SalesInvoiceNewPage").then(module => ({ default: module.SalesInvoiceNewPage })));
const CashboxPage = lazy(() => import("./pages/CashboxPage").then(module => ({ default: module.CashboxPage })));
const ReportsPage = lazy(() => import("./pages/ReportsPage").then(module => ({ default: module.ReportsPage })));
const AdvancedAnalyticsPage = lazy(() => import("./pages/AdvancedAnalyticsPage").then(module => ({ default: module.AdvancedAnalyticsPage })));
const SettingsPage = lazy(() => import("./pages/SettingsPage").then(module => ({ default: module.SettingsPage })));
const POSPage = lazy(() => import("./pages/POSPage").then(module => ({ default: module.POSPage })));
const VehicleCatalogPage = lazy(() => import("./pages/VehicleCatalogPage").then(module => ({ default: module.VehicleCatalogPage })));
const PartsFinderPage = lazy(() => import("./pages/PartsFinderPage").then(module => ({ default: module.PartsFinderPage })));
const AutoPartsReportsPage = lazy(() => import("./pages/AutoPartsReportsPage").then(module => ({ default: module.AutoPartsReportsPage })));
const ShippingManagementPage = lazy(() => import("./pages/ShippingManagementPage").then(module => ({ default: module.ShippingManagementPage })));
const IntegrationsPage = lazy(() => import("./pages/IntegrationsPage").then(module => ({ default: module.IntegrationsPage })));
const EInvoicingPage = lazy(() => import("./pages/EInvoicingPage").then(module => ({ default: module.EInvoicingPage })));

function CollectionHydrationGate({
  collections,
  children,
}: {
  collections: readonly DeferredCollection[];
  children: ReactNode;
}) {
  const { collectionState, hydrateCollections, areCollectionsLoaded } = useCollectionHydration();
  const loaded = areCollectionsLoaded(collections);
  useEffect(() => {
    if (!loaded) void hydrateCollections(collections);
  }, [loaded, collections, collectionState, hydrateCollections]);
  return loaded ? children : <AppBootScreen delayMs={0} />;
}

const SALES_PRINT_COLLECTIONS = ["customers", "salesInvoices", "salesReturns", "cashEntries"] as const;
const PURCHASE_PRINT_COLLECTIONS = ["purchaseInvoices", "purchaseReturns", "cashEntries"] as const;

export default function App() {
  const { auth, isDesktop, licenseStatus, ownerExists, ownerCheckPending } = useAuth();

  if (isDesktop) {
    if (!licenseStatus || licenseStatus.state !== "active") {
      return (
        <Suspense fallback={<PageLoading />}>
          <ActivationPage />
        </Suspense>
      );
    }
    if (ownerCheckPending) {
      return (
        <div className="min-h-screen grid place-items-center bg-canvas" dir="rtl">
          <div className="text-sm text-ink-faint">جاري فحص حساب المدير...</div>
        </div>
      );
    }
    if (!ownerExists) {
      return (
        <Suspense fallback={<PageLoading />}>
          <FirstRunSetupPage />
        </Suspense>
      );
    }
  }

  return (
    <ProjectionUpgradeGate enabled={isDesktop && auth.isAuthenticated && !window.desktopAPI?.isInternalPrint}>
    <Routes>
      <Route
        path="/login"
        element={auth.isAuthenticated ? <Navigate to="/" replace /> : <LoginPage />}
      />
      {/* Print routes (no layout) */}
      <Route path="/sales/:id/print" element={<CollectionHydrationGate collections={SALES_PRINT_COLLECTIONS}><SalesInvoicePrintPage /></CollectionHydrationGate>} />
      <Route path="/sales/:id/receipt" element={<CollectionHydrationGate collections={SALES_PRINT_COLLECTIONS}><SalesInvoiceReceiptPrintPage /></CollectionHydrationGate>} />
      <Route path="/purchases/:id/print" element={<CollectionHydrationGate collections={PURCHASE_PRINT_COLLECTIONS}><PurchaseInvoicePrintPage /></CollectionHydrationGate>} />
      <Route path="/customers/:id/statement" element={<CollectionHydrationGate collections={SALES_PRINT_COLLECTIONS}><CustomerStatementPrintPage /></CollectionHydrationGate>} />
      <Route path="/suppliers/:id/statement" element={<CollectionHydrationGate collections={PURCHASE_PRINT_COLLECTIONS}><SupplierStatementPrintPage /></CollectionHydrationGate>} />
      <Route path="/drivers/:id/statement" element={<CollectionHydrationGate collections={["salesInvoices", "cashEntries"]}><DriverStatementPrintPage /></CollectionHydrationGate>} />
      <Route path="/quotations/:id/print" element={<CollectionHydrationGate collections={["customers", "quotations"]}><QuotationPrintPage /></CollectionHydrationGate>} />
      <Route path="/products/:id/barcode/print" element={<ProductBarcodePrintPage />} />

      <Route
        path="/"
        element={
          <ProtectedShell>
            <DashboardPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/products"
        element={
          <ProtectedShell permission="products" feature="products">
            <ProductsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/products/:id"
        element={
          <ProtectedShell permission="products" feature="products">
            <ProductDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/parts-finder"
        element={
          <ProtectedShell permission="products" feature="vehicleCatalog">
            <PartsFinderPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/vehicle-catalog"
        element={
          <ProtectedShell permission="products" feature="vehicleCatalog">
            <VehicleCatalogPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/customer-garage"
        element={
          <ProtectedShell permission="customers" feature="vehicleCatalog">
            <CustomerGaragePage />
          </ProtectedShell>
        }
      />
      <Route
        path="/part-alternatives"
        element={
          <ProtectedShell permission="products" feature="partAlternatives">
            <PartAlternativesPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/warranty-center"
        element={
          <ProtectedShell permission="returns" feature="warrantyCenter">
            <WarrantyCenterPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/purchasing-assistant"
        element={
          <ProtectedShell permission="purchaseInvoices" feature="purchasingAssistant">
            <PurchasingAssistantPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/branches"
        element={
          <ProtectedShell permission="inventory" feature="inventory">
            <BranchesPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/pricing-rules"
        element={
          <ProtectedShell ownerOnly feature="pricingRules">
            <PricingRulesPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/discount-codes"
        element={
          <ProtectedShell ownerOnly>
            <CollectionHydrationGate collections={["salesInvoices"]}>
              <DiscountCodesPage />
            </CollectionHydrationGate>
          </ProtectedShell>
        }
      />
      <Route
        path="/inventory"
        element={
          <ProtectedShell permission="inventory" feature="inventory">
            <InventoryPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/suppliers"
        element={
          <ProtectedShell permission="suppliers" feature="suppliers">
            <SuppliersPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/suppliers/:id"
        element={
          <ProtectedShell permission="suppliers" feature="suppliers">
            <SupplierDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/customers"
        element={
          <ProtectedShell permission="customers" feature="customers">
            <CustomersPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/customers/:id"
        element={
          <ProtectedShell permission="customers" feature="customers">
            <CustomerDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/marketing"
        element={
          <ProtectedShell ownerOnly feature="marketingHub">
            <MarketingPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/purchases"
        element={
          <ProtectedShell permission="purchaseInvoices" feature="purchaseInvoices">
            <PurchaseInvoicesPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/purchases/new"
        element={
          <ProtectedShell permission="purchaseInvoices" permissionAction="add" feature="purchaseInvoices">
            <PurchaseInvoiceNewPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/purchases/:id"
        element={
          <ProtectedShell permission="purchaseInvoices" feature="purchaseInvoices">
            <PurchaseInvoiceDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/purchases/:id/edit"
        element={
          <ProtectedShell permission="purchaseInvoices" permissionAction="edit" feature="purchaseInvoices">
            <PurchaseInvoiceEditPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/pos"
        element={
          <ProtectedShell permission="pos" feature="pos">
            <POSPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/shifts"
        element={
          <ProtectedShell permission="pos" feature="pos">
            <ShiftsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/sales"
        element={
          <ProtectedShell permission="salesInvoices" feature="salesInvoices">
            <SalesInvoicesPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/shipping"
        element={
          <ProtectedShell permission="salesInvoices" feature="shippingManagement">
            <ShippingManagementPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/sales/new"
        element={
          <ProtectedShell permission="salesInvoices" permissionAction="add" feature="salesInvoices">
            <SalesInvoiceNewPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/sales/:id"
        element={
          <ProtectedShell permission="salesInvoices" feature="salesInvoices">
            <SalesInvoiceDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/sales/:id/edit"
        element={
          <ProtectedShell permission="salesInvoices" permissionAction="edit" feature="salesInvoices">
            <SalesInvoiceEditPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/backup-and-restore"
        element={
          <ProtectedShell ownerOnly>
            <BackupAndRestorePage />
          </ProtectedShell>
        }
      />
      <Route
        path="/stocktakes"
        element={
          <ProtectedShell permission="inventory" feature="stocktakes">
            <StocktakesPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/stocktakes/:id"
        element={
          <ProtectedShell permission="inventory" feature="stocktakes">
            <StocktakeDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/quotations"
        element={
          <ProtectedShell permission="salesInvoices" feature="quotations">
            <QuotationsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/quotations/new"
        element={
          <ProtectedShell permission="salesInvoices" permissionAction="add" feature="quotations">
            <QuotationNewPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/quotations/:id/edit"
        element={
          <ProtectedShell permission="salesInvoices" permissionAction="edit" feature="quotations">
            <QuotationEditPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/quotations/:id"
        element={
          <ProtectedShell permission="salesInvoices" feature="quotations">
            <QuotationDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/returns"
        element={
          <ProtectedShell permission="returns" feature="returns">
            <ReturnsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/alerts"
        element={
          <ProtectedShell permission="alerts" feature="alerts">
            <AlertsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/drivers"
        element={
          <ProtectedShell permission="drivers" feature="drivers">
            <DriversPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/drivers/:id"
        element={
          <ProtectedShell permission="drivers" feature="drivers">
            <DriverDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/employees"
        element={
          <ProtectedShell ownerOnly feature="employeePayroll">
            <EmployeesPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/cashbox"
        element={
          <ProtectedShell permission="cashbox" feature="cashbox">
            <CashboxPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/dues"
        element={
          <ProtectedShell permission="reports" feature="dues">
            <DuesPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/reports"
        element={
          <ProtectedShell permission="reports" feature="reports">
            <AutoPartsReportsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/reports/financial"
        element={
          <ProtectedShell permission="reports" feature="reports">
            <ReportsPage />
          </ProtectedShell>
        }
      />
      <Route path="/reports/autoparts" element={<Navigate to="/reports" replace />} />
      <Route
        path="/reports/analytics"
        element={
          <ProtectedShell permission="reports" feature="advancedAnalytics">
            <AdvancedAnalyticsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/reports/employees"
        element={
          <ProtectedShell ownerOnly feature="employeesReport">
            <EmployeeReportPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/audit-log"
        element={
          <ProtectedShell ownerOnly feature="activityLog">
            <AuditLogPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/settings"
        element={
          <ProtectedShell ownerOnly>
            <SettingsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/license-and-updates"
        element={
          <ProtectedShell ownerOnly>
            <LicenseAndUpdatesPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/integrations"
        element={
          <ProtectedShell ownerOnly feature={["bostaIntegration", "mobileCompanion"]}>
            <IntegrationsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/integrations/einvoicing"
        element={
          <ProtectedShell permission="einvoicing">
            <EInvoicingPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/users"
        element={
          <ProtectedShell ownerOnly>
            <UsersPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/my-profile"
        element={
          <ProtectedShell>
            <EmployeeProfilePage />
          </ProtectedShell>
        }
      />
      <Route
        path="/employees/:id"
        element={
          <ProtectedShell feature="employeePayroll">
            <EmployeeProfilePage />
          </ProtectedShell>
        }
      />
      <Route
        path="/users/:id"
        element={
          <ProtectedShell feature="employeePayroll">
            <EmployeeProfilePage />
          </ProtectedShell>
        }
      />
      <Route
        path="/help"
        element={
          <ProtectedShell>
            <HelpPage />
          </ProtectedShell>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </ProjectionUpgradeGate>
  );
}
