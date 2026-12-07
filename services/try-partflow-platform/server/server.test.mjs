import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "./index.js";
import { createDatabase } from "./db.js";

function makeHash(s) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

describe("Hostinger Trial Licensing & Funnel API", async () => {
  const tmpFile = path.join(os.tmpdir(), `pf-try-test-${Date.now()}.json`);
  const { app } = await createApp({ db: createDatabase({ localFilePath: tmpFile }) });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  it("registers lead, issues signed APTRL token, blocks exhausted reinstall, and responds from AI chat", async () => {
    // 1. Register lead on landing page
    const leadRes = await fetch(`${baseUrl}/api/leads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "أحمد محمود",
        phone: "01012345678",
        shopName: "سنتر النور لقطع الغيار",
        businessType: "قطع غيار ملاكي",
        deviceType: "desktop",
        utmSource: "facebook",
      }),
    });
    const leadData = await leadRes.json();
    assert.equal(leadRes.status, 200);
    assert.equal(leadData.ok, true);
    assert.match(leadData.trialCode, /^PF-TRY-/);

    // 2. Activate trial from PartFlow Desktop
    const stableCoreHash = makeHash("pc-hardware-001");
    const machineHash = makeHash("pc-machine-001");
    const actRes = await fetch(`${baseUrl}/api/trial/activate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        trialCode: leadData.trialCode,
        machineCode: "APW-1111-2222",
        machineHash,
        stableCoreHash,
        isVirtualMachine: false,
      }),
    });
    const actData = await actRes.json();
    assert.equal(actRes.status, 200);
    assert.equal(actData.ok, true);
    assert.ok(actData.token.startsWith("APTRL."));

    // 3. Report exhausted usage via Heartbeat (30/30 sales)
    const hbRes = await fetch(`${baseUrl}/api/trial/heartbeat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: actData.token,
        eventType: "usage_increment",
        highWaterUsage: { salesInvoices: 30, products: 22 },
        previewTier: "pro",
      }),
    });
    const hbData = await hbRes.json();
    assert.equal(hbRes.status, 200);
    assert.equal(hbData.status, "exhausted");
    assert.equal(hbData.serverHighWater.salesInvoices, 30);

    // 4. Uninstall & Reinstall attack on the SAME hardware -> BLOCKED (409)
    const reinstallRes = await fetch(`${baseUrl}/api/trial/activate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "اسم جديد وهمي",
        phone: "01199887766",
        shopName: "محل وهمي",
        machineCode: "APW-1111-2222",
        machineHash,
        stableCoreHash,
      }),
    });
    const reinstallData = await reinstallRes.json();
    assert.equal(reinstallRes.status, 409);
    assert.equal(reinstallData.error, "trial_already_used");

    // 5. Video-aware AI Chatbot matches vehicle catalog video
    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "هو فيه كتالوج سيارات وبدائل قطع؟" }),
    });
    const chatData = await chatRes.json();
    assert.equal(chatRes.status, 200);
    assert.equal(chatData.ok, true);
    assert.ok(chatData.videos.some((v) => v.featureKey === "vehicleCatalog"));
    assert.ok(chatData.whatsappUrl.includes("201118445625"));

    server.close();
    try { fs.unlinkSync(tmpFile); } catch {}
  });
});
