"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const { app, ipcMain, safeStorage, session } = require("electron");
const directory = fs.realpathSync(process.env.PARTFLOW_AUDIT_PROFILE);
const database = path.join(directory, "audit.sqlite");
const profile = path.join(directory, "profile");
const faultFile = path.join(directory, "fault.json");
if (process.env.HW_E2E !== "1" || app.isPackaged ||
    !path.basename(directory).startsWith("partflow-financial-e2e-") ||
    process.env.HW_E2E_DB_PATH !== database) {
  throw new Error("The audit requires an isolated synthetic profile");
}
if (process.env.PARTFLOW_AUDIT_BOSTA === "1") {
  const carrierFile = path.join(directory, "bosta-sim.json");
  const save = state => fs.writeFileSync(carrierFile, JSON.stringify(state));
  global.fetch = async (input, options) => {
    const url = new URL(String(input));
    const state = JSON.parse(fs.readFileSync(carrierFile, "utf8"));
    if (url.href === "https://app.bosta.co/api/v2/deliveries?apiVersion=1" && options?.method === "POST") {
      const command = JSON.parse(options.body);
      state.created.push({ reference: command.businessReference, cod: command.cod });
      save(state);
      if (state.created.length === 1) throw new DOMException("Synthetic reply loss", "AbortError");
      return Response.json({ _id: `fake-shipment-${state.created.length}`, trackingNumber: String(78000100 + state.created.length), state: 10 });
    }
    if (url.href === "https://bosta-audit.invalid/v1/bosta/events") return Response.json({ events: state.events });
    if (url.origin === "https://app.bosta.co" && url.pathname.startsWith("/api/v2/deliveries/business/")) {
      return Response.json({ message: "Synthetic lookup not found" }, { status: 404 });
    }
    if (url.href === "https://bosta-audit.invalid/v1/bosta/events/ack") {
      const { ids } = JSON.parse(options.body);
      state.acks.push(...ids);
      state.events = state.events.filter(event => !ids.includes(event.id));
      save(state);
      return Response.json({ ok: true });
    }
    throw new Error("Network disabled for the synthetic carrier audit");
  };
}
fs.mkdirSync(profile, { recursive: true });
app.setPath("userData", profile);
app.setPath("sessionData", profile);
app.setPath("downloads", profile);
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("proxy-server", "127.0.0.1:1");
app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["https://*/*", "http://*/*"] },
    (_request, done) => done({ cancel: true }));
});

let failKey;
const requestedArchive = process.env.PARTFLOW_AUDIT_ASAR;
const entry = requestedArchive
  ? path.join(fs.realpathSync(requestedArchive), "electron", "main.cjs")
  : path.join(process.env.PARTFLOW_AUDIT_SOURCE_ROOT || path.resolve(__dirname, "../../.."), "electron", "main.cjs");
if (requestedArchive && path.basename(requestedArchive) !== "app.asar") throw new Error("Expected a candidate app.asar payload");
const sahlPort = Number(process.env.PARTFLOW_AUDIT_SAHL_PORT);
const readerSetup = process.env.PARTFLOW_AUDIT_SAHL_PROVISION === "1";
const sahlTarget = { found: true, host: "127.0.0.1", port: sahlPort, database: "sahl_fixture" };
const sahlConnector = readerSetup && sahlPort ? createRequire(entry)("./sahl-mysql.cjs") : null;
if (sahlConnector) sahlConnector.readOptionsIniHints = () => ({ ...sahlTarget });
const Database = createRequire(entry)("better-sqlite3-multiple-ciphers");
const prepare = Database.prototype.prepare;
Database.prototype.prepare = function (sql) {
  const statement = prepare.call(this, sql);
  if (/INSERT\s+INTO\s+kv_store/i.test(sql)) {
    const run = statement.run;
    statement.run = function (key, ...args) {
      const result = run.call(this, key, ...args);
      if (key === failKey) throw new Error("injected_failure_after_canonical_write");
      return result;
    };
  }
  return statement;
};
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, callback) => handle(channel, async (event, ...args) => {
  if (channel === "data-import:sahl-detect" && process.env.PARTFLOW_AUDIT_SAHL_PORT) {
    return {
      ok: true, detected: Boolean(sahlConnector), host: sahlTarget.host, port: sahlTarget.port,
      user: "audit_reader", database: sahlTarget.database, mysqlReachable: true, branches: [],
      optionsIniFound: Boolean(sahlConnector), canSaveDirectConnection: Boolean(sahlConnector && safeStorage.isEncryptionAvailable()),
      directConnectionAvailable: Boolean(sahlConnector?.loadSahlReadProfile({
        file: path.join(profile, "sahl-read-profile"), safeStorage, target: sahlTarget,
      })),
    };
  }
  const fault = fs.existsSync(faultFile) ? JSON.parse(fs.readFileSync(faultFile, "utf8")) : null;
  if (!fault || fault.channel !== channel || (fault.match && !Object.hasOwn(args[0] ?? {}, fault.match)) ||
      (fault.argument && !args.includes(fault.argument)) ||
      (fault.requireMutationProof && !args[1]?.operationId)) {
    return callback(event, ...args);
  }
  fs.unlinkSync(faultFile);
  if (fault.capture) fs.writeFileSync(path.join(directory, "captured.json"), JSON.stringify(args[0]));
  if (fault.failureStage) args[0] = { ...args[0], failureStage: fault.failureStage };
  failKey = fault.failKey;
  let result;
  try {
    result = callback(event, ...args);
    if (channel.startsWith("integrations:bosta:")) result = await result;
  }
  finally { failKey = undefined; }
  result = await result;
  if (fault.delayMs) {
    await new Promise(resolve => setTimeout(resolve, fault.delayMs));
    fs.writeFileSync(path.join(directory, "delayed-reply.txt"), String(fault.argument || channel));
  }
  if (fault.error) return { ok: false, error: fault.error };
  if (fault.drop && (result === true || result?.ok)) throw new Error("injected_lost_ipc_reply_after_commit");
  return result;
});

require(entry);
