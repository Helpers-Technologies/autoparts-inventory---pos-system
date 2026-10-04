import { expect, test } from "@playwright/test";
import { launchElectron, closeElectron, authenticatedShellMarker, dismissWhatsNewIfPresent } from "../../helpers/electron-app";
import { FirstRunScreen } from "../screens/FirstRunScreen";

test("POS sales remain automatically numbered after opening invoices, then survive restart", async () => {
  test.setTimeout(180_000);
  let handle = await launchElectron();
  const dbPath = handle.dbPath;
  const mainErrors: string[] = [];
  handle.app.process().stderr?.on("data", data => mainErrors.push(String(data)));
  try {
    let page = handle.window;
    await new FirstRunScreen(page).createOwner("number_owner", "Numbers!E2E26");
    await expect(authenticatedShellMarker(page)).toBeVisible();
    await dismissWhatsNewIfPresent(page);
    // Visit the list, then open return lookup to hydrate the full history.
    await page.evaluate(() => { location.hash = "#/sales"; });
    await expect(page.getByPlaceholder("بحث برقم الفاتورة أو العميل...")).toBeVisible();
    await page.evaluate(() => { location.hash = "#/pos"; });
    await page.getByPlaceholder("مثال: 500").fill("0");
    await page.getByRole("button", { name: "بدء الوردية الآن", exact: true }).click();
    await expect(page.getByPlaceholder("مثال: 500")).toHaveCount(0);
    await page.getByRole("button", { name: /مرتجع.*F9/ }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "إضافة عميل جديد", exact: true }).click();
    await page.getByLabel("اسم العميل", { exact: true }).fill("Number customer");
    await page.getByLabel("موبايل العميل", { exact: true }).fill("01009092374");
    await page.getByRole("button", { name: "إضافة العميل", exact: true }).click();
    // Fresh installations have no query index until the initial preparation.
    // Build the isolated fixture's index before exercising invoice numbering.
    await page.evaluate(() => window.desktopAPI!.projection!.start());
    await expect.poll(async () => (await page.evaluate(() => window.desktopAPI!.projection!.getStatus())).state,
      { timeout: 60_000 }).toMatch(/COMPLETE|NOT_REQUIRED/);
    // Wait for the customer form's independent debounced write before querying
    // its details. The numbering test must use a durable customer fixture.
    await expect.poll(async () => {
      const result = await page.evaluate(() => window.desktopAPI!.query!.catalogSearch("customers", { q: "Number customer", limit: 10 }));
      return result.rows?.length ?? 0;
    }).toBe(1);
    const customerCode = await page.evaluate(async () => {
      const result = await window.desktopAPI!.query!.catalogSearch("customers", { q: "Number customer", limit: 10 });
      return result.rows![0].code!;
    });
    const paymentLabels = ["نقدي", "بطاقة", "إنستاباي", "فودافون"];
    for (let i = 0; i < paymentLabels.length; i++) {
      await page.getByTestId("pos-customer-select").locator("button").first().click();
      await page.locator("#searchable-select-portal").getByRole("button", { name: "اختر العميل...", exact: true }).click();
      await page.getByTestId("pos-customer-select").locator("button").first().click();
      await page.getByPlaceholder("ابحث باسم العميل أو الكود أو الموبايل...").fill(i === 0 ? "Number customer" : customerCode);
      await expect(page.locator("#searchable-select-portal").getByText("01009092374", { exact: true })).toBeVisible();
      if (i === 1) {
        const nameBox = await page.locator("#searchable-select-portal").getByText("Number customer", { exact: true }).boundingBox();
        const phoneBox = await page.locator("#searchable-select-portal").getByText("01009092374", { exact: true }).boundingBox();
        expect(phoneBox!.y).toBeGreaterThanOrEqual(nameBox!.y + nameBox!.height);
        await page.screenshot({ path: test.info().outputPath("pos-customer-search.png") });
      }
      await page.locator("#searchable-select-portal").getByRole("button", { name: "Number customer 01009092374", exact: true }).click();
      await page.getByTestId("pos-product-tile").first().click();
      await page.getByRole("button", { name: paymentLabels[i], exact: true }).click();
      await page.getByRole("button", { name: /إتمام البيع/ }).click();
      try {
        await expect(page.getByRole("button", { name: "عملية بيع جديدة", exact: true })).toBeVisible({ timeout: 3000 });
      } catch (error) {
        throw new Error(`${String(error)}; messages: ${JSON.stringify(await page.locator('[role="status"]').allTextContents())}; main: ${mainErrors.join(" ")}`);
      }
      await page.getByRole("button", { name: "عملية بيع جديدة", exact: true }).click();
      await page.getByRole("button", { name: "تقرير الوردية الحالية المفتوحة", exact: true }).click();
      const report = page.getByRole("dialog", { name: "تقرير الوردية الحالية المفتوحة (X-Report) — وردية #1", exact: true });
      await expect(report.getByRole("button", { name: /طباعة التقرير/ })).toBeVisible();
      await expect(report.getByText(`${i + 1} فاتورة`, { exact: true })).toBeVisible();
      const expectedLabels = ["+ تحصيلات المبيعات النقدية:", "فيزا / ماكينة:", "إنستاباي:", "محفظة إلكترونية:"];
      for (let method = 0; method < paymentLabels.length; method++) {
        await expect(report.getByText(expectedLabels[method], { exact: true }).locator("..")).toContainText(method <= i ? "50.00" : "0.00");
      }
      if (i === paymentLabels.length - 1) await page.screenshot({ path: test.info().outputPath("current-open-shift-report.png") });
      await report.getByRole("button", { name: "إغلاق", exact: true }).click();
    }
    const numbers = await page.evaluate(async () => {
      const result = await window.desktopAPI!.query!.page("salesInvoices", { page: 0, pageSize: 20 });
      return (result.rows as Array<{ invoiceNumber: string }>).map(invoice => invoice.invoiceNumber);
    });
    expect(numbers).toHaveLength(paymentLabels.length);
    expect(numbers.every(number => /^INV-\d+$/.test(number))).toBe(true);
    expect(new Set(numbers).size).toBe(paymentLabels.length);
    await closeElectron(handle);
    handle = await launchElectron({ dbPath });
    page = handle.window;
    await page.getByPlaceholder("Login username").fill("number_owner");
    await page.locator('input[type="password"]').first().fill("Numbers!E2E26");
    await page.locator('button[type="submit"]').click();
    await expect(authenticatedShellMarker(page)).toBeVisible();
    const saved = await page.evaluate(async () => {
      const result = await window.desktopAPI!.query!.page("salesInvoices", { page: 0, pageSize: 20 });
      return (result.rows as Array<{ invoiceNumber: string }>).map(invoice => invoice.invoiceNumber);
    });
    expect(saved.sort()).toEqual(numbers.sort());
    // A fresh renderer has not loaded historical collections. The shift list
    // must hydrate them before calculating the still-open shift's totals.
    await page.evaluate(() => { location.hash = "#/shifts"; });
    const currentRow = page.getByRole("row").filter({ has: page.getByRole("cell", { name: "#1", exact: true }) });
    await expect(currentRow.getByRole("cell").nth(5)).toHaveText("4");
    await expect(currentRow.getByRole("cell").nth(6)).toContainText("200.00");
    await currentRow.getByRole("button", { name: "عرض التقرير", exact: true }).click();
    const currentReport = page.getByRole("dialog", { name: "تقرير الوردية الحالية المفتوحة (X-Report) — وردية #1", exact: true });
    await expect(currentReport.getByText("4 فاتورة", { exact: true })).toBeVisible();
    await expect(currentReport.getByText("إجمالي المبيعات الكامل:", { exact: true }).locator("..")).toContainText("200.00");
  } finally {
    await closeElectron(handle);
  }
});
