import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import type { AuditLog, Branch, BranchStock, CashEntry, CashierShift, Customer, DeliveryOrder, Product, PurchaseInvoice, PurchaseReturn, SalesInvoice, SalesReturn, StockMovement, Stocktake, StockTransfer, Supplier } from "../../../src/types";
import { buildXlsx, type XlsxSheet } from "../../../src/lib/xlsx";
import type { ImportReceipt, OpeningBalance, OpeningSettlement } from "../../../src/types/dataImport";
import { authenticatedShellMarker, dismissWhatsNewIfPresent } from "../../helpers/electron-app";
import { FirstRunScreen } from "../screens/FirstRunScreen";

const require = createRequire(import.meta.url);
const electronPath = process.env.PARTFLOW_AUDIT_ELECTRON ?? require("electron") as string;
const { generateTotp } = require("../../../electron/mfa.cjs") as { generateTotp: (secret: string) => string };
const bootstrap = path.resolve("tests/e2e/helpers/financialAuditBootstrap.cjs");
const fixture = path.resolve("tests/e2e/helpers/financialAuditFixture.cjs");
const key = "autoparts_inventory_v1::";

type DiskState = {
  products: Product[]; branchStocks: BranchStock[]; stockMovements: StockMovement[];
  branches: Branch[]; customers: Customer[]; suppliers: Supplier[];
  salesInvoices: SalesInvoice[]; purchaseInvoices: PurchaseInvoice[];
  salesReturns: SalesReturn[]; purchaseReturns: PurchaseReturn[]; cashEntries: CashEntry[];
  stocktakes: Stocktake[]; stockTransfers: StockTransfer[]; shifts: CashierShift[]; integrity: string;
  deliveryOrders: DeliveryOrder[];
  openingBalances: OpeningBalance[];
  openingSettlements: OpeningSettlement[];
  importReceipts: ImportReceipt[];
  auditLogs: AuditLog[];
  catalogVersion: number | null;
};

type Fault = { channel: string; drop?: boolean; capture?: boolean; match?: string; failKey?: string; failureStage?: string; requireMutationProof?: boolean; argument?: string; delayMs?: number; error?: string };
type AuditRuntime = { archive: string; executablePath: string };

async function auditShop(scenario = "base", sahlMysqlPort?: number, setupSahlReader = false, initialRuntime?: AuditRuntime) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "partflow-financial-e2e-")));
  const env: NodeJS.ProcessEnv = {
    ...process.env, NODE_ENV: "test", HW_E2E: "1", PARTFLOW_AUDIT_PROFILE: root,
    HW_E2E_DB_PATH: path.join(root, "audit.sqlite"), TMP: root, TEMP: root,
  };
  let executablePath = initialRuntime?.executablePath ?? electronPath;
  if (initialRuntime) env.PARTFLOW_AUDIT_ASAR = initialRuntime.archive;
  const carrierFile = path.join(root, "bosta-sim.json");
  const carrier = () => JSON.parse(fs.readFileSync(carrierFile, "utf8")) as {
    created: Array<{ reference: string; cod: number }>; events: Array<{ id: string; payload: unknown }>; acks: string[];
  };
  if (scenario === "bosta-recovery") {
    env.PARTFLOW_AUDIT_BOSTA = "1";
    fs.writeFileSync(carrierFile, JSON.stringify({ created: [], events: [], acks: [] }));
  } else delete env.PARTFLOW_AUDIT_BOSTA;
  if (sahlMysqlPort) env.PARTFLOW_AUDIT_SAHL_PORT = String(sahlMysqlPort);
  else delete env.PARTFLOW_AUDIT_SAHL_PORT;
  if (setupSahlReader) env.PARTFLOW_AUDIT_SAHL_PROVISION = "1";
  else delete env.PARTFLOW_AUDIT_SAHL_PROVISION;
  for (const name of ["ELECTRON_RENDERER_URL", "ELECTRON_RUN_AS_NODE", "NODE_OPTIONS", "PARTFLOW_FIN02_FAIL_STAGE",
    "PARTFLOW_HARDENING_FAIL_SALE_STAGE", "PARTFLOW_FIN02_KILL_STAGE", "PARTFLOW_PAYMENT_KILL_STAGE"]) delete env[name];
  const disk = (mode: "seed" | "inspect") => execFileSync(executablePath, [fixture, mode, root, scenario], {
    env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, encoding: "utf8", windowsHide: true, timeout: 25_000,
  });
  disk("seed");
  const inspect = (): DiskState => {
    const state = JSON.parse(disk("inspect")) as DiskState;
    expect(state.integrity).toBe("ok");
    return state;
  };
  let app: ElectronApplication;
  let page: Page;
  async function launch(username = "auditowner", firstRun = false) {
    app = await electron.launch({ executablePath, args: [bootstrap], env: env as Record<string, string>, timeout: 60_000 });
    const mainErrors: string[] = [];
    app.process().stderr?.on("data", chunk => mainErrors.push(String(chunk)));
    try {
      page = app.windows()[0] ?? await app.firstWindow({ timeout: 60_000 });
    } catch (error) {
      await test.info().attach("electron-startup", { body: mainErrors.join(""), contentType: "text/plain" });
      await app.close().catch(() => {});
      throw error;
    }
    expect(await app.evaluate(({ app }) => app.getPath("userData"))).toBe(path.join(root, "profile"));
    await page.waitForLoadState("domcontentloaded");
    if (firstRun) {
      await expect(new FirstRunScreen(page).heading()).toBeVisible({ timeout: 30_000 });
      return;
    }
    const login = page.locator('form input[autocomplete="username"]').first();
    try {
      await expect(login.or(authenticatedShellMarker(page)).first()).toBeVisible({ timeout: 60_000 });
    } catch (error) {
      await test.info().attach("startup", { body: await page.locator("body").innerText().catch(() => ""), contentType: "text/plain" });
      await app.close().catch(() => {});
      throw error;
    }
    if (await login.isVisible()) {
      await login.fill(username);
      await page.locator('input[type="password"]').first().fill("Audit2026-only!");
      await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
    }
    await expect(authenticatedShellMarker(page)).toBeVisible({ timeout: 30_000 });
    await dismissWhatsNewIfPresent(page);
  }
  await launch("auditowner", scenario === "migration-first-run");
  return {
    get page() { return page; },
    async resize(width: number, height: number) {
      await app.evaluate(({ BrowserWindow }, bounds) => BrowserWindow.getAllWindows()[0].setSize(bounds.width, bounds.height), { width, height });
      await expect.poll(() => page.evaluate(({ width, height }) =>
        Math.max(Math.abs(window.outerWidth - width), Math.abs(window.outerHeight - height)), { width, height })).toBeLessThanOrEqual(4);
    },
    async restart(username?: string, runtime?: AuditRuntime) {
      await app.close();
      if (runtime) {
        env.PARTFLOW_AUDIT_ASAR = runtime.archive;
        executablePath = runtime.executablePath;
      }
      await launch(username);
    },
    async stopAfterAcknowledgement() {
      const child = app.process();
      const closed = app.waitForEvent("close");
      const exited = new Promise<void>(resolve => child.once("exit", () => resolve()));
      if (process.platform === "win32") {
        execFileSync("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
      } else child.kill("SIGKILL");
      await Promise.all([closed, exited]);
      let persisted: DiskState | undefined;
      await expect.poll(() => {
        try { persisted = inspect(); }
        catch (error) {
          // Windows can release the killed process's WAL mapping after its exit event.
          if (process.platform !== "win32" || !String(error).includes("SQLITE_IOERR_TRUNCATE")) throw error;
        }
        return persisted;
      }, { timeout: 15_000 }).toBeDefined();
      await launch();
      return persisted!;
    },
    async close() { await app.close().catch(() => {}); },
    inspect,
    async printDocument(route: string) {
      const old = new Set(app.windows());
      const result = await page.evaluate(value => window.desktopAPI!.print.route(value), route);
      expect(result).toEqual({ ok: true });
      const printed = app.windows().find(candidate => !old.has(candidate));
      if (!printed) throw new Error("Print window did not open");
      const printWindow = await app.browserWindow(printed);
      const rendered = await printWindow.evaluate(async window => {
        const pdf = await window.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true });
        return pdf.toString("base64");
      });
      return { page: printed, pdf: Buffer.from(rendered, "base64") };
    },
    async downloadFile(click: () => Promise<void>, valid: (bytes: Buffer) => boolean =
      bytes => JSON.parse(bytes.toString("utf8")).enc === "aes-256-gcm") {
      const target = path.join(root, "captured-download-" + crypto.randomUUID());
      await app.evaluate(({ session }, target) => {
        session.defaultSession.once("will-download", (_event, download) => {
          download.setSavePath(target);
        });
      }, target);
      await click();
      await expect.poll(() => {
        try { return valid(fs.readFileSync(target)); }
        catch { return false; }
      }, { timeout: 15_000 }).toBe(true);
      return fs.readFileSync(target);
    },
    fault(config: Fault) { fs.writeFileSync(path.join(root, "fault.json"), JSON.stringify(config)); },
    faultPending() { return fs.existsSync(path.join(root, "fault.json")); },
    delayedReply() {
      const marker = path.join(root, "delayed-reply.txt");
      return fs.existsSync(marker) ? fs.readFileSync(marker, "utf8") : "";
    },
    captured() { return JSON.parse(fs.readFileSync(path.join(root, "captured.json"), "utf8")); },
    carrier,
    addCarrierEvent(id: string, payload: unknown) {
      const state = carrier();
      state.events.push({ id, payload });
      fs.writeFileSync(carrierFile, JSON.stringify(state));
    },
  };
}

async function route(page: Page, destination: string) {
  await page.evaluate(value => { location.hash = value; }, destination);
}
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const stock = (state: DiskState, branchId?: string, productId = "A100") => branchId
  ? state.branchStocks.find(row => row.branchId === branchId && row.productId === productId)?.quantity ?? 0
  : state.products.find(row => row.id === productId)?.quantity;

function money(value: number): bigint {
  const [whole, fraction = ""] = Math.abs(value).toString().split(".");
  expect(fraction.length).toBeLessThanOrEqual(10);
  const scaled = BigInt(whole) * 10_000_000_000n + BigInt(fraction.padEnd(10, "0"));
  return value < 0 ? -scaled : scaled;
}
const drawer = (state: DiskState) => money(1000) + state.cashEntries
  .filter(entry => !entry.paymentMethod || entry.paymentMethod === "cash")
  .reduce((total, entry) => total + money(entry.amount), 0n);
const supplierBalance = (state: DiskState) => state.purchaseInvoices
  .reduce((balance, invoice) => balance + money(invoice.remaining) - money(invoice.overpayment ?? 0), 0n);

async function fillPurchase(page: Page, quantity: number, unitCost: number, paid: number) {
  await route(page, "/purchases/new");
  await button(page, "إضافة بند").first().click();
  await button(page, /اختر منتجاً أو ابحث/).first().click();
  await button(page, /AUD A100/).last().click();
  const inputs = page.locator('tbody input[type="number"]');
  await inputs.nth(0).fill(String(quantity));
  await inputs.nth(1).fill(String(unitCost));
  await page.getByLabel("فرع الاستلام", { exact: true }).selectOption("other");
  await page.locator('input[type="number"]').last().fill(String(paid));
}

async function fillSale(page: Page, checkout = { openingCash: "1000", discount: "10", received: "100" }, legacyCreditButton = false) {
  await route(page, "/pos");
  const search = page.getByPlaceholder("ابحث عن منتج بالاسم أو الرمز...");
  await expect(search).toBeVisible();
  const opening = page.getByPlaceholder("مثال: 500");
  await opening.fill(checkout.openingCash);
  await button(page, /بدء الوردية الآن/).click();
  await search.fill("AUD A100");
  const item = page.getByTestId("pos-product-tile").filter({ hasText: "AUD A100" });
  for (let count = 0; count < 3; count++) await item.click();
  await page.getByTestId("pos-customer-select").getByRole("button").first().click();
  await button(page, /AUD Customer/).last().click();
  await page.locator("label").filter({ hasText: "الخصم" }).locator("input").fill(checkout.discount);
  await page.locator("label").filter({ hasText: "المدفوع" }).locator("input").fill(checkout.received);
  if (legacyCreditButton) await page.getByRole("button", { name: "آجل", exact: true }).click();
  else await page.getByRole("combobox", { name: "طريقة التحصيل المتوقعة" }).selectOption("cash");
}

async function submitTransfer(page: Page, quantity: number) {
  await route(page, "/branches");
  await button(page, /تحويل مخزون|تحويل جديد|نقل مخزون/).first().click();
  const dialog = page.getByRole("dialog");
  const pickBranch = dialog.getByRole("button", { name: "اختر الفرع", exact: true });
  if (await pickBranch.count() === 2) {
    await pickBranch.first().click();
    await button(page, "AUD Main").last().click();
  }
  await pickBranch.first().click();
  await button(page, "AUD Other").last().click();
  await dialog.getByRole("button", { name: "اختر القطعة المراد تحويلها", exact: true }).click();
  await button(page, /AUD A100/).last().click();
  await dialog.locator('input[type="number"]').first().fill(String(quantity));
  await dialog.getByRole("button", { name: "تنفيذ التحويل", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("purchase recovers its original receipt after a dropped reply and restart", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop();
  try {
    const expected = { total: 120, amountPaid: 50, remaining: 70, branchId: "other" };
    const opening = shop.inspect();
    expect([stock(opening), stock(opening, "main"), stock(opening, "other"), drawer(opening)]).toEqual([10, 10, 0, money(1000)]);
    await fillPurchase(shop.page, 2, 60, 50);
    for (const entity of ["purchaseInvoices", "cashEntries"]) {
      shop.fault({ channel: "purchases:create", failKey: key + entity + "#0000" });
      await button(shop.page, "حفظ الفاتورة").first().click();
      await expect(shop.page.getByText("injected_failure_after_canonical_write").last()).toBeVisible();
      const rejected = shop.inspect();
      expect(rejected.purchaseInvoices).toEqual([]);
      expect(rejected.stockMovements).toEqual([]);
      expect([stock(rejected), drawer(rejected)]).toEqual([10, money(1000)]);
    }
    shop.fault({ channel: "purchases:create", drop: true, capture: true });
    await button(shop.page, "حفظ الفاتورة").first().click();
    await expect(shop.page.getByText(/تعذّر تأكيد نتيجة الحفظ/)).toBeVisible();
    const posted = shop.inspect();
    expect(posted.purchaseInvoices).toHaveLength(1);
    const invoice = posted.purchaseInvoices[0];
    expect(invoice).toMatchObject(expected);
    expect(invoice.lines).toMatchObject([{ quantity: 2, price: 60 }]);
    const command = shop.captured();
    expect(command.operationId).toEqual(expect.any(String));
    await shop.restart();
    await route(shop.page, "/purchases/new");
    await button(shop.page, "استعادة الفاتورة").click();
    await expect(shop.page).toHaveURL(new RegExp(`#/purchases/${invoice.id}$`));
    const conflict = await shop.page.evaluate(async original => window.desktopAPI!.purchases!.create({
      ...original, invoice: { ...original.invoice, amountPaid: 49 },
    }), command);
    expect(conflict).toMatchObject({ ok: false, error: "invoice_operation_conflict" });
    await shop.restart();
    const recovered = shop.inspect();
    expect([stock(recovered), stock(recovered, "main"), stock(recovered, "other"), drawer(recovered)]).toEqual([12, 10, 2, money(950)]);
    expect(recovered.purchaseInvoices).toEqual([invoice]);
    expect(recovered.stockMovements).toMatchObject([{ referenceId: invoice.id, quantity: 2 }]);
    expect(recovered.cashEntries).toMatchObject([{ referenceId: invoice.id, amount: -50 }]);
  } finally { await shop.close(); }
});

test("POS changes the price on each line and opens the discount code only when requested", async () => {
  test.setTimeout(120_000);
  const shop = await auditShop("pos-line-prices");
  try {
    await route(shop.page, "/pos");
    await shop.page.getByPlaceholder("مثال: 500").fill("1000");
    await button(shop.page, "بدء الوردية الآن").click();
    const search = shop.page.getByPlaceholder("ابحث عن منتج بالاسم أو الرمز...");
    for (const name of ["AUD A100", "AUD B200"]) {
      await search.fill(name);
      await shop.page.getByTestId("pos-product-tile").filter({ hasText: name }).click();
    }
    const first = shop.page.getByRole("combobox", { name: "نوع سعر AUD A100" });
    const last = shop.page.getByRole("combobox", { name: "نوع سعر AUD B200" });
    await first.selectOption("retail");
    await last.selectOption("retail");
    await last.selectOption("wholesale");
    await expect(first).toHaveValue("retail");
    await first.selectOption("wholesale");
    await expect(first).toHaveValue("wholesale");
    await expect(last).toHaveValue("wholesale");
    const input = shop.page.getByRole("textbox", { name: "كود الخصم" });
    await expect(input).toHaveCount(0);
    await button(shop.page, "إضافة كود خصم").click();
    await expect(input).toBeVisible();
    await button(shop.page, "إخفاء كود الخصم").click();
    await expect(input).toHaveCount(0);
    await expect(shop.page.getByTestId("pos-checkout-actions")).toBeVisible();
  } finally { await shop.close(); }
});

test("POS F10 posts a walk-in counter sale with an empty customer catalogue", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop("sahl-pos-walk-in");
  try {
    const page = shop.page;
    await route(page, "/pos");
    await page.getByPlaceholder("مثال: 500").fill("1000");
    await button(page, "بدء الوردية الآن").click();
    await page.getByPlaceholder("ابحث عن منتج بالاسم أو الرمز...").fill("AUD A100");
    await page.getByTestId("pos-product-tile").filter({ hasText: "AUD A100" }).click();
    shop.fault({ channel: "sales:create", capture: true });
    await page.keyboard.press("F10");
    await expect(button(page, "عملية بيع جديدة")).toBeVisible();
    const state = shop.inspect();
    expect(state.customers).toEqual([]);
    expect(state.salesInvoices).toMatchObject([{
      customerName: "عميل نقدي", branchId: "main", paymentType: "cash",
      amountReceived: 99.99, remaining: 0, status: "paid", shiftId: state.shifts[0].id,
    }]);
    expect([stock(state), stock(state, "main")]).toEqual([9, 9]);
    expect(state.cashEntries.filter(row => row.referenceId === state.salesInvoices[0].id).map(row => money(row.amount)))
      .toEqual([money(99.99)]);
    const rejected = await page.evaluate(async command => {
      const attempts = [
        { amountReceived: 40 },
        { amountReceived: 110 },
        { deliveryMethod: "external" },
      ];
      return Promise.all(attempts.map((patch, index) => window.desktopAPI!.sales!.create({
        ...command, operationId: `walk-in-rejected-${index}`, invoiceId: `walk-in-rejected-${index}`,
        invoice: { ...command.invoice, ...patch },
      })));
    }, shop.captured());
    expect(rejected).toEqual(Array(3).fill({ ok: false, error: "walk_in_requires_paid_pickup" }));
    expect(shop.inspect()).toEqual(state);
  } finally { await shop.close(); }
});

test("POS pins checkout and saves expected collection separately from the actual receipt", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop("pos-checkout-credit");
  try {
    await route(shop.page, "/pos");
    await shop.page.getByPlaceholder("مثال: 500").fill("1000");
    await button(shop.page, "بدء الوردية الآن").click();
    const search = shop.page.getByPlaceholder("ابحث عن منتج بالاسم أو الرمز...");
    for (let index = 1; index <= 14; index++) {
      const code = `CREDIT-${String(index).padStart(2, "0")}`;
      await search.fill(code);
      await shop.page.getByTestId("pos-product-tile").filter({ hasText: code }).click();
    }
    await shop.page.getByTestId("pos-customer-select").getByRole("button").first().click();
    await button(shop.page, /AUD Customer/).last().click();
    const items = shop.page.getByTestId("pos-checkout-scroll");
    const primary = shop.page.getByTestId("pos-amount-due-card");
    const secondary = shop.page.getByTestId("pos-items-total-card");
    const actions = shop.page.getByTestId("pos-checkout-actions");
    const terms = shop.page.getByRole("combobox", { name: "طريقة التحصيل المتوقعة" });
    const date = shop.page.getByLabel("موعد السداد");
    const checkout = button(shop.page, /إتمام البيع/);
    for (const [width, height] of [[1280, 800], [1100, 720]]) {
      await shop.resize(width, height);
      await button(shop.page, "نقدي").click();
      const pinned = await actions.boundingBox();
      const mainCard = await primary.boundingBox();
      const itemCard = await secondary.boundingBox();
      expect(mainCard!.width).toBeGreaterThan(itemCard!.width);
      await items.evaluate(element => { element.scrollTop = element.scrollHeight; });
      await expect.poll(() => items.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      expect(await actions.boundingBox()).toEqual(pinned);
      expect(await primary.boundingBox()).toEqual(mainCard);
      await button(shop.page, "آجل").click();
      await expect(terms).toBeVisible();
      const suggested = await date.evaluate(input => {
        const value = new Date((input as HTMLInputElement).min + "T12:00:00Z");
        value.setUTCDate(value.getUTCDate() + 7);
        return value.toISOString().slice(0, 10);
      });
      await expect(date).toHaveValue(suggested);
      expect(await primary.boundingBox()).toEqual(mainCard);
      expect(await secondary.boundingBox()).toEqual(itemCard);
      await expect(checkout).toBeInViewport();
      await test.info().attach(`checkout-${width}x${height}`, { body: await shop.page.screenshot(), contentType: "image/png" });
    }
    await checkout.click();
    await expect(shop.page.getByText("اختر طريقة التحصيل المتوقعة", { exact: true })).toBeVisible();
    await terms.selectOption("instapay");
    await date.fill("2000-01-01");
    await shop.page.keyboard.press("F10");
    await expect(shop.page.getByText("اختر موعد سداد من تاريخ البيع أو بعده", { exact: true })).toBeVisible();
    expect(shop.inspect().salesInvoices).toEqual([]);
    const promised = "2099-03-02";
    await date.fill(promised);
    await button(shop.page, "تعليق").click();
    await button(shop.page, /الفواتير المعلّقة/).click();
    await button(shop.page, "استعادة").click();
    await expect(date).toHaveValue(promised);
    await expect(terms).toHaveValue("instapay");
    shop.fault({ channel: "sales:create", capture: true });
    await shop.page.keyboard.press("F10");
    await expect(button(shop.page, "عملية بيع جديدة")).toBeVisible();
    const postedCommand = shop.captured();
    const rejected = await shop.page.evaluate(async command => {
      const sale = window.desktopAPI!.sales!;
      return [
        await sale.create({ ...command, operationId: "bad-credit-method", invoiceId: "bad-credit-method",
          invoice: { ...command.invoice, expectedCollectionMethod: "other" } }),
        await sale.create({ ...command, operationId: "bad-credit-date", invoiceId: "bad-credit-date",
          invoice: { ...command.invoice, paymentDueDate: "2099-02-30" } }),
      ];
    }, postedCommand);
    expect(rejected).toEqual([{ ok: false, error: "payment_method_unavailable" }, { ok: false, error: "invalid_sale_due_date" }]);
    await shop.restart();
    const saved = shop.inspect();
    expect(saved.salesInvoices).toHaveLength(1);
    const invoice = saved.salesInvoices[0];
    expect(invoice).toMatchObject({ paymentDueDate: promised, expectedCollectionMethod: "instapay", remaining: 140000, amountReceived: 0 });
    expect(saved.cashEntries).toEqual([]);
    await route(shop.page, `/sales/${invoice.id}`);
    await expect(shop.page.getByText("طريقة التحصيل المتوقعة", { exact: true })).toBeVisible();
    await button(shop.page, "تسجيل دفعة").click();
    const dialog = shop.page.getByRole("dialog", { name: "تسجيل دفعة" });
    const actualMethod = dialog.getByRole("combobox");
    await expect(actualMethod).toHaveValue("instapay");
    await actualMethod.selectOption("card");
    await dialog.getByRole("button", { name: "تسجيل", exact: true }).click();
    await expect(dialog).toBeHidden();
    await shop.restart();
    const settled = shop.inspect();
    expect(settled.salesInvoices[0]).toMatchObject({ remaining: 0, paymentLog: [{ amount: 140000, paymentMethod: "card" }] });
    expect(settled.cashEntries).toMatchObject([{ amount: 140000, paymentMethod: "card", referenceId: invoice.id }]);
  } finally { await shop.close(); }
});

test("configured receipt and DotMatrix invoice preserve posted amounts and PDF page dimensions", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop("print-templates");
  try {
    const sale = await shop.page.evaluate(() => window.desktopAPI!.sales!.create({
      operationId: crypto.randomUUID(),
      invoice: {
        date: new Date().toISOString().slice(0, 10), customerId: "customer", customerName: "AUD Customer",
        branchId: "main", paymentType: "cash", paymentMethod: "cash", priceType: "wholesale",
        lines: [{ id: "line", productId: "A100", productName: "AUD A100", quantity: 2, price: 73.25, subtotal: 146.5, unit: "قطعة" }],
        total: 146.5, amountReceived: 146.5,
      },
    }));
    expect(sale.ok).toBe(true);
    const id = sale.invoice!.id;
    expect(sale.invoice).toMatchObject({
      printTemplate: { invoice: { version: 1, paper: "dotMatrix" }, receipt: { version: 1, paper: "57mm" } },
    });
    const changed = await shop.page.evaluate(storeKey => {
      const storage = window.desktopAPI!.storage;
      const settings = JSON.parse(storage.get(storeKey) ?? "{}");
      settings.printTemplates = undefined;
      settings.printPaperSize = "A5";
      return storage.set(storeKey, JSON.stringify(settings));
    }, key + "settings");
    expect(changed).toBe(true);
    const assertPage = async (routePath: string, selector: string, widthMm: number, heightMm?: number) => {
      const { page, pdf } = await shop.printDocument(routePath);
      const paper = page.locator(selector);
      await expect(paper).toHaveAttribute("data-print-width-mm", String(widthMm));
      await expect(paper).toHaveCSS("direction", "rtl");
      await expect(paper.getByText(/صمام عربي للاختبار/)).toBeVisible();
      await expect(paper.getByText(/[١1][٤4][٦6][٫.][٥5][٠0]/).first()).toBeVisible();
      expect(await paper.locator("thead").first().getByRole("columnheader").allTextContents()).toContain("الإجمالي");
      const match = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(pdf.toString("latin1"));
      expect(match).toBeTruthy();
      expect(Math.abs(Number(match?.[1]) - widthMm * 72 / 25.4)).toBeLessThan(2);
      if (heightMm) expect(Math.abs(Number(match?.[2]) - heightMm * 72 / 25.4)).toBeLessThan(2);
      await page.close();
    };
    await assertPage(`/sales/${id}/receipt`, ".receipt-print-root", 57);
    await assertPage(`/sales/${id}/print`, ".invoice-page", 210, 279.4);
  } finally {
    await shop.close();
  }
});

test("optional invoice VAT is recorded in POS, ordinary sales and partial returns", async () => {
  test.setTimeout(240_000);
  const shop = await auditShop("sahl-optional-invoice-vat");
  const { page } = shop;
  try {
    await route(page, "/pos");
    await page.getByPlaceholder("مثال: 500").fill("0");
    await button(page, "بدء الوردية الآن").click();
    await page.getByPlaceholder("ابحث عن منتج بالاسم أو الرمز...").fill("AUD B200");
    await page.getByTestId("pos-product-tile").filter({ hasText: "AUD B200" }).click();
    await button(page, "ضريبة القيمة المضافة").click();
    const vatMode = page.getByRole("combobox", { name: "طريقة ضريبة القيمة المضافة" });
    const vatRate = page.getByRole("spinbutton", { name: "نسبة الضريبة (%)" });
    await expect(vatMode).toHaveValue("");
    await vatMode.selectOption("exclusive");
    await vatRate.fill("14");
    await expect(page.getByText("قيمة ضريبة القيمة المضافة", { exact: true }).locator("..")).toContainText("3.50");
    await page.getByRole("dialog", { name: "ضريبة القيمة المضافة" }).getByRole("button", { name: "تم", exact: true }).click();
    shop.fault({ channel: "sales:create", capture: true });
    await page.keyboard.press("F10");
    await expect(button(page, "عملية بيع جديدة")).toBeVisible();
    const afterPos = shop.inspect();
    expect(afterPos.salesInvoices).toMatchObject([{
      customerName: "عميل نقدي", total: 28.5, amountReceived: 28.5,
      vat: { mode: "exclusive", rate: 14, taxableBase: 25, amount: 3.5 },
    }]);
    expect(afterPos.cashEntries).toMatchObject([{ amount: 28.5 }]);
    expect(stock(afterPos, "main", "B200")).toBe(4);
    const rejection = await page.evaluate(command => window.desktopAPI!.sales!.create({
      ...command, operationId: "vat-understated", invoiceId: "vat-understated",
      invoice: { ...command.invoice, total: 25 },
    }), shop.captured());
    expect(rejection).toMatchObject({ ok: false, error: "invalid_total" });
    expect(shop.inspect()).toEqual(afterPos);
    await button(page, "عملية بيع جديدة").click();
    await button(page, "ضريبة القيمة المضافة").click();
    await expect(vatMode).toHaveValue("");
    await page.getByRole("dialog", { name: "ضريبة القيمة المضافة" }).getByRole("button", { name: "تم", exact: true }).click();

    await route(page, "/sales/new");
    await button(page, "اختر العميل").click();
    await button(page, "AUD Customer").click();
    await button(page, "إضافة بند").first().click();
    await button(page, /اختر منتجاً أو ابحث/).first().click();
    await button(page, /AUD B200/).last().click();
    await page.locator('tbody input[type="number"]').first().fill("2");
    await vatMode.selectOption("inclusive");
    await vatRate.fill("25");
    await expect(page.getByText("قيمة ضريبة القيمة المضافة", { exact: true }).locator("..")).toContainText("10.00");
    await button(page, "حفظ الفاتورة").first().click();
    await expect(page.getByText("ضريبة القيمة المضافة المشمولة (25٪)", { exact: true }).first()).toBeVisible();
    const afterSale = shop.inspect();
    const sale = afterSale.salesInvoices.find(invoice => invoice.customerName === "AUD Customer")!;
    expect(sale).toMatchObject({
      total: 50, amountReceived: 50, remaining: 0,
      vat: { mode: "inclusive", rate: 25, taxableBase: 40, amount: 10 },
    });
    expect(stock(afterSale, "main", "B200")).toBe(2);
    await button(page, "إنشاء مرتجع").click();
    const returned = page.getByRole("dialog");
    await returned.getByRole("spinbutton").fill("1");
    await returned.getByRole("button", { name: "اعتماد المرتجع", exact: true }).click();
    await expect(returned).toBeHidden();
    const afterReturn = shop.inspect();
    expect(afterReturn.salesReturns).toMatchObject([{ total: 25, vatAmount: 5, vatRate: 25, lines: [{ subtotal: 25, vatAmount: 5 }] }]);
    expect(stock(afterReturn, "main", "B200")).toBe(3);
    expect(drawer(afterReturn)).toBe(money(1053.5));
    await route(page, "/reports/financial");
    await expect(page.getByText("صافي المبيعات (بعد المرتجعات)", { exact: true }).locator("..")).toContainText("45.00 EGP");
    await expect(page.getByText("الربح التقديري", { exact: true }).first().locator("..")).toContainText("25.00 EGP");
    expect(shop.inspect()).toEqual(afterReturn);
  } finally {
    await shop.close();
  }
});

test("POS delivery loads the selected customer's saved address on first open", async () => {
  const shop = await auditShop("pos-delivery-customer");
  try {
    await route(shop.page, "/pos");
    await shop.page.getByPlaceholder("مثال: 500").fill("1000");
    await button(shop.page, "بدء الوردية الآن").click();
    await shop.page.getByTestId("pos-customer-select").getByRole("button").first().click();
    await button(shop.page, "AUD Customer").click();
    await expect(shop.page.getByTestId("pos-customer-select")).toContainText("AUD Customer");
    await button(shop.page, "استلام من الفرع").click();
    const modal = shop.page.getByRole("dialog", { name: "إعداد التوصيل والشحن" });
    await modal.getByRole("button", { name: "سائق الفرع", exact: true }).click();
    await expect(modal.getByRole("combobox", { name: "عنوان العميل" })).toHaveValue("audit-shipping-address");
    const save = modal.getByRole("button", { name: "حفظ وإغلاق" });
    await expect(save).toBeDisabled();
    await modal.getByRole("combobox", { name: "سائق الفرع" }).selectOption("audit-driver");
    await save.click();
    await button(shop.page, /سائق الفرع.*القاهرة/).click();
    await modal.getByRole("button", { name: "شركة شحن", exact: true }).click();
    await modal.getByRole("radio", { name: "AUD Local Carrier" }).click();
    await expect(modal.getByText(/تم تطبيق سعر المحافظة/)).toBeVisible();
    await expect(modal.getByText(/^45\.00\s/)).toBeVisible();
    await save.click();
    await button(shop.page, /يشحن بـ AUD Local Carrier/).click();
    await modal.getByRole("button", { name: "استلام من الفرع", exact: true }).click();
    await save.click();
    await expect(button(shop.page, "استلام من الفرع")).toBeVisible();
  } finally { await shop.close(); }
});

async function chooseDeliveryCustomer(page: Page, name: string) {
  const picker = page.getByTestId("pos-customer-select");
  await picker.getByRole("button").first().click();
  await button(page, new RegExp(name)).last().click();
  await expect(picker).toContainText(name);
}

test("POS delivery ignores late customer details and clears the previous address", async () => {
  test.setTimeout(100_000);
  const shop = await auditShop("pos-delivery-customer");
  try {
    await route(shop.page, "/pos");
    await shop.page.getByPlaceholder("مثال: 500").fill("1000");
    await button(shop.page, "بدء الوردية الآن").click();
    const modal = shop.page.getByRole("dialog", { name: "إعداد التوصيل والشحن" });
    const openPickup = () => button(shop.page, "استلام من الفرع").click();
    const driver = modal.getByRole("button", { name: "سائق الفرع", exact: true });
    const save = modal.getByRole("button", { name: "حفظ وإغلاق" });
    const addresses = modal.getByRole("combobox", { name: "عنوان العميل" });
    await openPickup();
    await driver.click();
    await expect(modal.getByText(/اختر العميل أولًا/)).toBeVisible();
    await expect(save).toBeDisabled();
    await shop.page.keyboard.press("Escape");

    shop.fault({ channel: "query:catalog-detail", argument: "customer", delayMs: 12_000 });
    await chooseDeliveryCustomer(shop.page, "AUD Customer");
    await expect.poll(shop.faultPending).toBe(false);
    await openPickup();
    await driver.click();
    await expect(modal.getByText(/جارٍ تحميل بيانات العميل/)).toBeVisible();
    await shop.page.keyboard.press("Escape");
    await chooseDeliveryCustomer(shop.page, "AUD Other Address");
    await openPickup();
    await driver.click();
    await expect(addresses).toHaveValue("audit-other-address");
    await expect.poll(shop.delayedReply).toBe("customer");
    await expect(addresses).toHaveValue("audit-other-address");
    await expect(modal.getByRole("option", { name: /عنوان المخزن/ })).toHaveCount(0);
    await modal.getByRole("combobox", { name: "سائق الفرع" }).selectOption("audit-driver");
    await save.click();
    await expect(button(shop.page, /سائق الفرع.*المعادي/)).toBeVisible();

    await chooseDeliveryCustomer(shop.page, "AUD Customer");
    await expect(button(shop.page, /سائق الفرع.*المعادي/)).toHaveCount(0);
    await button(shop.page, /^سائق الفرع$/).click();
    await expect(addresses).toHaveValue("audit-shipping-address");
    await expect(modal.getByRole("option", { name: /عنوان الفرع الثاني/ })).toHaveCount(0);
  } finally { await shop.close(); }
});

test("POS delivery recovers a failed customer lookup and saves a new address durably", async () => {
  test.setTimeout(120_000);
  const shop = await auditShop("pos-delivery-customer");
  try {
    await route(shop.page, "/pos");
    await shop.page.getByPlaceholder("مثال: 500").fill("1000");
    await button(shop.page, "بدء الوردية الآن").click();
    shop.fault({ channel: "query:catalog-detail", argument: "no-address", error: "query_failed" });
    await chooseDeliveryCustomer(shop.page, "AUD No Address");
    await button(shop.page, "استلام من الفرع").click();
    const modal = shop.page.getByRole("dialog", { name: "إعداد التوصيل والشحن" });
    const driver = modal.getByRole("button", { name: "سائق الفرع", exact: true });
    const save = modal.getByRole("button", { name: "حفظ وإغلاق" });
    await driver.click();
    await expect(modal.getByRole("status")).toContainText("تعذّر تحميل بيانات العميل.");
    await expect(save).toBeDisabled();
    await modal.getByRole("button", { name: "إعادة المحاولة" }).click();
    await expect(modal.getByText(/أضف عنوان توصيل للعميل/)).toBeVisible();
    await expect(save).toBeDisabled();
    await modal.getByRole("button", { name: "اختر المحافظة", exact: true }).click();
    await button(shop.page, "القاهرة").click();
    await modal.getByRole("button", { name: "اختر المدينة / المركز", exact: true }).click();
    await button(shop.page, "المعادي").click();
    await modal.getByPlaceholder("الشارع، رقم العقار، علامة مميزة").fill("شارع الاختبار 303");
    await modal.getByRole("button", { name: "حفظ العنوان للعميل" }).click();
    await expect(modal.getByRole("option", { name: /شارع الاختبار 303/ })).toHaveCount(1);
    expect(shop.inspect().customers.find(row => row.id === "no-address")?.addresses).toMatchObject([
      { governorate: "القاهرة", city: "المعادي", addressLine: "شارع الاختبار 303", isDefault: true },
    ]);
    await shop.restart();
    await route(shop.page, "/pos");
    await chooseDeliveryCustomer(shop.page, "AUD No Address");
    await button(shop.page, "استلام من الفرع").click();
    const reopened = shop.page.getByRole("dialog", { name: "إعداد التوصيل والشحن" });
    await reopened.getByRole("button", { name: "سائق الفرع", exact: true }).click();
    await expect(reopened.getByRole("combobox", { name: "عنوان العميل" }).locator("option:checked")).toHaveText(/شارع الاختبار 303/);
    expect(shop.inspect().customers.find(row => row.id === "no-address")?.addresses).toHaveLength(1);
  } finally { await shop.close(); }
});

test("new sales invoice delivery uses the address of the current customer", async () => {
  const shop = await auditShop("pos-delivery-customer");
  try {
    await route(shop.page, "/sales/new");
    await button(shop.page, "اختر العميل").click();
    await button(shop.page, "AUD Customer").click();
    await button(shop.page, "سائق الفرع").click();
    const addresses = shop.page.getByRole("combobox", { name: "عنوان العميل" });
    await expect(addresses).toHaveValue("audit-shipping-address");
    await button(shop.page, "AUD Customer").click();
    await button(shop.page, "AUD Other Address").click();
    await expect(addresses).toHaveValue("audit-other-address");
    await expect(shop.page.getByRole("option", { name: /عنوان المخزن/ })).toHaveCount(0);
  } finally { await shop.close(); }
});

test("migration first run keeps the catalogue empty after restarting Electron", async () => {
  test.setTimeout(150_000);
  const shop = await auditShop("migration-first-run");
  try {
    await new FirstRunScreen(shop.page).createOwner("auditowner", "Audit2026-only!", true);
    await expect(authenticatedShellMarker(shop.page)).toBeVisible();
    await shop.restart();
    const initial = shop.inspect();
    expect(initial.catalogVersion).toBe(Number.MAX_SAFE_INTEGER);
    expect([initial.products.length, initial.suppliers.length, initial.branchStocks.length, initial.cashEntries.length]).toEqual([0, 0, 0, 0]);
    expect(initial.branches).toMatchObject([{ id: "branch_main", isMain: true, active: true }]);
    await route(shop.page, "/backup-and-restore?mode=migration");
    await expect(button(shop.page, "نقل من نظام آخر")).toBeVisible();
    await expect(button(shop.page, "نقل من نظام آخر")).toHaveAttribute("aria-pressed", "true");
    await expect(shop.page.getByRole("heading", { name: "بياناتك جاية منين؟" })).toBeVisible();
    await expect(shop.page.getByRole("heading", { name: "قاعدة بيانات سهل" })).toBeVisible();
    await expect(button(shop.page, "اسحب مباشرة من سهل")).toBeVisible();
  } finally { await shop.close(); }
});

test("barcode preview generates and retains a barcode and returns to the product", async () => {
  test.setTimeout(150_000);
  const shop = await auditShop();
  try {
    await route(shop.page, "/products/A100/barcode/print?copies=2");
    await expect(button(shop.page, "طباعة الباركود")).toHaveCount(0);
    await button(shop.page, "توليد باركود").click();
    const labels = shop.page.locator("svg[data-barcode]");
    await expect(labels).toHaveCount(2);
    const generated = await labels.first().getAttribute("aria-label");
    expect(generated).toMatch(/^200\d{10}$/);
    await expect(labels.first().locator("rect").first()).toBeVisible();
    await expect.poll(() => shop.inspect().products.find(product => product.id === "A100")?.barcode).toBe(generated);
    await button(shop.page, "رجوع").click();
    await expect(shop.page).toHaveURL(/#\/products\/A100$/);
    await shop.restart();
    await route(shop.page, "/products/A100/barcode/print");
    await expect(shop.page.locator("svg[data-barcode]")).toHaveAttribute("aria-label", generated!);
    await expect(button(shop.page, "توليد باركود")).toHaveCount(0);
    await route(shop.page, "/cashbox");
    const date = shop.page.locator("input[data-date-hint]").first();
    await expect(date).toBeVisible();
    expect(await date.evaluate(input => getComputedStyle(input, "::before").content)).toContain("يوم/شهر/سنة");
  } finally {
    await shop.close();
  }
});

test("daily import rejects corrupt input and adds only approved new rows", async () => {
  test.setTimeout(120_000);
  const shop = await auditShop("daily-import");
  try {
    await route(shop.page, "/backup-and-restore");
    await button(shop.page, "استيراد يومي").click();
    await expect(shop.page.getByLabel("تاريخ بداية الأرصدة في PartFlow")).toBeHidden();
    const picker = shop.page.getByLabel("اختر ملفات Excel أو CSV");
    await picker.setInputFiles({ name: "broken.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("bad workbook") });
    await expect(shop.page.getByRole("alert")).toContainText("تعذّر قراءة الملف");
    const csv = (name: string, text: string) => ({ name: name + ".csv", mimeType: "text/csv", buffer: Buffer.from(text) });
    await picker.setInputFiles([
      csv("المنتجات", "الكود,الاسم,الكمية الأولية\nA100,محاولة تعديل,16\n0060,قطعة جديدة,3"),
      csv("العملاء", "الكود,الاسم,الهاتف\n000101,عميل جديد,01012345678"),
      csv("الموردين", "الكود,الاسم\n000202,مورد جديد"),
    ]);
    await button(shop.page, "متابعة وتغيير الدفعة").click();
    await button(shop.page, "متابعة لربط البيانات").click();
    await button(shop.page, "حفظ خريطة الأعمدة").click();
    await expect(shop.page.getByText("تم حفظ خريطة الأعمدة")).toBeVisible();
    await button(shop.page, "معاينة الدفعة").click();
    await expect(button(shop.page, "متابعة للاعتماد")).toBeDisabled();
    await button(shop.page, "النسخ الاحتياطي").click();
    await button(shop.page, "نقل من نظام آخر").click();
    await expect(shop.page.getByRole("heading", { name: "بياناتك جاية منين؟" })).toBeVisible();
    await button(shop.page, "استيراد يومي").click();
    await expect(shop.page.getByRole("heading", { name: "معاينة الدفعة" })).toBeVisible();
    await button(shop.page, "الرجوع لربط البيانات").click();
    await button(shop.page, "معاينة الدفعة").click();
    await shop.page.getByRole("checkbox", { name: /تخطّي الصفوف/ }).check();
    await button(shop.page, "متابعة للاعتماد").click();
    await button(shop.page, "اعتماد الدفعة").click();
    await expect(shop.page.getByText(/تم حفظ الدفعة/)).toBeVisible();
    const matchReport = await shop.downloadFile(() => button(shop.page, "تنزيل المطابقة").click(),
      bytes => bytes.toString("utf8").includes("تاريخ الاستيراد") && bytes.toString("utf8").includes("0060"));
    expect(matchReport.toString("utf8")).toContain("0060");
    await shop.restart();
    const ledger = shop.inspect();
    expect(ledger.products.find(row => row.code === "A100")).toMatchObject({ name: "AUD A100", quantity: 10 });
    const added = ledger.products.find(row => row.code === "0060")!;
    expect(added).toMatchObject({ name: "قطعة جديدة", quantity: 3 });
    expect(ledger.branchStocks).toContainEqual(expect.objectContaining({ branchId: "main", productId: added.id, quantity: 3 }));
    expect(ledger.customers.find(row => row.code === "000101")?.phone).toBe("01012345678");
    expect(ledger.suppliers.find(row => row.code === "000202")?.name).toBe("مورد جديد");
    expect(ledger.importReceipts).toMatchObject([{ mode: "daily", skipped: 1 }]);
  } finally { await shop.close(); }
});

test("Sahl account report adds contacts to an active store without changing opening balances", async () => {
  const shop = await auditShop("daily-import");
  try {
    const before = shop.inspect();
    await route(shop.page, "/backup-and-restore?mode=migration");
    await button(shop.page, "ملفات Excel من سهل").click();
    const workspace = shop.page.getByRole("region", { name: "مساحة عمل النقل من نظام آخر" });
    await workspace.getByRole("checkbox", { name: /استخراج الذمم الافتتاحية/ }).uncheck();
    await workspace.getByLabel("اختر ملفات Excel أو CSV").setInputFiles({
      name: "sahl-example.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(buildXlsx([
        { name: "Sheet1", headers: ["الحسابات"], rows: [
          ["", "رقم الحساب", "اسم الحساب", "الرصيد الحالى", "الرصيد الحالى", "شيكات وأقساط", "شيكات وأقساط"],
          ["", "رقم الحساب", "اسم الحساب", "عليه - مدين", "له - دائن", "عليه - مدين", "له - دائن", "طبيعة الحساب", "", "", "كود الحساب", "موبايل", "عنوان"],
          [1, 102, "عميل اختباري", 125, 0, 0, 0, "عميل", "", "", "", "01012345678"],
          [2, 201, "مورد اختباري", 0, 70, 0, 0, "مورد"],
          [3, 103, "عميل مكرر", 5, 0, 0, 0, "عميل", "", "", "", "01012345678"],
        ] },
        { name: "Sheet2", headers: ["تقرير بضاعة مخزن"], rows: [
          ["", "اسم الصنف", "الكمية", "سعر الشراء", "إجمالى سعر الشراء", "سعر البيع"],
          [1, "قطعة اختبار", 2, 60, 120, 75],
        ] },
      ])),
    });
    await button(shop.page, "الرجوع للمصدر").click();
    await expect(workspace.getByText(/تقرير بضاعة المخزن المرفق يفتقد كود الصنف/)).toBeVisible();
    await expect(workspace.getByLabel("تاريخ بداية الأرصدة في PartFlow")).toBeHidden();
    await button(shop.page, "مراجعة إضافة العملاء والموردين").click();
    await expect(workspace.getByText("0 منتج · 1 عميل · 1 مورد")).toBeVisible();
    await expect(workspace.getByText(/خارج هذه الدفعة:.*مخزون الفروع.*الذمم الافتتاحية/)).toBeVisible();
    const review = button(shop.page, "متابعة للاعتماد");
    await expect(review).toBeDisabled();
    await workspace.getByRole("checkbox", { name: /تخطّي الصفوف/ }).check();
    await review.click();
    await button(shop.page, "اعتماد الدفعة").click();
    await expect(workspace.getByText(/تم حفظ الدفعة/)).toBeVisible();
    await shop.restart();
    await route(shop.page, "/backup-and-restore?mode=migration");
    await expect(shop.page.getByRole("region", { name: "مساحة عمل النقل من نظام آخر" }).getByText(/تم حفظ الدفعة/)).toBeVisible();
    const saved = shop.inspect();
    expect(saved.customers.find(row => row.code === "102")).toMatchObject({ name: "عميل اختباري" });
    expect(saved.suppliers.find(row => row.code === "201")).toMatchObject({ name: "مورد اختباري" });
    expect(saved.customers.find(row => row.code === "103")).toBeUndefined();
    expect(saved.openingBalances).toEqual(before.openingBalances);
    expect(saved.branchStocks).toEqual(before.branchStocks);
    expect(saved.cashEntries).toEqual(before.cashEntries);
    expect(saved.importReceipts).toMatchObject([{ mode: "daily", skipped: 1 }]);
  } finally { await shop.close(); }
});

test("backup workspace downloads Excel for an existing dataset", async () => {
  const shop = await auditShop("daily-import");
  try {
    await route(shop.page, "/backup-and-restore");
    await button(shop.page, "التصدير").click();
    const file = await shop.downloadFile(() => button(shop.page, "تصدير Excel — المنتجات").click(),
      bytes => bytes.subarray(0, 2).toString() === "PK" && bytes.includes(Buffer.from("AUD A100")));
    const { readFiles } = require("../../../electron/import-file-worker.cjs");
    const sheets = await readFiles([{ name: "products.xlsx", bytes: file }]);
    expect(sheets[0].rows.some((row: { cells: string[] }) => row.cells.includes("AUD A100"))).toBe(true);
    await expect(shop.page.getByRole("status").filter({ hasText: "تم تجهيز ملف Excel للتنزيل" })).toBeVisible();
  } finally { await shop.close(); }
});

test("SAHL catalog reconciliation previews safely and applies the same additions only once", async () => {
  test.setTimeout(180_000);
  const { launchSahlMysqlFixture } = require("../helpers/sahlMysqlFixture.cjs") as {
    launchSahlMysqlFixture(): Promise<{ port: number; queries: string[]; renameItem(title: string): void; close(): Promise<void> }>;
  };
  const mysql = await launchSahlMysqlFixture();
  try {
    const shop = await auditShop("external-migration", mysql.port);
    try {
      const { page } = shop;
      const before = shop.inspect();
      await route(page, "/backup-and-restore");
      await button(page, "الانتقال من سهل").click();
      await button(page, "طابق الأصناف والعملاء من سهل").click();
      await expect(page.getByLabel("تاريخ بداية الأرصدة في PartFlow")).toHaveCount(0);
      const pull = async () => {
        await page.getByText("إعدادات الدعم الفني", { exact: true }).click();
        await button(page, "اسحب بالبيانات اليدوية").click();
        await expect(page.getByRole("region", { name: "جدول مطابقة سهل" })).toBeVisible();
      };
      await pull();
      await expect(page.getByRole("row", { name: /ITEM-21.*جديد/ })).toBeVisible();
      await expect(page.getByRole("row", { name: /C2.*جديد/ })).toBeVisible();
      expect(shop.inspect()).toEqual(before);

      await button(page, "راجع الإضافات للاعتماد").click();
      await button(page, "متابعة للاعتماد").click();
      shop.fault({ channel: "data-import:commit", failureStage: "after_write" });
      await button(page, "اعتماد الدفعة").click();
      await expect(page.getByRole("alert")).toContainText("injected_import_write");
      expect(shop.inspect()).toEqual(before);
      await button(page, "اعتماد الدفعة").click();
      await expect(page.getByText("تم حفظ الدفعة", { exact: true })).toBeVisible();
      const applied = shop.inspect();
      const receipt = applied.importReceipts[0];
      expect(receipt).toMatchObject({ mode: "daily", summary: { counts: { products: 1, customers: 1 } } });
      expect(receipt.backupName).toMatch(/^before-import-/);
      expect(applied.products).toMatchObject([{ code: "ITEM-21", name: "Synthetic stock", quantity: 0, retailPrice: 108.25 }]);
      expect(applied.customers.map(row => row.code)).toEqual([...before.customers.map(row => row.code), "C2"]);
      for (const field of ["suppliers", "branchStocks", "stockMovements", "openingBalances", "cashEntries"] as const) {
        expect(applied[field]).toEqual(before[field]);
      }
      const replay = await page.evaluate(command => window.desktopAPI!.dataImport!.commit(command),
        { previewId: receipt.id, fingerprint: receipt.fingerprint });
      expect(replay).toMatchObject({ ok: true, replayed: true });

      mysql.renameItem("Changed in SAHL");
      await shop.restart();
      await route(shop.page, "/backup-and-restore?mode=migration");
      await expect(shop.page.getByText("تم حفظ الدفعة", { exact: true })).toBeVisible();
      await button(shop.page, "دفعة جديدة").click();
      await button(shop.page, "طابق الأصناف والعملاء من سهل").click();
      const beforeSecondPull = shop.inspect();
      await shop.page.getByText("إعدادات الدعم الفني", { exact: true }).click();
      await button(shop.page, "اسحب بالبيانات اليدوية").click();
      const changed = shop.page.getByRole("row", { name: /ITEM-21.*مختلف/ });
      await expect(changed).toContainText("PartFlow Synthetic stock");
      await expect(changed).toContainText("سهل Changed in SAHL");
      await expect(shop.page.getByRole("row", { name: /C2.*مطابق/ })).toBeVisible();
      await expect(button(shop.page, "راجع الإضافات للاعتماد")).toHaveCount(0);
      const afterSecondPull = shop.inspect();
      expect(afterSecondPull).toEqual(beforeSecondPull);
      for (const field of ["products", "customers", "suppliers", "stockMovements", "openingBalances", "cashEntries", "importReceipts"] as const) {
        expect(afterSecondPull[field]).toEqual(applied[field]);
      }

      // PR-14: explicitly approve updating the changed product, verify atomic update + backup + replay
      await shop.page.getByRole("checkbox", { name: /اعتماد تحديث ITEM-21/ }).check();
      await button(shop.page, "راجع التحديثات للاعتماد").click();
      await expect(shop.page.getByText("تحديثات مختارة: 1 منتج · 0 عميل · 0 مورد")).toBeVisible();
      await button(shop.page, "متابعة للاعتماد").click();
      await button(shop.page, "اعتماد الدفعة").click();
      await expect(shop.page.getByText("تم حفظ الدفعة", { exact: true })).toBeVisible();
      const updatedState = shop.inspect();
      expect(updatedState.importReceipts).toHaveLength(2);
      const updateReceipt = updatedState.importReceipts[1];
      expect(updateReceipt.backupName).toMatch(/^before-import-/);
      expect(updateReceipt.summary.updatedCounts).toEqual({ products: 1, customers: 0, suppliers: 0 });
      expect(updatedState.products).toMatchObject([{ code: "ITEM-21", name: "Changed in SAHL", quantity: 0, retailPrice: 108.25 }]);
      for (const field of ["customers", "suppliers", "stockMovements", "openingBalances", "cashEntries"] as const) {
        expect(updatedState[field]).toEqual(applied[field]);
      }
      const replayUpdate = await shop.page.evaluate(command => window.desktopAPI!.dataImport!.commit(command),
        { previewId: updateReceipt.id, fingerprint: updateReceipt.fingerprint });
      expect(replayUpdate).toMatchObject({ ok: true, replayed: true });

      expect(mysql.queries.filter(query => / LIMIT 50001$/.test(query))).toHaveLength(6);
      expect(mysql.queries.some(query => /FROM `(?:stores_items|money|banks)`|`(?:balance_in|balance_out)`/.test(query))).toBe(false);
    } finally {
      await shop.close();
    }
  } finally {
    await mysql.close();
  }
});

test("direct SAHL migration confirms warehouse merging and saves the full reconciled balance", async () => {
  test.setTimeout(240_000);
  const { launchSahlMysqlFixture } = require("../helpers/sahlMysqlFixture.cjs") as {
    launchSahlMysqlFixture(): Promise<{ port: number; queries: string[]; close(): Promise<void> }>;
  };
  const mysql = await launchSahlMysqlFixture();
  try {
    const shop = await auditShop("external-migration", mysql.port);
    try {
      let page = shop.page;
      const initialCustomers = shop.inspect().customers.map(row => row.code);
      await route(page, "/backup-and-restore");
      await button(page, "الانتقال من سهل").click();
      await button(page, "اسحب مباشرة من سهل").click();
      await page.getByLabel("تاريخ بداية الأرصدة في PartFlow").fill("2026-01-12");
      await page.getByText("إعدادات الدعم الفني", { exact: true }).click();
      await expect(page.getByLabel("المنفذ", { exact: true })).toHaveValue(String(mysql.port));
      await button(page, "اسحب بالبيانات اليدوية").click();

      await page.getByLabel("Main source", { exact: true }).selectOption("main");
      await page.getByLabel("Overflow", { exact: true }).selectOption("main");
      const merge = page.getByRole("checkbox", { name: /جمع رصيد الصنف/ });
      await expect(merge).not.toBeChecked();
      await button(page, "معاينة الدفعة").click();
      await expect(page.getByText(/وافق على جمع الكميات/).first()).toBeVisible();
      await expect(button(page, "متابعة للاعتماد")).toBeDisabled();
      expect(shop.inspect().branchStocks).toHaveLength(0);
      await merge.check();
      await expect(button(page, "متابعة للاعتماد")).toBeEnabled();
      await expect(page.getByText(/في أرصدة افتتاحية بتكلفة صفر/)).toBeVisible();
      await expect(page.getByText(/صفوف ترويسة الحسابات المستبعدة/)).toBeVisible();
      await page.getByText(/أرصدة مجمّعة من مخازن سهل/).click();
      await expect(page.getByText(/١٣٥ وحدة أساسية/)).toBeVisible();

      await button(page, "متابعة للاعتماد").click();
      shop.fault({ channel: "data-import:commit", failureStage: "after_write" });
      await button(page, "اعتماد الدفعة").click();
      await expect(page.getByRole("alert")).toContainText("injected_import_write");
      expect(shop.inspect().branchStocks).toHaveLength(0);
      expect(shop.inspect().openingBalances).toHaveLength(0);
      await button(page, "اعتماد الدفعة").click();
      await expect(page.getByText("تم حفظ الدفعة", { exact: true })).toBeVisible();

      const state = shop.inspect();
      expect(state.customers.map(row => row.code)).toEqual([...initialCustomers, "C2"]);
      expect(state.openingBalances).toMatchObject([{ branchId: "main", amount: 35 }]);
      expect(state.products).toMatchObject([{
        code: "ITEM-21", quantity: 13, looseQuantity: 5, avgCost: 0,
        retailPrice: 108.25, wholesalePrice: 85.5, sahlPrice3: 77.35, sahlPrice4: 73.75,
      }]);
      expect(state.branchStocks).toMatchObject([{ branchId: "main", quantity: 13, looseQuantity: 5 }]);
      expect(state.stockMovements).toMatchObject([{ branchId: "main", quantity: 13, looseDelta: 5 }]);
      expect(state.importReceipts[0].summary.branchStock?.[0].sources).toEqual([
        { label: "Main source", baseUnits: 78 }, { label: "Overflow", baseUnits: 57 },
      ]);
      const match = await shop.downloadFile(() => button(page, "تنزيل المطابقة").click(),
        bytes => bytes.toString("utf8").includes("Main source,78"));
      expect(match.toString("utf8")).toContain("Overflow,57");
      expect(match.toString("utf8")).toContain("ITEM-21,135");
      expect(mysql.queries[0]).toBe("SET SESSION TRANSACTION READ ONLY");
      expect(mysql.queries).toContain("START TRANSACTION READ ONLY");
      expect(mysql.queries.at(-1)).toBe("COMMIT");

      await shop.restart();
      page = shop.page;
      await route(page, "/pos");
      await page.getByPlaceholder("مثال: 500").fill("0");
      await button(page, "بدء الوردية الآن").click();
      await page.getByPlaceholder("ابحث عن منتج بالاسم أو الرمز...").fill("ITEM-21");
      await page.getByTestId("pos-product-tile").filter({ hasText: "Synthetic stock" }).click();
      const price = page.getByRole("combobox", { name: "نوع سعر Synthetic stock" });
      await expect(price.getByRole("option")).toHaveCount(4);
      await price.selectOption("sahlPrice3");
      await expect(page.getByRole("spinbutton", { name: "المدفوع" })).toHaveValue("77.35");
      await price.selectOption("sahlPrice4");
      await expect(page.getByRole("spinbutton", { name: "المدفوع" })).toHaveValue("73.75");
      shop.fault({ channel: "sales:create", capture: true });
      await page.keyboard.press("F10");
      await expect(button(page, "عملية بيع جديدة")).toBeVisible();
      const afterSale = shop.inspect();
      expect(afterSale.salesInvoices).toMatchObject([{
        total: 73.75, amountReceived: 73.75, lines: [{ sahlPriceTier: "sahlPrice4", priceType: "wholesale", price: 73.75 }],
      }]);
      expect(afterSale.products).toMatchObject([{ code: "ITEM-21", quantity: 12, looseQuantity: 5 }]);
      const invalid = await page.evaluate(command => window.desktopAPI!.sales!.create({
        ...command, operationId: "sahl-tier-invalid-unit", invoiceId: "sahl-tier-invalid-unit",
        invoice: { ...command.invoice, lines: [{ ...command.invoice.lines[0], isRetailUnit: true }] },
      }), shop.captured());
      expect(invalid).toMatchObject({ ok: false, error: "invalid_sahl_price_tier" });
      expect(shop.inspect()).toEqual(afterSale);
    } finally { await shop.close(); }
  } finally { await mysql.close(); }
});

test("SAHL support provisions a local reader and reuses it after restarting Electron", async () => {
  test.setTimeout(180_000);
  const { launchSahlMysqlFixture } = require("../helpers/sahlMysqlFixture.cjs") as {
    launchSahlMysqlFixture(options: { provision: boolean }): Promise<{ port: number; queries: string[]; close(): Promise<void> }>;
  };
  const mysql = await launchSahlMysqlFixture({ provision: true });
  try {
    const shop = await auditShop("external-migration", mysql.port, true);
    try {
      await route(shop.page, "/backup-and-restore");
      await button(shop.page, "الانتقال من سهل").click();
      await button(shop.page, "اسحب مباشرة من سهل").click();
      await shop.page.getByText("إعدادات الدعم الفني", { exact: true }).click();
      await shop.page.getByLabel("المستخدم", { exact: true }).fill("audit_sahl_admin");
      await shop.page.getByLabel("كلمة مرور MySQL المصرّح بها").fill("synthetic-admin-password");
      await button(shop.page, "إنشاء حساب قراءة فقط").click();
      await expect(shop.page.getByRole("status").filter({ hasText: "حساب القراءة جاهز" })).toBeVisible();
      await expect(shop.page.getByLabel("كلمة مرور MySQL المصرّح بها")).toHaveValue("");
      expect(mysql.queries.filter(sql => sql.startsWith("CREATE USER"))).toHaveLength(1);
      expect(mysql.queries.filter(sql => sql.startsWith("GRANT SELECT")).length).toBeGreaterThan(0);
      expect(mysql.queries.some(sql => sql.startsWith("GRANT") && sql.includes("`users`"))).toBe(false);
      expect(mysql.queries).toContain("SHOW GRANTS");

      await shop.restart();
      await route(shop.page, "/backup-and-restore");
      await button(shop.page, "الانتقال من سهل").click();
      await button(shop.page, "اسحب مباشرة من سهل").click();
      await expect(shop.page.getByLabel("Main source", { exact: true })).toBeVisible();
      await expect(shop.page.getByRole("button", { name: "معاينة الدفعة", exact: true })).toBeVisible();
      expect(mysql.queries.filter(sql => sql.startsWith("CREATE USER"))).toHaveLength(1);
      expect(mysql.queries).toContain("START TRANSACTION READ ONLY");
      expect(mysql.queries.some(sql => sql.startsWith("SELECT") && sql.includes("FROM `items`"))).toBe(true);
      expect(shop.inspect().products).toEqual([]);
    } finally {
      await shop.close();
    }
  } finally {
    await mysql.close();
  }
});

for (const format of ["xlsx", "csv"] as const) {
  test(`external ${format} migration settles opening balances and survives a lost reply`, async () => {
    test.setTimeout(240_000);
    const shop = await auditShop("external-migration");
    const sheets: XlsxSheet[] = [
      { name: "المنتجات", headers: ["الكود", "الاسم", "عدد القطع في العبوة", "سعر الشراء", "متوسط التكلفة الافتتاحية للوحدة أو العبوة"], rows: [["0001", "صنف افتتاحي", 10, 60, 55.25]] },
      { name: "العملاء", headers: ["الكود", "الاسم", "الهاتف"], rows: [["D01", "عميل الترحيل", "01012345678"]] },
      { name: "الموردين", headers: ["الكود", "الاسم"], rows: [["S01", "مورد الترحيل"]] },
      { name: "مخزون الفروع", headers: ["الكود", "الفرع", "العبوات أو الوحدات", "قطع مفردة"], rows: [["0001", "الفرع أ", 2, 3], ["0001", "الفرع ب", 1, 0]] },
      { name: "الذمم الافتتاحية", headers: ["نوع الطرف", "الكود", "الفرع", "المبلغ"], rows: [["عميل", "D01", "الفرع أ", 125.50], ["مورد", "S01", "الفرع أ", 70]] },
      { name: "الخزينة الافتتاحية", headers: ["الفرع", "المبلغ"], rows: [["الفرع أ", 1000]] },
    ];
    try {
      await route(shop.page, "/backup-and-restore");
      await button(shop.page, "نقل من نظام آخر").click();
      await button(shop.page, format === "xlsx" ? "ملفات Excel من سهل" : "النقل من ملفات Excel أو CSV").click();
      const workspace = shop.page.getByRole("region", { name: "مساحة عمل النقل من نظام آخر" });
      const openingDate = workspace.getByLabel("تاريخ بداية الأرصدة في PartFlow");
      await openingDate.fill("2026-01-12");
      await expect(workspace.getByText("١٢ يناير ٢٠٢٦", { exact: true })).toBeVisible();
      const files = format === "xlsx"
        ? [{ name: "sample.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(buildXlsx(sheets)) }]
        : sheets.map(sheet => ({ name: sheet.name + ".csv", mimeType: "text/csv",
          buffer: Buffer.from("\uFEFF" + [sheet.headers, ...sheet.rows].map(row => row.join(";")).join("\r\n")) }));
      await workspace.getByLabel("اختر ملفات Excel أو CSV").setInputFiles(files);
      await button(shop.page, format === "xlsx" ? "متابعة بالربط اليدوي" : "متابعة لربط البيانات").click();
      if (format === "xlsx") {
        await expect(button(shop.page, "معاينة الدفعة")).toBeDisabled();
        for (const [index, kind] of ["products", "customers", "suppliers", "stock", "dues", "cash"].entries()) {
          const sheetName = kind === "cash" ? "خزينة سهل الافتتاحية" : sheets[index].name;
          const sheet = workspace.locator("details").filter({ has: shop.page.locator("summary").filter({ hasText: sheetName }) });
          await sheet.locator("summary").click();
          await sheet.getByLabel("نوع البيانات").selectOption(kind);
        }
      }
      await button(shop.page, "معاينة الدفعة").click();
      await shop.page.getByLabel("الفرع أ", { exact: true }).selectOption("main");
      await shop.page.getByLabel("الفرع ب", { exact: true }).selectOption("other");
      await button(shop.page, "معاينة الدفعة").click();
      await expect(workspace.getByText("١٢٧٫٠٧٥ EGP", { exact: true })).toBeVisible();
      await expect(workspace.getByText("٥٥٫٢٥ EGP", { exact: true })).toBeVisible();
      await button(shop.page, "متابعة للاعتماد").click();
      await expect(workspace.getByText("١٢ يناير ٢٠٢٦", { exact: true })).toBeVisible();
      for (const failureStage of ["after_write", "before_commit"]) {
        shop.fault({ channel: "data-import:commit", failureStage });
        await button(shop.page, "اعتماد الدفعة").click();
        await expect(shop.page.getByRole("alert")).toContainText(`injected_import_${failureStage === "after_write" ? "write" : "commit"}`);
        const empty = shop.inspect();
        expect([empty.products.length, empty.openingBalances.length, empty.cashEntries.length, empty.importReceipts.length]).toEqual([0, 0, 0, 0]);
      }
      shop.fault({ channel: "data-import:commit", capture: true, drop: true });
      await button(shop.page, "اعتماد الدفعة").click();
      await expect(shop.page.getByRole("alert")).toContainText("تعذّر تأكيد نتيجة الحفظ");
      await shop.restart();
      await route(shop.page, "/backup-and-restore");
      await button(shop.page, "استيراد يومي").click();
      await expect(shop.page.getByText(/تم حفظ الدفعة/)).toBeHidden();
      await button(shop.page, "نقل من نظام آخر").click();
      await expect(shop.page.getByText(/تم حفظ الدفعة/)).toBeVisible();
      const reconciliation = await shop.downloadFile(() => button(shop.page, "تنزيل المطابقة").click(),
        bytes => bytes.toString("utf8").includes("127.075"));
      expect(reconciliation.toString("utf8")).toContain("0001,2,3,23,55.25");
      const request = shop.captured();
      const replay = await shop.page.evaluate(input => window.desktopAPI!.dataImport.commit(input), request);
      expect(replay).toMatchObject({ ok: true, replayed: true });
      const migrated = shop.inspect();
      expect(migrated.importReceipts).toHaveLength(1);
      expect(migrated.products).toMatchObject([{ code: "0001", quantity: 3, looseQuantity: 3, purchasePrice: 60, avgCost: 55.25 }]);
      expect(migrated.branchStocks).toEqual(expect.arrayContaining([
        expect.objectContaining({ branchId: "main", quantity: 2, looseQuantity: 3 }),
        expect.objectContaining({ branchId: "other", quantity: 1, looseQuantity: 0 }),
      ]));
      expect(migrated.stockMovements).toEqual(expect.arrayContaining([
        expect.objectContaining({ branchId: "main", quantity: 2, looseDelta: 3, openingUnitCost: 55.25, referenceId: migrated.importReceipts[0].id }),
        expect.objectContaining({ branchId: "other", quantity: 1, looseDelta: 0, openingUnitCost: 55.25, referenceId: migrated.importReceipts[0].id }),
      ]));
      expect(migrated.customers.find(c => c.code === "D01")?.phone).toBe("01012345678");
      const changedReplay = await shop.page.evaluate(input => window.desktopAPI!.dataImport.commit(input),
        { ...request, fingerprint: "different" });
      expect(changedReplay).toEqual({ ok: false, error: "import_operation_conflict" });
      await route(shop.page, "/dues");
      const panel = shop.page.getByRole("region", { name: "الأرصدة الافتتاحية" });
      for (const [label, amount] of [["تحصيل افتتاحي", "25.50"], ["سداد افتتاحي", "20"]]) {
        await panel.getByRole("button", { name: label }).click();
        await panel.getByLabel("مبلغ التسوية").fill(amount);
        await panel.getByRole("button", { name: "حفظ التسوية" }).click();
        await expect(panel.getByText("تم حفظ التسوية", { exact: true })).toBeVisible();
      }
      await shop.restart();
      const settled = shop.inspect();
      expect(settled.openingBalances.map(row => money(row.remaining))).toEqual([money(100), money(50)]);
      expect(settled.openingSettlements).toHaveLength(2);
      expect(settled.cashEntries.reduce((sum, row) => sum + money(row.amount), 0n)).toBe(money(1005.50));
      expect(settled.cashEntries.map(row => row.type)).toEqual(["adjustment", "adjustment", "adjustment"]);
      expect([settled.salesInvoices.length, settled.purchaseInvoices.length]).toEqual([0, 0]);
      if (format === "xlsx") {
        const customer = settled.customers.find(c => c.code === "D01")!;
        await route(shop.page, `/customers/${customer.id}/statement`);
        await expect(shop.page.getByText(/^رصيد افتتاحي ·/)).toBeVisible();
        await expect(shop.page.getByText(/^تسوية رصيد افتتاحي ·/)).toBeVisible();
        await route(shop.page, "/backup-and-restore");
        await shop.page.getByText("حماية النسخة بكلمة سر", { exact: true }).click();
        await shop.page.getByLabel("كلمة سر النسخة (اختياري)").fill("Audit migration archive");
        const archive = await shop.downloadFile(() => button(shop.page, "تنزيل نسخة احتياطية").click());
        expect(JSON.parse(archive.toString("utf8"))).toMatchObject({ enc: "aes-256-gcm" });
        await button(shop.page, "استعادة نسخة").click();
        await shop.page.locator('input[type="file"][accept=".json,.hwbak"]').setInputFiles({
          name: "migration-audit.hwbak", mimeType: "application/octet-stream", buffer: archive,
        });
        await shop.page.getByLabel("كلمة سر النسخة المحلية").fill("Audit migration archive");
        await button(shop.page, "متابعة للاستعادة").click();
        const reloaded = shop.page.waitForEvent("load");
        await shop.page.getByRole("dialog", { name: "استعادة نسخة احتياطية" })
          .getByRole("button", { name: "استبدال كل البيانات", exact: true }).click();
        await reloaded;
        const restored = shop.inspect();
        expect(restored.openingBalances).toEqual(settled.openingBalances);
        expect(restored.openingSettlements).toEqual(settled.openingSettlements);
        expect(restored.importReceipts).toEqual(settled.importReceipts);
        expect(restored.cashEntries).toEqual(settled.cashEntries);
        await shop.restart("auditstaff");
        const denied = await shop.page.evaluate(async balanceId => ({
          read: await window.desktopAPI!.dataImport.read([]),
          balances: await window.desktopAPI!.openingBalances.list(),
          raw: await window.desktopAPI!.storage.getCollection!("openingBalances"),
          settle: await window.desktopAPI!.openingBalances.settle({ balanceId, amount: 1, operationId: "branch-denied", method: "cash" }),
        }), restored.openingBalances[0].id);
        expect(denied).toEqual({
          read: { ok: false, error: "not_authorized" }, balances: { ok: true, balances: [], settlements: [] }, raw: {},
          settle: { ok: false, error: "branch_access_denied" },
        });
      }
    } finally { await shop.close(); }
  });
}

test("POS recovers a committed sale without letting shutdown overwrite stock", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop();
  try {
    await fillSale(shop.page);
    for (const entity of ["salesInvoices", "cashEntries"]) {
      shop.fault({ channel: "sales:create", failKey: key + entity + "#0000" });
      await button(shop.page, /إتمام البيع/).click();
      await expect(shop.page.getByText("sale_failed").last()).toBeVisible();
      const rejected = shop.inspect();
      expect(rejected.salesInvoices).toEqual([]);
      expect(rejected.stockMovements).toEqual([]);
      expect([stock(rejected), drawer(rejected)]).toEqual([10, money(1000)]);
    }
    shop.fault({ channel: "sales:create", drop: true, capture: true });
    await button(shop.page, /إتمام البيع/).click();
    await expect(shop.page.getByText(/تعذّر تأكيد نتيجة الحفظ/)).toBeVisible();
    const posted = shop.inspect();
    expect(posted.salesInvoices).toHaveLength(1);
    const invoice = posted.salesInvoices[0];
    expect(invoice).toMatchObject({ total: 289.97, amountReceived: 100, remaining: 189.97 });
    const command = shop.captured();
    await shop.restart();
    await route(shop.page, "/pos");
    await button(shop.page, "استعادة الفاتورة").click();
    await expect(button(shop.page, "عملية بيع جديدة")).toBeVisible();
    const replay = await shop.page.evaluate(original => window.desktopAPI!.sales!.create(original), command);
    expect(replay).toMatchObject({ ok: true, replayed: true, invoice: { id: invoice.id, invoiceNumber: invoice.invoiceNumber } });
    const conflict = await shop.page.evaluate(original => window.desktopAPI!.sales!.create({
      ...original, invoice: { ...original.invoice, amountReceived: 99 },
    }), command);
    expect(conflict).toMatchObject({ ok: false, error: "invoice_operation_conflict" });
    await shop.restart();
    const recovered = shop.inspect();
    expect([stock(recovered), stock(recovered, "main"), drawer(recovered)]).toEqual([7, 7, money(1100)]);
    expect(recovered.salesInvoices).toEqual([invoice]);
    expect(recovered.stockMovements).toMatchObject([{ referenceId: invoice.id, quantity: -3 }]);
    expect(recovered.cashEntries).toMatchObject([{ referenceId: invoice.id, amount: 100 }]);
  } finally { await shop.close(); }
});

for (const split of [[3], [1, 2], [1, 1, 1]]) {
  test(`reference sale closes exactly after returns ${split.join(" + ")}`, async () => {
    test.setTimeout(180_000);
    const shop = await auditShop();
    try {
      await fillSale(shop.page);
      await button(shop.page, /إتمام البيع/).click();
      await expect(button(shop.page, "عملية بيع جديدة")).toBeVisible();
      const original = shop.inspect().salesInvoices[0];
      await route(shop.page, `/sales/${original.id}`);
      await button(shop.page, "تسجيل دفعة").click();
      const payment = shop.page.getByRole("dialog");
      await payment.locator('input[type="number"]').fill("50");
      await payment.getByRole("button", { name: "تسجيل", exact: true }).click();
      await expect(payment).toBeHidden();
      const collected = shop.inspect();
      expect([stock(collected), drawer(collected)]).toEqual([7, money(1150)]);
      expect(collected.salesInvoices[0]).toMatchObject({ total: 289.97, remaining: 139.97, amountReceived: 150 });
      const profitBefore = await shop.page.evaluate(async () => {
        const dashboard = await window.desktopAPI!.storage.getDashboardSummary!() as { stats: { grossProfitMonth: number } };
        return dashboard.stats.grossProfitMonth;
      });
      expect(profitBefore).toBeCloseTo(139.97, 6);
      for (let index = 0; index < split.length; index++) {
        await route(shop.page, `/sales/${original.id}`);
        await button(shop.page, /مرتجع/).first().click();
        const dialog = shop.page.getByRole("dialog");
        await dialog.locator('input[type="number"]').first().fill(String(split[index]));
        const save = dialog.getByRole("button", { name: "اعتماد المرتجع", exact: true });
        if (split.length === 1) {
          for (const failedEntity of ["salesReturns", "stockMovements"]) {
            shop.fault({ channel: "storage:set-batch", match: key + "salesReturns#0000", failKey: key + failedEntity + "#0000" });
            await save.click();
            await expect(shop.page.getByText("تعذّر حفظ مرتجع المبيعات.").last()).toBeVisible();
            expect(await dialog.isVisible()).toBe(true);
            const rejected = shop.inspect();
            expect(rejected.salesReturns).toEqual([]);
            expect(rejected.salesInvoices).toEqual(collected.salesInvoices);
            expect(rejected.stockMovements).toEqual(collected.stockMovements);
            expect(rejected.cashEntries).toEqual(expect.arrayContaining(collected.cashEntries));
            expect(rejected.cashEntries).toHaveLength(collected.cashEntries.length);
            expect(stock(rejected, "main")).toBe(7);
          }
          shop.fault({ channel: "storage:set-batch", match: key + "salesReturns#0000", drop: true });
        }
        await save.click();
        await expect(dialog).toBeHidden();
        await shop.restart();
      }
      const state = shop.inspect();
      expect([stock(state), stock(state, "main"), drawer(state)]).toEqual([10, 10, money(1000)]);
      expect(state.salesInvoices[0]).toMatchObject({ id: original.id, amountReceived: 0, remaining: 0, total: 289.97 });
      expect(state.salesReturns).toHaveLength(split.length);
      const refundIds = new Set(state.salesReturns.map(ret => ret.id));
      expect(state.salesReturns.reduce((total, ret) => total + money(ret.total), 0n)).toBe(money(289.97));
      for (const ret of state.salesReturns) {
        expect(ret).toMatchObject({ originalInvoiceId: original.id, lines: [{ sourceLineId: original.lines[0].id, costPrice: 50 }] });
        expect(state.stockMovements).toContainEqual(expect.objectContaining({ referenceId: ret.id, quantity: ret.lines[0].quantity }));
      }
      const payouts = state.cashEntries.filter(row => row.referenceId && refundIds.has(row.referenceId));
      expect(payouts.every(row => row.paymentMethod === "cash")).toBe(true);
      expect(payouts.reduce((total, row) => total - money(row.amount), 0n)).toBe(money(150));
      const report = await shop.page.evaluate(async () => window.desktopAPI!.query!.page("salesInvoices", { salesNet: true }));
      expect(report).toMatchObject({ ok: true, totals: { total: 0 } });
      const profitAfter = await shop.page.evaluate(async () => {
        const dashboard = await window.desktopAPI!.storage.getDashboardSummary!() as { stats: { grossProfitMonth: number } };
        return dashboard.stats.grossProfitMonth;
      });
      expect(profitAfter).toBe(0);
    } finally { await shop.close(); }
  });
}

test("BU05 purchase return lowers only the receiving branch and creates supplier credit", async () => {
  test.setTimeout(240_000);
  const shop = await auditShop();
  try {
    await fillPurchase(shop.page, 2, 60, 120);
    await button(shop.page, "حفظ الفاتورة").first().click();
    await expect(shop.page).toHaveURL(/#\/purchases\/(?!new).+/);
    await fillPurchase(shop.page, 3, 80, 0);
    await button(shop.page, "حفظ الفاتورة").first().click();
    await expect(shop.page).toHaveURL(/#\/purchases\/(?!new).+/);
    for (const amount of [50, 190]) {
      await button(shop.page, "تسجيل دفعة").click();
      const payment = shop.page.getByRole("dialog");
      await payment.locator('input[type="number"]').first().fill(String(amount));
      await payment.getByRole("button", { name: /تسجيل|حفظ|سداد/ }).last().click();
      await expect(payment).toBeHidden();
    }
    const opening = shop.inspect();
    expect([stock(opening), stock(opening, "main"), stock(opening, "other"), drawer(opening), supplierBalance(opening)])
      .toEqual([15, 10, 5, money(640), 0n]);
    const original = opening.purchaseInvoices.find(invoice => invoice.total === 240)!;
    await button(shop.page, /إنشاء مرتجع|مرتجع/).first().click();
    const dialog = shop.page.getByRole("dialog");
    await dialog.locator('input[type="number"]').first().fill("1");
    const save = dialog.getByRole("button", { name: "اعتماد المرتجع", exact: true });
    for (const row of ["purchaseReturns#0000", "branchStocks#0000"]) {
      shop.fault({ channel: "storage:set-batch", requireMutationProof: true, match: key + "purchaseReturns#0000", failKey: key + row });
      await save.click();
      await expect.poll(shop.faultPending).toBe(false);
      await expect(shop.page.getByText("تعذّر حفظ مرتجع المشتريات.").last()).toBeVisible();
      await expect(dialog).toBeVisible();
      const rejected = shop.inspect();
      expect(rejected.purchaseReturns).toEqual([]);
      for (const name of ["purchaseInvoices", "branchStocks", "stockMovements", "cashEntries"] as const) {
        expect(rejected[name]).toHaveLength(opening[name].length);
        expect(rejected[name]).toEqual(expect.arrayContaining(opening[name]));
      }
      expect([drawer(rejected), supplierBalance(rejected)]).toEqual([money(640), 0n]);
    }
    shop.fault({ channel: "storage:set-batch", requireMutationProof: true, match: key + "purchaseReturns#0000", drop: true });
    await save.click();
    await expect(dialog).toBeHidden();
    expect(shop.faultPending()).toBe(false);
    await shop.restart();
    const state = shop.inspect();
    expect([stock(state), stock(state, "main"), stock(state, "other"), drawer(state), supplierBalance(state)])
      .toEqual([14, 10, 4, money(640), money(-80)]);
    expect(state.purchaseReturns).toHaveLength(1);
    const returned = state.purchaseReturns[0];
    expect(returned).toMatchObject({ originalInvoiceId: original.id, total: 80, lines: [{ sourceLineId: original.lines[0].id, quantity: 1 }] });
    expect(state.stockMovements).toContainEqual(expect.objectContaining({ referenceId: returned.id, branchId: "other", quantity: -1 }));
    expect(state.cashEntries).toEqual(expect.arrayContaining(opening.cashEntries));
    expect(state.cashEntries).toHaveLength(opening.cashEntries.length);
  } finally { await shop.close(); }
});

test("sales edit and cancellation acknowledge only committed stock, cash and invoice changes", async () => {
  test.setTimeout(240_000);
  const shop = await auditShop();
  try {
    await fillSale(shop.page);
    await button(shop.page, /إتمام البيع/).click();
    await expect(button(shop.page, "عملية بيع جديدة")).toBeVisible();
    const posted = shop.inspect();
    const invoice = posted.salesInvoices[0];
    await route(shop.page, `/sales/${invoice.id}/edit`);
    const dueDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    await shop.page.locator('input[type="date"]').last().fill(dueDate);
    await shop.page.locator('tbody input[type="number"]').first().fill("2");
    const save = button(shop.page, "حفظ التعديلات").first();
    for (const row of ["salesInvoices#0000", "stockMovements#0000"]) {
      shop.fault({ channel: "storage:set-batch", requireMutationProof: true, match: key + "salesInvoices#0000", failKey: key + row });
      await save.click();
      await expect.poll(shop.faultPending).toBe(false);
      await expect(shop.page.getByText("تعذّر حفظ تعديل فاتورة المبيعات.").last()).toBeVisible();
      const rejected = shop.inspect();
      expect(rejected.salesInvoices).toEqual(posted.salesInvoices);
      expect(rejected.stockMovements).toEqual(posted.stockMovements);
      expect([stock(rejected, "main"), drawer(rejected)]).toEqual([7, money(1100)]);
    }
    shop.fault({ channel: "storage:set-batch", requireMutationProof: true, match: key + "salesInvoices#0000", drop: true });
    await save.click();
    await expect(shop.page).toHaveURL(new RegExp(`#/sales/${invoice.id}$`));
    await shop.restart();
    const edited = shop.inspect();
    expect([stock(edited, "main"), drawer(edited)]).toEqual([8, money(1100)]);
    expect(edited.salesInvoices[0]).toMatchObject({ id: invoice.id, total: 189.98, remaining: 89.98, amountReceived: 100 });
    expect(edited.stockMovements.filter(row => row.referenceId === invoice.id).reduce((total, row) => total + row.quantity, 0)).toBe(-2);

    await route(shop.page, `/sales/${invoice.id}`);
    await button(shop.page, "إلغاء").first().click();
    const cancellation = shop.page.getByRole("dialog");
    const refund = cancellation.getByRole("button", { name: "رد المبلغ بوسيلته الأصلية", exact: true });
    for (const row of ["stockMovements#0000", "cashEntries#0000"]) {
      shop.fault({ channel: "storage:set-batch", requireMutationProof: true, match: key + "salesInvoices#0000", failKey: key + row });
      await refund.click();
      await expect.poll(shop.faultPending).toBe(false);
      await expect(shop.page.getByText("تعذّر حفظ إلغاء الفاتورة.").last()).toBeVisible();
      await expect(cancellation).toBeVisible();
      const rejected = shop.inspect();
      expect(rejected.salesInvoices).toEqual(edited.salesInvoices);
      expect(rejected.stockMovements).toEqual(edited.stockMovements);
      expect([stock(rejected, "main"), drawer(rejected)]).toEqual([8, money(1100)]);
    }
    shop.fault({ channel: "storage:set-batch", requireMutationProof: true, match: key + "salesInvoices#0000", drop: true });
    await refund.click();
    await expect(cancellation).toBeHidden();
    expect(shop.faultPending()).toBe(false);
    await shop.restart();
    const cancelled = shop.inspect();
    expect([stock(cancelled), stock(cancelled, "main"), drawer(cancelled)]).toEqual([10, 10, money(1000)]);
    expect(cancelled.salesInvoices[0]).toMatchObject({ id: invoice.id, cancelled: true, remaining: 0, amountReceived: 0 });
    expect(cancelled.cashEntries).toContainEqual(expect.objectContaining({ referenceId: invoice.id, amount: -100, paymentMethod: "cash" }));
    expect(cancelled.stockMovements.filter(row => row.referenceId === invoice.id).reduce((total, row) => total + row.quantity, 0)).toBe(0);
  } finally { await shop.close(); }
});

test("stocktake and branch transfer commit their balance changes, document and ledger together", async () => {
  test.setTimeout(300_000);
  const shop = await auditShop("stock");
  try {
    await route(shop.page, "/stocktakes/audit-stocktake");
    await button(shop.page, "تطبيق الجردة").click();
    const dialog = shop.page.getByRole("dialog");
    const confirm = dialog.getByRole("button", { name: "تطبيق", exact: true });
    for (const row of ["stocktakes", "branchStocks#0000"]) {
      shop.fault({ channel: "stock:apply-take", failKey: key + row });
      await confirm.click();
      await expect(shop.page.getByText("تعذّر اعتماد الجرد. راجع الكميات والفرع ثم أعد المحاولة.").last()).toBeVisible();
      const rejected = shop.inspect();
      expect([stock(rejected, "main"), stock(rejected, "other"), stock(rejected, "main", "B200")]).toEqual([8, 2, 5]);
      expect(rejected.stocktakes[0].status).toBe("draft");
      expect(rejected.stockMovements).toEqual([]);
    }
    shop.fault({ channel: "stock:apply-take", drop: true });
    await confirm.click();
    await expect(shop.page.getByText(/تم تطبيق هذه الجردة/)).toBeVisible();
    await shop.restart();
    const applied = shop.inspect();
    expect([stock(applied), stock(applied, "main"), stock(applied, "other"), stock(applied, "main", "B200")]).toEqual([12, 10, 2, 4]);
    expect(applied.stocktakes[0].status).toBe("applied");
    expect(applied.stockMovements).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: "A100", branchId: "main", referenceId: "audit-stocktake", quantity: 2 }),
      expect.objectContaining({ productId: "B200", branchId: "main", referenceId: "audit-stocktake", quantity: -1 }),
    ]));

    // IPC checks the command and both transfer legs independently of the UI.
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const command = { productId: "A100", productName: "AUD A100", fromBranchId: "main", toBranchId: "other", date };
    const transfer = (operationId: string, quantity: number, failureStage?: string) =>
      shop.page.evaluate(input => window.desktopAPI!.inventory!.transfer!(input), { ...command, operationId, quantity, failureStage });
    for (const stage of ["after_document", "after_stock"]) {
      expect(await transfer("transfer-partial", 3, stage)).toMatchObject({ ok: false });
      const unchanged = shop.inspect();
      expect(unchanged.stockTransfers).toEqual([]);
      expect(unchanged.branchStocks).toEqual(applied.branchStocks);
      expect(unchanged.stockMovements).toEqual(applied.stockMovements);
    }
    shop.fault({ channel: "stock:transfer", capture: true, drop: true });
    await submitTransfer(shop.page, 3);
    const first = shop.captured();
    const afterForcedStop = await shop.stopAfterAcknowledgement();
    expect([stock(afterForcedStop), stock(afterForcedStop, "main"), stock(afterForcedStop, "other")]).toEqual([12, 7, 5]);
    const afterPartial = shop.inspect();
    expect([stock(afterPartial), stock(afterPartial, "main"), stock(afterPartial, "other")]).toEqual([12, 7, 5]);
    const replay = await shop.page.evaluate(input => window.desktopAPI!.inventory!.transfer!(input), first);
    expect(replay).toMatchObject({ ok: true, transfer: { id: first.operationId, quantity: 3 } });
    const changedTransfer = await shop.page.evaluate(input => window.desktopAPI!.inventory!.transfer!({ ...input, quantity: 4 }), first);
    expect(changedTransfer).toMatchObject({ ok: false, error: "stock_transfer_conflict" });
    await submitTransfer(shop.page, 7);
    expect(await transfer("transfer-overdraw", 1)).toMatchObject({ ok: false, error: "insufficient_branch_stock" });
    await shop.restart();
    const state = shop.inspect();
    expect([stock(state), stock(state, "main"), stock(state, "other")]).toEqual([12, 0, 12]);
    expect(state.stockTransfers).toHaveLength(2);
    expect(state.stockMovements).toHaveLength(6);
    for (const record of state.stockTransfers) {
      expect(state.stockMovements.filter(move => move.referenceId === record.id)).toEqual(expect.arrayContaining([
        expect.objectContaining({ branchId: "main", quantity: -record.quantity, referenceType: "transfer" }),
        expect.objectContaining({ branchId: "other", quantity: record.quantity, referenceType: "transfer" }),
      ]));
    }
  } finally { await shop.close(); }
});

test("overnight shift includes both Cairo dates and keeps card out of the drawer", async () => {
  test.setTimeout(120_000);
  const shop = await auditShop("overnight");
  try {
    expect(drawer(shop.inspect())).toBe(money(1080));
    await route(shop.page, "/shifts");
    const shift = shop.page.getByRole("row").filter({ has: shop.page.getByRole("cell", { name: "#1", exact: true }) });
    await shift.getByRole("button", { name: "عرض التقرير", exact: true }).click();
    const report = shop.page.getByRole("dialog", { name: /X-Report/ });
    await expect(report.getByText("+ تحصيلات المبيعات النقدية:", { exact: true }).locator("..")).toContainText("100.00");
    await expect(report.getByText("فيزا / ماكينة:", { exact: true }).locator("..")).toContainText("50.00");
    await expect(report.getByText("إجمالي المبيعات الكامل:", { exact: true }).locator("..")).toContainText("200.00");
    await expect(report.getByText(/1,080\.00/).first()).toBeVisible();
    await report.getByRole("button", { name: "إغلاق", exact: true }).click();
    await shift.getByRole("button", { name: "تقفيل", exact: true }).click();
    const close = shop.page.getByRole("dialog", { name: /إغلاق وتقفيل الوردية/ });
    await close.getByPlaceholder("اكتب نتيجة عدّ الدرج").fill("1080");
    const actuals = await close.getByLabel(/^التحصيل الفعلي — /).all();
    expect(actuals.length).toBeGreaterThan(0);
    for (const actual of actuals) {
      const title = await actual.getAttribute("aria-label");
      await actual.fill(title?.includes("فيزا") ? "50" : "0");
    }
    await close.getByRole("button", { name: "تأكيد وتقفيل الوردية (Z-Report)", exact: true }).click();
    const closingReport = shop.page.getByRole("dialog", { name: /Z-Report/ });
    await expect(closingReport.getByText(/1,080\.00/).first()).toBeVisible();
    await shop.restart();
    const persisted = shop.inspect();
    expect(drawer(persisted)).toBe(money(1080));
    expect(persisted.shifts.find(row => row.id === "overnight")).toMatchObject({
      status: "closed", expectedCash: 1080, closingCashActual: 1080, difference: 0,
      totalSalesAmount: 200, closingPaymentMethodActuals: { card: 50 }, paymentMethodDifferences: { card: 0 },
    });
    await route(shop.page, "/shifts");
    await shop.page.getByRole("row").filter({ has: shop.page.getByRole("cell", { name: "#1", exact: true }) })
      .getByRole("button", { name: "عرض التقرير", exact: true }).click();
    await expect(shop.page.getByRole("dialog", { name: /Z-Report/ })).toBeVisible();
  } finally { await shop.close(); }
});

test("assigned employee cannot collect a payment on another branch invoice", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop("restricted");
  try {
    const create = (id: string, branchId: string, shiftId?: string) => shop.page.evaluate(command => window.desktopAPI!.sales!.create(command), {
      invoiceId: id, operationId: id, shiftId,
      invoice: { branchId, date: new Date().toISOString().slice(0, 10), customerId: "customer", total: 99.99,
        amountReceived: 0, paymentType: "credit", lines: [{ productId: "A100", quantity: 1, price: 99.99, priceType: "retail" }] },
    });
    expect(await create("main-payment-invoice", "main")).toMatchObject({ ok: true });
    await shop.restart("auditstaff");
    expect(await create("foreign-shift-invoice", "other", "audit-main-shift")).toMatchObject({ ok: false, error: "shift_access_denied" });
    expect(await create("other-payment-invoice", "other", "audit-other-shift")).toMatchObject({ ok: true, invoice: { shiftId: "audit-other-shift" } });
    const record = (invoiceId: string) => shop.page.evaluate(command => window.desktopAPI!.payments!.record(command), {
      kind: "sale", operationId: `payment_${invoiceId}`, invoiceId, amount: 15, paymentMethod: "cash",
    } as const);
    expect(await record("main-payment-invoice")).toMatchObject({ ok: false, error: "branch_access_denied" });
    expect(await record("other-payment-invoice")).toMatchObject({ ok: true, invoice: { remaining: 84.99 } });
    await shop.restart();
    const state = shop.inspect();
    expect(state.salesInvoices.find(invoice => invoice.id === "main-payment-invoice")).toMatchObject({ remaining: 99.99 });
    expect(state.cashEntries.filter(row => row.referenceId?.endsWith("-payment-invoice"))).toMatchObject([
      { referenceId: "other-payment-invoice", amount: 15, shiftId: "audit-other-shift" },
    ]);
  } finally { await shop.close(); }
});

test("assigned employee sees only assigned cashbox movements", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop("restricted-cash");
  try {
    await shop.restart("auditstaff");
    const readCashbox = () => shop.page.evaluate(async prefix => {
      const storage = window.desktopAPI!.storage;
      const startup = await storage.getBatch!();
      return {
        collection: Object.values(await storage.getCollection!("cashEntries")).join(" "),
        chunk: storage.get(prefix + "cashEntries#0000"),
        collectionByChunk: await storage.getCollection!("cashEntries#0000"),
        shifts: startup[prefix + "shifts#0000"],
        openingBalance: JSON.parse(startup[prefix + "settings"]).openingBalance,
      };
    }, key);
    let raw = await readCashbox();
    expect.soft(raw.collection).toContain("audit-other-cash");
    expect.soft(raw.collection).toContain("audit-other-card");
    expect.soft(raw.collection).not.toContain("audit-main-cash");
    expect.soft(raw.collection).not.toContain("audit-unassigned-cash");
    expect.soft(raw.chunk ?? "").not.toContain("audit-main-cash");
    expect.soft(raw.collectionByChunk).toEqual({});
    expect.soft(raw.shifts).not.toContain("audit-main-shift");
    expect.soft(raw.openingBalance).toBe(0);
    await route(shop.page, "/cashbox");
    await expect(shop.page.getByText("AUD Other Till", { exact: true })).toBeVisible();
    await expect.soft(shop.page.getByText("AUD Main Till", { exact: true })).toHaveCount(0);
    await expect.soft(shop.page.getByText("AUD Unassigned Till", { exact: true })).toHaveCount(0);
    await expect(shop.page.getByText("صافي حركة الفرع", { exact: true }).locator("..")).toContainText("65.00 EGP");
    await expect(shop.page.getByText("صافي الحركة النقدية 25.00 EGP", { exact: true })).toBeVisible();

    const foreignWrite = await shop.page.evaluate(async prefix => {
      const storage = window.desktopAPI!.storage;
      const rows = await storage.getCollection!("cashEntries");
      const name = prefix + "cashEntries#0000";
      const entries = JSON.parse(rows[name]);
      return storage.setBatch!({
        [name]: JSON.stringify([...entries, {
          ...entries[0], id: "audit-main-cash", amount: 999, shiftId: "audit-other-shift",
        }]),
        [prefix + "cashEntries#meta"]: JSON.stringify({ chunks: 1, total: entries.length + 1, size: 500 }),
      });
    }, key);
    expect(foreignWrite).toBe(false);

    await button(shop.page, "إضافة نقدية").click();
    const dialog = shop.page.getByRole("dialog", { name: "إضافة نقدية" });
    await dialog.locator('input[type="number"]').fill("12.34");
    await dialog.getByRole("textbox").fill("AUD Branch Deposit");
    await dialog.getByRole("button", { name: "حفظ", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect.poll(() => shop.inspect().cashEntries.find(entry => entry.description === "AUD Branch Deposit")).toMatchObject({
      amount: 12.34, branchId: "other", shiftId: "audit-other-shift",
    });
    const branchState = shop.inspect();
    const deposit = branchState.cashEntries.find(entry => entry.description === "AUD Branch Deposit")!;
    expect(branchState.auditLogs.find(entry => entry.cashEntryId === deposit.id)).toMatchObject({
      action: "cash_manual_add", userId: "assigned-employee", entityLabel: "AUD Branch Deposit",
    });
    await shop.restart("auditstaff");
    await route(shop.page, "/cashbox");
    await expect(shop.page.getByText("AUD Branch Deposit", { exact: true })).toBeVisible();
    await expect(shop.page.getByText("صافي الحركة النقدية 37.34 EGP", { exact: true })).toBeVisible();
    await shop.restart();
    raw = await readCashbox();
    expect(raw.openingBalance).toBe(1000);
    expect(raw.collection).toContain("audit-main-cash");
    expect(raw.collection).toContain("audit-unassigned-cash");
    expect(shop.inspect().cashEntries.map(entry => entry.amount).sort((a, b) => a - b)).toEqual([12.34, 20, 25, 40, 50]);
  } finally { await shop.close(); }
});

test("manual cash deposits and withdrawals leave durable entries in the audit log", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop("sahl-manual-cash-audit");
  try {
    await route(shop.page, "/cashbox");
    const actions = shop.page.getByRole("heading", { name: "الخزينة", exact: true }).locator("xpath=../..");
    const movements = [
      { buttonName: "إضافة نقدية", amount: "12.34", reason: "إيداع مراجعة الخزنة", action: "cash_manual_add", badge: "إضافة نقدية" },
      { buttonName: "صرف", amount: "7.12", reason: "صرف مراجعة الخزنة", action: "cash_manual_remove", badge: "خصم نقدي" },
    ];
    for (const movement of movements) {
      await actions.getByRole("button", { name: movement.buttonName, exact: true }).click();
      const dialog = shop.page.getByRole("dialog");
      await dialog.locator('input[type="number"]').fill(movement.amount);
      await dialog.getByRole("textbox").fill(movement.reason);
      const save = dialog.getByRole("button", { name: "حفظ", exact: true });
      if (movement.action === "cash_manual_add") {
        const before = shop.inspect();
        shop.fault({ channel: "storage:set-batch", requireMutationProof: true, failKey: key + "auditLogs#0000" });
        await save.click();
        await expect(shop.page.getByText("تعذّر حفظ حركة الخزنة", { exact: true })).toBeVisible();
        await expect.poll(shop.faultPending).toBe(false);
        expect(shop.inspect().cashEntries).toEqual(before.cashEntries);
        expect(shop.inspect().auditLogs).toEqual(before.auditLogs);
        shop.fault({ channel: "storage:set-batch", requireMutationProof: true, drop: true });
      }
      await save.click();
      await expect(dialog).toBeHidden();
    }
    await expect.poll(() => drawer(shop.inspect())).toBe(money(1005.22));
    await shop.restart();
    await route(shop.page, "/audit-log");
    const state = shop.inspect();
    for (const movement of movements) {
      const cashEntry = state.cashEntries.find(row => row.description === movement.reason)!;
      expect(state.auditLogs.filter(row => row.entityLabel === movement.reason)).toMatchObject([{
        action: movement.action, userId: "audit-owner", userName: "Audit owner", cashEntryId: cashEntry.id,
      }]);
      const row = shop.page.getByRole("row").filter({ hasText: movement.reason });
      await expect(row).toContainText(movement.badge);
      await expect(row).toContainText(movement.amount);
      await expect(row).toContainText("Audit owner");
    }
  } finally { await shop.close(); }
});

test("manual inventory adjustment survives a lost acknowledgment without duplication", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop();
  try {
    await route(shop.page, "/inventory");
    await shop.page.getByRole("row").filter({ hasText: "AUD A100" }).getByRole("button", { name: "إضافة", exact: true }).click();
    const adjustment = shop.page.getByRole("dialog", { name: /ضبط مخزون/ });
    await adjustment.getByPlaceholder("مثل: 2").fill("2");
    await adjustment.getByRole("textbox").fill("Audit manual stock recovery");
    const save = adjustment.getByRole("button", { name: "حفظ", exact: true });
    for (const failureStage of ["after_write", "after_projection"]) {
      shop.fault({ channel: "inventory:adjust", failureStage });
      await save.click();
      await expect(shop.page.getByText("تعذر ضبط المخزون", { exact: true }).last()).toBeVisible();
      await expect(save).toBeEnabled();
      const rolledBack = shop.inspect();
      expect([stock(rolledBack), stock(rolledBack, "main"), rolledBack.stockMovements.length]).toEqual([10, 10, 0]);
    }
    shop.fault({ channel: "inventory:adjust", drop: true, capture: true });
    await save.click();
    await expect(shop.page.getByText("تعذر تأكيد تعديل المخزون", { exact: true })).toBeVisible();
    await expect(adjustment).toBeHidden();
    const committed = shop.inspect();
    expect([stock(committed), stock(committed, "main")]).toEqual([12, 12]);
    expect(committed.stockMovements).toHaveLength(1);
    const request = shop.captured();
    expect(request.operationId).toMatch(/^[a-f0-9-]{36}$/);
    await shop.stopAfterAcknowledgement();
    await route(shop.page, "/inventory");
    const pending = () => shop.page.evaluate(() => window.desktopAPI!.inventory!.pendingAdjustment());
    expect(await pending()).toMatchObject({ ok: true, intent: { operationId: request.operationId, productId: "A100", delta: 2 } });
    await button(shop.page, "استعادة تعديل المخزون").click();
    await expect(shop.page.getByText("تم استعادة تعديل المخزون", { exact: true })).toBeVisible();
    await expect(button(shop.page, "استعادة تعديل المخزون")).toBeHidden();
    expect((await pending()).intent).toBeUndefined();
    const replay = await shop.page.evaluate(input => window.desktopAPI!.inventory!.adjust(input), request);
    expect(replay).toMatchObject({ ok: true, replayed: true, movement: { id: committed.stockMovements[0].id } });
    const changed = await shop.page.evaluate(input => window.desktopAPI!.inventory!.adjust({ ...input, delta: 3 }), request);
    expect(changed).toMatchObject({ ok: false, error: "invoice_operation_conflict" });
    await shop.restart();
    const recovered = shop.inspect();
    expect([stock(recovered), stock(recovered, "main")]).toEqual([12, 12]);
    expect(recovered.stockMovements).toEqual(committed.stockMovements);
  } finally { await shop.close(); }
});

test("assigned employee sees only the branch movement ledger and valuation", async () => {
  test.setTimeout(300_000);
  const shop = await auditShop("restricted-inventory");
  try {
    await shop.restart("auditstaff");
    const snapshot = await shop.page.evaluate(async () => {
      const { query, storage } = window.desktopAPI!;
      return {
        movements: await query!.page("stockMovements", {}),
        foreign: await query!.detail("stockMovements", "audit-main-movement"),
        raw: Object.values(await storage.getCollection!("stockMovements")).join(" "),
        balances: Object.values(await storage.getCollection!("branchStocks")).join(" "),
      };
    });
    expect.soft(snapshot.movements).toMatchObject({ ok: true, total: 1, rows: [{ id: "audit-other-movement", branchId: "other", looseDelta: 1 }] });
    expect.soft(snapshot.foreign).toMatchObject({ ok: false, error: "branch_access_denied" });
    expect.soft(snapshot.raw).not.toContain("audit-main-movement");
    expect.soft(snapshot.balances).not.toContain('"branchId":"main"');
    await route(shop.page, "/inventory");
    const movementRows = shop.page.getByRole("row").filter({ hasText: "تعديل زائد" });
    await expect.soft(movementRows.filter({ hasText: "AUD A100" })).toHaveCount(1);
    await expect.soft(movementRows.filter({ hasText: "AUD B200" })).toHaveCount(0);
    await route(shop.page, "/reports/financial");
    await button(shop.page, "قيمة مخزون القطع").click();
    await expect.soft(shop.page.getByText("إجمالي قيمة الشراء", { exact: true }).locator("..")).toContainText("112.50 EGP");
    await route(shop.page, "/reports");
    await expect.soft(shop.page.getByText("قيمة المخزون", { exact: true }).locator("..")).toContainText("112.50 EGP");
    const adjust = (delta: number, looseDelta: number, failureStage?: string) =>
      shop.page.evaluate(input => window.desktopAPI!.inventory!.adjust(input), {
        productId: "A100", delta, looseDelta, reason: "Audit branch stock adjustment", failureStage,
      });
    const opening = shop.inspect();
    expect(await adjust(-3, 0)).toMatchObject({ ok: false, error: expect.stringContaining("insufficient_stock") });
    expect(await adjust(0, 3, "after_write")).toMatchObject({ ok: false, error: "injected_stock_adjustment_failure" });
    expect(await adjust(0, 3, "after_projection")).toMatchObject({ ok: false, error: "injected_stock_adjustment_projection_failure" });
    expect(shop.inspect()).toMatchObject({
      products: opening.products, branchStocks: opening.branchStocks, stockMovements: opening.stockMovements,
    });
    const committed = await adjust(0, 3);
    expect(committed).toMatchObject({ ok: true, movement: { branchId: "other", quantity: 1, looseDelta: -1 } });
    expect(Object.values(committed.committedRows ?? {}).join(" ")).not.toContain("audit-main-movement");
    await shop.restart();
    const owner = await shop.page.evaluate(() => window.desktopAPI!.query!.page("stockMovements", {}));
    expect(owner).toMatchObject({ ok: true, total: 3 });
    const persisted = shop.inspect();
    expect(persisted.stockMovements).toHaveLength(3);
    expect(persisted.branchStocks).toEqual(expect.arrayContaining([
      expect.objectContaining({ branchId: "main", productId: "A100", quantity: 8 }),
      expect.objectContaining({ branchId: "other", productId: "A100", quantity: 3, looseQuantity: 0 }),
    ]));
    expect(stock(persisted)).toBe(11);
  } finally { await shop.close(); }
});

test("branch catalogue exposes only local quantities and preserves company balances on writes", async () => {
  test.setTimeout(240_000);
  const shop = await auditShop("restricted-catalogue");
  type StockPair = { quantity: number; looseQuantity?: number };
  try {
    await shop.restart("auditstaff");
    const readProducts = () => shop.page.evaluate(async prefix => {
      const { query, storage } = window.desktopAPI!;
      const pick = (row?: StockPair | null) => row && [row.quantity, row.looseQuantity ?? 0];
      const productKey = prefix + "products";
      const parseRows = (rows: Record<string, string>) => Object.entries(rows)
        .filter(([name]) => name === productKey || name.startsWith(productKey + "#"))
        .flatMap(([, value]) => { const json = JSON.parse(value); return Array.isArray(json) ? json as Product[] : []; });
      const rawChunk = storage.get(productKey + "#0000");
      const detail = await query!.detail("products", "A100");
      const catalogue = await query!.catalogDetail("products", "A100");
      const unstocked = await query!.catalogDetail("products", "B200");
      const branch = await query!.branchStockDetail("other", "A100");
      return {
        catalogue: pick(catalogue.row as StockPair), detail: pick(detail.row as StockPair),
        missing: pick(unstocked.row as StockPair),
        raw: pick(rawChunk && (JSON.parse(rawChunk) as Product[]).find(row => row.id === "A100") || null),
        collection: pick(parseRows(await storage.getCollection!("products")).find(row => row.id === "A100")),
        batch: pick(parseRows(await storage.getBatch()).find(row => row.id === "A100")),
        branch: pick(branch.row as StockPair),
      };
    }, key);
    expect(await readProducts()).toEqual({ catalogue: [2, 1], detail: [2, 1], missing: [0, 0], raw: [2, 1], collection: [2, 1], batch: [2, 1], branch: [2, 1] });

    await route(shop.page, "/products");
    const displayed = shop.page.getByRole("row").filter({ hasText: "AUD A100" });
    await expect(displayed.getByText(/^2 unit/)).toBeVisible();
    await displayed.getByTitle("تعديل", { exact: true }).click();
    const edit = shop.page.getByRole("dialog", { name: "تعديل منتج" });
    const stockInput = edit.locator("label").filter({ hasText: "الكمية الحالية" }).locator("..").getByRole("spinbutton");
    await expect(stockInput).toHaveValue("2");
    await expect(stockInput).toHaveJSProperty("readOnly", true);
    await edit.getByPlaceholder("مثال: A-03-02").fill("OTHER-AUDIT");
    await edit.getByRole("button", { name: "حفظ التعديلات", exact: true }).click();
    await expect(edit).toBeHidden();
    await expect.poll(() => shop.inspect().products.find(row => row.id === "A100")?.rackLocation).toBe("OTHER-AUDIT");
    expect(shop.inspect().products.find(row => row.id === "A100")).toMatchObject({ quantity: 10, looseQuantity: 1 });

    const corruptStock = await shop.page.evaluate(async prefix => {
      const storage = window.desktopAPI!.storage;
      const productKey = prefix + "products";
      const rawRows = await storage.getCollection!("products");
      const rows = JSON.parse(rawRows[productKey + "#0000"]) as Product[];
      const sample = rows.find(row => row.id === "A100")!;
      const changed = rows.map(row => row.id === sample.id ? { ...row, quantity: 3 } : row);
      return storage.setBatch({ [productKey]: JSON.stringify(changed) });
    }, key);
    expect(corruptStock).toBe(false);

    await button(shop.page, "إضافة منتج").click();
    const add = shop.page.getByRole("dialog", { name: "إضافة منتج جديد" });
    await add.getByPlaceholder(/مثل: فلتر زيت تويوتا كورولا/).fill("AUD Branch Opening");
    await add.getByPlaceholder("مثل: W 68/3").fill("AUD-CAT");
    await add.getByRole("combobox", { name: "درجة الجودة", exact: true }).selectOption("genuine");
    await add.locator("label").filter({ hasText: "الكمية الحالية" }).locator("..").getByRole("spinbutton").fill("3");
    await add.getByRole("button", { name: "إضافة المنتج", exact: true }).click();
    await expect(add).toBeHidden();
    await expect.poll(() => shop.inspect().products.some(row => row.partNumber === "AUD-CAT")).toBe(true);
    const afterOpening = shop.inspect();
    const openingId = afterOpening.products.find(row => row.partNumber === "AUD-CAT")!.id;
    expect(afterOpening.branchStocks.filter(row => row.productId === openingId)).toMatchObject([
      { productId: openingId, branchId: "other", quantity: 3 },
    ]);

    await shop.restart("auditstaff");
    expect((await readProducts()).catalogue).toEqual([2, 1]);
    const adjustment = await shop.page.evaluate(() => window.desktopAPI!.inventory!.adjust({ productId: "A100", delta: 0, looseDelta: 3, reason: "Audit scoped stock reply" }));
    expect(adjustment).toMatchObject({ ok: true, product: { quantity: 3, looseQuantity: 0 } });
    const returnedProducts = Object.entries(adjustment.committedRows ?? {}).filter(([name]) => name.startsWith(key + "products#0"));
    expect(returnedProducts.flatMap(([, rows]) => JSON.parse(rows) as Product[]).find(row => row.id === "A100")).toMatchObject({ quantity: 3, looseQuantity: 0 });

    await shop.restart("auditstaff");
    await fillPurchase(shop.page, 2, 60, 0);
    await button(shop.page, "حفظ الفاتورة").first().click();
    await expect(shop.page).toHaveURL(/#\/purchases\/[^/]+$/);
    await route(shop.page, "/products");
    await expect(shop.page.getByRole("row").filter({ hasText: "AUD A100" }).getByText(/^5 unit/)).toBeVisible();

    await shop.restart();
    const ownerViews = await readProducts();
    expect(ownerViews.catalogue).toEqual([13, 0]);
    expect(ownerViews.collection).toEqual([13, 0]);
    const final = shop.inspect();
    expect([stock(final), stock(final, "main"), stock(final, "other")]).toEqual([13, 8, 5]);
    expect(final.products.find(row => row.id === openingId)).toMatchObject({ quantity: 3 });
  } finally { await shop.close(); }
});

test("Bosta recovery survives a lost reply with one shipment and one COD settlement", async () => {
  test.setTimeout(240_000);
  const shop = await auditShop("bosta-recovery");
  try {
    const configured = await shop.page.evaluate(() => window.desktopAPI!.integrations!.bosta.saveConfig({
      enabled: true, apiKey: "synthetic-bosta-key", businessLocationId: "audit-pickup", autoTrackingEnabled: false,
      defaultPackageType: "SMALL", allowOpenPackage: false, webhookUrl: "https://bosta-audit.invalid/v1/bosta/webhook",
      webhookHeaderName: "X-Audit", webhookHeaderValue: "synthetic-header", webhookPollToken: "synthetic-carrier-poll-token-only",
    }));
    expect(configured).toMatchObject({ ok: true, config: { webhookRelayReady: true } });
    await shop.restart();
    const order = () => shop.page.getByRole("row").filter({ hasText: "DLV-AUDIT" });
    const closeMessage = async (name: string) => shop.page.getByRole("dialog", { name }).getByRole("button", { name: "إغلاق", exact: true }).click();
    await route(shop.page, "/shipping");
    const send = order().getByRole("button", { name: "إرسال إلى بوسطه", exact: true });
    shop.fault({ channel: "integrations:bosta:create-delivery", failKey: key + "deliveryOrders" });
    await send.click();
    await closeMessage("تعذر إرسال الشحنة إلى بوسطه");
    expect(shop.carrier().created).toHaveLength(0);
    expect(shop.inspect().deliveryOrders[0].bostaSubmission).toBeUndefined();

    await send.click();
    await closeMessage("بانتظار تأكيد بوسطه");
    const pending = shop.inspect().deliveryOrders[0];
    expect(pending.bostaSubmission).toMatchObject({ state: "pending", reference: expect.stringMatching(/^PF-/) });
    expect(shop.carrier().created).toEqual([{ reference: pending.bostaSubmission!.reference, cod: 200 }]);
    await shop.stopAfterAcknowledgement();
    await route(shop.page, "/shipping");
    const recover = () => order().getByRole("button", { name: "التحقق من الشحنة", exact: true });
    await recover().click();
    await closeMessage("بانتظار تأكيد بوسطه");
    expect(shop.carrier().created).toHaveLength(1);

    const deliveredAt = Date.now();
    const payload = { businessReference: pending.bostaSubmission!.reference, _id: "fake-shipment-1", trackingNumber: 78000101 };
    const ready = "a".repeat(64), delivered = "b".repeat(64), late = "c".repeat(64), unknown = "d".repeat(64);
    shop.addCarrierEvent(delivered, { ...payload, state: 45, timeStamp: deliveredAt });
    shop.addCarrierEvent(ready, { ...payload, state: 10, timeStamp: deliveredAt - 1000 });
    shop.addCarrierEvent(unknown, { businessReference: "unmatched", _id: "fake-unmatched", state: 10, timeStamp: deliveredAt });
    shop.fault({ channel: "integrations:bosta:sync-webhook-events", failKey: key + "deliveryOrders" });
    const sync = () => shop.page.evaluate(() => window.desktopAPI!.integrations!.bosta.syncWebhookEvents());
    expect(await sync()).toMatchObject({ ok: false, error: "bosta_event_save_failed" });
    expect(shop.carrier().acks).toEqual([]);
    expect(shop.inspect().deliveryOrders[0]).toEqual(pending);

    await recover().click();
    await expect(order().getByText("78000101", { exact: true })).toBeVisible();
    await expect(order().getByRole("button", { name: "توريد", exact: true })).toBeVisible();
    expect(shop.carrier().acks).toEqual([ready, delivered]);
    const confirmed = shop.inspect().deliveryOrders[0];
    expect(confirmed).toMatchObject({ trackingNumber: "78000101", externalShipmentId: "fake-shipment-1", status: "delivered",
      bostaSubmission: { state: "confirmed", eventAt: deliveredAt } });
    shop.addCarrierEvent(late, { ...payload, state: 41, timeStamp: deliveredAt - 500 });
    expect(await sync()).toMatchObject({ ok: true });
    expect(shop.carrier().acks).toEqual([ready, delivered, late]);
    expect(shop.inspect().deliveryOrders[0]).toEqual(confirmed);

    // A delayed renderer snapshot from before confirmation cannot erase the carrier identity.
    const oldSnapshot = { ...pending, bostaSubmission: undefined };
    expect(await shop.page.evaluate(({ prefix, oldSnapshot }) => window.desktopAPI!.storage.setBatch({
      [prefix + "deliveryOrders"]: JSON.stringify([oldSnapshot]),
    }), { prefix: key, oldSnapshot })).toBe(true);
    expect(shop.inspect().deliveryOrders[0]).toEqual(confirmed);
    await order().getByRole("button", { name: "توريد", exact: true }).click();
    await button(shop.page, "تأكيد التوريد").click();
    await expect(shop.page.getByText("تم توريد مبلغ التحصيل", { exact: true })).toBeVisible();
    const replay = await shop.page.evaluate(() => window.desktopAPI!.shipping!.settleCod({ orderId: "bosta-order", paymentMethod: "cash" }));
    expect(replay).toMatchObject({ ok: false, error: "cod_already_settled" });
    await shop.restart();
    const disk = shop.inspect();
    expect(shop.carrier().created).toHaveLength(1);
    expect(disk.deliveryOrders[0]).toMatchObject({ trackingNumber: "78000101", codSettledAmount: 200 });
    expect(disk.salesInvoices[0]).toMatchObject({ amountReceived: 200, remaining: 0 });
    expect(disk.cashEntries.map(entry => entry.amount)).toEqual([200]);
    expect(drawer(disk)).toBe(money(1200));
  } finally { await shop.close(); }
});

test("assigned employee can post and query invoices only in the assigned branch", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop("restricted");
  try {
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const create = (id: string, branchId: string, amountReceived: number) => shop.page.evaluate(command => window.desktopAPI!.sales!.create(command), {
      invoiceId: id, operationId: id,
      invoice: { branchId, date, customerId: "customer", total: 99.99, amountReceived, paymentType: "credit", paymentMethod: "cash",
        lines: [{ productId: "A100", quantity: 1, price: 99.99, priceType: "retail" }] },
    });
    const main = await create("main-invoice", "main", 50);
    expect(main).toMatchObject({ ok: true });
    await shop.restart("auditstaff");
    expect(await create("denied-invoice", "main", 25)).toMatchObject({ ok: false, error: "branch_access_denied" });
    const other = await create("other-invoice", "other", 25);
    const snapshot = await shop.page.evaluate(async () =>
      Object.values(await window.desktopAPI!.storage.getCollection!("salesInvoices")).join(" "));
    expect(snapshot).toContain("other-invoice");
    expect(snapshot).not.toContain("main-invoice");
    expect(other).toMatchObject({ ok: true });
    if (!main.ok || !other.ok) throw new Error("Could not seed the branch invoices");
    const result = await shop.page.evaluate(async numbers => {
      const query = window.desktopAPI!.query!;
      return {
        forbiddenStock: await query.branchStockDetail("main", "A100"),
        forbiddenInvoice: await query.detail("salesInvoices", "main-invoice"),
        allowedInvoice: await query.detail("salesInvoices", "other-invoice"),
        defaultList: await query.page("salesInvoices", {}),
        forbiddenSearch: await query.globalSearch({ q: numbers.main }),
        allowedSearch: await query.globalSearch({ q: numbers.other }),
        prefixSearch: await query.globalSearch({ q: numbers.main.slice(0, -1) }),
        statement: await query.statement("customer", "customer", {}),
        customerSearch: await query.catalogSearch("customers", { q: "C1" }),
        customerDetail: await query.catalogDetail("customers", "customer"),
        dues: await query.duesParties({ kind: "customer", branchId: "main" }),
        dashboard: await window.desktopAPI!.storage.getDashboardSummary!(),
      };
    }, { main: main.invoice!.invoiceNumber, other: other.invoice!.invoiceNumber });
    expect(result.forbiddenStock).toMatchObject({ ok: false, error: "branch_access_denied" });
    expect(result.forbiddenInvoice).toMatchObject({ ok: false, error: "branch_access_denied" });
    expect(result.allowedInvoice).toMatchObject({ ok: true, row: { id: "other-invoice" } });
    expect(result.defaultList).toMatchObject({ ok: true, rows: [{ id: "other-invoice" }] });
    expect(result.forbiddenSearch).toMatchObject({ ok: true, rows: [] });
    expect(result.allowedSearch).toMatchObject({ ok: true, rows: [{ id: "other-invoice" }] });
    expect(result.prefixSearch).toMatchObject({ ok: true, rows: [{ id: "other-invoice" }] });
    expect(result.statement).toMatchObject({ ok: true, balance: 74.99, rows: [{ id: "other-invoice" }] });
    expect(result.customerSearch).toMatchObject({ ok: true, rows: [{ id: "customer", balance: 74.99, openInvoices: 1 }] });
    expect(result.customerDetail).toMatchObject({ ok: true, row: { id: "customer", financialSummary: { balance: 74.99, openInvoices: 1 } } });
    expect.soft(result.dues).toMatchObject({ ok: true, total: 1, rows: [{ id: "customer", balance: 74.99, openInvoices: 1 }] });
    expect.soft(result.dashboard).toMatchObject({
      stats: { todaySales: 99.99, monthlySales: 99.99, receivables: 74.99, cashBalance: 25 },
      accounts: { count: 1, total: 74.99 },
      recentActivity: [{ id: "other-invoice" }],
    });
    await route(shop.page, "/");
    const salesCard = shop.page.getByText("صافي مبيعات قطع اليوم", { exact: true }).locator("..");
    await expect(salesCard).toContainText("99.99 EGP", { timeout: 20_000 });
    await expect(salesCard).not.toContainText("199.98");
    await route(shop.page, "/reports/financial");
    const financialSales = shop.page.getByText("صافي المبيعات (بعد المرتجعات)", { exact: true }).locator("..");
    await expect(financialSales).toContainText("99.99 EGP", { timeout: 20_000 });
    const prints = await shop.page.evaluate(async () => {
      const print = window.desktopAPI!.print!;
      return [
        await print.route("/sales/main-invoice/print"),
        await print.savePdfRoute!("/sales/main-invoice/print"),
        await print.route("/sales/main-invoice/receipt"),
      ];
    });
    expect(prints).toEqual(Array.from({ length: 3 }, () => ({ ok: false, error: "branch_access_denied" })));
    const ownPrint = await shop.printDocument("/sales/other-invoice/print");
    const printedBalance = ownPrint.page.getByText("مديونية العميل (AUD Customer)", { exact: true }).locator("..");
    await expect(printedBalance).toContainText(/74\.99|٧٤٫٩٩/);
    await ownPrint.page.close();
    await shop.restart();
    const ownerSearch = await shop.page.evaluate(number => window.desktopAPI!.query!.globalSearch({ q: number }), main.invoice!.invoiceNumber);
    expect(ownerSearch).toMatchObject({ ok: true, rows: [{ id: "main-invoice" }] });
    const ownerReports = await shop.page.evaluate(async () => ({
      dues: await window.desktopAPI!.query!.duesParties({ kind: "customer" }),
      dashboard: await window.desktopAPI!.storage.getDashboardSummary!(),
    }));
    expect(ownerReports.dues).toMatchObject({ ok: true, rows: [{ id: "customer", balance: 124.98, openInvoices: 2 }] });
    expect(ownerReports.dashboard).toMatchObject({ accounts: { count: 2 } });
    expect((ownerReports.dashboard as { accounts: { total: number } }).accounts.total).toBeCloseTo(124.98, 6);
    const persisted = shop.inspect();
    expect([stock(persisted), stock(persisted, "main"), stock(persisted, "other")]).toEqual([8, 7, 1]);
    expect(persisted.salesInvoices.map(invoice => invoice.id).sort()).toEqual(["main-invoice", "other-invoice"]);
  } finally { await shop.close(); }
});

test("financial and parts reports show shipping separately after a merchandise return", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop("sahl-shipping-reports");
  try {
    const { page } = shop;
    await route(page, "/reports/financial");
    const ledger = shop.inspect();
    expect([drawer(ledger), stock(ledger)]).toEqual([money(1125), 9]);
    const netSales = page.getByText("صافي المبيعات (بعد المرتجعات)", { exact: true }).locator("..");
    await expect(netSales).toContainText("100.00 EGP");
    await expect(page.getByText("رسوم الشحن", { exact: true }).first().locator("..")).toContainText("25.00 EGP");
    await expect(page.getByText("الربح التقديري", { exact: true }).first().locator("..")).toContainText("50.00 EGP");

    await route(page, "/reports");
    const performance = page.getByText("مقارنة مبيعات وربحية الفروع", { exact: true }).locator("xpath=../../..");
    const branch = performance.getByText("AUD Main", { exact: true }).locator("xpath=../..");
    await expect(branch.getByText("100.00 EGP", { exact: true })).toBeVisible();
    await expect(branch).toContainText("رسوم الشحن");
    await expect(branch).toContainText("25.00 EGP");
    await expect(branch).toContainText("ربح 50.00 EGP (50.0%)");
    expect(shop.inspect()).toEqual(ledger);
  } finally { await shop.close(); }
});

test("idle lock revokes Electron session access until authentication succeeds", async () => {
  test.setTimeout(120_000);
  const shop = await auditShop("locked");
  try {
    const lock = button(shop.page, "فتح الجلسة");
    await expect(lock).toBeVisible({ timeout: 35_000 });
    await expect.poll(async () => shop.page.evaluate(() => window.desktopAPI!.auth.getSession!())).toMatchObject({ ok: false });
    const lockedQuery = await shop.page.evaluate(() => window.desktopAPI!.query!.catalogSearch("products", { q: "A100" }));
    expect(lockedQuery).toMatchObject({ ok: false, error: "not_authorized" });
    const password = shop.page.locator('input[autocomplete="current-password"]').last();
    await password.fill("wrong audit password");
    await lock.click();
    await expect(shop.page.getByText("اسم المستخدم أو كلمة المرور غير صحيحة").last()).toBeVisible();
    await password.fill("Audit2026-only!");
    await lock.click();
    await expect(lock).toBeHidden();
    await expect.poll(async () => shop.page.evaluate(() => window.desktopAPI!.auth.getSession!())).toMatchObject({
      ok: true, user: { id: "audit-owner" },
    });
  } finally { await shop.close(); }
});

test("idle lock requires the enrolled second factor before restoring the session", async () => {
  test.setTimeout(120_000);
  const shop = await auditShop("locked");
  try {
    const password = "Audit2026-only!";
    const challenge = await shop.page.evaluate(secret => window.desktopAPI!.mfa.beginEnrollment(secret), password);
    expect(challenge.ok).toBe(true);
    const enrollment = await shop.page.evaluate(({ challengeId, code }) =>
      window.desktopAPI!.mfa.confirmEnrollment(challengeId, code), {
      challengeId: challenge.challengeId!, code: generateTotp(challenge.manualKey!),
    });
    expect(enrollment.ok).toBe(true);
    const lock = button(shop.page, "فتح الجلسة");
    await expect(lock).toBeVisible({ timeout: 35_000 });
    await shop.page.locator('input[autocomplete="current-password"]').last().fill(password);
    await lock.click();
    const username = shop.page.getByPlaceholder("اسم المستخدم");
    const loginForm = shop.page.locator("form").filter({ has: username });
    await expect(username).toBeVisible();
    expect(await shop.page.evaluate(() => window.desktopAPI!.auth.getSession!())).toMatchObject({ ok: false });
    await username.fill("auditowner");
    await loginForm.locator('input[autocomplete="current-password"]').fill(password);
    await loginForm.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
    const factor = shop.page.getByRole("dialog", { name: "التحقق بخطوتين" });
    await expect(factor).toBeVisible();
    expect(await shop.page.evaluate(() => window.desktopAPI!.auth.getSession!())).toMatchObject({ ok: false });
    await factor.getByPlaceholder("000000 أو XXXX-XXXX-XXXX-XXXX").fill(enrollment.recoveryCodes![0]);
    await factor.getByRole("button", { name: "تحقق وسجّل الدخول" }).click();
    await expect(authenticatedShellMarker(shop.page)).toBeVisible();
    expect(await shop.page.evaluate(() => window.desktopAPI!.auth.getSession!())).toMatchObject({ ok: true, user: { id: "audit-owner" } });
  } finally { await shop.close(); }
});

test("encrypted synthetic backup restores the opening ledger after restart", async () => {
  test.setTimeout(240_000);
  const shop = await auditShop("stock");
  try {
    const opening = shop.inspect();
    expect([stock(opening), stock(opening, "main"), stock(opening, "other"), drawer(opening)]).toEqual([10, 8, 2, money(1000)]);
    const snapshot = {
      settings: { companyName: "AUD Restored", currency: "EGP", openingBalance: 1000, autoBackupEnabled: false, backupOnClose: false },
      products: opening.products, customers: opening.customers, suppliers: opening.suppliers,
      branches: opening.branches, branchStocks: opening.branchStocks, cashEntries: [],
      stockMovements: [], salesInvoices: [], purchaseInvoices: [], salesReturns: [], purchaseReturns: [],
    };
    const passphrase = "Audit portable sample only";
    const archive = await shop.page.evaluate(({ snapshot, passphrase }) =>
      window.desktopAPI!.backup.encryptContent(JSON.stringify({ version: 2, state: snapshot }), passphrase), { snapshot, passphrase });
    expect(archive.ok).toBe(true);
    const file = { name: "synthetic-opening-ledger.hwbak", mimeType: "application/json", buffer: Buffer.from(archive.encrypted!) };
    const envelope = JSON.parse(archive.encrypted!) as { data: string };
    const ciphertext = Buffer.from(envelope.data, "base64");
    ciphertext[0] ^= 1;
    const corrupted = { ...file, name: "synthetic-corrupted-ledger.hwbak",
      buffer: Buffer.from(JSON.stringify({ ...envelope, data: ciphertext.toString("base64") })) };
    await fillSale(shop.page);
    await button(shop.page, /إتمام البيع/).click();
    await expect(button(shop.page, "عملية بيع جديدة")).toBeVisible();
    expect([stock(shop.inspect()), drawer(shop.inspect())]).toEqual([7, money(1100)]);
    await route(shop.page, "/backup-and-restore");
    async function restoreFromSettings(password: string, archiveFile = file, cancel = false) {
      await button(shop.page, "استعادة نسخة").click();
      await shop.page.locator('input[type="file"][accept=".json,.hwbak"]').setInputFiles(archiveFile);
      await shop.page.getByLabel("كلمة سر النسخة المحلية").fill(password);
      await button(shop.page, "متابعة للاستعادة").click();
      await shop.page.getByRole("dialog", { name: "استعادة نسخة احتياطية" })
        .getByRole("button", { name: cancel ? "إلغاء" : "استبدال كل البيانات", exact: true }).click();
    }
    const decryptionError = shop.page.getByText("تعذر فك النسخة — تأكد من كلمة السر").last();
    await restoreFromSettings(passphrase, file, true);
    expect([stock(shop.inspect()), drawer(shop.inspect())]).toEqual([7, money(1100)]);
    await restoreFromSettings("wrong passphrase");
    await expect(decryptionError).toBeVisible();
    expect([stock(shop.inspect()), drawer(shop.inspect())]).toEqual([7, money(1100)]);
    await restoreFromSettings(passphrase, corrupted);
    await expect(decryptionError).toBeVisible();
    const afterCorruption = shop.inspect();
    expect([stock(afterCorruption), stock(afterCorruption, "main"), stock(afterCorruption, "other"),
      drawer(afterCorruption), afterCorruption.salesInvoices.length]).toEqual([7, 5, 2, money(1100), 1]);
    for (const entry of ["settings", "branchStocks#0000"]) {
      shop.fault({ channel: "backup:restore-snapshot", failKey: key + entry });
      await restoreFromSettings(passphrase);
      await expect.poll(shop.faultPending).toBe(false);
      await expect(shop.page.getByText("تعذر فك النسخة — تأكد من كلمة السر").last()).toBeVisible();
      const rejected = shop.inspect();
      expect([stock(rejected), stock(rejected, "main"), stock(rejected, "other"), drawer(rejected)]).toEqual([7, 5, 2, money(1100)]);
      await route(shop.page, "/settings");
      await expect(shop.page.locator('input[value="AUD Synthetic"]')).toBeVisible();
      await shop.restart();
      const reopened = shop.inspect();
      expect([stock(reopened), stock(reopened, "main"), stock(reopened, "other"), drawer(reopened)]).toEqual([7, 5, 2, money(1100)]);
      await route(shop.page, "/backup-and-restore");
    }
    const reloaded = shop.page.waitForEvent("load");
    await restoreFromSettings(passphrase);
    await reloaded;
    await shop.restart();
    const after = shop.inspect();
    expect([stock(after), stock(after, "main"), stock(after, "other"), drawer(after)]).toEqual([10, 8, 2, money(1000)]);
    expect(after.salesInvoices).toEqual([]);
    expect(after.cashEntries).toEqual([]);
    expect(after.stockMovements).toEqual([]);
  } finally { await shop.close(); }
});

test("Sahl pilot settles returns from remaining debt before refunding existing collections", async () => {
  test.setTimeout(240_000);
  const previousArchive = process.env.PARTFLOW_AUDIT_PREVIOUS_ASAR;
  const candidateArchive = process.env.PARTFLOW_AUDIT_ASAR;
  let previousRuntime: AuditRuntime | undefined;
  let candidateRuntime: AuditRuntime | undefined;
  let usesOldCheckoutControls = false;
  if (previousArchive) {
    const previousExecutable = process.env.PARTFLOW_AUDIT_PREVIOUS_ELECTRON;
    if (!previousExecutable || !candidateArchive || fs.realpathSync(previousArchive) === fs.realpathSync(candidateArchive)) {
      throw new Error("An upgrade audit requires separate app.asar payloads and the previous Electron runtime");
    }
    const { extractFile } = require("@electron/asar") as typeof import("@electron/asar");
    const manifest = JSON.parse(extractFile(previousArchive, "package.json").toString("utf8")) as { version: string };
    usesOldCheckoutControls = manifest.version === "10.5.7";
    previousRuntime = { archive: previousArchive, executablePath: previousExecutable };
    candidateRuntime = { archive: candidateArchive, executablePath: electronPath };
  }
  const shop = await auditShop("sahl-return-debt-first", undefined, false, previousRuntime);
  const backupPassword = "Audit previous release archive";
  let previousBackup: Buffer | undefined;
  try {
    await fillSale(shop.page, { openingCash: "0", discount: "0", received: "0" }, usesOldCheckoutControls);
    await button(shop.page, /إتمام البيع/).click();
    await expect(button(shop.page, "عملية بيع جديدة")).toBeVisible();
    const sale = shop.inspect().salesInvoices[0];
    expect(sale).toMatchObject({ total: 300, remaining: 300, amountReceived: 0 });
    await route(shop.page, "/sales/" + sale.id);
    await button(shop.page, "تسجيل دفعة").click();
    const payment = shop.page.getByRole("dialog", { name: "تسجيل دفعة" });
    await payment.locator('input[type="number"]').fill("100");
    await payment.getByRole("button", { name: "تسجيل", exact: true }).click();
    await expect(payment).toBeHidden();
    await expect.poll(() => {
      const state = shop.inspect();
      return [state.salesInvoices[0].remaining, state.salesInvoices[0].amountReceived,
        state.cashEntries.reduce((sum, row) => sum + row.amount, 0)];
    }).toEqual([200, 100, 100]);
    const collected = shop.inspect();
    if (candidateRuntime) {
      expect(stock(collected)).toBe(7);
      await route(shop.page, "/backup-and-restore");
      if (usesOldCheckoutControls) {
        await shop.page.getByPlaceholder("كلمة سر النسخة (اختياري — للحماية)").fill(backupPassword);
        previousBackup = await shop.downloadFile(() => button(shop.page, /تصدير نسخة احتياطية/).click());
      } else {
        await shop.page.getByText("حماية النسخة بكلمة سر", { exact: true }).click();
        await shop.page.getByLabel("كلمة سر النسخة (اختياري)").fill(backupPassword);
        previousBackup = await shop.downloadFile(() => button(shop.page, "تنزيل نسخة احتياطية").click());
      }
      await shop.restart(undefined, candidateRuntime);
      const reopened = shop.inspect();
      expect(stock(reopened)).toBe(7);
      expect(reopened.salesInvoices).toEqual(collected.salesInvoices);
      expect(reopened.cashEntries).toEqual(collected.cashEntries);
      await route(shop.page, "/sales/" + sale.id);
    }

    await button(shop.page, "إنشاء مرتجع").click();
    const returned = shop.page.getByRole("dialog");
    await returned.getByRole("spinbutton").fill("1");
    await expect(returned.getByRole("radio", { name: "خصم من المديونية المتبقية أولًا" })).toBeChecked();
    await test.info().attach("sales-return-debt-preview", { body: await returned.screenshot(), contentType: "image/png" });
    const save = returned.getByRole("button", { name: "اعتماد المرتجع", exact: true });
    shop.fault({ channel: "storage:set-batch", requireMutationProof: true, match: key + "salesReturns#0000", failKey: key + "salesReturns#0000" });
    await save.click();
    await expect.poll(shop.faultPending).toBe(false);
    await expect(shop.page.getByText("تعذّر حفظ مرتجع المبيعات.").last()).toBeVisible();
    const rejected = shop.inspect();
    expect(rejected.salesReturns).toEqual([]);
    expect(rejected.salesInvoices).toEqual(collected.salesInvoices);
    expect(rejected.cashEntries).toEqual(collected.cashEntries);
    expect(stock(rejected)).toBe(7);
    shop.fault({ channel: "storage:set-batch", requireMutationProof: true, match: key + "salesReturns#0000", drop: true });
    await save.click();
    await expect(returned).toBeHidden();
    const committed = shop.inspect();
    expect([stock(committed), committed.salesInvoices[0].remaining,
      committed.cashEntries.reduce((sum, row) => sum + row.amount, 0)]).toEqual([8, 100, 100]);
    expect(committed.salesReturns).toHaveLength(1);
    expect(committed.salesReturns[0]).toMatchObject({ refundCash: false, refundAmount: 0 });
    await expect.poll(() => shop.page.evaluate(async () =>
      (await window.desktopAPI!.query!.statement("customer", "customer", {})).balance)).toBe(100);
    await route(shop.page, "/customers/customer/statement");
    await expect(shop.page.getByText(/مرتجع.*خصم من المديونية/)).toBeVisible();
    await route(shop.page, "/cashbox");
    await expect(shop.page.getByText("الرصيد الحالي", { exact: true }).locator("..")).toContainText("100.00");
    if (previousBackup) {
      await route(shop.page, "/backup-and-restore");
      await button(shop.page, "استعادة نسخة").click();
      await shop.page.locator('input[type="file"][accept=".json,.hwbak"]').setInputFiles({
        name: "previous-release.hwbak", mimeType: "application/octet-stream", buffer: previousBackup,
      });
      await shop.page.getByLabel("كلمة سر النسخة المحلية").fill(backupPassword);
      await button(shop.page, "متابعة للاستعادة").click();
      const reloaded = shop.page.waitForEvent("load");
      await shop.page.getByRole("dialog", { name: "استعادة نسخة احتياطية" })
        .getByRole("button", { name: "استبدال كل البيانات", exact: true }).click();
      await reloaded;
      await shop.restart();
      const restored = shop.inspect();
      expect(stock(restored)).toBe(7);
      expect(restored.salesInvoices).toEqual(collected.salesInvoices);
      expect(restored.cashEntries).toEqual(collected.cashEntries);
      expect(restored.salesReturns).toEqual([]);
    }
  } finally { await shop.close(); }
});

test("Sahl pilot prevents two concurrent sales of the last available stock", async () => {
  const shop = await auditShop("sahl-return-debt-first");
  try {
    const outcomes = await shop.page.evaluate(async () => {
      const invoice = {
        date: new Date().toISOString().slice(0, 10), customerId: "customer", customerName: "AUD Customer",
        branchId: "main", paymentType: "cash", paymentMethod: "cash", priceType: "retail",
        lines: [{ id: "line", productId: "A100", productName: "AUD A100", quantity: 10, price: 100, subtotal: 1000, unit: "unit" }],
        total: 1000, amountReceived: 1000,
      };
      return await Promise.all([0, 1].map(() => window.desktopAPI!.sales!.create({
        invoice, operationId: crypto.randomUUID(),
      })));
    });
    expect(outcomes.filter(outcome => outcome.ok)).toHaveLength(1);
    expect(outcomes.find(outcome => !outcome.ok)?.error).toMatch(/insufficient_(branch_)?stock/);
    const final = shop.inspect();
    expect([stock(final), stock(final, "main"), final.salesInvoices.length,
      final.cashEntries.reduce((sum, entry) => sum + entry.amount, 0)]).toEqual([0, 0, 1, 1000]);
  } finally { await shop.close(); }
});

test("three inventory units conserve branch stock and purchase valuation", async () => {
  test.setTimeout(180_000);
  const shop = await auditShop("multi-unit");
  try {
    const purchase = await shop.page.evaluate(async () => window.desktopAPI!.purchases!.create({
      operationId: crypto.randomUUID(),
      invoice: {
        invoiceNumber: "TEST-UNITS", date: new Date().toISOString().slice(0, 10),
        supplierId: "supplier", supplierName: "AUD Supplier", branchId: "other",
        lines: [{ id: "pack-order", productId: "A100", productName: "AUD A100", quantity: 3, price: 40,
          subtotal: 120, unit: "عبوة", unitConversion: { unitId: "pack", baseQuantity: 4 } }],
        total: 120, amountPaid: 0,
      },
    }));
    expect(purchase.ok).toBe(true);
    const received = shop.inspect();
    expect(received.branchStocks.find(row => row.branchId === "other" && row.productId === "A100")).toMatchObject({ quantity: 1, looseQuantity: 0 });
    expect(received.products.find(row => row.id === "A100")).toMatchObject({ quantity: 11, looseQuantity: 0, purchasePrice: 120 });
    expect(received.products.find(row => row.id === "A100")?.avgCost).toBeCloseTo(620 / 11);
    const sale = await shop.page.evaluate(async () => window.desktopAPI!.sales!.create({
      operationId: crypto.randomUUID(),
      invoice: {
        date: new Date().toISOString().slice(0, 10), customerId: "customer", customerName: "AUD Customer",
        branchId: "other", paymentType: "cash", paymentMethod: "cash", priceType: "wholesale",
        lines: [
          { id: "pack", productId: "A100", productName: "AUD A100", quantity: 1, price: 60,
            subtotal: 60, unit: "عبوة", unitConversion: { unitId: "pack", baseQuantity: 4 } },
          { id: "piece", productId: "A100", productName: "AUD A100", quantity: 3, price: 20,
            subtotal: 60, unit: "قطعة", isRetailUnit: true },
        ],
        total: 120, amountReceived: 120,
      },
    }));
    expect(sale.ok).toBe(true);
    expect(sale.invoice?.lines[0]).toMatchObject({ unit: "عبوة", unitConversion: { unitId: "pack", baseQuantity: 4 } });
    expect(sale.invoice?.lines[0]?.costPrice).toBeCloseTo(620 / 11 / 3);
    const sold = shop.inspect();
    expect(sold.branchStocks.find(row => row.branchId === "other" && row.productId === "A100")).toMatchObject({ quantity: 0, looseQuantity: 5 });
    expect(sold.branchStocks.find(row => row.branchId === "main" && row.productId === "A100")).toMatchObject({ quantity: 10 });
    expect(sold.products.find(row => row.id === "A100")).toMatchObject({ quantity: 10, looseQuantity: 5 });
    await shop.restart();
    await route(shop.page, `/purchases/${purchase.invoice!.id}`);
    await button(shop.page, /إنشاء مرتجع|مرتجع/).first().click();
    const dialog = shop.page.getByRole("dialog");
    await dialog.getByRole("spinbutton").fill("1");
    await dialog.getByRole("button", { name: "اعتماد المرتجع", exact: true }).click();
    await expect(dialog).toBeHidden();
    const returned = shop.inspect();
    expect(returned.purchaseReturns[0]).toMatchObject({ total: 40, lines: [{ quantity: 1, unitConversion: { unitId: "pack", baseQuantity: 4 } }] });
    expect(returned.branchStocks.find(row => row.branchId === "other" && row.productId === "A100")).toMatchObject({ quantity: 0, looseQuantity: 1 });
    expect(returned.products.find(row => row.id === "A100")).toMatchObject({ quantity: 10, looseQuantity: 1 });
    const transfers = await shop.page.evaluate(async () => {
      const command = {
        operationId: crypto.randomUUID(), productId: "A100", productName: "AUD A100", fromBranchId: "main", toBranchId: "other",
        date: new Date().toISOString().slice(0, 10), quantity: 1, unitConversion: { unitId: "pack", baseQuantity: 4 },
      };
      const inventory = window.desktopAPI!.inventory!;
      return [await inventory.transfer!(command), await inventory.transfer!(command),
        await inventory.transfer!({ ...command, unitConversion: { unitId: "pack", baseQuantity: 6 } })];
    });
    expect(transfers[0]).toMatchObject({ ok: true, transfer: { unit: "عبوة", quantity: 1 } });
    expect(transfers[1]).toMatchObject({ ok: true, replayed: true });
    expect(transfers[2]).toEqual({ ok: false, error: "stock_transfer_conflict" });
    const transferred = shop.inspect();
    expect(transferred.products).toEqual(returned.products);
    expect(transferred.branchStocks.find(row => row.branchId === "main" && row.productId === "A100")).toMatchObject({ quantity: 9, looseQuantity: 8 });
    expect(transferred.branchStocks.find(row => row.branchId === "other" && row.productId === "A100")).toMatchObject({ quantity: 0, looseQuantity: 5 });
    const receipt = await shop.printDocument(`/sales/${sale.invoice!.id}/receipt`);
    await expect(receipt.page.locator(".receipt-print-root").getByText("عبوة", { exact: true })).toBeVisible();
    await receipt.page.close();
  } finally { await shop.close(); }
});

test("Sahl pilot keeps purchase return valuation when a mixed inventory cost would reach zero", async () => {
  test.setTimeout(240_000);
  const shop = await auditShop("sahl-purchase-return-cost");
  try {
    const before = shop.inspect();
    expect(before.products.find(row => row.id === "A100")).toMatchObject({ quantity: 6, avgCost: 60 });
    await route(shop.page, "/purchases/cost-order-80");
    await button(shop.page, /إنشاء مرتجع|مرتجع/).first().click();
    const dialog = shop.page.getByRole("dialog");
    await dialog.getByRole("spinbutton").fill("5");
    await dialog.getByRole("button", { name: "اعتماد المرتجع", exact: true }).click();
    await expect(dialog).toBeHidden();
    const returned = shop.inspect();
    expect([stock(returned), stock(returned, "main"), supplierBalance(returned)]).toEqual([1, 1, money(800)]);
    expect(returned.products.find(row => row.id === "A100")?.avgCost).toBe(60);
    expect(returned.purchaseReturns[0]).toMatchObject({ total: 400, inventoryCostAdjustments: [{
      productId: "A100", supplierCredit: 400, inventoryCost: 300, difference: 100,
    }] });
    const sold = await shop.page.evaluate(async () => window.desktopAPI!.sales!.create({
      operationId: crypto.randomUUID(),
      invoice: {
        date: new Date().toISOString().slice(0, 10), customerId: "customer", customerName: "AUD Customer",
        branchId: "main", paymentType: "cash", paymentMethod: "cash", priceType: "retail",
        lines: [{ id: "line", productId: "A100", productName: "AUD A100", quantity: 1, price: 100, subtotal: 100, unit: "unit" }],
        total: 100, amountReceived: 100,
      },
    }));
    expect(sold.ok).toBe(true);
    expect(sold.invoice?.lines[0].costPrice).toBe(60);
    expect(stock(shop.inspect())).toBe(0);
  } finally { await shop.close(); }
});

test("Sahl pilot permits only notes on linked sales and purchase invoice edits", async () => {
  test.setTimeout(240_000);
  const shop = await auditShop("sahl-linked-invoice-edit");
  try {
    const original = shop.inspect();
    for (const [type, entity, id, reason] of [
      ["sales", "salesInvoices", "linked-sale", "يوجد مرتجع مرتبط بهذه الفاتورة."],
      ["purchases", "purchaseInvoices", "cost-order-80", "توجد حركة مخزون لاحقة على أحد أصناف هذه الفاتورة."],
    ] as const) {
      await route(shop.page, `/${type}/${id}/edit`);
      await expect(shop.page.getByText(reason, { exact: true })).toBeVisible();
      await expect(shop.page.getByRole("spinbutton")).toHaveCount(0);
      await shop.page.getByLabel("الملاحظات الداخلية").fill("Checked linked invoice");
      await button(shop.page, "حفظ الملاحظات").click();
      await expect(shop.page).toHaveURL(new RegExp(`#/${type}/${id}$`));
      const current = shop.inspect();
      const settled = current[entity].find(row => row.id === id)!;
      expect(settled).toEqual({ ...original[entity].find(row => row.id === id), notes: "Checked linked invoice" });
      const unexpected = current[entity].map(row => row.id === id ? {
        ...row, lines: [{ ...row.lines[0], price: 120, subtotal: row.lines[0].quantity * 120 }],
      } : row);
      const changed = await shop.page.evaluate(async rows => window.desktopAPI!.storage.setBatch(rows),
        { [key + entity + "#0000"]: JSON.stringify(unexpected) });
      expect(changed).toBe(false);
      expect(shop.inspect()[entity]).toEqual(current[entity]);
    }
    const final = shop.inspect();
    expect(final.products).toEqual(original.products);
    expect(final.cashEntries).toEqual(original.cashEntries);
    expect(final.stockMovements).toEqual(original.stockMovements);
  } finally { await shop.close(); }
});
