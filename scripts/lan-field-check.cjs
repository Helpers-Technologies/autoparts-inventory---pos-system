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
    await run(page);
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

async function host(page, address, port) {
  const runId = randomUUID();
  const username = "lan_field_qa";
  const password = randomBytes(18).toString("base64url");
  console.log("Activate the disposable host window with a test license.");
  await poll(async () => (await page.evaluate(() => window.desktopAPI.license.getStatus())).state === "active",
    300000, "The host was not activated.");
  const created = await page.evaluate(({ username, password }) =>
    window.desktopAPI.setup.createOwner(username, password, true), { username, password });
  assert.equal(created.ok, true, created.error);
  await page.evaluate(() => window.desktopAPI.projection.start());
  await poll(async () => {
    const status = await page.evaluate(() => window.desktopAPI.projection.getStatus());
    assert.notEqual(status.state, "FAILED", status.errorCode);
    return ["COMPLETE", "NOT_REQUIRED"].includes(status.state);
  }, 60000, "The host projection did not complete.");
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
  const started = await page.evaluate(args => window.desktopAPI.lan.startHost(args), { port, bindAddress: address });
  assert.equal(started.ok, true, started.error);
  const pairing = await page.evaluate(args => window.desktopAPI.lan.createPairing(args),
    { label: "LAN field terminal", branchId, advertiseHost: address });
  assert.equal(pairing.ok, true, pairing.error);
  console.log("Paste this disposable handoff into the terminal script prompt. Keep it out of the evidence files.");
  console.log(Buffer.from(JSON.stringify({ username, password, runId, pairingToken: pairing.pairingToken })).toString("base64url"));
  const invoices = await poll(async () => {
    const result = await page.evaluate(() => window.desktopAPI.query.page("salesInvoices", { page: 0, pageSize: 30 }));
    assert.equal(result.ok, true, result.error);
    return result.total >= sampleCount ? result.rows.map(({ id, total }) => ({ id, total })) : null;
  }, 600000, "The host did not commit all sales.");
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
  save("host", { runId, machine: await identity(page, runId), address, invoices, ...ledger });
  const input = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    await input.question("Press Enter once the terminal receipt is saved: ");
  } finally {
    input.close();
  }
}

async function terminal(page) {
  const input = readline.createInterface({ input: process.stdin, output: process.stdout });
  let handoff;
  try {
    handoff = JSON.parse(Buffer.from((await input.question("Disposable host handoff: ")).trim(), "base64url"));
  } finally {
    input.close();
  }
  const { runId, pairingToken, username, password } = handoff;
  assert.match(runId, /^[0-9a-f-]{36}$/i);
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
  save("terminal", { runId, machine: await identity(page, runId), target: status.host, samples });
}

function verify(hostFile, terminalFile, allowLocal) {
  const a = JSON.parse(fs.readFileSync(hostFile, "utf8"));
  const b = JSON.parse(fs.readFileSync(terminalFile, "utf8"));
  assert.equal(a.role, "host"); assert.equal(b.role, "terminal");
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
  console.log(JSON.stringify({ separateMachineCodes, sales: sampleCount, stock: a.stock, cash: a.cash,
    medianMs: percentile(0.50), p95Ms: percentile(0.95), maxMs: durations.at(-1) }, null, 2));
}

async function main([role, arg1, arg2, arg3]) {
  if (role === "verify" && arg1 && arg2 && (!arg3 || arg3 === "--local-rehearsal")) {
    return verify(arg1, arg2, Boolean(arg3));
  }
  if (role === "host" && arg1 && net.isIPv4(arg2)) {
    const port = arg3 ? Number(arg3) : 47845;
    assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, "Expected an available port between 1024 and 65535.");
    return runPackaged(path.resolve(arg1), role, page => host(page, arg2, port));
  }
  if (role === "terminal" && arg1 && !arg2) return runPackaged(path.resolve(arg1), role, terminal);
  throw new Error("Use host <PartFlow.exe> <host IPv4> [port], terminal <PartFlow.exe>, or verify <host receipt> <terminal receipt> [--local-rehearsal].");
}

main(process.argv.slice(2)).then(() => process.exit(0)).catch(error => {
  console.error(error.message);
  process.exit(1);
});
