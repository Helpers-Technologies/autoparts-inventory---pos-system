// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { DataImportPanel } from "../../src/features/dataImport/DataImportPanel";
import { render } from "@testing-library/react";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

it("requires confirmation before committing valid rows from a daily import with duplicate phones", async () => {
  const summary = { currency: "EGP", date: "2026-12-01", counts: { products: 0, customers: 2, suppliers: 0 }, cash: 0, branches: [], stock: [] };
  const read = vi.fn(async () => ({ ok: true, inputId: "sample", sheets: [
    { id: "0", name: "العملاء.csv", headers: ["name", "phone"], count: 3, sample: [] },
  ] }));
  const preview = vi.fn(async () => ({
    ok: true, previewId: "batch", fingerprint: "hash", summary, branches: [], branchLabels: [],
    errors: [{ sheet: "العملاء.csv", row: 3, code: "duplicate_identity" }],
  }));
  const commit = vi.fn(async () => ({ ok: true, receipt: { id: "batch", summary, backupName: "before-import-batch.hwbak" } }));
  vi.stubGlobal("desktopAPI", { dataImport: { read, preview, commit } });
  render(<DataImportPanel />);
  const file = new File(["name,phone\nAmr,01009092374\nEid,+201009092374\nOther,01111111111"], "العملاء.csv");
  Object.defineProperty(file, "arrayBuffer", { value: async () => new Uint8Array(1).buffer });
  fireEvent.change(screen.getByLabelText("اختر ملفات Excel أو CSV"), { target: { files: [file] } });
  const mapping = await screen.findByRole("button", { name: "متابعة لربط البيانات" });
  await screen.findByText("كيلوبايت", { exact: false });
  fireEvent.click(mapping);
  fireEvent.click(await screen.findByRole("button", { name: "حفظ خريطة الأعمدة" }));
  expect(localStorage.getItem("partflow-data-import-mappings")).toContain("العملاء.csv");
  fireEvent.click(await screen.findByRole("button", { name: "معاينة الدفعة" }));
  const review = await screen.findByRole("button", { name: "متابعة للاعتماد" });
  expect(screen.getByText(/الباركود أو الهاتف مكرر/)).toBeInTheDocument();
  expect(review).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "استيراد الصفوف الصحيحة وتخطّي الصفوف المذكورة" }));
  fireEvent.click(review);
  fireEvent.click(screen.getByRole("button", { name: "اعتماد الدفعة" }));
  expect(await screen.findByText(/تم حفظ الدفعة/)).toBeInTheDocument();
  expect(commit).toHaveBeenCalledExactlyOnceWith({ previewId: "batch", fingerprint: "hash", confirmSkipped: true });
});

it("reapplies a saved non-default column mapping after reopening the panel", async () => {
  const read = vi.fn(async () => ({ ok: true, inputId: "sample", sheets: [
    { id: "0", name: "العملاء.csv", headers: ["name", "contact"], count: 1, sample: [] },
  ] }));
  vi.stubGlobal("desktopAPI", { dataImport: { read } });
  const file = new File(["name,contact\nCustomer,01011112222"], "العملاء.csv");
  Object.defineProperty(file, "arrayBuffer", { value: async () => new Uint8Array(1).buffer });
  async function openMapping() {
    render(<DataImportPanel />);
    fireEvent.change(screen.getByLabelText("اختر ملفات Excel أو CSV"), { target: { files: [file] } });
    fireEvent.click(await screen.findByRole("button", { name: "متابعة لربط البيانات" }));
    fireEvent.click(screen.getByText("العملاء.csv", { exact: false }));
  }
  await openMapping();
  fireEvent.change(screen.getByLabelText("الهاتف", { exact: true }), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "حفظ خريطة الأعمدة" }));
  cleanup();
  await openMapping();
  expect(screen.getByLabelText("الهاتف", { exact: true })).toHaveValue("1");
});

it("requires a decision for each Sahl sheet and discloses which data is omitted", async () => {
  const read = vi.fn(async () => ({ ok: true, inputId: "sample", sheets: [
    { id: "0", name: "أ", headers: ["الكود", "الاسم"], count: 1, sample: [] },
    { id: "1", name: "ب", headers: ["ملاحظات"], count: 1, sample: [] },
  ] }));
  const preview = vi.fn(async () => ({
    ok: true, previewId: "batch", fingerprint: "hash", branches: [], branchLabels: [], errors: [],
    summary: { currency: "EGP", date: "2026-12-01", counts: { products: 1 }, cash: 0, branches: [], stock: [] },
  }));
  vi.stubGlobal("desktopAPI", { dataImport: { read, preview } });
  render(<DataImportPanel mode="migration" />);
  fireEvent.click(screen.getByRole("button", { name: "ملفات Excel من سهل" }));
  const file = new File(["demo"], "sample.xlsx");
  Object.defineProperty(file, "arrayBuffer", { value: async () => new Uint8Array(1).buffer });
  fireEvent.change(screen.getByLabelText("اختر ملفات Excel أو CSV"), { target: { files: [file] } });
  fireEvent.click(await screen.findByRole("button", { name: "متابعة بالربط اليدوي" }));
  const inspect = screen.getByRole("button", { name: "معاينة الدفعة" });
  expect(inspect).toBeDisabled();
  const [products, notes] = screen.getAllByLabelText("نوع البيانات");
  fireEvent.change(products, { target: { value: "products" } });
  expect(inspect).toBeDisabled();
  fireEvent.change(notes, { target: { value: "skip" } });
  expect(inspect).toBeEnabled();
  fireEvent.click(inspect);
  expect(await screen.findByText(/خارج هذه الدفعة.*مخزون الفروع.*الخزينة الافتتاحية/)).toBeInTheDocument();
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({
    mappings: [{ sheetId: "0", kind: "products", columns: { code: 0, name: 1 } }],
  }));
});
