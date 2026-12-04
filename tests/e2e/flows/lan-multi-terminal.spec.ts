/**
 * E2E-LAN-001  Real two-instance Electron LAN Multi-Terminal flow (ADR 001):
 *   1. Launch Host Electron instance on isolated temp SQLCipher DB → create Owner.
 *   2. Navigate Host to /integrations → start LAN Host on ephemeral port → generate PFLAN. pairing token.
 *   3. Launch Client Terminal Electron instance on separate isolated temp DB & config.
 *   4. Pair Client Terminal with Host using the PFLAN. token (over TLS-pinned HTTPS) and log in
 *      with Host's owner credentials — verifying Topbar LAN pill ("نقطة بيع • متصل") and Host data sync.
 *   5. Revoke Client Terminal from Host → verify Client immediately receives revocation state ("تم إلغاء الربط")
 *      and subsequent remote calls are blocked with terminal_revoked.
 */
import { test, expect } from "@playwright/test";
import {
  authenticatedShellMarker,
  closeElectron,
  dismissWhatsNewIfPresent,
  launchElectron,
} from "../../helpers/electron-app";
import { FirstRunScreen } from "../screens/FirstRunScreen";
import { LoginScreen } from "../screens/LoginScreen";

const OWNER_USERNAME = "lan_owner";
const OWNER_PASSWORD = "Owner!Lan2026";

test("E2E-LAN-001: real Host + Client Electron pairing, TLS sync, and immediate revocation", async () => {
  test.setTimeout(120_000);

  const hostHandle = await launchElectron({ isolatedProfile: true });
  let clientHandle: Awaited<ReturnType<typeof launchElectron>> | null = null;

  try {
    const hostWin = hostHandle.window;

    // ── 1. Host First-Run Setup as Owner ──────────────────────────────────
    const setup = new FirstRunScreen(hostWin);
    await expect(setup.heading()).toBeVisible();
    await setup.createOwner(OWNER_USERNAME, OWNER_PASSWORD);
    await expect(authenticatedShellMarker(hostWin)).toBeVisible();
    await dismissWhatsNewIfPresent(hostWin);

    // ── 2. Start LAN Host on an ephemeral localhost port & create pairing ─
    const startRes = await hostWin.evaluate(async () => {
      return window.desktopAPI!.lan!.startHost({ port: 0, bindAddress: "127.0.0.1" });
    });
    expect(startRes.ok).toBe(true);
    expect(startRes.mode).toBe("host");
    expect(startRes.host.running).toBe(true);
    expect(startRes.host.port).toBeGreaterThan(0);

    // Verify Topbar on Host shows active LAN Host pill
    await expect(hostWin.getByTestId("topbar-lan-pill")).toContainText("سيرفر محلي");

    const pairingRes = await hostWin.evaluate(async () => {
      return window.desktopAPI!.lan!.createPairing({
        label: "كاشير اختبار E2E",
        advertiseHost: "127.0.0.1",
      });
    });
    expect(pairingRes.ok).toBe(true);
    expect(pairingRes.pairingToken).toMatch(/^PFLAN\./);

    // ── 3. Launch 2nd independent Electron instance (Client Terminal) ─────
    clientHandle = await launchElectron({ isolatedProfile: true });
    const clientWin = clientHandle.window;

    // Pair the 2nd Electron instance with the Host over TLS-pinned HTTPS
    const pairResult = await clientWin.evaluate(async (token: string) => {
      return window.desktopAPI!.lan!.pairTerminal({
        pairingToken: token,
        label: "كاشير اختبار E2E",
      });
    }, pairingRes.pairingToken!);
    expect(pairResult.ok).toBe(true);
    expect(pairResult.mode).toBe("client");

    // Reload Client window so it boots cleanly against Host's owner & license
    await clientWin.reload({ waitUntil: "domcontentloaded" });

    // Client should see Host's LoginPage (NOT FirstRunSetupPage!) because setup:has-owner proxies to Host
    const clientLogin = new LoginScreen(clientWin);
    await expect(clientLogin.usernameInput()).toBeVisible({ timeout: 20_000 });
    await clientLogin.loginAs(OWNER_USERNAME, OWNER_PASSWORD);
    await expect(authenticatedShellMarker(clientWin)).toBeVisible({ timeout: 20_000 });
    await dismissWhatsNewIfPresent(clientWin);

    // Client Topbar pill confirms live connected LAN terminal state
    await expect(clientWin.getByTestId("topbar-lan-pill")).toContainText("نقطة بيع • متصل", { timeout: 15_000 });

    // Host should now see 1 online paired terminal
    const hostList = await hostWin.evaluate(async () => window.desktopAPI!.lan!.listTerminals());
    expect(hostList.ok).toBe(true);
    expect(hostList.terminals?.length).toBe(1);
    const terminalId = hostList.terminals![0].id;
    expect(hostList.terminals![0].status).toBe("online");

      const port = startRes.host.port!;
    expect((await hostWin.evaluate(() => window.desktopAPI!.lan!.stopHost())).ok).toBe(true);
    await expect(clientWin.getByTestId("topbar-lan-pill")).toContainText("غير متصل بالرئيسي");
    expect((await hostWin.evaluate((serverPort) =>
      window.desktopAPI!.lan!.startHost({ port: serverPort, bindAddress: "127.0.0.1" }), port)).ok).toBe(true);
    const unlock = clientWin.getByRole("button", { name: "فتح الجلسة" });
    await expect(unlock).toBeVisible({ timeout: 20_000 });
    await clientWin.locator('input[autocomplete="username"]').fill(OWNER_USERNAME);
    await clientWin.locator('input[autocomplete="current-password"]').fill(OWNER_PASSWORD);
    await unlock.click();
    await expect(unlock).toBeHidden();
    await expect(clientWin.getByTestId("topbar-lan-pill")).toContainText("نقطة بيع • متصل");
    await expect.poll(() => clientWin.evaluate(async () => (await window.desktopAPI!.auth.getSession()).ok)).toBe(true);

  // ── 4. Revoke Terminal from Host → Client immediately revoked ─────────
    const revokeRes = await hostWin.evaluate(async (id: string) => {
      return window.desktopAPI!.lan!.revokeTerminal(id);
    }, terminalId);
    expect(revokeRes.ok).toBe(true);

    // Client Topbar pill flips to "تم إلغاء الربط" via live SSE revocation push
    await expect(clientWin.getByTestId("topbar-lan-pill")).toContainText("تم إلغاء الربط", { timeout: 10_000 });

    // Subsequent storage call from revoked client fails with terminal_revoked
    const afterRevokeErr = await clientWin.evaluate(async () => {
      try {
        await window.desktopAPI!.storage.getBatch();
        return "unexpected_success";
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    });
    expect(afterRevokeErr).toContain("terminal_revoked");
  } finally {
    if (clientHandle) await closeElectron(clientHandle);
    await closeElectron(hostHandle);
  }
});
