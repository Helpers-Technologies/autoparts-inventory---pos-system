# PartFlow 11.0.0 — AI System Context & Engineering Reference

> **Purpose:** Single-file, high-density technical reference designed for AI coding agents (Antigravity, Claude, Codex, Cursor, Gemini) working on **PartFlow — By Dar Tech**. Read this file first before modifying code, running tests, or packaging releases.

---

## 1. Identity, Brand & Stack

| Key | Value |
| --- | --- |
| **Product Brand** | `PartFlow — By Dar Tech` (UI title: `PartFlow — By Dar Tech`, logo: `public/dar_tech_logo.png`) |
| **Version** | `11.0.0` (branch `release/partflow-11.0.0`, built on `10.5.8-rc.25` / `f09ef27`) |
| **Technical App IDs** | `com.helperstechnologies.autoparts` (`APP_ID` in `main.cjs`), `com.helperstechnologies.partflow.desktop` (`package.json`) — **DO NOT CHANGE** (breaks existing installations/upgrade paths) |
| **Database File** | `autoparts-inventory.secure.sqlite` (SQLCipher via `better-sqlite3-multiple-ciphers@13.2.0`) |
| **KV Storage Prefix** | `autoparts_inventory_v1::` |
| **Token Prefixes** | Machine: `APW-…` · License: `APLIC.…` · Branch slot: `APBRN.…` · Support: `APSUP.…` · LAN pairing: `PFLAN.…` |
| **Runtime & UI** | Electron `45.5.0` · React `19.2.5` · TypeScript `~6.0.2` · Vite `8` · React Router `7` · Tailwind `3.4` |
| **Native Modules** | `better-sqlite3-multiple-ciphers@13.2.0`, `argon2@0.44.0`, `mysql2@3.26.0` |
| **License Public Key Baseline** | Ed25519 SPKI SHA-256 `d91dd95095f3e3625867e753b2d9c17e1d103b7206f025bb2527c4f14baceee5` (`rc.16` baseline, enforced in `scripts/electron-builder-after-pack.cjs`) + legacy `10.5.0` fallback key in `main.cjs` |

---

## 2. High-Level Architecture

```text
┌────────────────────────────────────────────────────────────────────────────┐
│ Electron Renderer (React 19 + TS 6, sandbox: true, contextIsolation: true)│
│  src/pages/* (66 pages) · src/features/* (15 domains) · src/store/* (15)  │
│  Deferred Desktop Hydration (CollectionHydrationGate + useQueryPage)       │
└───────────────────────────────────┬────────────────────────────────────────┘
                                    │ window.desktopAPI (electron/preload.cjs)
                                    │ 147 IPC channels (18 domains)
┌───────────────────────────────────▼────────────────────────────────────────┐
│ Electron Main Process (electron/main.cjs + 66 CJS helper modules)          │
│  ├─ Auth & RBAC: Argon2id, TOTP 2FA, SQLite rate-limit, 12h/4h session TTL │
│  ├─ Authoritative Financial Engine: BEGIN IMMEDIATE + Idempotency tables   │
│  │   decimal-money.cjs (BigInt) · tax-math.cjs · inventory-units.cjs       │
│  │   installments-cheques.cjs · sales-return-settlement.cjs                │
│  ├─ Storage Policy & Branch Isolation: storage-mutation-policy.cjs         │
│  │   storage-security.cjs · branch-scope.cjs · branch-storage.cjs          │
│  ├─ Query Projection (v13): query-projection.cjs + Worker upgrade          │
│  ├─ LAN Multi-Terminal (ADR 001): lan-cert.cjs + lan-network.cjs (TLS+SSE) │
│  ├─ E-Invoicing: electron/einvoicing/* (ETA Egypt + ZATCA KSA)             │
│  ├─ SAHL Migration: sahl-mysql.cjs (READ ONLY) + sahl-catalog-reconcil...  │
│  └─ Licensing & Packaging: license-core.cjs + original-fs ASAR fail-closed │
└───────────────────────────────────┬────────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────────┐
│ SQLCipher DB (autoparts-inventory.secure.sqlite)                           │
│  ├─ Canonical KV: kv_store (chunked 500-row #meta / #0000 collections)     │
│  ├─ Idempotency: invoice_create_operations, financial_payment_operations,  │
│  │   installment_cheque_operations, pending_stock_adjustments              │
│  ├─ Projections (v13): pf_query_records (with discount_code_id & branch_id │
│  │   indexes), pf_query_projection_meta, pf_catalog_records,               │
│  │   pf_stock_movements, pf_party_balances, pf_dashboard_cache             │
│  └─ Auth/Fiscal: user_mfa, mfa_recovery_codes, mfa_attempt_locks,          │
│      auth_security_policy, einv_documents, einv_configs, einv_queue        │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Non-Negotiable Engineering & Security Invariants

**NEVER violate any of these invariants when editing code:**

1. **Exact Decimal Arithmetic (`electron/decimal-money.cjs` & `electron/einvoicing/tax-math.cjs`):**
   - Never use raw JS floating-point (`+`, `-`, `*`, `/`, `Math.round(x * 100)`) for money, VAT, installments, cheques, returns, WAC, or cash totals.
   - Always use `moneyAdd`, `moneySubtract`, `moneyMultiply`, `moneySum`, `moneyProportion`, `createDecimalMoneyAccumulator`, or BigInt scaling.
2. **Atomic Transactions & Idempotency:**
   - Every ledger/stock mutation MUST execute inside SQLite `db.transaction(...).immediate()` (`BEGIN IMMEDIATE`) and record a durable `operationId` receipt before commit.
   - Replaying the same `operationId` must return the original receipt without double-posting cash, stock, receivables, or installments.
3. **Storage Mutation Policy & Unconditional Server Validation:**
   - `storage:set-batch` in `electron/main.cjs` enforces `invalid_manual_cash_audit`, `validateSalesReturnSettlement`, ADR-002 `applyReturnToSchedule`, and cleared-cheque cancellation guards **unconditionally** (even if the renderer omits `mutation`).
   - `storage-mutation-policy.cjs` enforces:
     - `cashEntries` sign-by-type (`invalid_cash_entry_sign`: inflows `> 0`, outflows `< 0`).
     - `auditLogs` strict overflow-tail-only trimming beyond 1,000 rows (no selective deletion).
     - `IMPORT_COLLECTIONS` (`openingBalances`, `openingSettlements`, `importReceipts`, `installmentSchedules`, `cheques`) are NEVER writable via `storage:set`/`set-batch` and NEVER readable via raw `storage:get*` (`importArchiveNames`).
     - `storage:remove` is restricted strictly to `PREFS` keys (`sidebarCollapsed`, `sidebarOpenGroup`, `dashboardCards`, `dashboardSections`, `whatsNew_lastSeenVersion`) for unscoped owners and is **blocked on LAN**.
     - `FISCALLY_LOCKED_ALLOWED_FIELDS` permits clearing `paymentDueDate` ONLY when `remaining === 0 && paymentDueDate === undefined`.
4. **Strict Branch Isolation (`Branch Scope`):**
   - Every query, mutation, print/PDF window (`internalPrintWebContents` is a `Map<webContentsId, user>`), `payments:record` (`committedRowsForRenderer`), `installments:list`, `cheques:list`, `storage:get-dashboard-summary`, and `einvoicing:*` IPC must enforce `assignedBranchId(user)` / `branchAccessAllowed`.
   - `einvoicing:*` fails closed on `branchId === "default"` for branch-assigned users.
5. **Base-Unit Conservation & Historical Snapshots (`ADR 003`):**
   - Stock is conserved in exact integer base units: `quantity * piecesPerUnit + looseQuantity` (`0 <= looseQuantity < piecesPerUnit`).
   - `sales:create` and `purchases:create` ALWAYS capture `unitConversion`, `costPrice`, and `printTemplate` (`snapshotPrintTemplates(printSettings)`) on posted invoices.
   - `assertPendingAccountingIntegrity` passes previous products to `assertAdditionalInventoryUnits(product, prev)` to enforce `inventory_base_unit_locked`.
6. **Packaging, Licensing & ASAR Integrity:**
   - `electron/license-core.cjs` enforces monotonic `LICENSE_LAST_SEEN_KEY` (never rewinds, no self-heal bypass) and rejects `now + CLOCK_SKEW_MS < issuedAt / subscriptionStartDate` as `clock_tampered`.
   - `verifyAsarIntegrityOrExit()` in `electron/main.cjs` MUST use `require("original-fs")` (NOT Electron's ASAR-patched `fs`, which throws `EISDIR` on `app.asar`) and MUST remain **fail-closed**.
   - `scripts/electron-builder-after-pack.cjs` verifies `RELEASE_LICENSE_BASELINE_SHA256` (`rc.16` Ed25519 SPKI) inside `app.asar`.
   - `scripts/sign-win.cjs` MUST throw when `CI === "true"` or `PARTFLOW_REQUIRE_SIGNING === "1"` and signing fails.
7. **Secrets & Privacy:**
   - Use `safeStorage.encryptString` (`Windows DPAPI`) for MFA secrets (`encryptMfaSecret`), Cloud Archive passphrase, LAN private key/secret, Bosta API key, and SAHL MySQL credentials (with transparent `v1.` legacy decrypt fallback).
   - Never expose `passwordHash` in renderer storage or exports (`storage-security.cjs` redacts to `"[REDACTED]"`). Never log secrets.

---

## 4. Module Map

### 4.1 Electron Backend (`electron/`) — 67 Modules
- **Core Hub & Preload:** `main.cjs` (10.4k LOC IPC/DB/window orchestrator), `preload.cjs` (`window.desktopAPI`), `print-preload.cjs`, `run-electron.cjs`, `window-zoom.cjs`.
- **Financial & Accounting:** `decimal-money.cjs`, `money-safety.cjs`, `sales-totals.cjs`, `sales-numbering.cjs`, `sales-return-settlement.cjs`, `financial-payments.cjs`, `invoice-operations.cjs`, `invoice-edit-protection.cjs`, `installments-cheques.cjs`, `cash-aggregate-safety.cjs`, `delivery-settlement.cjs`, `pos-walk-in.cjs`, `sahl-sale-price.cjs`, `calendar-date.cjs`.
- **Inventory & Branches:** `inventory-units.cjs`, `branch-scope.cjs`, `branch-storage.cjs`, `branch-stock-integrity.cjs`, `mobile-stock-transaction.cjs`.
- **Storage & Projections:** `storage-mutation-policy.cjs`, `storage-security.cjs`, `query-projection.cjs` (`VERSION = 13`), `projection-upgrade-worker.cjs`, `dashboard-summary-worker.cjs`.
- **Security, Auth, Licensing & Backups:** `license-core.cjs`, `license-public-key.cjs`, `machine-fingerprint.cjs`, `mfa.cjs`, `rate-limit.cjs`, `backup-crypto.cjs`, `cloud-archive-restore.cjs`, `update-policy.cjs`.
- **LAN Multi-Terminal (`ADR 001`):** `lan-cert.cjs` (ECDSA P-256 self-signed cert gen + DPAPI storage), `lan-network.cjs` (HTTPS server/client, TLS fingerprint pinning, SSE, session TTL, `LAN_ALLOWED_CHANNELS`).
- **SAHL Migration & Import:** `sahl-mysql.cjs` (`READ ONLY` MySQL extractor + reader provisioning), `sahl-import.cjs`, `sahl-catalog-reconciliation.cjs`, `sahl-staging.cjs`, `import-plan.cjs`, `import-file-worker.cjs` (`yauzl` + `saxes`).
- **Printing & Integrations:** `print-template.cjs`, `bosta-order.cjs`, `bosta-states.json`, `customer-phone.cjs`, `mobile-notifications.cjs`.
- **E-Invoicing (`electron/einvoicing/`):** `ipc.cjs`, `service.cjs`, `einvoicing-store.cjs`, `einvoicing-queue.cjs`, `provider-interface.cjs`, `schemas.cjs`, `secrets.cjs`, `tax-math.cjs`, `http-client.cjs`, `eta-eg-provider.cjs`, `eta/{eta-serializer,eta-signer}.cjs`, `zatca-sa-provider.cjs`, `zatca/{csr,tlv,ubl-builder,xml-canonical,xmldsig}.cjs`, `crypto/{asn1,secp256k1}.cjs`.

### 4.2 Frontend (`src/`)
- **State & Persistence (`src/store/`):** `AppContext.tsx` (orchestrator), `AuthContext.tsx`, `CatalogContext.tsx`, `InvoicingContext.tsx`, `ShiftsContext.tsx`, `ShippingContext.tsx`, `AutoPartsProContext.tsx`, `VehicleCatalogContext.tsx`, `ReportingContext.tsx`, `SettingsContext.tsx`, `UsersContext.tsx`, `AuditLogContext.tsx`, `HydrationContext.tsx` (desktop deferred collection hydration), `persistenceBoundaries.ts`, `_pure.ts`.
- **Feature Modules (`src/features/`):** `customers`, `dataImport`, `einvoicing`, `installments` (`InstallmentsTab`, `ChequesTab`), `invoices` (`InvoicePrintLayout`, `ReceiptPrintLayout`, `StatementPrintLayout`), `invoicing`, `lan` (`LanNetworkCard`), `mobile`, `products`, `quotations`, `returns`, `shipping`, `suppliers`, `vehicles`.
- **Core Libs (`src/lib/`):** `features.ts` (43 feature flags & 3 tiers), `permissions.ts` (13 RBAC modules), `storage.ts` (chunked desktop/web storage cache + `lsSetAwait`), `cashBalance.ts`, `merchandiseReporting.ts`, `returnValidation.ts`, `shiftReconciliation.ts`, `moneySafety.ts`, `format.ts`, `analytics.ts`, `xlsx.ts`, `whatsNew.ts`, `useQueryPage.ts`.
- **Pages (`src/pages/`):** 66 pages covering Activation, FirstRunSetup, Login, Dashboard, POS, Sales/Purchase Invoices (List/New/Edit/Detail/Print/Receipt), Quotations, Returns, Products/Detail/Barcode, Inventory, Stocktakes, Branches, Customers/Detail/Garage/Statement, Suppliers/Detail/Statement, Drivers/Detail/Statement, Cashbox, Dues (with Installments & Cheques tabs), Shifts, ShippingManagement, EInvoicing, WarrantyCenter, VehicleCatalog, PartsFinder, PartAlternatives, PricingRules, PurchasingAssistant, DiscountCodes, Marketing, Reports, AutoPartsReports, AdvancedAnalytics, EmployeeReport, Employees, EmployeeProfile, Users, AuditLog, Alerts, Integrations, BackupAndRestore, LicenseAndUpdates, Settings, Help.

---

## 5. Complete IPC Channel Catalog (147 Channels)

| Domain | Channels | Key Access / Scope Notes |
| --- | --- | --- |
| **Setup & Auth (12)** | `setup:has-owner`, `setup:create-owner`, `auth:login`, `auth:logout`, `auth:get-session`, `auth:verify-second-factor`, `auth:change-password`, `auth:update-profile`, `auth:hash-password`, `auth:begin-account-recovery`, `auth:begin-account-recovery-with-totp`, `auth:complete-account-recovery` | `login` serialized per user + SQLite lock; password change revokes all other local & LAN sessions |
| **MFA (9)** | `mfa:get-policy`, `mfa:update-policy`, `mfa:get-own-status`, `mfa:list-user-statuses`, `mfa:begin-enrollment`, `mfa:confirm-enrollment`, `mfa:disable-own`, `mfa:regenerate-recovery-codes`, `mfa:reset-user` | Requires `twoFactorAuth` license; secrets wrapped in `safeStorage` |
| **Storage (11)** | `storage:get`, `storage:set`, `storage:get-batch`, `storage:set-batch`, `storage:get-collection`, `storage:remove`, `storage:clear-prefix`, `storage:export`, `storage:import`, `storage:adopt-financial-revision`, `storage:financial-mutation-receipt`, `storage:get-dashboard-summary`, `storage:get-dashboard-summary-sync-profile` | `storage:remove` = `PREFS`-only + blocked on LAN; `set-batch` validates returns/cash/cancellations unconditionally; `get-dashboard-summary` rejects print windows |
| **Query & Projection (10)** | `query:page`, `query:detail`, `query:global-search`, `query:statement`, `query:dues-parties`, `query:catalog-search`, `query:catalog-detail`, `query:branch-stock-detail`, `projection:get-status`, `projection:start` | Backed by SQLite `pf_*` v13; strict `branchId` scoping |
| **Sales, Purchases, Payments (6)** | `sales:create`, `sales:commit`, `purchases:create`, `payments:record`, `payments:acknowledge-visible`, `shipping:settle-cod` | `BEGIN IMMEDIATE` + `operationId`; `payments:record` scopes `committedRows` by branch; `sales:create` uses O(1) `discountCodeUsage` |
| **Installments & Cheques (8)** | `installments:list`, `installments:create-schedule`, `cheques:list`, `cheques:create`, `cheques:deposit`, `cheques:clear`, `cheques:bounce`, `cheques:cancel` | `BEGIN IMMEDIATE` + `installment_cheque_operations`; strict branch filter; outgoing cheque preserves & reverses `overpayment` |
| **Inventory & Stock (7)** | `inventory:adjust`, `inventory:pending-adjustment`, `inventory:acknowledge-adjustment`, `stock:transfer`, `stock:apply-take`, `opening-balances:list`, `opening-balances:settle` | Base-unit conservation; branch-scoped |
| **Print & Dialog (6)** | `print:route`, `print:save-pdf-route`, `print:current-window`, `print:save-current-pdf`, `print:close-current-window`, `dialog:select-directory` | `printAccessError` checked before window open & after PDF Save dialog; `internalPrintWebContents` carries user for branch-scoped balance |
| **Backup & Cloud (10)** | `backup:encrypt-content`, `backup:decrypt-content`, `backup:write-file`, `backup:restore-snapshot`, `backup:select-directory`, `cloud-archive:get-status`, `cloud-archive:set-passphrase`, `cloud-archive:sync-now`, `cloud-archive:preview-restore`, `cloud-archive:restore` | Owner-only; AES-256-GCM + bounded `scrypt`; atomic restore |
| **Data Import / SAHL (12)** | `data-import:read`, `data-import:preview`, `data-import:commit`, `data-import:edit-rows`, `data-import:sheet-rows`, `data-import:status`, `data-import:archive`, `data-import:sahl-detect`, `data-import:sahl-provision-reader`, `data-import:sahl-mysql-read`, `data-import:sahl-find-exports`, `data-import:sahl-load-discovered` | Owner-only + `dataImport` license; `READ ONLY` MySQL; explicit `selectedUpdateKeys`; atomic `before-import-*` backup |
| **E-Invoicing (15)** | `einvoicing:get-config`, `save-config`, `test-connection`, `get-overview`, `list-documents`, `get-source-status`, `submit`, `submit-batch`, `retry`, `check-status`, `cancel`, `drain-queue`, `zatca:generate-csr`, `zatca:onboard-compliance`, `zatca:onboard-production`, `zatca:run-compliance-checks` | RBAC `einvoicing:*` + fail-closed branch checks (disallows `"default"` for branch-scoped users) |
| **LAN Multi-Terminal (9)** | `lan:get-status`, `lan:start-host`, `lan:stop-host`, `lan:create-pairing`, `lan:list-terminals`, `lan:revoke-terminal`, `lan:pair-terminal`, `lan:disconnect-client`, `lan:reconnect-client` | Owner-gated when local owner exists; blocked over LAN itself |
| **Bosta (10)** | `integrations:bosta:get-config`, `save-config`, `test`, `test-webhook`, `cities`, `districts`, `create-delivery`, `track-delivery`, `refresh-order`, `sync-webhook-events` | Requires `bostaIntegration` license; API key in `safeStorage` |
| **Licensing, Branches, Mobile, Support, Updates (22)** | `license:*` (9), `branch-license:*` (3), `mobile-stock-ops:*` (3), `support:reset-owner-password` (1), `updates:*` (7) | Local-only (blocked on LAN) |

---

## 6. Critical Gotchas & Pitfalls for AI Agents

Read these before changing anything — every item below is a real trap caught during production verification:

1. **NEVER read `app.asar` with standard `fs` inside packaged Electron:** Electron patches `fs` so `app.asar` behaves like a virtual directory (`EISDIR`). Always use `require("original-fs")` when hashing or reading raw `app.asar` bytes (`electron/main.cjs:verifyAsarIntegrityOrExit`).
2. **Module-scope vs `registerIpc()` scope in `electron/main.cjs`:** Window lifecycle handlers in `createWindow()` (module scope) CANNOT reference variables declared inside `registerIpc()`. Keep shared maps (`rendererSessions`, `rendererFinancialRevisions`, `printDocumentNames`) at module scope!
3. **Node 25+ & Vitest (`jsdom`):** Run Vitest with `NODE_OPTIONS=--no-experimental-webstorage` on Node 25+ so `localStorage` mocks in `jsdom` work properly.
4. **VM-Sandbox Smoke Scripts (`scripts/*-smoke.cjs`):** `scripts/fin-05-storage-ipc-smoke.cjs`, `scripts/driver-delivery-settlement-smoke.cjs`, and `scripts/pf-fa-h01-native-smoke.cjs` slice handler code out of `electron/main.cjs` and run it in `node:vm` with mocked globals. Whenever you reference a new outer helper/variable inside `storage:set`, `storage:remove`, `purchases:create`, `payments:record`, or `shipping:settle-cod`, update those VM sandboxes too and run `tests/unit/electron/{fin-05-accounting,driver-delivery-settlement,pf-fa-h01-purchase-balance}.test.ts`!
5. **`financialRevision` sync with `AppContext.tsx`:** Commands that return `committedRows` (`payments:record`, `shipping:settle-cod`) do NOT call `adoptFinancialRevision` in `AppContext.tsx`. When incrementing `financialRevision` on those commands, ALSO update `rendererFinancialRevisions.set(event.sender.id, financialRevision)` for the calling sender so its next `storage:set-batch` doesn't fail with `stale_financial_snapshot`.
6. **`printRoute` fast path vs custom template snapshot:** Every posted invoice snapshots `printTemplate` (`snapshotPrintTemplates`), but default A4 invoices without custom `settings.printTemplates` still route to fast `buildInvoicePrintHtml` (which displays customer balance `"مديونية العميل"`). Only non-default snapshots (`paper !== "A4"`, custom fields/columns) or receipts or configured `settings.printTemplates` open `openRendererPrintDocument`.
7. **Deferred Collection Hydration on Desktop:** On Desktop, `customers`, `suppliers`, `salesInvoices`, `purchaseInvoices`, `cashEntries`, etc. start as `[]` until hydrated or queried via `desktopAPI.query`. Any UI tab/dialog reading those arrays from context (e.g., `InstallmentsTab`, `ChequesTab`) MUST either use `desktopAPI.query` or call `hydrateCollections(...)` on mount.
8. **React 19 ESLint `react-hooks/refs`:** Do NOT read or write `ref.current` during render (do ref updates inside `useEffect` or event handlers, and never declare state below a `useCallback` that references its setter).
9. **Local Date vs UTC Date in E2E Tests:** `branchDashboard` / `dashboard` use local calendar date (`localDate(now)`). Never seed "today's invoice" in E2E tests with `new Date().toISOString().slice(0, 10)` (breaks between 00:00 and 02:00 UTC+2 Cairo time!).
10. **Never touch real shop data or parent repo unexpectedly:** Always run tests in isolated temp profiles (`%TEMP%`) and keep `HW_E2E=1` strictly out of production builds.

---

## 7. Exact Verification & Packaging Commands (Windows PowerShell 5.1)

```powershell
# 1. Typecheck, Lint, and Production Frontend Build
$env:NODE_OPTIONS = "--no-experimental-webstorage"
npm run typecheck:tests
npm run lint
npm run build

# 2. Full Vitest Suite (172 files / 1,729 tests)
npx vitest run

# 3. Critical Playwright Electron E2E Regression Suite
Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
npx playwright test tests/e2e/flows/lan-multi-terminal.spec.ts tests/e2e/flows/installments-and-cheques.spec.ts tests/e2e/flows/financial-audit-remediation.spec.ts -g "E2E-LAN-001|E2E-ADR002|configured receipt and DotMatrix|assigned employee can post and query invoices only in the assigned branch|three inventory units conserve branch stock|optional invoice VAT is recorded|encrypted synthetic backup restores"

# 4. Signed Windows NSIS Installer Packaging (enforcing valid Authenticode signature)
$env:PARTFLOW_REQUIRE_SIGNING = "1"
node scripts/prepare-dist-win.cjs
npm run build
npx electron-builder --win nsis --config.directories.output=release/final --config.electronDist=node_modules/electron/dist
```

### Current Verified Baseline (`release/partflow-11.0.0`)
- **Tests:** `172/172` Vitest files (`1,729/1,729` tests), `7/7` critical Electron E2E tests, `0` TS errors, `0` ESLint errors.
- **Packaging Gate:** `afterPack` verifies `app.asar` entry hashes + `rc.16` Ed25519 SPKI key + `package.json` version `11.0.0`; `sign-win.cjs` signs `PartFlow.exe`, `elevate.exe`, uninstaller, and `PartFlow-11.0.0-Setup.exe` with SHA-256 + DigiCert RFC-3161 timestamp.
- **Commercial Release Note:** Current local signing cert (`E950B2D3C22831B0EDE52E0F69D7C0C422BCBE02`) is self-signed; replace with a publicly trusted OV/EV code-signing cert (`WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD`) before broad external distribution to eliminate Windows SmartScreen warnings.
