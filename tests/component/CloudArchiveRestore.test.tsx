// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "../helpers/render";
import { BackupAndRestorePage } from "../../src/pages/BackupAndRestorePage";
import { seedSettings } from "../../src/data/seed";

const preview = vi.fn();
const restore = vi.fn();
const reload = vi.fn();
vi.mock("../../src/store/AppContext", () => ({
  useApp: () => ({ settings: seedSettings, currentUser: { id: "owner", role: "owner" },
    updateSettings: vi.fn(), exportBackup: vi.fn(), importBackup: vi.fn(), exportToExcel: vi.fn() }),
}));
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => ({ products: [], addProduct: vi.fn(), addCustomer: vi.fn() }) }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => ({ isEnabled: () => true }) }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("desktopAPI", { license: {
    getCloudArchiveStatus: vi.fn().mockResolvedValue({ ok: true, featureLicensed: true, serviceAvailable: true, configured: true, lastArchivedAt: null, lastError: null }),
    previewCloudArchiveRestore: preview,
    restoreCloudArchive: restore,
  } });
  vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload } as Location);
  preview.mockResolvedValue({ ok: true, keyCount: 61, capturedAt: "2026-10-01", appVersion: "10.5.6" });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function openRestore() {
  const user = userEvent.setup();
  renderWithProviders(<BackupAndRestorePage />);
  await user.click(await screen.findByRole("button", { name: "استعادة من السحابة" }));
  const dialog = within(screen.getByRole("dialog"));
  await user.click(dialog.getByLabelText("كلمة سر النسخة السحابية"));
  await user.paste("owner archive secret");
  await user.click(dialog.getByRole("button", { name: "معاينة" }));
  return { user, dialog };
}

describe("cloud restore dialog", () => {
  it("explains invalid archives at preview without offering a destructive restore", async () => {
    preview.mockResolvedValue({ ok: false, error: "incomplete_archive" });
    const { dialog } = await openRestore();
    expect(await dialog.findByText(/النسخة السحابية غير مكتملة/)).toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: "استعادة الآن" })).not.toBeInTheDocument();
    expect(restore).not.toHaveBeenCalled();
  });

  it("clears the ready message on failure and shows the specific reason", async () => {
    restore.mockResolvedValue({ ok: false, error: "branch_activation_required" });
    const { user, dialog } = await openRestore();
    await user.click(await dialog.findByRole("button", { name: "استعادة الآن" }));
    expect(await dialog.findByText(/فروع أكثر من المسموح/)).toBeInTheDocument();
    expect(dialog.queryByText(/جاهزة للاستعادة/)).not.toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    expect(restore).toHaveBeenCalledWith("owner archive secret");
  });

  it("requires a fresh preview when the passphrase changes", async () => {
    const { user, dialog } = await openRestore();
    await dialog.findByRole("button", { name: "استعادة الآن" });
    await user.click(dialog.getByLabelText("كلمة سر النسخة السحابية"));
    await user.paste("changed");
    expect(dialog.queryByRole("button", { name: "استعادة الآن" })).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "معاينة" })).toBeEnabled();
    expect(restore).not.toHaveBeenCalled();
  });

  it("recovers from rejected IPC calls instead of leaving controls busy", async () => {
    preview.mockRejectedValue(new Error("IPC disconnected"));
    const { dialog } = await openRestore();
    expect(await dialog.findByText(/تعذر الاتصال بالبرنامج لفحص النسخة/)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "معاينة" })).toBeEnabled();
  });

  it("handles an uncertain restore response without claiming success or reloading", async () => {
    restore.mockRejectedValue(new Error("IPC disconnected after request"));
    const { user, dialog } = await openRestore();
    await user.click(await dialog.findByRole("button", { name: "استعادة الآن" }));
    expect(await dialog.findByText(/تعذر تأكيد نتيجة الاستعادة/)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "معاينة" })).toBeEnabled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("blocks editing and duplicate restore requests while committing", async () => {
    let finish!: (value: { ok: false; error: string }) => void;
    restore.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { user, dialog } = await openRestore();
    await user.click(await dialog.findByRole("button", { name: "استعادة الآن" }));
    expect(dialog.getByLabelText("كلمة سر النسخة السحابية")).toBeDisabled();
    expect(dialog.getByRole("button", { name: "جارٍ الاستعادة…" })).toBeDisabled();
    expect(dialog.getByRole("button", { name: "إلغاء" })).toBeDisabled();
    finish({ ok: false, error: "restore_failed" });
    await waitFor(() => expect(dialog.getByLabelText("كلمة سر النسخة السحابية")).toBeEnabled());
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("reloads after a successful commit and keeps the old interface locked until then", async () => {
    restore.mockResolvedValue({ ok: true, keyCount: 61, requiresReload: true });
    const { user, dialog } = await openRestore();
    await user.click(await dialog.findByRole("button", { name: "استعادة الآن" }));
    expect(await screen.findByText("تمت الاستعادة")).toBeInTheDocument();
    expect(dialog.getByLabelText("كلمة سر النسخة السحابية")).toBeDisabled();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(restore).toHaveBeenCalledTimes(1);
  });
});
