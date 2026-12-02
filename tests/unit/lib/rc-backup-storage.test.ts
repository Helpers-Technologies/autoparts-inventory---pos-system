import { afterEach, expect, it, vi } from "vitest";
import { lsGet, lsSetBatchAwait, reloadStorageCache } from "../../../src/lib/storage";
afterEach(() => vi.unstubAllGlobals());

it("RC-BACKUP-01: historical snapshots use owner restore and await its durable acknowledgement", async () => {
  const setBatch = vi.fn(async () => false);
  let acknowledge!: (value: { ok: boolean }) => void;
  const restoreSnapshot = vi.fn(() => new Promise<{ ok: boolean }>(resolve => { acknowledge = resolve; }));
  vi.stubGlobal("window", { desktopAPI: { storage: { setBatch }, backup: { restoreSnapshot } } });
  let resolved = false;
  const pending = lsSetBatchAwait({ products: [], purchaseInvoices: [] }, false, "restore-backup").then(ok => { resolved = true; return ok; });
  await Promise.resolve();
  expect(resolved).toBe(false);
  expect(restoreSnapshot).toHaveBeenCalledOnce();
  expect(setBatch).not.toHaveBeenCalled();
  acknowledge({ ok: true });
  expect(await pending).toBe(true);
});

it("RC-BACKUP-01: rejected snapshots preserve the current cache and never fall back to ordinary writes", async () => {
  const setBatch = vi.fn(async () => true);
  const current = { companyName: "Opening shop" };
  const getBatch = async () => ({ "autoparts_inventory_v1::settings": JSON.stringify(current) });
  vi.stubGlobal("window", { desktopAPI: { storage: { setBatch, getBatch }, backup: { restoreSnapshot: async () => ({ ok: false }) } } });
  expect(await reloadStorageCache()).toBe(true);
  expect(await lsSetBatchAwait({ settings: { companyName: "Rejected snapshot" } }, false, "restore-backup")).toBe(false);
  expect(lsGet("settings", {})).toEqual(current);
  expect(setBatch).not.toHaveBeenCalled();
});

it("RC-BACKUP-01: a desktop without the restore capability fails without a partial replacement", async () => {
  const setBatch = vi.fn(async () => true);
  vi.stubGlobal("window", { desktopAPI: { storage: { setBatch } } });
  expect(await lsSetBatchAwait({ products: [] }, false, "restore-backup")).toBe(false);
  expect(setBatch).not.toHaveBeenCalled();
});
