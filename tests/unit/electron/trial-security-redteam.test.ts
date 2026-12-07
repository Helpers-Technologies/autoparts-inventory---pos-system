import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import {
  DEFAULT_TRIAL_QUOTAS,
  DEMO_SANDBOX_MAX_WRITES,
  TOUR_COMPLETION_SALES_BONUS,
  TRIAL_TIER_FEATURES,
  signTrialPayload,
  evaluateTrial,
  checkTrialBatchWrite,
  emptyUsage,
} from "../../../electron/trial-core.cjs";
import {
  createAnchorStore,
  sealAnchorPayload,
  unsealAnchorPayload,
} from "../../../electron/trial-anchors.cjs";
import {
  evaluateLicense,
  licenseSchema,
} from "../../../electron/license-core.cjs";

function makeKeypair() {
  return crypto.generateKeyPairSync("ed25519");
}

function makeHash(seed: string) {
  return crypto.createHash("sha256").update(seed).digest("hex");
}

function makeSignedTrial(
  privKey: crypto.KeyObject,
  overrides: Partial<Record<string, unknown>> = {},
) {
  const now = new Date("2026-12-07T12:00:00.000Z");
  const expires = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
  return signTrialPayload(
    {
      trialId: "TRL-2026-001",
      purpose: "partflow_trial",
      trialCode: "PF-TRY-8842",
      machineHash: makeHash("machine-A"),
      stableCoreHash: makeHash("stable-core-A"),
      quotas: { ...DEFAULT_TRIAL_QUOTAS },
      issuedAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      ...overrides,
    },
    privKey,
  );
}

describe("PartFlow Trial Security — Red-Team Verification Suite (T1–T8)", () => {
  it("T1: binds APTRL token strictly to machineHash / stableCoreHash (uninstall/clone defense)", () => {
    const { publicKey, privateKey } = makeKeypair();
    const token = makeSignedTrial(privateKey);
    const now = new Date("2026-12-08T12:00:00.000Z");

    // Same machine -> active
    const ok = evaluateTrial(token, {
      publicKey,
      isMachineHashAccepted: (h: string) => h === makeHash("machine-A"),
      currentStableCoreHash: makeHash("stable-core-A"),
      dbUsage: emptyUsage(),
      externalAnchorUsage: emptyUsage(),
      now,
    });
    expect(ok.active).toBe(true);
    expect(ok.state).toBe("trial_active");
    expect(ok.readOnly).toBe(false);

    // Different machine (copied token to another PC) -> machine_mismatch
    const cloned = evaluateTrial(token, {
      publicKey,
      isMachineHashAccepted: () => false,
      currentStableCoreHash: makeHash("stable-core-B"),
      dbUsage: emptyUsage(),
      externalAnchorUsage: emptyUsage(),
      now,
    });
    expect(cloned.active).toBe(false);
    expect(cloned.state).toBe("machine_mismatch");
  });

  it("T2: defeats Snapshot / AppData Copy-Paste attack via 3-Anchor HMAC monotonic high-water", () => {
    const { publicKey, privateKey } = makeKeypair();
    const stableCore = makeHash("stable-core-A");
    const token = makeSignedTrial(privateKey, { stableCoreHash: stableCore });
    const now = new Date("2026-12-08T12:00:00.000Z");

    // In-memory 3 anchors: SQLite (db), Registry (reg), Secondary file (file)
    const dbMap = new Map<string, string>();
    let regBlob: string | null = null;
    let fileBlob: string | null = null;

    const store = createAnchorStore({
      stableCoreHash: stableCore,
      storageGet: (k: string) => dbMap.get(k) ?? null,
      storageSet: (k: string, v: string) => {
        dbMap.set(k, v);
      },
      readRegistry: () => regBlob,
      writeRegistry: (b: string) => {
        regBlob = b;
        return true;
      },
      readSecondaryFile: () => fileBlob,
      writeSecondaryFile: (b: string) => {
        fileBlob = b;
        return true;
      },
    });

    // Step 1: User reaches 2 sales and snapshots %APPDATA% (dbMap)
    store.writeMonotonic("TRL-2026-001", { ...emptyUsage(), salesInvoices: 2 }, null, now);
    const appDataSnapshot = new Map(dbMap);

    // Step 2: User consumes all 30/30 sales
    store.writeMonotonic("TRL-2026-001", { ...emptyUsage(), salesInvoices: 30 }, null, now);

    // Step 3: Attacker wipes %APPDATA% and pastes old snapshot (salesInvoices = 2)
    dbMap.clear();
    for (const [k, v] of appDataSnapshot.entries()) dbMap.set(k, v);

    const anchors = store.readAll("TRL-2026-001");
    expect(anchors.rollbackDetected).toBe(true);
    expect(anchors.dbUsage.salesInvoices).toBe(2);
    expect(anchors.externalUsage.salesInvoices).toBe(30);
    expect(anchors.mergedUsage.salesInvoices).toBe(30);

    const evaluated = evaluateTrial(token, {
      publicKey,
      isMachineHashAccepted: () => true,
      currentStableCoreHash: stableCore,
      dbUsage: anchors.dbUsage,
      externalAnchorUsage: anchors.externalUsage,
      now,
    });
    expect(evaluated.tamperDetected).toBe(true);
    expect(evaluated.state).toBe("trial_exhausted");
    expect(evaluated.readOnly).toBe(true);
    expect(evaluated.usage.salesInvoices).toBe(30);

    // Attempt to create another invoice -> BLOCKED
    const gate = checkTrialBatchWrite(evaluated, { salesInvoices: 1 });
    expect(gate.allowed).toBe(false);
    expect(gate.code).toBe("TRIAL_QUOTA_EXCEEDED");
  });

  it("T2b: rejects hand-tampered Registry or LocalAppData anchor blobs (HMAC bound to stableCore)", () => {
    const stableCore = makeHash("stable-core-A");
    const valid = sealAnchorPayload({ salesInvoices: 25 }, "TRL-1", stableCore);
    expect(unsealAnchorPayload(valid, "TRL-1", stableCore)?.usage.salesInvoices).toBe(25);

    // Attacker decodes base64url, sets salesInvoices=0, re-encodes without MAC key
    const raw = JSON.parse(Buffer.from(valid, "base64url").toString("utf8"));
    raw.usage.salesInvoices = 0;
    const forged = Buffer.from(JSON.stringify(raw), "utf8").toString("base64url");
    expect(unsealAnchorPayload(forged, "TRL-1", stableCore)).toBeNull();
  });

  it("T3: serverHighWater overrides wiped local anchors on reconnect/reinstall", () => {
    const { publicKey, privateKey } = makeKeypair();
    const token = makeSignedTrial(privateKey);
    const evaluated = evaluateTrial(token, {
      publicKey,
      isMachineHashAccepted: () => true,
      currentStableCoreHash: makeHash("stable-core-A"),
      dbUsage: emptyUsage(),
      externalAnchorUsage: emptyUsage(),
      serverHighWaterUsage: { salesInvoices: 30, products: 42 },
      now: new Date("2026-12-08T12:00:00.000Z"),
    });
    expect(evaluated.state).toBe("trial_exhausted");
    expect(evaluated.readOnly).toBe(true);
    expect(evaluated.usage.salesInvoices).toBe(30);
    expect(evaluated.usage.products).toBe(42);
  });

  it("T4: Demo Sandbox isolates quota (0 impact on real usage) and caps writes to prevent free POS abuse", () => {
    const { publicKey, privateKey } = makeKeypair();
    const token = makeSignedTrial(privateKey);
    const evaluated = evaluateTrial(token, {
      publicKey,
      isMachineHashAccepted: () => true,
      currentStableCoreHash: makeHash("stable-core-A"),
      dbUsage: { salesInvoices: 30 }, // even if real trial is exhausted, demo sandbox stays browsable
      externalAnchorUsage: emptyUsage(),
      workspaceMode: "demo",
      now: new Date("2026-12-08T12:00:00.000Z"),
    });

    // Writes 1..DEMO_SANDBOX_MAX_WRITES allowed with ZERO increment to real usage
    const okWrite = checkTrialBatchWrite(evaluated, { salesInvoices: 1 }, DEMO_SANDBOX_MAX_WRITES - 1);
    expect(okWrite.allowed).toBe(true);
    expect(okWrite.increments.salesInvoices).toBe(0);
    expect(okWrite.demoWritesDelta).toBe(1);

    // Write #6 blocked until user clicks Reset Demo Sandbox
    const blockedWrite = checkTrialBatchWrite(evaluated, { salesInvoices: 1 }, DEMO_SANDBOX_MAX_WRITES);
    expect(blockedWrite.allowed).toBe(false);
    expect(blockedWrite.code).toBe("DEMO_SANDBOX_RESET_REQUIRED");
  });

  it("T5: APTRL trial token CANNOT be replayed as a production APLIC license token", () => {
    const trialKeys = makeKeypair();
    const prodKeys = makeKeypair();
    const trialToken = makeSignedTrial(trialKeys.privateKey);

    const asProd = evaluateLicense(trialToken, {
      publicKey: [prodKeys.publicKey, trialKeys.publicKey], // even if someone passed both keys!
      schema: licenseSchema,
      isMachineHashAccepted: () => true,
      storageGet: () => null,
      storageSet: () => {},
      buildStatus: (state: string, extra: Record<string, unknown> = {}) => ({ state, ...extra }),
    });
    expect(asProd.state).toBe("inactive");
  });

  it("T6: detects backward Windows clock rollback (>24h)", () => {
    const { publicKey, privateKey } = makeKeypair();
    const token = makeSignedTrial(privateKey);
    const evaluated = evaluateTrial(token, {
      publicKey,
      isMachineHashAccepted: () => true,
      currentStableCoreHash: makeHash("stable-core-A"),
      dbUsage: emptyUsage(),
      externalAnchorUsage: emptyUsage(),
      lastSeenRaw: "2026-12-15T12:00:00.000Z",
      now: new Date("2026-12-13T00:00:00.000Z"), // rolled back 60 hours
    });
    expect(evaluated.active).toBe(false);
    expect(evaluated.state).toBe("clock_tampered");
  });

  it("T7 & T8: enforces per-resource quotas, Guided Tour +5 bonus, and 4-tier feature simulation", () => {
    const { publicKey, privateKey } = makeKeypair();
    const token = makeSignedTrial(privateKey);
    const now = new Date("2026-12-08T12:00:00.000Z");

    // At 30/30 without tour bonus -> exhausted
    const atCap = evaluateTrial(token, {
      publicKey,
      isMachineHashAccepted: () => true,
      currentStableCoreHash: makeHash("stable-core-A"),
      dbUsage: { salesInvoices: 30 },
      externalAnchorUsage: emptyUsage(),
      tourBonusClaimed: false,
      previewTier: "starter",
      now,
    });
    expect(atCap.state).toBe("trial_exhausted");
    expect(atCap.syntheticLicense.features).toEqual([...TRIAL_TIER_FEATURES.starter]);

    // After claiming Tour Bonus (+5) -> 30/35 active again!
    const withBonus = evaluateTrial(token, {
      publicKey,
      isMachineHashAccepted: () => true,
      currentStableCoreHash: makeHash("stable-core-A"),
      dbUsage: { salesInvoices: 30 },
      externalAnchorUsage: emptyUsage(),
      tourBonusClaimed: true,
      previewTier: "business",
      now,
    });
    expect(withBonus.state).toBe("trial_active");
    expect(withBonus.quotas.salesInvoices).toBe(DEFAULT_TRIAL_QUOTAS.salesInvoices + TOUR_COMPLETION_SALES_BONUS);
    expect(withBonus.syntheticLicense.features).toContain("bostaIntegration");
    expect(withBonus.syntheticLicense.features).not.toContain("mobileCompanion");

    // Bulk product import exceeding 60 products -> blocked
    const bulkBlocked = checkTrialBatchWrite(withBonus, { products: 61 });
    expect(bulkBlocked.allowed).toBe(false);
    expect(bulkBlocked.resource).toBe("products");
  });
});
