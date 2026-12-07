const { contextBridge, ipcRenderer } = require("electron");

function sync(channel, ...args) {
  return ipcRenderer.sendSync(channel, ...args);
}

// SECURITY: set by the main process (via webPreferences.additionalArguments)
// ONLY on the internal PDF-export window, which main creates after verifying the
// caller's session + permission. The renderer cannot forge process.argv, so the
// print pages can trust this flag to skip their interactive auth guard.
const isInternalPrint = process.argv.includes("--hw-internal-print");

contextBridge.exposeInMainWorld("desktopAPI", {
  platform: "electron",
  dataImport: {
    read: (files, source, options) => ipcRenderer.invoke("data-import:read", files, source, options),
    preview: command => ipcRenderer.invoke("data-import:preview", command),
    commit: command => ipcRenderer.invoke("data-import:commit", command),
    status: id => ipcRenderer.invoke("data-import:status", id),
    archive: () => ipcRenderer.invoke("data-import:archive"),
    sahlDetect: () => ipcRenderer.invoke("data-import:sahl-detect"),
    sahlProvisionReadAccount: credentials => ipcRenderer.invoke("data-import:sahl-provision-reader", credentials),
    sahlFindExports: () => ipcRenderer.invoke("data-import:sahl-find-exports"),
    sahlLoadDiscovered: command => ipcRenderer.invoke("data-import:sahl-load-discovered", command),
    sahlMysqlRead: command => ipcRenderer.invoke("data-import:sahl-mysql-read", command),
    getSheetRows: command => ipcRenderer.invoke("data-import:sheet-rows", command),
    editRows: command => ipcRenderer.invoke("data-import:edit-rows", command),
  },
  openingBalances: {
    list: filter => ipcRenderer.invoke("opening-balances:list", filter),
    settle: command => ipcRenderer.invoke("opening-balances:settle", command),
  },
  installments: {
    list: filter => ipcRenderer.invoke("installments:list", filter),
    createSchedule: command => ipcRenderer.invoke("installments:create-schedule", command),
  },
  cheques: {
    list: filter => ipcRenderer.invoke("cheques:list", filter),
    create: command => ipcRenderer.invoke("cheques:create", command),
    deposit: command => ipcRenderer.invoke("cheques:deposit", command),
    clear: command => ipcRenderer.invoke("cheques:clear", command),
    bounce: command => ipcRenderer.invoke("cheques:bounce", command),
    cancel: command => ipcRenderer.invoke("cheques:cancel", command),
  },
  isInternalPrint,
  license: {
    getMachineCode: () => ipcRenderer.invoke("license:get-machine-code"),
    getStatus: () => ipcRenderer.invoke("license:get-status"),
    getReferral: () => ipcRenderer.invoke("license:get-referral"),
    getCommerceSyncStatus: () => ipcRenderer.invoke("license:get-commerce-sync-status"),
    getMobileLinkStatus: () => ipcRenderer.invoke("license:get-mobile-link-status"),
    createMobilePairing: (password, verificationCode, label) =>
      ipcRenderer.invoke("license:create-mobile-pairing", { password, verificationCode, label }),
    getCloudArchiveStatus: () => ipcRenderer.invoke("cloud-archive:get-status"),
    setCloudArchivePassphrase: (password, passphrase) =>
      ipcRenderer.invoke("cloud-archive:set-passphrase", { password, passphrase }),
    syncCloudArchiveNow: () => ipcRenderer.invoke("cloud-archive:sync-now"),
    previewCloudArchiveRestore: (passphrase) =>
      ipcRenderer.invoke("cloud-archive:preview-restore", { passphrase }),
    restoreCloudArchive: (passphrase) =>
      ipcRenderer.invoke("cloud-archive:restore", { passphrase }),
    // Stock work scanned on a phone: pulled down, applied by the renderer
    // (which owns the store), then reported back. See fetchMobileStockOps.
    fetchMobileStockOps: () => ipcRenderer.invoke("mobile-stock-ops:fetch"),
    commitMobileStockOps: (ops) => ipcRenderer.invoke("mobile-stock-ops:commit", ops),
    resolveMobileStockOps: (results) =>
      ipcRenderer.invoke("mobile-stock-ops:resolve", { results }),
    listMobileDevices: () => ipcRenderer.invoke("license:list-mobile-devices"),
    revokeMobileDevice: (deviceId, keepTrust) =>
      ipcRenderer.invoke("license:revoke-mobile-device", { deviceId, keepTrust }),
    activate: (serial) => ipcRenderer.invoke("license:activate", serial),
    onRevoked: (cb) => {
      const handler = () => cb();
      ipcRenderer.on("license:revoked", handler);
      return () => ipcRenderer.removeListener("license:revoked", handler);
    },
    onRestored: (cb) => {
      const handler = () => cb();
      ipcRenderer.on("license:restored", handler);
      return () => ipcRenderer.removeListener("license:restored", handler);
    },
  },
  trial: {
    getStatus: () => ipcRenderer.invoke("trial:get-status"),
    activateOnline: (input) => ipcRenderer.invoke("trial:activate-online", input),
    activateToken: (token) => ipcRenderer.invoke("trial:activate-token", token),
    setPreviewTier: (tier) => ipcRenderer.invoke("trial:set-preview-tier", tier),
    switchWorkspace: (mode) => ipcRenderer.invoke("trial:switch-workspace", mode),
    resetDemoSandbox: () => ipcRenderer.invoke("trial:reset-demo-sandbox"),
    claimTourBonus: () => ipcRenderer.invoke("trial:claim-tour-bonus"),
    onQuotaBlocked: (cb) => {
      const handler = (_event, payload) => cb(payload);
      ipcRenderer.on("trial:quota-blocked", handler);
      return () => ipcRenderer.removeListener("trial:quota-blocked", handler);
    },
  },
  support: {
    listTools: () => ipcRenderer.invoke("support:list-tools"),
    launchTool: (toolId) => ipcRenderer.invoke("support:launch-tool", toolId),
    openWhatsapp: (extraNote) => ipcRenderer.invoke("support:open-whatsapp", extraNote),
  },
  branchLicensing: {
    getStatus: () => ipcRenderer.invoke("branch-license:get-status"),
    activate: (serial) => ipcRenderer.invoke("branch-license:activate", serial),
    createBranch: (input) => ipcRenderer.invoke("branch-license:create-branch", input),
  },
  integrations: {
    bosta: {
      getConfig: () => ipcRenderer.invoke("integrations:bosta:get-config"),
      saveConfig: (config) => ipcRenderer.invoke("integrations:bosta:save-config", config),
      testConnection: () => ipcRenderer.invoke("integrations:bosta:test"),
      createDelivery: (orderId) => ipcRenderer.invoke("integrations:bosta:create-delivery", orderId),
      refreshOrder: (orderId) => ipcRenderer.invoke("integrations:bosta:refresh-order", orderId),
      trackDelivery: (reference) => ipcRenderer.invoke("integrations:bosta:track-delivery", reference),
      getCities: () => ipcRenderer.invoke("integrations:bosta:cities"),
      getDistricts: (cityId) => ipcRenderer.invoke("integrations:bosta:districts", cityId),
      estimatePrice: (payload) => ipcRenderer.invoke("integrations:bosta:estimate-price", payload),
      getPricingPlan: (payload) => ipcRenderer.invoke("integrations:bosta:pricing-plan", payload),
      testWebhook: (payload) => ipcRenderer.invoke("integrations:bosta:test-webhook", payload),
      syncWebhookEvents: () => ipcRenderer.invoke("integrations:bosta:sync-webhook-events"),
    },
    einvoicing: {
      getOverview: (payload) => ipcRenderer.invoke("einvoicing:get-overview", payload),
      getConfig: (payload) => ipcRenderer.invoke("einvoicing:get-config", payload),
      saveConfig: (payload) => ipcRenderer.invoke("einvoicing:save-config", payload),
      testConnection: (payload) => ipcRenderer.invoke("einvoicing:test-connection", payload),
      zatcaGenerateCsr: (payload) => ipcRenderer.invoke("einvoicing:zatca:generate-csr", payload),
      zatcaOnboardCompliance: (payload) => ipcRenderer.invoke("einvoicing:zatca:onboard-compliance", payload),
      zatcaRunComplianceChecks: (payload) => ipcRenderer.invoke("einvoicing:zatca:run-compliance-checks", payload),
      zatcaOnboardProduction: (payload) => ipcRenderer.invoke("einvoicing:zatca:onboard-production", payload),
      listDocuments: (payload) => ipcRenderer.invoke("einvoicing:list-documents", payload),
      getSourceStatus: (payload) => ipcRenderer.invoke("einvoicing:get-source-status", payload),
      submit: (payload) => ipcRenderer.invoke("einvoicing:submit", payload),
      submitBatch: (payload) => ipcRenderer.invoke("einvoicing:submit-batch", payload),
      retry: (payload) => ipcRenderer.invoke("einvoicing:retry", payload),
      checkStatus: (payload) => ipcRenderer.invoke("einvoicing:check-status", payload),
      cancel: (payload) => ipcRenderer.invoke("einvoicing:cancel", payload),
      drainQueue: () => ipcRenderer.invoke("einvoicing:drain-queue"),
    },
  },
  setup: {
    createOwner: (username, password, prepareMigration) =>
      ipcRenderer.invoke("setup:create-owner", { username, password, prepareMigration }),
    hasOwner: () => ipcRenderer.invoke("setup:has-owner"),
    selectDirectory: () => ipcRenderer.invoke("dialog:select-directory"),
  },
  auth: {
    login: (username, password) =>
      ipcRenderer.invoke("auth:login", { username, password }),
    getSession: () => ipcRenderer.invoke("auth:get-session"),
    verifySecondFactor: (challengeId, code) =>
      ipcRenderer.invoke("auth:verify-second-factor", { challengeId, code }),
    beginAccountRecovery: (recoveryCode) =>
      ipcRenderer.invoke("auth:begin-account-recovery", { recoveryCode }),
    beginAccountRecoveryWithTotp: (username, code) =>
      ipcRenderer.invoke("auth:begin-account-recovery-with-totp", { username, code }),
    completeAccountRecovery: (challengeId, newPassword, resetMfa) =>
      ipcRenderer.invoke("auth:complete-account-recovery", {
        challengeId,
        newPassword,
        resetMfa,
      }),
    logout: () => ipcRenderer.invoke("auth:logout"),
    hashPassword: (password) => ipcRenderer.invoke("auth:hash-password", password),
    changePassword: (userId, currentPassword, newPassword) =>
      ipcRenderer.invoke("auth:change-password", {
        userId,
        currentPassword,
        newPassword,
      }),
    updateProfile: (userId, name, currentPassword, newPassword) =>
      ipcRenderer.invoke("auth:update-profile", {
        userId,
        name,
        currentPassword,
        newPassword,
      }),
    resetOwnerPassword: (supportCode, username, password) =>
      ipcRenderer.invoke("support:reset-owner-password", {
        supportCode,
        username,
        password,
      }),
  },
  mfa: {
    getOwnStatus: () => ipcRenderer.invoke("mfa:get-own-status"),
    beginEnrollment: (password) =>
      ipcRenderer.invoke("mfa:begin-enrollment", { password }),
    confirmEnrollment: (challengeId, code) =>
      ipcRenderer.invoke("mfa:confirm-enrollment", { challengeId, code }),
    disableOwn: (password, verificationCode) =>
      ipcRenderer.invoke("mfa:disable-own", { password, verificationCode }),
    regenerateRecoveryCodes: (password, verificationCode) =>
      ipcRenderer.invoke("mfa:regenerate-recovery-codes", { password, verificationCode }),
    getPolicy: () => ipcRenderer.invoke("mfa:get-policy"),
    updatePolicy: (mode) => ipcRenderer.invoke("mfa:update-policy", { mode }),
    listUserStatuses: () => ipcRenderer.invoke("mfa:list-user-statuses"),
    resetUser: (userId, ownerPassword, verificationCode) =>
      ipcRenderer.invoke("mfa:reset-user", { userId, ownerPassword, verificationCode }),
  },
  print: {
    current: () => ipcRenderer.invoke("print:current-window"),
    saveCurrentPdf: () => ipcRenderer.invoke("print:save-current-pdf"),
    route: (route) => ipcRenderer.invoke("print:route", route),
    savePdfRoute: (route) => ipcRenderer.invoke("print:save-pdf-route", route),
  },
  storage: {
    adoptFinancialRevision: (revision) => ipcRenderer.invoke("storage:adopt-financial-revision", revision),
    get: (key) => sync("storage:get", key),
    set: (key, value) => ipcRenderer.invoke("storage:set", key, value),
    remove: (key) => ipcRenderer.invoke("storage:remove", key),
    clearPrefix: (prefix) => ipcRenderer.invoke("storage:clear-prefix", prefix),
    export: () => ipcRenderer.invoke("storage:export"),
    import: (payload) => ipcRenderer.invoke("storage:import", payload),
    getBatch: () => ipcRenderer.invoke("storage:get-batch"),
    // One call for a whole collection, used for the collections held back from
    // the startup payload.
    getCollection: (name) => ipcRenderer.invoke("storage:get-collection", name),
    getDashboardSummary: () => ipcRenderer.invoke("storage:get-dashboard-summary"),
    setBatch: (entries, mutation) => mutation
      ? ipcRenderer.invoke("storage:set-batch", entries, mutation)
      : ipcRenderer.invoke("storage:set-batch", entries),
    financialMutationReceipt: (operationId) => ipcRenderer.invoke("storage:financial-mutation-receipt", operationId),
    commitSale: (entries) => ipcRenderer.invoke("sales:commit", entries),
  },
  query: {
    page: (entity, input) => ipcRenderer.invoke("query:page", entity, input),
    detail: (entity, id) => ipcRenderer.invoke("query:detail", entity, id),
    globalSearch: (input) => ipcRenderer.invoke("query:global-search", input),
    statement: (kind, partyId, input) => ipcRenderer.invoke("query:statement", kind, partyId, input),
    duesParties: (input) => ipcRenderer.invoke("query:dues-parties", input),
    catalogSearch: (entity, input) => ipcRenderer.invoke("query:catalog-search", entity, input),
    catalogDetail: (entity, id) => ipcRenderer.invoke("query:catalog-detail", entity, id),
    branchStockDetail: (branchId, productId) => ipcRenderer.invoke("query:branch-stock-detail", branchId, productId),
  },
  purchases: { create: (command) => ipcRenderer.invoke("purchases:create", command) },
  inventory: {
    adjust: (command) => ipcRenderer.invoke("inventory:adjust", command),
    pendingAdjustment: () => ipcRenderer.invoke("inventory:pending-adjustment"),
    acknowledgeAdjustment: (operationId) => ipcRenderer.invoke("inventory:acknowledge-adjustment", operationId),
    transfer: (command) => ipcRenderer.invoke("stock:transfer", command),
    applyStocktake: (command) => ipcRenderer.invoke("stock:apply-take", command),
  },
  payments: { record: (command) => ipcRenderer.invoke("payments:record", command), acknowledgeVisible: (input) => ipcRenderer.invoke("payments:acknowledge-visible", input) },
  shipping: { settleCod: (command) => ipcRenderer.invoke("shipping:settle-cod", command) },
  sales: {
    create: (command) => ipcRenderer.invoke("sales:create", command),
  },
  projection: {
    getStatus: () => ipcRenderer.invoke("projection:get-status"),
    start: () => ipcRenderer.invoke("projection:start"),
    onProgress: (cb) => {
      const handler = (_event, status) => cb(status);
      ipcRenderer.on("projection:progress", handler);
      return () => ipcRenderer.removeListener("projection:progress", handler);
    },
  },
  backup: {
    restoreSnapshot: (rows) => ipcRenderer.invoke("backup:restore-snapshot", rows),
    writeFile: (dir, fileName, content, passphrase) =>
      ipcRenderer.invoke("backup:write-file", { dir, fileName, content, passphrase }),
    selectDirectory: () => ipcRenderer.invoke("backup:select-directory"),
    encryptContent: (content, passphrase) =>
      ipcRenderer.invoke("backup:encrypt-content", content, passphrase),
    decryptContent: (content, passphrase) =>
      ipcRenderer.invoke("backup:decrypt-content", content, passphrase),
  },
  app: {
    // Main asks the renderer to take a backup right before the window closes.
    // Returns an unsubscribe function.
    onRunCloseBackup: (cb) => {
      const handler = () => cb();
      ipcRenderer.on("app:run-close-backup", handler);
      return () => ipcRenderer.removeListener("app:run-close-backup", handler);
    },
    // Renderer signals it finished (or skipped) the close-time backup.
    closeBackupDone: () => ipcRenderer.send("app:close-backup-done"),
  },
  updates: {
    getStatus: () => ipcRenderer.invoke("updates:get-status"),
    checkNow: () => ipcRenderer.invoke("updates:check-now"),
    download: () => ipcRenderer.invoke("updates:download"),
    cancelDownload: () => ipcRenderer.invoke("updates:cancel-download"),
    install: () => ipcRenderer.invoke("updates:install"),
    skipRelease: (releaseId) => ipcRenderer.invoke("updates:skip-release", releaseId),
    getPreferences: () => ipcRenderer.invoke("updates:get-preferences"),
    setPreferences: (prefs) => ipcRenderer.invoke("updates:set-preferences", prefs),
    onStateChanged: (cb) => {
      const handler = (_, data) => cb(data);
      ipcRenderer.on("updates:state-changed", handler);
      return () => ipcRenderer.removeListener("updates:state-changed", handler);
    },
    onAvailable: (cb) => {
      const handler = (_, data) => cb(data);
      ipcRenderer.on("updates:available", handler);
      return () => ipcRenderer.removeListener("updates:available", handler);
    },
    onDownloadProgress: (cb) => {
      const handler = (_, data) => cb(data);
      ipcRenderer.on("updates:download-progress", handler);
      return () => ipcRenderer.removeListener("updates:download-progress", handler);
    },
    onDownloaded: (cb) => {
      const handler = (_, data) => cb(data);
      ipcRenderer.on("updates:downloaded", handler);
      return () => ipcRenderer.removeListener("updates:downloaded", handler);
    },
    onBlocked: (cb) => {
      const handler = (_, data) => cb(data);
      ipcRenderer.on("updates:blocked", handler);
      return () => ipcRenderer.removeListener("updates:blocked", handler);
    },
  },
  lan: {
    getStatus: () => ipcRenderer.invoke("lan:get-status"),
    startHost: (options) => ipcRenderer.invoke("lan:start-host", options),
    stopHost: () => ipcRenderer.invoke("lan:stop-host"),
    createPairing: (payload) => ipcRenderer.invoke("lan:create-pairing", payload),
    listTerminals: () => ipcRenderer.invoke("lan:list-terminals"),
    revokeTerminal: (terminalId) => ipcRenderer.invoke("lan:revoke-terminal", { terminalId }),
    pairTerminal: (payload) => ipcRenderer.invoke("lan:pair-terminal", payload),
    disconnectClient: () => ipcRenderer.invoke("lan:disconnect-client"),
    reconnectClient: () => ipcRenderer.invoke("lan:reconnect-client"),
    onStatusChanged: (cb) => {
      const handler = (_event, status) => cb(status);
      ipcRenderer.on("lan:status-changed", handler);
      return () => ipcRenderer.removeListener("lan:status-changed", handler);
    },
    onRemoteRevision: (cb) => {
      const handler = (_event, payload) => cb(payload);
      ipcRenderer.on("lan:remote-revision", handler);
      return () => ipcRenderer.removeListener("lan:remote-revision", handler);
    },
  },
});

// Prevent internal file:// paths from appearing in the browser status bar
// when the user hovers over navigation links. Temporarily replaces the full
// href with just the hash fragment (#/route) on mouseover, then restores it
// on mouseout. React Router navigates via onClick (pushState) so this is safe.
window.addEventListener("DOMContentLoaded", () => {
  function findAnchor(target) {
    let el = target;
    while (el && el.tagName !== "A") el = el.parentElement;
    return el || null;
  }

  document.addEventListener("mouseover", (e) => {
    const a = findAnchor(e.target);
    if (!a) return;
    const href = a.getAttribute("href");
    if (!href || !href.startsWith("file:")) return;
    const hashIdx = href.indexOf("#");
    const clean = hashIdx !== -1 ? href.slice(hashIdx) : "#";
    a._preloadSavedHref = href;
    a.setAttribute("href", clean);
  }, true);

  document.addEventListener("mouseout", (e) => {
    const a = findAnchor(e.target);
    if (!a || !a._preloadSavedHref) return;
    a.setAttribute("href", a._preloadSavedHref);
    delete a._preloadSavedHref;
  }, true);
}, { once: true });
