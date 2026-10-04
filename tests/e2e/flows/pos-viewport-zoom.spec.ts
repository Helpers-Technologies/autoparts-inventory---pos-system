import { expect, test } from "@playwright/test";
import fs from "node:fs";
import { authenticatedShellMarker, closeElectron, dismissWhatsNewIfPresent, launchElectron } from "../../helpers/electron-app";
import { FirstRunScreen } from "../screens/FirstRunScreen";

test("checkout remains reachable at short window heights and desktop zoom works both ways", async () => {
  test.setTimeout(180_000);
  const handle = await launchElectron();
  try {
    const page = handle.window;
    await new FirstRunScreen(page).createOwner("viewport_owner", "Viewport!E2E26");
    await expect(authenticatedShellMarker(page)).toBeVisible();
    await dismissWhatsNewIfPresent(page);
    await page.evaluate(() => { window.location.hash = "#/pos"; });
    const actions = page.getByTestId("pos-checkout-actions");
    await expect(actions).toBeVisible();
    await page.getByPlaceholder("مثال: 500").fill("0");
    await page.getByRole("button", { name: "بدء الوردية الآن", exact: true }).click();
    await expect(page.getByPlaceholder("مثال: 500")).toHaveCount(0);
    await page.getByTestId("pos-product-tile").first().click();
    await expect(actions.getByRole("button", { name: /إتمام البيع/ })).toBeEnabled();
    await expect(page.getByText("تم فتح الوردية رقم #1 بنجاح", { exact: true })).toHaveCount(0);

    const screenshot = async (filename: string) => {
      // Electron capturePage uses the actual desktop frame at non-default zoom.
      const png = await handle.app.evaluate(async ({ BrowserWindow }) =>
        (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString("base64"));
      fs.writeFileSync(test.info().outputPath(filename), Buffer.from(png, "base64"));
    };

    const resize = async (width: number, height: number) => {
      await handle.app.evaluate(({ BrowserWindow }, size) => {
        const win = BrowserWindow.getAllWindows()[0];
        win.setMinimumSize(640, 400);
        win.setContentSize(size.width, size.height);
      }, { width, height });
    };
    const checkoutIsInsideViewport = async () => {
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      const box = await actions.boundingBox();
      const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
      expect(box).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
      expect(await actions.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return hit !== null && element.contains(hit);
      })).toBe(true);
    };
    for (const height of [900, 660, 540]) {
      await resize(1366, height);
      await checkoutIsInsideViewport();
      // Payment inputs remain scrollable and the action bar never moves away.
      await page.getByTestId("pos-checkout-scroll").evaluate((element) => { element.scrollTop = element.scrollHeight; });
      await checkoutIsInsideViewport();
    }
    await screenshot("checkout-short-window.png");
    // CDP page.keyboard bypasses Electron's before-input-event. Exercise the
    // native input pipeline used by the real desktop keyboard instead.
    const shortcut = async (keyCode: string) => handle.app.evaluate(({ BrowserWindow }, key) => {
      const contents = BrowserWindow.getAllWindows()[0].webContents;
      contents.sendInputEvent({ type: "keyDown", keyCode: key, modifiers: ["control"] });
      contents.sendInputEvent({ type: "keyUp", keyCode: key, modifiers: ["control"] });
    }, keyCode);
    await shortcut("=");
    await expect.poll(() => handle.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())).toBeCloseTo(1.1);
    await shortcut("-");
    await expect.poll(() => handle.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())).toBeCloseTo(1);
    for (let i = 0; i < 5; i++) await shortcut("=");
    await actions.scrollIntoViewIfNeeded();
    await checkoutIsInsideViewport();
    await screenshot("checkout-150-percent.png");
    for (let i = 0; i < 15; i++) await shortcut("=");
    await expect.poll(() => handle.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())).toBeCloseTo(3);
    await actions.scrollIntoViewIfNeeded();
    await checkoutIsInsideViewport();
    await screenshot("checkout-300-percent.png");
    await shortcut("0");
    await expect.poll(() => handle.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getZoomFactor())).toBeCloseTo(1);
  } finally {
    await closeElectron(handle);
  }
});
