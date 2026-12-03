// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../helpers/render";
import { SalesInvoiceEditPage } from "../../src/pages/SalesInvoiceEditPage";
import { seedSettings } from "../../src/data/seed";
import type {InvoiceLine,Product} from '../../src/types';

const fixture = vi.hoisted(() => ({ remaining: 0, amountReceived: 100,total:100,lines:[] as InvoiceLine[],products:[] as Product[],update:vi.fn() }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...await importOriginal<typeof import("react-router-dom")>(),
  useParams: () => ({ id: "paid" }), useBlocker: () => ({ state: "unblocked" }),
}));
vi.mock("../../src/store/InvoicingContext", () => ({ useInvoicing: () => ({
  salesInvoices: [{ id: "paid", invoiceNumber: "S1", date: "2026-10-14", customerName: "عميل", customerId: "a", total: fixture.total,
    amountReceived: fixture.amountReceived, remaining: fixture.remaining, paymentType: "cash", priceType: "retail", lines: fixture.lines, status: fixture.remaining > 0 ? "partial" : "paid" }],
  salesReturns: [], updateSalesInvoice: fixture.update,
}) }));
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => ({ products: fixture.products, drivers: [] }) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: seedSettings }) }));
vi.mock("../../src/store/ReportingContext", () => ({ useReporting: () => ({ customerBalance: () => 0 }) }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => ({ isEnabled: () => true }) }));
afterEach(() => { cleanup(); fixture.remaining = 0; fixture.amountReceived = 100;fixture.total=100;fixture.lines=[];fixture.products=[];vi.clearAllMocks(); });

it('round 2 edits a supported fractional quantity without clamping it to one unit',()=>{
 fixture.total=0.03;fixture.amountReceived=0.03;
 fixture.lines=[{id:'l',productId:'p',productName:'Decimal item',unit:'unit',quantity:0.3,price:0.1,subtotal:0.03,costPrice:0.05,priceType:'wholesale'}];
 fixture.products=[{id:'p',code:'P',name:'Decimal item',category:'audit',unit:'unit',quantity:1000,purchasePrice:0.05,avgCost:0.05,wholesalePrice:0.1,retailPrice:0.1,minStock:0,hasExpiry:false,archived:false,createdAt:'2026-10-15'}];
 renderWithProviders(<SalesInvoiceEditPage/>);fireEvent.change(screen.getByDisplayValue('0.3'),{target:{value:'0.5'}});expect(screen.getByDisplayValue('0.5')).toBeVisible();
 fireEvent.click(screen.getAllByRole('button',{name:'حفظ التعديلات'})[0]);expect(fixture.update).toHaveBeenCalledWith('paid',expect.objectContaining({total:0.05,amountReceived:0.03,lines:[expect.objectContaining({quantity:0.5,subtotal:0.05,costPrice:0.05})]}));
});

it("locks settled cash and hides the due date even without a return", () => {
  renderWithProviders(<SalesInvoiceEditPage />);
  expect(screen.getByRole("radio", { name: "كاش" })).toBeDisabled();
  expect(screen.getByRole("radio", { name: "آجل (حساب)" })).toBeDisabled();
  expect(screen.getByText(/الفاتورة مسددة كاش بالكامل/)).toBeInTheDocument();
  expect(screen.queryByText("تاريخ الاستحقاق")).not.toBeInTheDocument();
});
it("keeps the credit option available when the invoice still has an outstanding amount", () => {
  fixture.remaining = 50;
  fixture.amountReceived = 50;
  renderWithProviders(<SalesInvoiceEditPage />);
  const credit = screen.getByRole("radio", { name: "آجل (حساب)" });
  expect(credit).toBeEnabled();
  fireEvent.click(credit);
  expect(screen.getByText("تاريخ الاستحقاق")).toBeInTheDocument();
});
