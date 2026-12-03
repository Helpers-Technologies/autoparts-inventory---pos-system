// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { ToastProvider } from "../../src/components/ui/Toast";
import { LanNetworkCard } from "../../src/features/lan/LanNetworkCard";
import type { LanStatusSnapshot } from "../../src/types/desktop";

vi.mock("../../src/store/AutoPartsProContext", () => ({
  useOptionalAutoPartsPro: () => ({
    branches: [
      { id: "br-main", name: "الفرع الرئيسي - مدينة نصر" },
      { id: "br-alex", name: "فرع الإسكندرية" },
    ],
  }),
}));

function makeStandaloneStatus(): LanStatusSnapshot {
  return {
    ok: true,
    mode: "standalone",
    host: {
      running: false,
      port: null,
      bindAddress: null,
      fingerprint: "",
      localAddresses: [],
      onlineCount: 0,
      terminals: [],
    },
    client: null,
  };
}

function makeHostStatus(): LanStatusSnapshot {
  return {
    ok: true,
    mode: "host",
    host: {
      running: true,
      port: 47845,
      bindAddress: "0.0.0.0",
      fingerprint: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
      localAddresses: ["192.168.1.25"],
      onlineCount: 1,
      terminals: [
        {
          id: "term-cashier-2",
          label: "كاشير 2",
          branchId: "br-main",
          createdAt: "2026-12-03T10:00:00.000Z",
          createdByUserId: "usr-1",
          lastSeenAt: "2026-12-03T10:05:00.000Z",
          lastUserId: "usr-2",
          lastUserName: "أحمد كاشير",
          revokedAt: null,
          status: "online",
        },
      ],
    },
    client: null,
  };
}

describe("LanNetworkCard component", () => {
  const originalDesktopApi = window.desktopAPI;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    window.desktopAPI = originalDesktopApi;
  });

  it("starts LAN Host, generates a single-use pairing token, and revokes a paired terminal", async () => {
    const startHost = vi.fn().mockResolvedValue(makeHostStatus());
    const createPairing = vi.fn().mockResolvedValue({
      ok: true,
      code: "AABBCC112233",
      pairingToken: "PFLAN.eyJ2IjoxLCJob3N0IjoiMTkyLjE2OC4xLjI1In0",
      host: "192.168.1.25",
      port: 47845,
      fingerprint: "a".repeat(64),
      branchId: "br-main",
      label: "كاشير 2",
      expiresAt: "2026-12-03T10:15:00.000Z",
    });
    const revokeTerminal = vi.fn().mockResolvedValue({ ok: true });
    const getStatus = vi
      .fn()
      .mockResolvedValueOnce(makeStandaloneStatus())
      .mockResolvedValue(makeHostStatus());

    window.desktopAPI = {
      platform: "electron",
      lan: {
        getStatus,
        startHost,
        stopHost: vi.fn().mockResolvedValue(makeStandaloneStatus()),
        createPairing,
        listTerminals: vi.fn().mockResolvedValue({ ok: true, terminals: [] }),
        revokeTerminal,
        pairTerminal: vi.fn(),
        disconnectClient: vi.fn(),
        reconnectClient: vi.fn(),
        onStatusChanged: () => () => {},
        onRemoteRevision: () => () => {},
      },
    } as unknown as Window["desktopAPI"];

    render(
      <ToastProvider>
        <LanNetworkCard isOwnerOverride />
      </ToastProvider>,
    );

    const startBtn = await screen.findByRole("button", { name: /تشغيل السيرفر المحلي/ });
    fireEvent.click(startBtn);

    await waitFor(() => expect(startHost).toHaveBeenCalledWith({ port: 47845 }));
    expect(await screen.findByText(/192\.168\.1\.25:47845/)).toBeInTheDocument();
    expect(screen.getByText("كاشير 2")).toBeInTheDocument();
    expect(screen.getByText(/فرع: الفرع الرئيسي - مدينة نصر/)).toBeInTheDocument();

    // Generate pairing token
    fireEvent.change(screen.getByPlaceholderText(/مثال: كاشير 2/), { target: { value: "كاشير المخزن" } });
    fireEvent.click(screen.getByRole("button", { name: /توليد كود ربط/ }));

    await waitFor(() =>
      expect(createPairing).toHaveBeenCalledWith({ label: "كاشير المخزن", branchId: "" }),
    );
    expect(await screen.findByTestId("lan-pairing-token-output")).toHaveTextContent(
      "PFLAN.eyJ2IjoxLCJob3N0IjoiMTkyLjE2OC4xLjI1In0",
    );

    // Revoke paired terminal via ConfirmDialog
    fireEvent.click(screen.getByRole("button", { name: "إلغاء الربط" }));
    const confirmBtn = await screen.findByRole("button", { name: /نعم، إلغاء الربط فورًا/ });
    fireEvent.click(confirmBtn);

    await waitFor(() => expect(revokeTerminal).toHaveBeenCalledWith("term-cashier-2"));
  });

  it("renders offline warning and revoked alert cleanly in client mode", async () => {
    const offlineStatus: LanStatusSnapshot = {
      ok: true,
      mode: "client",
      host: makeStandaloneStatus().host,
      client: {
        status: "offline",
        lastError: "lan_host_unreachable",
        lastRevision: 4,
        host: "192.168.1.25",
        port: 47845,
        terminalId: "term-1",
        label: "كاشير الاستقبال",
        branchId: "br-main",
        shopName: "معرض النور لقطع الغيار",
        fingerprint: "b".repeat(64),
      },
    };

    window.desktopAPI = {
      platform: "electron",
      lan: {
        getStatus: vi.fn().mockResolvedValue(offlineStatus),
        startHost: vi.fn(),
        stopHost: vi.fn(),
        createPairing: vi.fn(),
        listTerminals: vi.fn(),
        revokeTerminal: vi.fn(),
        pairTerminal: vi.fn(),
        disconnectClient: vi.fn().mockResolvedValue(makeStandaloneStatus()),
        reconnectClient: vi.fn().mockResolvedValue(offlineStatus),
        onStatusChanged: () => () => {},
        onRemoteRevision: () => () => {},
      },
    } as unknown as Window["desktopAPI"];

    render(
      <ToastProvider>
        <LanNetworkCard isOwnerOverride />
      </ToastProvider>,
    );

    expect(await screen.findByText(/متصل بالسيرفر الرئيسي: معرض النور لقطع الغيار/)).toBeInTheDocument();
    expect(screen.getByText(/انقطع الاتصال بالجهاز الرئيسي/)).toBeInTheDocument();
  });
});
