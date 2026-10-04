import { test, expect } from "@playwright/test";
import { createServer } from "vite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { launchElectron, closeElectron } from "../../helpers/electron-app";
import { FirstRunScreen } from "../screens/FirstRunScreen";

test("@smoke dev renderer mounts and shares CommonJS phone validation without module errors", async () => {
  test.setTimeout(180_000);
  // Separate port, optimizer cache and DB: the developer's live app is untouched.
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "partflow-dev-smoke-"));
  const server = await createServer({
    cacheDir: path.join(tempRoot, "vite-cache"),
    server: { host: "127.0.0.1", port: 0, strictPort: false, open: false },
  });
  try {
    await server.listen();
    const rendererUrl = server.resolvedUrls!.local[0];
    const handle = await launchElectron({
      dbPath: path.join(tempRoot, "dev.sqlite"),
      rendererUrl,
    });
    try {
      const errors: string[] = [];
      handle.window.on("pageerror", error => errors.push(error.message));
      // Listen before importing the entry graph, including any static-import error.
      await handle.window.reload();
      const setup = new FirstRunScreen(handle.window);
      await expect(setup.heading()).toBeVisible();
      await expect(setup.nextButton()).toBeVisible();
      expect(errors).toEqual([]);
      expect(await handle.window.evaluate(async () => {
        const modulePath = "/src/lib/utils.ts";
        const { normalizePhoneInput } = await import(/* @vite-ignore */ modulePath);
        return normalizePhoneInput("+20 100 909 2374");
      })).toBe("01009092374");
      expect(errors).toEqual([]);
    } finally {
      await closeElectron(handle);
    }
  } finally {
    await server.close();
  }
});
