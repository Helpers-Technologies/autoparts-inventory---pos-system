// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DataImportPanel } from "../../src/features/dataImport/DataImportPanel";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it.each(["automatic", "manual", "multiple stores", "active store", "cleared branch"] as const)("runs the SAHL direct migration with %s", async flow => {
  const multipleStores = flow === "multiple stores";
  const activeStore = flow === "active store";
  let hasError = !activeStore;
  const sheetsState = [
    {
      id: "sahl-mysql:products",
      name: "أصناف سهل",
      headers: ["code", "name", "retailPrice", "openingUnitCost", "initialQuantity"],
      count: 2,
      sample: [{ number: 2, cells: ["FLT-1", "فلتر زيت", "250"] }],
      suggestedKind: "products" as const,
    },
    {
      id: "sahl-mysql:stock",
      name: "مخزون فروع سهل",
      headers: ["code", "branch", "quantity"],
      count: 1,
      sample: [{ number: 2, cells: ["FLT-1", "المخزن الرئيسي", "-2"] }],
      suggestedKind: "stock" as const,
    },
  ];

  const sahlDetect = vi.fn(async () => ({
    ok: true as const,
    detected: true,
    optionsIniFound: true,
    optionsIniPath: "C:\\SAHL\\Options.ini",
    host: "localhost",
    port: 3306,
    user: "root",
    database: "sahl1",
    mysqlReachable: true,
    directConnectionAvailable: flow !== "manual",
    canSaveDirectConnection: true,
    branches: [{ id: "main", name: "المخزن الرئيسي", isMain: true }],
  }));

  const sahlMysqlRead = vi.fn(async () => ({
    ok: true as const,
    inputId: "sahl-in-1",
    sheets: sheetsState,
    suggestedMappings: [
      { sheetId: "sahl-mysql:products", kind: "products" as const, columns: activeStore
        ? { code: 0, name: 1, retailPrice: 2, openingUnitCost: 3, initialQuantity: 4 }
        : { code: 0, name: 1, retailPrice: 2 } },
      { sheetId: "sahl-mysql:stock", kind: "stock" as const, columns: { code: 0, branch: 1, quantity: 2 } },
    ],
    suggestedBranchMapping: { "المخزن الرئيسي": "main" },
    branches: [{ id: "main", name: "المخزن الرئيسي", isMain: true }],
    diagnostics: {
      storeNames: multipleStores ? ["المخزن الرئيسي", "مخزن سهل الثاني"] : ["المخزن الرئيسي"],
      defaultStoreName: "المخزن الرئيسي",
      counts: { products: 2, customers: 0, suppliers: 0, stock: 1, dues: 0, cash: 0 },
      skippedDeadItems: 3,
      skippedDeadAccounts: 1,
      unclassifiedAccounts: 0,
      negativeStockRows: 1,
      excludedSensitiveTables: ["users.pass"],
    },
    serverVersion: "5.7.33",
    database: "sahl1",
  }));

  const preview = vi.fn(async ({ mode }: { mode: string }) => activeStore && mode === "migration"
    ? { ok: false as const, error: "import_destination_has_activity" }
    : ({
    ok: true as const,
    previewId: hasError ? "prev-1" : "prev-2",
    fingerprint: hasError ? "fp-1" : "fp-2",
    branches: [{ id: "main", name: "المخزن الرئيسي" }],
    branchLabels: activeStore ? [] : ["المخزن الرئيسي"],
    errors: hasError ? [{ sheet: "مخزون فروع سهل", row: 2, code: "invalid_number" }] : [],
    summary: {
      currency: "EGP",
      date: "2026-12-02",
      counts: { products: 2, customers: 0, suppliers: 0, stock: 1 },
      cash: 0,
      branches: [{ branchId: "main", name: "المخزن الرئيسي", stockLines: 1, stockValue: "500", cash: 0, customers: 0, suppliers: 0 }],
      stock: [{ code: "FLT-1", quantity: 0, baseUnits: 0 }],
    },
  }));

  const getSheetRows = vi.fn(async ({ sheetId }: { sheetId: string }) => {
    const s = sheetsState.find(item => item.id === sheetId) ?? sheetsState[0];
    return {
      ok: true as const,
      sheetId: s.id,
      name: s.name,
      headers: s.headers,
      totalRows: 1,
      filteredTotal: 1,
      offset: 0,
      limit: 50,
      rows: [{ number: 2, cells: sheetId.includes("stock") ? ["FLT-1", "المخزن الرئيسي", hasError ? "-2" : "0"] : ["FLT-1", "فلتر زيت", "250"] }],
    };
  });

  const editRows = vi.fn(async () => {
    hasError = false;
    return { ok: true as const, modifiedCount: 1, deletedCount: 0, sheets: sheetsState };
  });

  const commit = vi.fn(async () => ({
    ok: true as const,
    receipt: {
      id: "prev-2",
      fingerprint: "fp-2",
      mode: "migration" as const,
      skipped: 0,
      backupName: "before-import-prev-2.hwbak",
      committedAt: "2026-12-02T01:00:00Z",
      summary: {
        currency: "EGP",
        date: "2026-12-02",
        counts: { products: 2, customers: 0, suppliers: 0 },
        cash: 0,
        branches: [],
        stock: [],
      },
    },
  }));

  const sahlFindExports = vi.fn();
  const sahlLoadDiscovered = vi.fn();
  vi.stubGlobal("desktopAPI", {
    dataImport: { read: vi.fn(), preview, commit, sahlDetect, sahlMysqlRead, getSheetRows, editRows, sahlFindExports, sahlLoadDiscovered },
  });

  render(<DataImportPanel mode="migration" />);
  fireEvent.click(screen.getByRole("button", { name: "اسحب مباشرة من سهل" }));

  if (flow === "manual") {
    expect(await screen.findByText(/الدعم الفني يقدر يجهّز السحب المباشر/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "اسحب بياناتي من سهل" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("إعدادات الدعم الفني"));
    fireEvent.change(screen.getByLabelText("المستخدم"), { target: { value: "sahl_read" } });
    fireEvent.change(screen.getByPlaceholderText("أدخل كلمة مرور قاعدة بيانات سهل"), {
      target: { value: "demo-pass" },
    });
    fireEvent.click(screen.getByLabelText("حفظ حساب القراءة للسحب المباشر على هذا الجهاز"));
    fireEvent.click(screen.getByRole("button", { name: "اسحب بالبيانات اليدوية" }));
    expect(sahlMysqlRead).toHaveBeenCalledWith(expect.objectContaining({
      connection: "manual", user: "sahl_read", password: "demo-pass", rememberConnection: true,
    }));
  } else {
    await vi.waitFor(() => expect(sahlMysqlRead).toHaveBeenCalledExactlyOnceWith({ connection: "automatic" }));
  }
  if (multipleStores) {
    expect(await screen.findByRole("heading", { name: "اختار الفروع لمخازن سهل" })).toBeInTheDocument();
    expect(preview).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "معاينة الدفعة" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("مخزن سهل الثاني"), { target: { value: "main" } });
    fireEvent.click(screen.getByRole("button", { name: "معاينة الدفعة" }));
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({
      branchMapping: { "المخزن الرئيسي": "main", "مخزن سهل الثاني": "main" },
    }));
  }
  if (activeStore) {
    fireEvent.click(await screen.findByRole("button", { name: "راجع الأصناف والعملاء والموردين فقط" }));
    await vi.waitFor(() => expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({
      inputId: "sahl-in-1", mode: "daily", branchMapping: {},
      mappings: [{ sheetId: "sahl-mysql:products", kind: "products", columns: { code: 0, name: 1, retailPrice: 2 } }],
    })));
  }

  // Lands directly on Step 2 (interactive review) with 1 negative-stock issue blocking commit
  expect(await screen.findByText("المراجعة والتعديل التفاعلي قبل الاعتماد")).toBeInTheDocument();
  expect(screen.queryByText("المصدر قاعدة بيانات سهل (MySQL)")).not.toBeInTheDocument();
  expect(screen.queryByText("sahl1")).not.toBeInTheDocument();
  expect(screen.queryByText(/أضف ملفاتها/)).not.toBeInTheDocument();
  expect(sahlFindExports).not.toHaveBeenCalled();
  expect(sahlLoadDiscovered).not.toHaveBeenCalled();
  if (flow === "cleared branch") {
    const branchPicker = screen.getByLabelText("ربط مخزن المخزن الرئيسي");
    const placeholder = branchPicker.querySelector('option[value=""]');
    expect(placeholder).toHaveAttribute("hidden");
    expect(placeholder).toBeDisabled();
    fireEvent.change(branchPicker, { target: { value: "" } });
    expect(await screen.findByRole("heading", { name: "اختار الفروع لمخازن سهل" })).toBeInTheDocument();
    expect(screen.getByLabelText("المخزن الرئيسي", { exact: true }).querySelector('option[value=""]')).toHaveAttribute("hidden");
    expect(screen.getByRole("button", { name: "معاينة الدفعة" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("المخزن الرئيسي", { exact: true }), { target: { value: "main" } });
    fireEvent.click(screen.getByRole("button", { name: "معاينة الدفعة" }));
    expect(await screen.findByRole("heading", { name: "مراجعة وتعديل النقل" })).toBeInTheDocument();
  }
  if (activeStore) {
    expect(sahlMysqlRead).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    return;
  }
  const nextBtn = screen.getByRole("button", { name: "متابعة للاعتماد" });
  expect(nextBtn).toBeDisabled();

  // Click one-click Quick Fix button -> clears error live!
  fireEvent.click(await screen.findByRole("button", { name: "تصفير الأرصدة السالبة" }));
  expect(editRows).toHaveBeenCalledTimes(1);

  // Now commit button unlocks!
  await vi.waitFor(() => expect(screen.getByRole("button", { name: "متابعة للاعتماد" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "متابعة للاعتماد" }));
  fireEvent.click(screen.getByRole("button", { name: "اعتماد الدفعة" }));

  expect(await screen.findByText(/تم حفظ الدفعة/)).toBeInTheDocument();
  expect(commit).toHaveBeenCalledWith({ previewId: "prev-2", fingerprint: "fp-2", confirmSkipped: false });
});

it("keeps a manual sign-in error with support settings and clears it on automatic pull", async () => {
  let automaticAttempt = 0;
  const sahlFindExports = vi.fn();
  const sahlLoadDiscovered = vi.fn();
  const sahlMysqlRead = vi.fn(async ({ connection }: { connection: string }) => ({
    ok: false as const,
    error: connection === "manual" ? "sahl_mysql_access_denied" :
      ++automaticAttempt === 1 ? "sahl_mysql_unreachable" : "sahl_mysql_profile_missing",
  }));
  vi.stubGlobal("desktopAPI", {
    dataImport: {
      sahlDetect: vi.fn(async () => ({
        ok: true as const, host: "localhost", port: 3306, user: "root", database: "sahl1",
        mysqlReachable: true, directConnectionAvailable: true,
      })),
      sahlMysqlRead, sahlFindExports, sahlLoadDiscovered,
    },
  });

  render(<DataImportPanel mode="migration" />);
  fireEvent.click(screen.getByRole("button", { name: "اسحب مباشرة من سهل" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("تعذّر الوصول إلى خادم MySQL");
  expect(screen.queryByLabelText("اختر ملفات Excel أو CSV")).not.toBeInTheDocument();
  const direct = await screen.findByRole("button", { name: "اسحب بياناتي من سهل" });
  const support = screen.getByText("إعدادات الدعم الفني");
  fireEvent.click(support);
  fireEvent.click(screen.getByRole("button", { name: "اسحب بالبيانات اليدوية" }));
  const manualError = await screen.findByRole("alert");
  expect(manualError).toHaveTextContent("سهل رفض اسم المستخدم أو كلمة المرور");
  expect(support.closest("details")).toContainElement(manualError);

  fireEvent.click(direct);
  const automaticError = await screen.findByRole("alert");
  expect(automaticError).toHaveTextContent("السحب المباشر يحتاج تجهيز حساب قراءة");
  expect(support.closest("details")).not.toContainElement(automaticError);
  expect(support.closest("details")).not.toHaveAttribute("open");
  expect(sahlMysqlRead).toHaveBeenLastCalledWith({ connection: "automatic" });
  expect(sahlFindExports).not.toHaveBeenCalled();
  expect(sahlLoadDiscovered).not.toHaveBeenCalled();
});

it("auto-discovers exported SAHL Excel files and jumps directly to Step 2 Review in 1 click without MySQL password", async () => {
  const discovered = [
    { name: "بضاعة - سهل.xlsx", path: "C:\\Users\\demo\\Downloads\\sahl\\بضاعة - سهل.xlsx", size: 12400, modifiedAt: "2026-12-02T12:00:00Z" },
    { name: "الحسابات - سهل .xlsx", path: "C:\\Users\\demo\\Downloads\\sahl\\الحسابات - سهل .xlsx", size: 9800, modifiedAt: "2026-12-02T12:01:00Z" },
  ];
  const sheetsState = [
    {
      id: "0:products",
      name: "أصناف سهل",
      headers: ["code", "name", "retailPrice"],
      count: 20,
      sample: [{ number: 4, cells: ["AP-1001", "فلتر زيت محرك", "220"] }],
      suggestedKind: "products" as const,
    },
    {
      id: "1:customers",
      name: "عملاء سهل",
      headers: ["code", "name", "phone", "address"],
      count: 6,
      sample: [{ number: 5, cells: ["201", "ورشة الأمل", "01012345671", "القاهرة"] }],
      suggestedKind: "customers" as const,
    },
  ];
  const summary = {
    currency: "EGP",
    date: "2026-12-02",
    counts: { products: 20, customers: 6, suppliers: 4, stock: 20, dues: 9 },
    cash: 0,
    branches: [{ branchId: "main", name: "المخزن الرئيسي", stockLines: 20, stockValue: "219335", cash: 0, customers: 19400, suppliers: 43400 }],
    stock: [{ code: "AP-1001", quantity: 35, baseUnits: 35 }],
  };

  const sahlFindExports = vi.fn(async () => ({ ok: true as const, files: discovered }));
  const sahlLoadDiscovered = vi.fn(async () => ({
    ok: true as const,
    inputId: "sahl-excel-1",
    sheets: sheetsState,
    fileNames: discovered.map(f => f.name),
    suggestedBranchMapping: { "المخزن الرئيسي": "main" },
    branches: [{ id: "main", name: "المخزن الرئيسي", isMain: true }],
  }));
  const preview = vi.fn(async () => ({
    ok: true as const,
    previewId: "prev-excel-1",
    fingerprint: "fp-excel-1",
    branches: [{ id: "main", name: "المخزن الرئيسي" }],
    branchLabels: ["المخزن الرئيسي"],
    errors: [],
    summary,
  }));
  const commit = vi.fn(async () => ({
    ok: true as const,
    receipt: {
      id: "prev-excel-1",
      fingerprint: "fp-excel-1",
      mode: "migration" as const,
      skipped: 0,
      backupName: "before-import-prev-excel-1.hwbak",
      committedAt: "2026-12-02T12:05:00Z",
      summary,
    },
  }));

  const sahlDetect = vi.fn();
  const sahlMysqlRead = vi.fn();
  vi.stubGlobal("desktopAPI", {
    dataImport: { read: vi.fn(), preview, commit, sahlFindExports, sahlLoadDiscovered, sahlDetect, sahlMysqlRead },
  });

  render(<DataImportPanel mode="migration" />);
  fireEvent.click(screen.getByRole("button", { name: "ملفات Excel من سهل" }));

  // Discovered files banner appears automatically
  expect(await screen.findByText(/تم اكتشاف [2٢] ملفات من سهل تلقائياً على جهازك/)).toBeInTheDocument();
  expect(screen.getByText("بضاعة - سهل.xlsx")).toBeInTheDocument();
  expect(screen.getByText("الحسابات - سهل .xlsx")).toBeInTheDocument();

  // 1 click imports & jumps straight to Step 2 Review!
  fireEvent.click(screen.getByRole("button", { name: /استيراد ومراجعة \([2٢]\) ملفات تلقائياً/ }));
  expect(sahlLoadDiscovered).toHaveBeenCalledWith({
    paths: discovered.map(f => f.path),
    extractDues: true,
  });

  expect(await screen.findByRole("heading", { name: "مراجعة وتعديل النقل" })).toBeInTheDocument();
  expect(screen.getByText("المصدر ملفات Excel من سهل")).toBeInTheDocument();
  expect(sahlDetect).not.toHaveBeenCalled();
  expect(sahlMysqlRead).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "متابعة للاعتماد" }));
  expect(await screen.findByText(/[2٢] ملف \(مكتشف تلقائياً\)/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "اعتماد الدفعة" }));
  expect(await screen.findByText(/تم حفظ الدفعة/)).toBeInTheDocument();
});
