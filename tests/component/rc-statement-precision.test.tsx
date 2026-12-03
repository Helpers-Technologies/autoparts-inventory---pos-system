// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import type { StatementRow } from "../../src/features/invoices/StatementPrintLayout";
const captured = vi.hoisted(() => ({ rows: [] as StatementRow[], kind: "customer" }));
vi.mock("../../src/features/invoices/StatementPrintLayout", () => ({
  StatementPrintLayout: ({ rows }: { rows: StatementRow[] }) => { captured.rows = rows; return null; },
}));
vi.mock("../../src/store/AuthContext", () => ({ useAuth: () => ({ auth: { isAuthenticated: true }, currentUser: { role: "owner" } }) }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => ({ isEnabled: () => true }) }));
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => ({ customers: [{ id: "party" }], suppliers: [{ id: "party" }] }) }));
vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => {
  const invoices = [{ id: "a", date: "2026-10-01", invoiceNumber: "1", customerId: "party", supplierId: "party", total: 0.1, amountReceived: 0.1, remaining: 0, overpayment: 0.01 },
    { id: "b", date: "2026-10-02", invoiceNumber: "2", customerId: "party", supplierId: "party", total: 0.01, amountReceived: 0, remaining: 0.01 }];
  return { salesInvoices: invoices, purchaseInvoices: invoices, salesReturns: [], purchaseReturns: [],
    cashEntries: [{ id: "cash", referenceId: "a", date: "2026-10-01", amount: captured.kind === "customer" ? 0.11 : -0.11 }] };
} }));
import { CustomerStatementPrintPage } from "../../src/pages/CustomerStatementPrintPage";
import { SupplierStatementPrintPage } from "../../src/pages/SupplierStatementPrintPage";
afterEach(cleanup);
describe("RC-REAL-02 statement export inputs", () => {
  it.each(["customer", "supplier"])("%s statement retains exact one-cent credit and zero after offset", kind => {
    captured.kind = kind;
    render(<MemoryRouter initialEntries={["/party"]}><Routes><Route path="/:id" element={kind === "customer" ? <CustomerStatementPrintPage /> : <SupplierStatementPrintPage />} /></Routes></MemoryRouter>);
    expect(captured.rows.map(row => row.balance)).toEqual([0.1, -0.01, 0]);
  });
});
