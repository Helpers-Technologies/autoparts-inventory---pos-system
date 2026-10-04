// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../helpers/render";
import { AppLayout } from "../../src/components/layout/AppLayout";
import { LicenseAndUpdatesPage } from "../../src/pages/LicenseAndUpdatesPage";
import type { LicenseStatus } from "../../src/types";

let status: LicenseStatus;
vi.mock("../../src/store/AppContext", () => ({ useApp: () => ({ licenseStatus: status, currentUser: null, activateLicense: vi.fn() }) }));
vi.mock("../../src/store/AuthContext", () => ({ useAuth: () => ({ licenseStatus: status, isLocked: false, lockSession: vi.fn() }) }));
vi.mock("../../src/store/SettingsContext", () => ({ useSettings: () => ({ settings: { idleLockMinutes: 0 } }) }));
vi.mock("../../src/lib/useFeatures", () => ({ useFeatures: () => ({ isEnabled: () => false }) }));
vi.mock("../../src/features/mobile/useMobileStockOps", () => ({ useMobileStockOps: () => {} }));
vi.mock("../../src/components/layout/Sidebar", () => ({ Sidebar: () => null }));
vi.mock("../../src/components/layout/Topbar", () => ({ Topbar: () => null }));
vi.mock("../../src/components/GlobalSearch", () => ({ GlobalSearch: () => null }));
vi.mock("../../src/components/WhatsNewDialog", () => ({ WhatsNewDialog: () => null }));
vi.mock("../../src/components/updates/UpdateBanner", () => ({ UpdateBanner: () => null }));
vi.mock("../../src/components/updates/UpdateSettingsCard", () => ({ UpdateSettingsCard: () => null }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-04T00:00:00Z"));
  localStorage.clear();
  status = { state: "active", machineCode: "TEST", machineHash: "TEST", license: {
    licenseId: "test", machineHash: "TEST", signature: "test", issuedAt: "2026-09-28T00:00:00Z",
    subscriptionType: "limited", subscriptionStartDate: "2026-09-28T00:00:00Z", subscriptionExpiresAt: "2026-10-05T00:00:00Z",
    warrantyStartDate: null, warrantyExpiresAt: null,
  } };
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });
const content = () => <AppLayout><LicenseAndUpdatesPage /></AppLayout>;

describe("licence page and renewal reminder", () => {
  it("shows the same one day in the reminder and card, and a seven-day duration", () => {
    renderWithProviders(content());
    expect(screen.getByText(/اشتراكك ينتهي خلال 1 يوم/)).toBeInTheDocument();
    expect(screen.getByText("1 يوم")).toBeInTheDocument();
    expect(screen.getByText("7 يوم")).toBeInTheDocument();
    expect(screen.queryByText("24 يوم")).not.toBeInTheDocument();
    expect(screen.queryByText("1 شهر")).not.toBeInTheDocument();
  });

  it("shows 24 remaining days and no urgent reminder for a signed expiry 24 days away", () => {
    status.license!.subscriptionExpiresAt = "2026-10-28T00:00:00Z";
    renderWithProviders(content());
    expect(screen.getByText("24 يوم")).toBeInTheDocument();
    expect(screen.getByText("30 يوم")).toBeInTheDocument();
    expect(screen.queryByText(/اشتراكك ينتهي/)).not.toBeInTheDocument();
  });

  it("updates both counters together at a day boundary without reopening the page", () => {
    vi.setSystemTime(new Date("2026-10-03T23:59:30Z"));
    renderWithProviders(content());
    expect(screen.getByText(/اشتراكك ينتهي خلال 2 يوم/)).toBeInTheDocument();
    expect(screen.getByText("2 يوم")).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(60000); });
    expect(screen.getByText(/اشتراكك ينتهي خلال 1 يوم/)).toBeInTheDocument();
    expect(screen.getByText("1 يوم")).toBeInTheDocument();
  });

  it("updates immediately on renewal and when returning from sleep", () => {
    const view = renderWithProviders(content());
    status = { ...status, license: { ...status.license!, subscriptionExpiresAt: "2026-10-28T00:00:00Z" } };
    view.rerender(content());
    expect(screen.getByText("24 يوم")).toBeInTheDocument();
    expect(screen.queryByText(/اشتراكك ينتهي/)).not.toBeInTheDocument();
    vi.setSystemTime(new Date("2026-10-27T12:00:00Z"));
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(screen.getByText(/اشتراكك ينتهي خلال 1 يوم/)).toBeInTheDocument();
    expect(screen.getByText("1 يوم")).toBeInTheDocument();
  });

  it("includes the same signed day counts in renewal requests", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    renderWithProviders(content());
    fireEvent.click(screen.getByRole("button", { name: /إدارة الاشتراك/ }));
    fireEvent.click(screen.getByRole("button", { name: /إرسال الطلب عبر واتساب/ }));
    const message = new URL(String(open.mock.calls[0][0])).searchParams.get("text");
    expect(message).toContain("مدة الاشتراك: 7 يوم");
    expect(message).toContain("المتبقي في الاشتراك: 1 يوم");
  });
});
