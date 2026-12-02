// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { AppLayout } from "../../src/components/layout/AppLayout";
import { ToastProvider } from "../../src/components/ui/Toast";

vi.mock("../../src/store/AuthContext", () => ({ useAuth: () => ({
  isLocked: false, lockSession: vi.fn(),
  licenseStatus: { state: "active", machineCode: "DEVICE-123", license: { subscriptionExpiresAt: "2026-10-19T00:00:00Z" } },
}) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: { companyNameAr: "محل الاختبار", idleLockMinutes: 0 } }) }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => ({ isEnabled: () => false }) }));
vi.mock("../../src/lib/useLicenseTiming", () => ({ useLicenseTiming: () => ({ subscriptionRemainingDays: 5 }) }));
vi.mock("../../src/lib/storage", () => ({ lsGet: (_key: string, fallback: unknown) => fallback, lsSet: vi.fn() }));
vi.mock("../../src/features/mobile/useMobileStockOps", () => ({ useMobileStockOps: vi.fn() }));
vi.mock("../../src/components/layout/Sidebar", () => ({ Sidebar: () => null }));
vi.mock("../../src/components/layout/Topbar", () => ({ Topbar: () => null }));
vi.mock("../../src/components/GlobalSearch", () => ({ GlobalSearch: () => null }));
vi.mock("../../src/components/WhatsNewDialog", () => ({ WhatsNewDialog: () => null }));
vi.mock("../../src/components/updates/UpdateBanner", () => ({ UpdateBanner: () => null }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function CurrentPage() {
  return <div data-testid="current-route">{useLocation().pathname}</div>;
}
function openRenewal() {
  render(<MemoryRouter initialEntries={["/inventory"]}><ToastProvider><AppLayout><CurrentPage /></AppLayout></ToastProvider></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "تجديد الآن" }));
}

it("opens renewal instructions without navigating to settings and can close them", () => {
  openRenewal();
  expect(screen.getByRole("dialog", { name: "تجديد اشتراك النظام" })).toBeInTheDocument();
  expect(screen.getByTestId("current-route")).toHaveTextContent("/inventory");
  expect(screen.getByText(/بعد استلام سيريال التجديد/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "لاحقًا" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("opens the support conversation only on contact, with a prefilled renewal request", () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  openRenewal();
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "تواصل على واتساب للتجديد" }));
  const url = new URL(open.mock.calls[0][0] as string);
  expect(url.origin + url.pathname).toBe("https://wa.me/201118445625");
  expect(url.searchParams.get("text")).toContain("محل الاختبار");
  expect(url.searchParams.get("text")).toContain("DEVICE-123");
  expect(url.searchParams.get("text")).toContain("المتبقي في الاشتراك: 5 يوم");
  expect(screen.getByTestId("current-route")).toHaveTextContent("/inventory");
});

it("copies the machine code and reports clipboard failures without losing the dialog", async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("denied"));
  vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
  openRenewal();
  fireEvent.click(screen.getByRole("button", { name: "نسخ كود الجهاز" }));
  await waitFor(() => expect(screen.getByText("تم نسخ كود الجهاز")).toBeInTheDocument());
  expect(writeText).toHaveBeenCalledWith("DEVICE-123");
  fireEvent.click(screen.getByRole("button", { name: "نسخ كود الجهاز" }));
  await waitFor(() => expect(screen.getByText("تعذر نسخ كود الجهاز")).toBeInTheDocument());
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});
