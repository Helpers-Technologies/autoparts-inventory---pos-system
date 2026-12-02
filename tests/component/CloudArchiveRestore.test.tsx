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
const status = vi.fn();
vi.mock("../../src/store/AppContext", () => ({
  useApp: () => ({ settings: seedSettings, currentUser: { id: "owner", role: "owner" },
    updateSettings: vi.fn(), exportBackup: vi.fn(), importBackup: vi.fn(), exportToExcel: vi.fn() }),
}));
vi.mock("../../src/store/CatalogContext", () => ({ useCatalog: () => ({ products: [], addProduct: vi.fn(), addCustomer: vi.fn() }) }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => ({ isEnabled: () => true }) }));

beforeEach(() => {
  vi.clearAllMocks();
  status.mockResolvedValue({ ok: true, featureLicensed: true, serviceAvailable: true, configured: true, lastArchivedAt: null, lastError: null });
  vi.stubGlobal("desktopAPI", { license: {
    getCloudArchiveStatus: status,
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
  await user.click(screen.getByRole("button", { name: "استعادة نسخة" }));
  await user.click(screen.getByRole("button", { name: "السحابة" }));
  const dialog = within(screen.getByRole("region", { name: "مساحة عمل الاستعادة" }));
  await user.click(await dialog.findByLabelText("كلمة سر النسخة السحابية"));
  await user.paste("owner archive secret");
  await user.click(dialog.getByRole("button", { name: "معاينة النسخة" }));
  return { user, dialog };
}

async function confirmRestore(user: ReturnType<typeof userEvent.setup>, panel: ReturnType<typeof within>) {
  await user.click(await panel.findByRole("button", { name: "متابعة للاستعادة" }));
  expect(restore).not.toHaveBeenCalled();
  const confirmation = within(screen.getByRole("dialog", { name: "تأكيد الاستعادة من السحابة" }));
  await user.click(confirmation.getByRole("button", { name: "استبدال كل البيانات" }));
}

describe("cloud restore workspace", () => {
  it("shows a dated network failure alongside the last successful cloud backup", async () => {
    status.mockResolvedValue({ ok: true, featureLicensed: true, serviceAvailable: true, configured: true,
      lastArchivedAt: "2026-11-12T14:00:00Z", lastError: { message: "fetch failed", at: "2026-11-13T15:00:00Z" } });
    renderWithProviders(<BackupAndRestorePage />);
    const summary = within(screen.getByRole("complementary", { name: "حالة النسخ" }));
    expect(await summary.findByText("فشلت آخر محاولة رفع")).toBeInTheDocument();
    expect(summary.getByText(/تعذّر الاتصال بخدمة النسخ السحابي/)).toBeInTheDocument();
    const date = new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" });
    expect(summary.getByText(date.format(Date.parse("2026-11-12T14:00:00Z")))).toBeInTheDocument();
    expect(summary.getByText(date.format(Date.parse("2026-11-13T15:00:00Z")))).toBeInTheDocument();
    expect(summary.queryByText("fetch failed")).not.toBeInTheDocument();
  });
  it("explains invalid archives at preview without offering a destructive restore", async () => {
    preview.mockResolvedValue({ ok: false, error: "incomplete_archive" });
    const { dialog } = await openRestore();
    expect(await dialog.findByText(/النسخة السحابية غير مكتملة/)).toBeInTheDocument();
    expect(dialog.queryByRole("button", { name: "متابعة للاستعادة" })).not.toBeInTheDocument();
    expect(restore).not.toHaveBeenCalled();
  });

  it("clears the ready message on failure and shows the specific reason", async () => {
    restore.mockResolvedValue({ ok: false, error: "branch_activation_required" });
    const { user, dialog } = await openRestore();
    await confirmRestore(user, dialog);
    expect(await dialog.findByText(/فروع أكثر من المسموح/)).toBeInTheDocument();
    expect(dialog.queryByText("مجموعات البيانات")).not.toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    expect(restore).toHaveBeenCalledWith("owner archive secret");
  });

  it("requires a fresh preview when the passphrase changes", async () => {
    const { user, dialog } = await openRestore();
    await dialog.findByRole("button", { name: "متابعة للاستعادة" });
    await user.click(dialog.getByLabelText("كلمة سر النسخة السحابية"));
    await user.paste("changed");
    expect(dialog.queryByRole("button", { name: "متابعة للاستعادة" })).not.toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "معاينة النسخة" })).toBeEnabled();
    expect(restore).not.toHaveBeenCalled();
  });

  it("recovers from rejected IPC calls instead of leaving controls busy", async () => {
    preview.mockRejectedValue(new Error("IPC disconnected"));
    const { dialog } = await openRestore();
    expect(await dialog.findByText(/تعذّر الاتصال بخدمة النسخ السحابي/)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "معاينة النسخة" })).toBeEnabled();
  });

  it("handles an uncertain restore response without claiming success or reloading", async () => {
    restore.mockRejectedValue(new Error("IPC disconnected after request"));
    const { user, dialog } = await openRestore();
    await confirmRestore(user, dialog);
    expect(await dialog.findByText(/تعذّر تأكيد نتيجة الاستعادة/)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "معاينة النسخة" })).toBeEnabled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("blocks editing and duplicate restore requests while committing", async () => {
    let finish!: (value: { ok: false; error: string }) => void;
    restore.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { user, dialog } = await openRestore();
    await confirmRestore(user, dialog);
    expect(dialog.getByLabelText("كلمة سر النسخة السحابية")).toBeDisabled();
    expect(dialog.getByRole("button", { name: "متابعة للاستعادة" })).toBeDisabled();
    expect(dialog.getByRole("button", { name: "ملف محلي" })).toBeDisabled();
    finish({ ok: false, error: "restore_failed" });
    await waitFor(() => expect(dialog.getByLabelText("كلمة سر النسخة السحابية")).toBeEnabled());
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("reloads after a successful commit and keeps the old interface locked until then", async () => {
    restore.mockResolvedValue({ ok: true, keyCount: 61, requiresReload: true });
    const { user, dialog } = await openRestore();
    await confirmRestore(user, dialog);
    expect(await screen.findByText(/تمت الاستعادة/)).toBeInTheDocument();
    expect(dialog.getByLabelText("كلمة سر النسخة السحابية")).toBeDisabled();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(restore).toHaveBeenCalledTimes(1);
  });
});
