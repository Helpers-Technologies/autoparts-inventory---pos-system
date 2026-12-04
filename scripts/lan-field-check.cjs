"use strict";

const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline/promises");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require("playwright-core");

const sampleCount = 20;
const unitPrice = 100;
const branchId = "branch_main";
const productId = "lan-field-unit";
const customerId = "lan-field-customer";
const prefix = "autoparts_inventory_v1::";
const expectedHashes = {
  "PartFlow.exe": "02eb69e2068f1ca52fc33cb9f85972f11dab247be471ceafda2386696306f787",
  "resources/app.asar": "db92cdcfc8681de061b53f5422cb059413d129e80bc6b3f28c4dacb42d86f251",
};
const hash = value => createHash("sha256").update(value).digest("hex");

async function poll(operation, timeout, message) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await operation();
    if (result) return result;
    await delay(250);
  }
  throw new Error(message);
}

async function debuggingPort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", resolve);
  });
  const { port } = socket.address();
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}

async function runPackaged(exe, role, run) {
  for (const [member, expected] of Object.entries(expectedHashes)) {
    const file = member === "PartFlow.exe" ? exe : path.join(path.dirname(exe), member);
    assert.equal(hash(fs.readFileSync(file)), expected, `Unexpected rc.22 payload for ${member}`);
  }
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `partflow-lan-field-${role}-`));
  const port = await debuggingPort();
  const endpoint = `http://127.0.0.1:${port}`;
  const child = spawn(exe, [
    `--user-data-dir=${profile}`, "--remote-debugging-address=127.0.0.1", `--remote-debugging-port=${port}`,
  ], { windowsHide: true, stdio: "ignore" });
  let startupError;
  child.on("error", error => { startupError = error; });
  try {
    await poll(async () => {
      if (startupError || child.exitCode !== null) throw startupError || new Error("PartFlow exited on startup.");
      return (await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(3000) }).catch(() => null))?.ok;
    }, 60000, "The isolated PartFlow window did not open.");
    const browser = await chromium.connectOverCDP(endpoint, { timeout: 10000 });
    const page = await poll(() => browser.contexts()[0]?.pages()[0], 10000, "No renderer page found.");
    await page.waitForFunction(() => !!window.desktopAPI?.lan, null, { timeout: 30000 });
    await poll(() => fs.existsSync(path.join(profile, "autoparts-inventory.secure.sqlite")),
      60000, "The database was not created in the isolated profile.");
    await run(page, browser, profile);
  } finally {
    if (child.pid && child.exitCode === null) {
      try {
        execFileSync("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" });
      } catch {
        child.kill();
      }
    }
  }
}

async function identity(page, runId) {
  const machine = await page.evaluate(() => window.desktopAPI.license.getMachineCode());
  assert.match(machine, /^APW-[0-9A-F-]+$/);
  return hash(runId + ":" + machine);
}

function save(role, receipt) {
  const filename = path.resolve(`lan-field-${receipt.runId}-${role}.json`);
  fs.writeFileSync(filename, JSON.stringify({ role, ...receipt }, null, 2) + "\n", { flag: "wx" });
  console.log(filename);
}

async function question(prompt) {
  const input = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await input.question(prompt);
  } finally {
    input.close();
  }
}

const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
const decode = code => JSON.parse(Buffer.from(code.trim(), "base64url").toString("utf8"));
const validRunId = value => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

async function project(page) {
  await page.evaluate(() => window.desktopAPI.projection.start());
  await poll(async () => {
    const status = await page.evaluate(() => window.desktopAPI.projection.getStatus());
    assert.notEqual(status.state, "FAILED", status.errorCode);
    return ["COMPLETE", "NOT_REQUIRED"].includes(status.state);
  }, 60000, "The host projection did not complete.");
}

async function prepareOwner(page, credentials) {
  console.log("Activate the disposable host window with a test license.");
  await poll(async () => (await page.evaluate(() => window.desktopAPI.license.getStatus())).state === "active",
    300000, "The host was not activated.");
  const created = await page.evaluate(({ username, password }) =>
    window.desktopAPI.setup.createOwner(username, password, true), credentials);
  assert.equal(created.ok, true, created.error);
  await project(page);
}

async function pairAsOwner(page, handoff) {
  const { runId, pairingToken, username, password } = handoff;
  assert.ok(validRunId(runId));
  assert.match(pairingToken, /^PFLAN\./);
  const paired = await page.evaluate(token => window.desktopAPI.lan.pairTerminal({ pairingToken: token }), pairingToken);
  assert.equal(paired.ok, true, paired.error);
  const status = await poll(async () => {
    const { client } = await page.evaluate(() => window.desktopAPI.lan.getStatus());
    return client?.status === "connected" ? client : null;
  }, 20000, "The terminal did not connect.");
  const login = await page.evaluate(({ username, password }) => window.desktopAPI.auth.login(username, password), { username, password });
  assert.equal(login.ok, true, login.error);
  assert.equal(login.user.branchId, branchId);
  return status.host;
}

async function startAndPair(page, address, port, handoff) {
  const started = await page.evaluate(args => window.desktopAPI.lan.startHost(args), { port, bindAddress: address });
  assert.equal(started.ok, true, started.error);
  const pairing = await page.evaluate(args => window.desktopAPI.lan.createPairing(args),
    { label: "LAN field terminal", branchId, advertiseHost: address });
  assert.equal(pairing.ok, true, pairing.error);
  console.log("Paste this disposable handoff into the terminal script prompt. Keep it out of the evidence files.");
  console.log(encode({ ...handoff, pairingToken: pairing.pairingToken }));
}

async function openBackupPage(page, credentials) {
  await page.reload();
  const logout = page.getByRole("button", { name: "تسجيل الخروج", exact: true }).first();
  const login = page.locator('form input[autocomplete="username"]').first();
  await login.or(logout).first().waitFor({ state: "visible", timeout: 40000 });
  if (await login.isVisible()) {
    await login.fill(credentials.username);
    await page.locator('input[autocomplete="current-password"]').first().fill(credentials.password);
    await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  }
  await logout.waitFor({ state: "visible", timeout: 40000 });
  await page.getByRole("button", { name: "تمام، فهمت", exact: true }).first()
    .evaluate(button => button.click(), undefined, { timeout: 1500 }).catch(() => {});
  await page.evaluate(() => { location.hash = "/backup-and-restore"; });
}

async function exportBackup(page, browser, profile, runId, credentials) {
  const passphrase = randomBytes(24).toString("base64url");
  await openBackupPage(page, credentials);
  await page.getByText("حماية النسخة بكلمة سر", { exact: true }).click();
  await page.getByLabel("كلمة سر النسخة (اختياري)").fill(passphrase);
  const session = await browser.newBrowserCDPSession();
  await session.send("Browser.setDownloadBehavior", { behavior: "allowAndName", downloadPath: profile, eventsEnabled: true });
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "تنزيل نسخة احتياطية", exact: true }).click();
  const download = await pending;
  assert.equal(await download.failure(), null);
  const content = fs.readFileSync(path.join(profile, path.basename(await download.path())), "utf8");
  assert.equal(JSON.parse(content).enc, "aes-256-gcm");
  const file = path.resolve(`lan-field-${runId}-backup.hwbak`);
  fs.writeFileSync(file, content, { flag: "wx" });
  return { file, passphrase, sha256: hash(content) };
}

async function restoreBackup(page, file, passphrase, credentials) {
  await openBackupPage(page, credentials);
  await page.getByRole("button", { name: "استعادة نسخة", exact: true }).click();
  await page.locator('input[type="file"][accept=".json,.hwbak"]').setInputFiles(file);
  await page.getByLabel("كلمة سر النسخة المحلية").fill(passphrase);
  await page.getByRole("button", { name: "متابعة للاستعادة", exact: true }).click();
  await Promise.all([
    page.waitForEvent("load"),
    page.getByRole("dialog", { name: "استعادة نسخة احتياطية" })
      .getByRole("button", { name: "استبدال كل البيانات", exact: true }).click(),
  ]);
  const login = await page.evaluate(({ username, password }) =>
    window.desktopAPI.auth.login(username, password), credentials);
  assert.equal(login.ok, true, login.error);
  await project(page);
}

async function host(page, address, port, browser, profile, recover) {
  const runId = randomUUID();
  const username = "lan_field_qa";
  const password = randomBytes(18).toString("base64url");
  const credentials = { username, password };
  await prepareOwner(page, credentials);
  const createdAt = new Date().toISOString();
  const settings = { companyName: "PartFlow LAN field QA", openingBalance: 0, currency: "EGP", autoBackupEnabled: false, backupOnClose: false };
  const products = [{ id: productId, code: "LAN-QA", name: "Synthetic LAN item", category: "QA", unit: "unit",
    quantity: 0, minStock: 0, purchasePrice: 50, avgCost: 50, wholesalePrice: unitPrice, retailPrice: unitPrice, createdAt }];
  const customers = [{ id: customerId, code: "LAN-QAC", name: "Synthetic LAN customer", createdAt }];
  const entries = Object.fromEntries(Object.entries({ settings, products, customers })
    .map(([key, value]) => [prefix + key, JSON.stringify(value)]));
  const saved = await page.evaluate(values => window.desktopAPI.storage.setBatch(values), entries);
  assert.ok(saved === true || saved?.ok, saved?.error);
  const stocked = await page.evaluate(args => window.desktopAPI.inventory.adjust(args),
    { productId, delta: sampleCount, reason: "Synthetic field stock", operationId: `stock-${runId}` });
  assert.equal(stocked.ok, true, stocked.error);
  await startAndPair(page, address, port, { ...credentials, runId, recover });
  await poll(async () => {
    const result = await page.evaluate(() => window.desktopAPI.query.page("salesInvoices", { page: 0 }));
    assert.equal(result.ok, true, result.error);
    return result.total >= sampleCount;
  }, 600000, "The host did not commit all sales.");
  const state = await readLedger(page);
  let backupSha256;
  if (recover) {
    const archive = await exportBackup(page, browser, profile, runId, credentials);
    backupSha256 = archive.sha256;
    console.log(archive.file);
    console.log("Backup transfer code (keep it outside the evidence files):");
    console.log(encode({ ...credentials, runId, sha256: archive.sha256, passphrase: archive.passphrase }));
  }
  save("host", { runId, machine: await identity(page, runId), address, backupSha256, ...state });
  await question("Press Enter once the terminal receipt is saved and you are ready to stop the original host: ");
  assert.equal((await page.evaluate(() => window.desktopAPI.lan.stopHost())).ok, true);
}

async function readLedger(page) {
  const invoices = await (async () => {
    const result = await page.evaluate(() => window.desktopAPI.query.page("salesInvoices", { page: 0, pageSize: 30 }));
    assert.equal(result.ok, true, result.error);
    return result.rows.map(({ id, total }) => ({ id, total }));
  })();
  const ledger = await page.evaluate(async ({ branchId, productId, key }) => {
    const result = await window.desktopAPI.query.branchStockDetail(branchId, productId);
    const cash = await window.desktopAPI.storage.getCollection("cashEntries");
    let entries = JSON.parse(cash[key] || "[]");
    if (entries === "__partflow_chunked__") {
      entries = Array.from({ length: JSON.parse(cash[key + "#meta"]).chunks }, (_, index) =>
        JSON.parse(cash[key + "#" + String(index).padStart(4, "0")])).flat();
    }
    return { stock: result.row?.quantity, cashEntries: entries.length, cash: entries.reduce((total, row) => total + row.amount, 0) };
  }, { branchId, productId, key: prefix + "cashEntries" });
  return { invoices, ...ledger };
}

async function replacement(page, address, port, file) {
  const { runId, sha256, passphrase, username, password } = decode(await question("Backup transfer code: "));
  assert.ok(validRunId(runId));
  assert.equal(hash(fs.readFileSync(file)), sha256, "The transferred archive differs from the host copy.");
  const credentials = { username, password };
  await prepareOwner(page, credentials);
  await restoreBackup(page, file, passphrase, credentials);
  const state = await readLedger(page);
  assert.equal(state.invoices.length, sampleCount);
  assert.deepEqual([state.stock, state.cashEntries, state.cash], [0, sampleCount, sampleCount * unitPrice]);
  save("replacement", { runId, machine: await identity(page, runId), address, backupSha256: sha256, ...state });
  await startAndPair(page, address, port, { ...credentials, runId });
  await question("Press Enter once the terminal recovery receipt is saved: ");
}

async function observeRecovery(page, runId, machine, samples) {
  await poll(async () => {
    const { client } = await page.evaluate(() => window.desktopAPI.lan.getStatus());
    assert.notEqual(client?.status, "revoked", "The terminal was revoked during the recovery exercise.");
    return ["offline", "reconnecting"].includes(client?.status);
  }, 600000, "The original host did not disconnect.");
  const outage = performance.now();
  const handoff = decode(await question("Replacement host handoff: "));
  assert.equal(handoff.runId, runId);
  const target = await pairAsOwner(page, handoff);
  const id = samples[0].id;
  const receipt = await page.evaluate(invoiceId => window.desktopAPI.query.detail("salesInvoices", invoiceId), id);
  assert.equal(receipt.ok, true, receipt.error);
  assert.equal(receipt.row?.id, id);
  assert.equal(receipt.row?.total, unitPrice);
  save("recovered-terminal", { runId, machine, target, invoiceId: id, amount: receipt.row.total,
    recoveryMs: Math.round(performance.now() - outage) });
}
async function terminal(page) {
  const handoff = decode(await question("Disposable host handoff: "));
  const { runId, recover } = handoff;
  const target = await pairAsOwner(page, handoff);
  const date = new Date().toISOString().slice(0, 10);
  const samples = [];
  for (let index = 0; index < sampleCount; index += 1) {
    const invoice = { date, customerId, customerName: "Synthetic LAN customer", branchId,
      paymentType: "cash", paymentMethod: "cash", priceType: "retail", total: unitPrice, amountReceived: unitPrice,
      lines: [{ id: "lan-field-line", productId, productName: "Synthetic LAN item", unit: "unit",
        quantity: 1, price: unitPrice, subtotal: unitPrice }] };
    const started = performance.now();
    const result = await page.evaluate(command => window.desktopAPI.sales.create(command),
      { invoice, operationId: `field-${runId}-${index}` });
    const elapsedMs = Math.round(performance.now() - started);
    assert.equal(result.ok, true, result.error);
    samples.push({ id: result.invoice.id, elapsedMs });
  }
  const machine = await identity(page, runId);
  save("terminal", { runId, machine, target, samples });
  if (recover) await observeRecovery(page, runId, machine, samples);
}

function reconcile(a, b, allowLocal) {
  assert.equal(a.runId, b.runId);
  assert.equal(a.address, b.target);
  assert.match(a.machine, /^[a-f0-9]{64}$/); assert.match(b.machine, /^[a-f0-9]{64}$/);
  const separateMachineCodes = a.machine !== b.machine;
  assert.ok(separateMachineCodes || allowLocal, "The receipts identify the same Windows device; field acceptance remains open.");
  assert.equal(a.invoices.length, sampleCount); assert.equal(b.samples.length, sampleCount);
  assert.equal(new Set(a.invoices.map(row => row.id)).size, sampleCount);
  assert.deepEqual(a.invoices.map(row => row.id).sort(), b.samples.map(row => row.id).sort());
  assert.ok(a.invoices.every(row => row.total === unitPrice));
  assert.deepEqual([a.stock, a.cashEntries, a.cash], [0, sampleCount, sampleCount * unitPrice]);
  const durations = b.samples.map(row => row.elapsedMs).sort((left, right) => left - right);
  assert.ok(durations.every(value => Number.isSafeInteger(value) && value >= 0));
  const percentile = fraction => durations[Math.ceil(durations.length * fraction) - 1];
  return { separateMachineCodes, sales: sampleCount, stock: a.stock, cash: a.cash,
    medianMs: percentile(0.50), p95Ms: percentile(0.95), maxMs: durations.at(-1) };
}

function readReceipt(file, role) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(data.role, role);
  assert.ok(validRunId(data.runId));
  assert.match(data.machine, /^[a-f0-9]{64}$/);
  return data;
}

function verifyRecovery(files, allowLocal) {
  const original = readReceipt(files[0], "host");
  const terminal = readReceipt(files[1], "terminal");
  const replacement = readReceipt(files[2], "replacement");
  const reopened = readReceipt(files[3], "recovered-terminal");
  const result = reconcile(original, terminal, allowLocal);
  assert.ok([terminal, replacement, reopened].every(item => item.runId === original.runId));
  assert.equal(reopened.target, replacement.address);
  assert.equal(reopened.machine, terminal.machine);
  const separateReplacement = original.machine !== replacement.machine;
  assert.ok(separateReplacement || allowLocal, "Replacement and original host share a Windows device.");
  assert.match(original.backupSha256, /^[a-f0-9]{64}$/);
  assert.equal(replacement.backupSha256, original.backupSha256);
  assert.deepEqual([replacement.stock, replacement.cashEntries, replacement.cash], [original.stock, original.cashEntries, original.cash]);
  const sortedInvoices = rows => rows.map(row => [row.id, row.total]).sort(([a], [b]) => a.localeCompare(b));
  assert.deepEqual(sortedInvoices(replacement.invoices), sortedInvoices(original.invoices));
  assert.ok(original.invoices.some(row => row.id === reopened.invoiceId && row.total === reopened.amount));
  assert.ok(Number.isSafeInteger(reopened.recoveryMs) && reopened.recoveryMs >= 0);
  console.log(JSON.stringify({ ...result, separateReplacement, recoveryMs: reopened.recoveryMs }, null, 2));
}

async function main([role, arg1, arg2, arg3, arg4, arg5]) {
  if (role === "verify" && arg1 && arg2 && (!arg3 || arg3 === "--local-rehearsal")) {
    return console.log(JSON.stringify(reconcile(readReceipt(arg1, "host"), readReceipt(arg2, "terminal"), Boolean(arg3)), null, 2));
  }
  if (role === "verify-recovery" && arg1 && arg2 && arg3 && arg4 && (!arg5 || arg5 === "--local-rehearsal")) {
    return verifyRecovery([arg1, arg2, arg3, arg4], Boolean(arg5));
  }
  if ((role === "host" || role === "host-recovery") && arg1 && net.isIPv4(arg2) && !arg4) {
    const port = arg3 ? Number(arg3) : 47845;
    assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, "Expected an available port between 1024 and 65535.");
    return runPackaged(path.resolve(arg1), "host", (page, browser, profile) =>
      host(page, arg2, port, browser, profile, role === "host-recovery"));
  }
  if (role === "terminal" && arg1 && !arg2) return runPackaged(path.resolve(arg1), role, terminal);
  if (role === "replacement" && arg1 && net.isIPv4(arg2) && arg3) {
    const port = arg4 ? Number(arg4) : 47845;
    assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
    return runPackaged(path.resolve(arg1), role, page => replacement(page, arg2, port, path.resolve(arg3)));
  }
  throw new Error("Use host or host-recovery <PartFlow.exe> <IPv4> [port], terminal <PartFlow.exe>, replacement <PartFlow.exe> <IPv4> <archive> [port], or verify/verify-recovery with the receipts.");
}

main(process.argv.slice(2)).then(() => process.exit(0)).catch(error => {
  console.error(error.message);
  process.exit(1);
});
