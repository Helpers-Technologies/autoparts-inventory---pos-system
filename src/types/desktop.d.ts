import type {
  AppUser,
  AuditLog,
  BranchActivationResult,
  BranchCreationResult,
  BranchLicenseStatus,
  BostaIntegrationConfig,
  CashEntry,
  DeliveryOrder,
  EInvoicingConfigView,
  EInvoicingDocumentSummary,
  EInvoicingEnvironment,
  EInvoicingPlatform,
  EInvoicingStats,
  LicenseStatus,
  LoginResult,
  TrialCatalogTier,
  TrialStatus,
  TrialWorkspaceMode,
  MfaActionError,
  MfaPolicy,
  MfaPolicyMode,
  MfaStatus,
  MfaUserStatus,
  Product,
  PurchaseInvoice,
  SalesInvoice,
  StockMovement,
} from "./index";
import type { MobileStockOp, MobileStockCommitResult } from "../features/mobile/mobileStockOps";

export interface StockAdjustmentIntent {
  operationId: string;
  productId: string;
  delta: number;
  looseDelta?: number;
  reason: string;
}

// Mirrors normalizeUpdateRelease() in electron/update-policy.cjs, which is
// fed straight from the portal's /api/public/updates/check response.
type DesktopUpdateRelease = {
  id: string;
  version: string;
  title: string;
  notes?: string;
  severity: "normal" | "important" | "critical" | "emergency";
  publishedAt: string | null;
  policy?: { message?: string; deadlineAt?: string };
  artifactSize?: number | null;
};

type ProjectionUpgradeStatus = {
  state: "NOT_REQUIRED" | "REQUIRED" | "PREPARING" | "BUILDING" | "VALIDATING" | "FINALIZING" | "COMPLETE" | "FAILED" | "INTERRUPTED";
  percent: number;
  processedRecords: number;
  totalRecords: number;
  entity?: string;
  chunk?: number;
  chunks?: number;
  detail?: string;
  errorCode?: string;
  completedAt?: string;
  workerRssBytes?: number;
  mainRssBytes?: number;
};

// A phone/tablet/browser paired with this shop, as returned by the portal's
// /api/v1/mobile/devices. `lastSeenAt` is stamped on every authenticated read
// from the app, so it doubles as "last activity".
export type LinkedMobileDevice = {
  id: number;
  deviceName: string;
  platform: "android" | "ios" | "web" | "windows" | "macos" | "linux" | null;
  appVersion: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  lastLoginAt: string | null;
  revoked: boolean;
  revokedAt: string | null;
  userDisplayName: string;
  userRole: "owner" | "supervisor";
  activeSessions: number;
};

export interface LanTerminalSummary {
  id: string;
  label: string;
  branchId: string;
  createdAt: string;
  createdByUserId: string;
  lastSeenAt: string | null;
  lastUserId: string | null;
  lastUserName: string | null;
  revokedAt: string | null;
  status: "online" | "paired" | "revoked";
}

export interface LanHostStatus {
  running: boolean;
  port: number | null;
  bindAddress: string | null;
  fingerprint: string;
  localAddresses: string[];
  onlineCount: number;
  terminals: LanTerminalSummary[];
}

export interface LanClientStatus {
  status: "connecting" | "connected" | "reconnecting" | "offline" | "revoked";
  lastError: string | null;
  lastRevision: number;
  host: string;
  port: number;
  terminalId: string;
  label: string;
  branchId: string;
  shopName: string;
  fingerprint: string;
}

export interface LanStatusSnapshot {
  ok?: boolean;
  error?: string;
  mode: "standalone" | "host" | "client";
  host: LanHostStatus;
  client: LanClientStatus | null;
}

export interface LanPairingResult {
  ok: boolean;
  error?: string;
  code?: string;
  pairingToken?: string;
  host?: string;
  port?: number;
  fingerprint?: string;
  branchId?: string;
  label?: string;
  expiresAt?: string;
}

export interface LanRemoteRevisionEvent {
  type: "revision" | "resync";
  financialRevision: number;
  channel: string;
  sourceTerminalId: string;
  at: string;
}

declare global {
  interface Window {
    desktopAPI?: {
      platform: "electron";
      dataImport: import("./dataImport").DataImportApi;
      openingBalances: import("./dataImport").OpeningBalancesApi;
      installments?: {
        list: (filter?: { invoiceId?: string; customerId?: string }) => Promise<
          { ok: true; schedules: import("./index").InstallmentSchedule[] } | { ok: false; error: string }
        >;
        createSchedule: (command: {
          operationId: string;
          invoiceId: string;
          count?: number;
          firstDueDate?: string;
          intervalDays?: number;
          customItems?: Array<{ dueDate: string; amount: number }>;
        }) => Promise<
          { ok: true; schedule: import("./index").InstallmentSchedule; replayed?: boolean; revision?: number }
          | { ok: false; error: string }
        >;
      };
      cheques?: {
        list: (filter?: { direction?: "incoming" | "outgoing"; status?: string; partyId?: string }) => Promise<
          { ok: true; cheques: import("./index").ChequeRecord[] } | { ok: false; error: string }
        >;
        create: (command: {
          operationId: string;
          direction: "incoming" | "outgoing";
          chequeNumber: string;
          bankName: string;
          partyId: string;
          partyName?: string;
          invoiceId?: string;
          branchId?: string;
          amount: number;
          issueDate?: string;
          dueDate: string;
          notes?: string;
        }) => Promise<
          { ok: true; cheque: import("./index").ChequeRecord; replayed?: boolean; revision?: number }
          | { ok: false; error: string }
        >;
        deposit: (command: { operationId: string; chequeId: string; note?: string }) => Promise<
          { ok: true; cheque: import("./index").ChequeRecord; replayed?: boolean; revision?: number }
          | { ok: false; error: string }
        >;
        clear: (command: { operationId: string; chequeId: string; note?: string }) => Promise<
          { ok: true; cheque: import("./index").ChequeRecord; replayed?: boolean; revision?: number }
          | { ok: false; error: string }
        >;
        bounce: (command: { operationId: string; chequeId: string; note?: string }) => Promise<
          { ok: true; cheque: import("./index").ChequeRecord; replayed?: boolean; revision?: number }
          | { ok: false; error: string }
        >;
        cancel: (command: { operationId: string; chequeId: string; note?: string }) => Promise<
          { ok: true; cheque: import("./index").ChequeRecord; replayed?: boolean; revision?: number }
          | { ok: false; error: string }
        >;
      };
      /**
       * True only inside the hidden renderer that the main process spawns to
       * render a document for PDF export. That window is authorized by the
       * main-side session+permission check before it is created, so the print
       * pages may render without an interactive login. Undefined/false in the
       * normal app window.
       */
      isInternalPrint?: boolean;
      license: {
        getMachineCode: () => Promise<string>;
        getStatus: () => Promise<LicenseStatus>;
        getReferral: () => Promise<
          | {
              ok: true;
              code: string;
              url: string;
              currency: string;
              summary: {
                totalReferrals: number;
                pendingMinor: number;
                approvedMinor: number;
                paidMinor: number;
                totalCommissionMinor: number;
              };
              history: Array<{
                id: number;
                referredShopName: string;
                status: "invited" | "pending" | "approved" | "paid" | "cancelled";
                commissionAmountMinor: number;
                currency: string;
                createdAt: string | null;
                convertedAt: string | null;
                approvedAt: string | null;
                paidAt: string | null;
                paymentReference: string | null;
              }>;
            }
          | {
              ok: false;
              error:
                | "not_authorized"
                | "license_inactive"
                | "online_service_unavailable"
                | "referral_not_available"
                | "invalid_server_response";
            }
        >;
        getCommerceSyncStatus: () => Promise<
          | {
              ok: true;
              lastSyncedAt: string | null;
              lastError: { message: string; at: string } | null;
              publisherId: string;
            }
          | { ok: false; error: "not_authorized" }
        >;
        getMobileLinkStatus: () => Promise<
          | {
              ok: true;
              allowedRole: boolean;
              featureLicensed: boolean;
              twoFactorLicensed: boolean;
              mfaEnabled: boolean;
              role: "owner" | "supervisor";
            }
          | { ok: false; error: "not_authorized" }
        >;
        /**
         * Stock work queued by a phone in the warehouse. The desktop applies
         * it — a phone never writes a quantity — and reports back what it did.
         */
        commitMobileStockOps: (ops: MobileStockOp[]) => Promise<MobileStockCommitResult>;
        fetchMobileStockOps: () => Promise<
          | {
              ok: true;
              ops: Array<{
                clientOpId: string;
                kind: "add" | "remove" | "count";
                productId: string;
                productName?: string;
                scannedCode?: string;
                quantityMilli: number;
                note?: string;
                deviceLabel?: string;
                actorName?: string;
                createdAt?: string;
              }>;
            }
          | { ok: false; error: string }
        >;
        resolveMobileStockOps: (
          results: Array<{
            clientOpId: string;
            status: "applied" | "rejected";
            rejectReason?: string;
            appliedDeltaMilli?: number;
            resultingQuantityMilli?: number;
          }>,
        ) => Promise<{ ok: boolean; applied?: number; rejected?: number; error?: string }>;
        createMobilePairing: (
          password: string,
          verificationCode: string,
          label?: string,
        ) => Promise<
          | {
              ok: true;
              activationCode: string;
              expiresAt: string;
              user: { name: string; username: string; role: "owner" | "employee" };
            }
          | { ok: false; error: string; remainSeconds?: number; attemptsRemaining?: number }
        >;
        getCloudArchiveStatus: () => Promise<
          | {
              ok: true;
              featureLicensed: boolean;
              configured: boolean;
              lastArchivedAt: string | null;
              lastError: { message: string; at: string } | null;
              serviceAvailable: boolean;
            }
          | { ok: false; error: string }
        >;
        setCloudArchivePassphrase: (
          password: string,
          passphrase: string,
        ) => Promise<{ ok: boolean; error?: string; keyCount?: number }>;
        syncCloudArchiveNow: () => Promise<{ ok: boolean; error?: string; keyCount?: number; skipped?: boolean }>;
        previewCloudArchiveRestore: (passphrase: string) => Promise<
          | { ok: true; capturedAt: string | null; appVersion: string | null; keyCount: number }
          | { ok: false; error: string }
        >;
        restoreCloudArchive: (passphrase: string) => Promise<
          | { ok: true; keyCount: number; capturedAt: string | null; requiresReload: boolean }
          | { ok: false; error: string }
        >;
        listMobileDevices: () => Promise<
          | { ok: true; devices: LinkedMobileDevice[] }
          | { ok: false; error: string }
        >;
        revokeMobileDevice: (
          deviceId: number,
          /** Ends the session but keeps the device paired for account + 2FA sign-in. */
          keepTrust?: boolean,
        ) => Promise<
          | { ok: true; sessionsRevoked: number; trustRemoved: boolean }
          | { ok: false; error: string }
        >;
        activate: (
          serial: string,
        ) => Promise<{ ok: boolean; status: LicenseStatus }>;
        onRevoked: (cb: () => void) => () => void;
        onRestored: (cb: () => void) => () => void;
      };
      trial?: {
        getStatus: () => Promise<TrialStatus>;
        activateOnline: (input: {
          trialCode?: string;
          name?: string;
          phone?: string;
          shopName?: string;
          businessType?: string;
          email?: string;
        }) => Promise<{ ok: boolean; status?: LicenseStatus; error?: string; message?: string }>;
        activateToken: (token: string) => Promise<{ ok: boolean; status?: LicenseStatus; error?: string; message?: string }>;
        setPreviewTier: (tier: TrialCatalogTier) => Promise<{ ok: boolean; status: LicenseStatus }>;
        switchWorkspace: (mode: TrialWorkspaceMode) => Promise<{ ok: boolean; reloadRequired?: boolean; mode?: TrialWorkspaceMode; error?: string }>;
        resetDemoSandbox: () => Promise<{ ok: boolean; reloadRequired?: boolean; error?: string }>;
        claimTourBonus: () => Promise<{ ok: boolean; status?: LicenseStatus; bonusAdded?: number }>;
        onQuotaBlocked: (cb: (payload: { code: string; resource?: string; message: string }) => void) => () => void;
      };
      support?: {
        listTools: () => Promise<Array<{ id: string; label: string; installed: boolean }>>;
        launchTool: (toolId: "anydesk" | "rustdesk" | "teamviewer") => Promise<{ ok: boolean; error?: string }>;
        openWhatsapp: (extraNote?: string) => Promise<{ ok: boolean }>;
      };
      branchLicensing: {
        getStatus: () => Promise<BranchLicenseStatus>;
        activate: (serial: string) => Promise<BranchActivationResult>;
        createBranch: (input: {
          name: string;
          address?: string;
          phone?: string;
        }) => Promise<BranchCreationResult>;
      };
      integrations: {
        bosta: {
          getConfig: () => Promise<{
            ok: boolean;
            error?: string;
            config?: BostaIntegrationConfig;
          }>;
          saveConfig: (config: {
            apiKey?: string;
            enabled: boolean;
            autoTrackingEnabled?: boolean;
            autoTrackingIntervalMinutes?: number;
            businessLocationId?: string;
            webhookUrl?: string;
            webhookHeaderName?: string;
            webhookHeaderValue?: string;
            webhookPollToken?: string;
            defaultPackageType: NonNullable<DeliveryOrder["packageType"]>;
            allowOpenPackage: boolean;
          }) => Promise<{
            ok: boolean;
            error?: string;
            config?: BostaIntegrationConfig;
          }>;
          testConnection: () => Promise<{
            ok: boolean;
            error?: string;
            pickupLocations?: Array<{ id: string; name: string }>;
          }>;
          createDelivery: (orderId: string) => Promise<{ ok: boolean; error?: string; order?: DeliveryOrder; replayed?: boolean }>;
          refreshOrder: (orderId: string) => Promise<{ ok: boolean; error?: string; order?: DeliveryOrder }>;
          trackDelivery: (
            reference: string,
          ) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
          getCities: () => Promise<{
            ok: boolean;
            error?: string;
            data?: unknown;
          }>;
          getDistricts: (
            cityId: string,
          ) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
          estimatePrice: (payload: {
            dropOffCity: string;
            cod: number;
            size: "Normal" | "Light Bulky" | "Heavy Bulky";
          }) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
          getPricingPlan: (payload: {
            tierIdSelector: "c__CT4DU9I" | "yiqKg_aGM1";
            pickupSectorId: number;
            vatIncluded?: boolean;
          }) => Promise<{ ok: boolean; error?: string; data?: unknown }>;
          testWebhook: (payload?: {
            webhookUrl?: string;
            webhookPollToken?: string;
          }) => Promise<{
            ok: boolean;
            error?: string;
            stage?: "url" | "token" | "network" | "health" | "authorization" | "complete";
            status?: number;
            service?: string;
            pendingEvents?: number;
          }>;
          syncWebhookEvents: () => Promise<{
            ok: boolean;
            error?: string;
            orders?: DeliveryOrder[];
          }>;
        };
        einvoicing: {
          getOverview: (payload?: { branchId?: string }) => Promise<{
            ok: boolean;
            error?: string;
            branchId?: string;
            active?: { platform: EInvoicingPlatform; environment: EInvoicingEnvironment; enabled: boolean } | null;
            stats?: EInvoicingStats;
          }>;
          getConfig: (payload: {
            branchId: string;
            platform: EInvoicingPlatform;
            environment: EInvoicingEnvironment;
          }) => Promise<{ ok: boolean; error?: string; data?: EInvoicingConfigView }>;
          saveConfig: (payload: {
            branchId: string;
            platform: EInvoicingPlatform;
            environment: EInvoicingEnvironment;
            productionConfirmed?: boolean;
            config: Record<string, unknown>;
            secrets?: {
              clientSecret?: string;
              usbPin?: string;
              signerSharedSecret?: string;
            };
          }) => Promise<{ ok: boolean; error?: string; validationErrors?: string[]; data?: EInvoicingConfigView }>;
          testConnection: (payload: {
            branchId: string;
            platform: EInvoicingPlatform;
            environment: EInvoicingEnvironment;
          }) => Promise<{ ok: boolean; error?: string; message?: string; mode?: string }>;
          zatcaGenerateCsr: (payload: {
            branchId: string;
            environment: EInvoicingEnvironment;
          }) => Promise<{ ok: boolean; error?: string; egsSerialNumber?: string; commonName?: string; templateName?: string; data?: EInvoicingConfigView }>;
          zatcaOnboardCompliance: (payload: {
            branchId: string;
            environment: EInvoicingEnvironment;
            otp: string;
          }) => Promise<{ ok: boolean; error?: string; requestId?: string; data?: EInvoicingConfigView }>;
          zatcaRunComplianceChecks: (payload: {
            branchId: string;
            environment: EInvoicingEnvironment;
          }) => Promise<{ ok: boolean; error?: string; reportingStatus?: string; data?: EInvoicingConfigView }>;
          zatcaOnboardProduction: (payload: {
            branchId: string;
            environment: EInvoicingEnvironment;
          }) => Promise<{ ok: boolean; error?: string; requestId?: string; data?: EInvoicingConfigView }>;
          listDocuments: (payload?: {
            branchId?: string;
            platform?: EInvoicingPlatform;
            environment?: EInvoicingEnvironment;
            status?: string;
            dateFrom?: string;
            dateTo?: string;
            search?: string;
            limit?: number;
            offset?: number;
          }) => Promise<{ ok: boolean; error?: string; total?: number; items?: EInvoicingDocumentSummary[]; stats?: EInvoicingStats }>;
          getSourceStatus: (payload: {
            sourceType?: "salesInvoice" | "salesReturn";
            sourceId: string;
          }) => Promise<{ ok: boolean; error?: string; locked?: boolean; documents?: EInvoicingDocumentSummary[]; primary?: EInvoicingDocumentSummary | null }>;
          submit: (payload: {
            sourceType?: "salesInvoice" | "salesReturn";
            sourceId: string;
            platform?: EInvoicingPlatform;
            environment?: EInvoicingEnvironment;
            docMode?: "auto" | "invoice" | "receipt" | "b2b" | "b2c";
          }) => Promise<{ ok: boolean; retryable?: boolean; error?: string; document?: EInvoicingDocumentSummary }>;
          submitBatch: (payload: {
            documentIds: string[];
          }) => Promise<{ ok: boolean; error?: string; results?: Array<{ id: string; ok: boolean; status?: string; error?: string }> }>;
          retry: (payload: { documentId: string }) => Promise<{ ok: boolean; retryable?: boolean; error?: string; document?: EInvoicingDocumentSummary }>;
          checkStatus: (payload: { documentId: string }) => Promise<{ ok: boolean; error?: string; document?: EInvoicingDocumentSummary }>;
          cancel: (payload: { documentId: string; reason: string }) => Promise<{ ok: boolean; error?: string; requiresCreditNote?: boolean; document?: EInvoicingDocumentSummary }>;
          drainQueue: () => Promise<{ ok: boolean; error?: string; processed?: number }>;
        };
      };
      setup: {
        createOwner: (
          username: string,
          password: string,
          prepareMigration?: boolean,
        ) => Promise<{ ok: boolean; user?: AppUser; error?: string }>;
        hasOwner: () => Promise<boolean>;
        selectDirectory: () => Promise<string | null>;
      };
      auth: {
        login: (
          username: string,
          password: string,
        ) => Promise<LoginResult & { user?: AppUser }>;
        getSession: () => Promise<{
          ok: boolean;
          user?: AppUser;
          error?: "not_authenticated";
        }>;
        verifySecondFactor: (
          challengeId: string,
          code: string,
        ) => Promise<
          LoginResult & {
            user?: AppUser;
            usedMethod?: "totp" | "recovery_code";
            recoveryCodesRemaining?: number;
          }
        >;
        beginAccountRecovery: (recoveryCode: string) => Promise<{
          ok: boolean;
          challengeId?: string;
          expiresAt?: string;
          username?: string;
          error?: "invalid_recovery_code" | "rate_limited";
          remainSeconds?: number;
        }>;
        beginAccountRecoveryWithTotp: (
          username: string,
          code: string,
        ) => Promise<{
          ok: boolean;
          challengeId?: string;
          expiresAt?: string;
          username?: string;
          error?:
            | "invalid_code"
            | "invalid_recovery_code"
            | "code_reused"
            | "rate_limited";
          remainSeconds?: number;
          attemptsRemaining?: number;
        }>;
        completeAccountRecovery: (
          challengeId: string,
          newPassword: string,
          resetMfa: boolean,
        ) => Promise<{
          ok: boolean;
          username?: string;
          mfaReset?: boolean;
          requiresMfaEnrollment?: boolean;
          error?:
            | "invalid_input"
            | "challenge_expired"
            | "invalid_challenge"
            | "user_missing";
        }>;
        logout: () => Promise<{ ok: boolean }>;
        hashPassword: (password: string) => Promise<string>;
        changePassword: (
          userId: string,
          currentPassword: string,
          newPassword: string,
        ) => Promise<{
          ok: boolean;
          user?: AppUser;
          error?:
            | "invalid_input"
            | "user_missing"
            | "invalid_current_password"
            | "not_authorized";
        }>;
        updateProfile: (
          userId: string,
          name: string,
          currentPassword?: string,
          newPassword?: string,
        ) => Promise<{
          ok: boolean;
          user?: AppUser;
          error?:
            | "invalid_input"
            | "user_missing"
            | "invalid_current_password"
            | "not_authorized";
        }>;
        resetOwnerPassword: (
          supportCode: string,
          username: string,
          password: string,
        ) => Promise<{
          ok: boolean;
          user?: AppUser;
          error?:
            | "invalid_support_code"
            | "machine_mismatch"
            | "support_code_expired"
            | "support_code_already_used"
            | "owner_missing"
            | "invalid_input"
            | "username_taken"
            | "rate_limited";
          remainSeconds?: number;
        }>;
      };
      mfa: {
        getOwnStatus: () => Promise<
          ({ ok: true } & MfaStatus) | { ok: false; error: MfaActionError }
        >;
        beginEnrollment: (password: string) => Promise<{
          ok: boolean;
          challengeId?: string;
          expiresAt?: string;
          manualKey?: string;
          otpauthUri?: string;
          error?: MfaActionError;
        }>;
        confirmEnrollment: (
          challengeId: string,
          code: string,
        ) => Promise<{
          ok: boolean;
          recoveryCodes?: string[];
          recoveryCodesRemaining?: number;
          user?: AppUser;
          loginCompleted?: boolean;
          error?: MfaActionError;
          attemptsRemaining?: number;
        }>;
        disableOwn: (
          password: string,
          verificationCode: string,
        ) => Promise<{
          ok: boolean;
          error?: MfaActionError;
        }>;
        regenerateRecoveryCodes: (
          password: string,
          verificationCode: string,
        ) => Promise<{
          ok: boolean;
          recoveryCodes?: string[];
          recoveryCodesRemaining?: number;
          error?: MfaActionError;
        }>;
        getPolicy: () => Promise<{
          ok: boolean;
          policy?: MfaPolicy;
          error?: MfaActionError;
        }>;
        updatePolicy: (mode: MfaPolicyMode) => Promise<{
          ok: boolean;
          policy?: MfaPolicy;
          error?: MfaActionError;
          missingUsers?: Array<Pick<AppUser, "id" | "name" | "username">>;
        }>;
        listUserStatuses: () => Promise<{
          ok: boolean;
          users?: MfaUserStatus[];
          error?: MfaActionError;
        }>;
        resetUser: (
          userId: string,
          ownerPassword: string,
          verificationCode: string,
        ) => Promise<{ ok: boolean; error?: MfaActionError }>;
      };
      print: {
        current?: () => Promise<{ ok: boolean; error?: string }>;
        saveCurrentPdf?: () => Promise<{ ok: boolean; error?: string; path?: string }>;
        route: (route: string) => Promise<{ ok: boolean; error?: string }>;
        savePdfRoute: (
          route: string,
        ) => Promise<{ ok: boolean; error?: string; path?: string }>;
      };
      storage: {
        adoptFinancialRevision?: (revision: number) => Promise<boolean>;
        get: (key: string) => string | null;
        set: (key: string, value: string) => boolean;
        remove: (key: string) => boolean;
        clearPrefix: (prefix: string) => boolean;
        export: () => Promise<{
          version: number;
          timestamp: string;
          rows: { key: string; value: string; updated_at: string }[];
        }>;
        import: (payload: unknown) => Promise<{ ok: boolean }>;
        getBatch: () => Promise<Record<string, string>>;
        /** Every row of one collection, for those held back from getBatch. */
        getCollection?: (name: string) => Promise<Record<string, string>>;
        getDashboardSummary?: () => Promise<unknown>;
        setBatch: (entries: Record<string, string>, mutation?: import("../lib/storage").FinancialMutationProof) => Promise<boolean>;
        financialMutationReceipt?: (operationId: string) => Promise<{ ok: boolean; document?: SalesInvoice | PurchaseInvoice | import("./index").SalesReturn | import("./index").PurchaseReturn | import("./index").CashEntry | null }>;
        commitSale: (entries: Record<string, string>) => Promise<boolean>;
      };
      query?: {
        page: (entity: string, input: Record<string, unknown>) => Promise<{
          ok: boolean; rows?: unknown[]; page?: number; pageSize?: number; total?: number;
          totals?: { total: number; paid: number; remaining: number; returns?: number };
          facets?: Record<string, number>;
          queryMs?: number; payloadBytes?: number; error?: string;
        }>;
        detail: (entity: string, id: string) => Promise<{
          ok: boolean; row?: unknown | null; queryMs?: number; payloadBytes?: number; error?: string;
        }>;
        globalSearch: (input: { q: string }) => Promise<{
          ok: boolean; rows?: Array<{ kind: string; id: string; label: string; subtitle: string; to: string }>;
          queryMs?: number; payloadBytes?: number; error?: string;
        }>;
        statement: (kind: "customer" | "supplier", partyId: string, input: Record<string, unknown>) => Promise<{
          ok: boolean; rows?: unknown[]; total?: number; balance?: number; totals?: { total: number; paid: number; remaining: number };
          queryMs?: number; payloadBytes?: number; error?: string;
        }>;
        duesParties: (input: Record<string, unknown>) => Promise<{
          ok: boolean; rows?: unknown[]; total?: number; page?: number; pageSize?: number; error?: string;
        }>;
        catalogSearch: (entity: "customers" | "suppliers" | "products", input: { q?: string; limit?: number }) => Promise<{
          ok: boolean;
          rows?: Array<{ id: string; name: string; code?: string; phone?: string; balance?: number; openInvoices?: number }>;
          queryMs?: number; payloadBytes?: number; error?: string;
        }>;
        catalogDetail: (entity: "customers" | "suppliers" | "products", id: string) => Promise<{
          ok: boolean; row?: unknown | null; queryMs?: number; payloadBytes?: number; error?: string;
        }>;
        branchStockDetail: (branchId: string, productId: string) => Promise<{
          ok: boolean; row?: { branchId: string; productId: string; quantity: number } | null; error?: string;
        }>;
      };
      purchases?: {
        create: (command: unknown) => Promise<{ ok: boolean; replayed?: boolean; revision?: number; committedRows?: Record<string, string>; error?: string; invoice?: PurchaseInvoice; productPatches?: Array<Pick<Product, "id"> & Partial<Product>>; branchStockPatches?: BranchStock[]; cashEntries?: CashEntry[]; movements?: StockMovement[]; auditEntries?: AuditLog[] }>;
      };
      inventory?: {
        adjust: (command: Omit<StockAdjustmentIntent, "operationId"> & { operationId?: string; recoverOnly?: boolean; retainForRecovery?: boolean }) => Promise<{
          ok: boolean; error?: string; revision?: number; replayed?: boolean; product?: Product;
          movement?: StockMovement; audit?: AuditLog; committedRows?: Record<string, string>;
        }>;
        pendingAdjustment: () => Promise<{ ok: boolean; error?: string; intent?: StockAdjustmentIntent }>;
        acknowledgeAdjustment: (operationId: string) => Promise<boolean>;
        transfer?: (command: Omit<import("./index").StockTransfer, "id" | "transferNumber" | "createdAt" | "status"> & { operationId: string }) => Promise<{
          ok: boolean; revision?: number; transfer?: import("./index").StockTransfer; branchStocks?: BranchStock[]; committedRows?: Record<string, string>; error?: string;
        }>;
        applyStocktake?: (command: { id: string; counts: import("./index").StocktakeItem[] }) => Promise<{
          ok: boolean; revision?: number; stocktakes?: import("./index").Stocktake[]; branchStocks?: BranchStock[];
          productPatches?: Array<Pick<Product, "id" | "quantity" | "looseQuantity">>; movements?: StockMovement[]; committedRows?: Record<string, string>; error?: string;
        }>;
      };
      payments?: {
        record: (command: import('../lib/paymentOperation').PaymentCommand) => Promise<{
          ok: boolean; error?: string; committed?: boolean; operationId?: string; replayed?: boolean;
          invoice?: SalesInvoice | PurchaseInvoice; cashEntries?: CashEntry[];
          auditEntries?: AuditLog[]; committedRows?: Record<string, string>;
        }>;
        acknowledgeVisible?: (input: { operationId: string }) => Promise<{ ok: boolean }>;
      };
      shipping?: {
        settleCod: (command: { orderId: string; paymentMethod: import("./index").PaymentMethod }) => Promise<import("./index").DeliverySettlementResult>;
      };
      sales?: {
        create: (command: unknown) => Promise<{
          ok: boolean; replayed?: boolean; revision?: number; invoice?: SalesInvoice; productPatches?: Array<Pick<Product, "id"> & Partial<Product>>; branchStockPatches?: BranchStock[];
          cashEntries?: CashEntry[]; movements?: StockMovement[]; auditEntries?: AuditLog[];
          committedRows?: Record<string, string>; timings?: Record<string, number>; error?: string;
        }>;
      };
      projection?: {
        getStatus: () => Promise<ProjectionUpgradeStatus>;
        start: () => Promise<ProjectionUpgradeStatus>;
        onProgress: (cb: (status: ProjectionUpgradeStatus) => void) => () => void;
      };
      backup: {
        writeFile: (
          dir: string,
          fileName: string,
          content: string,
          passphrase?: string,
        ) => Promise<{ ok: boolean; path?: string; error?: string }>;
        selectDirectory: () => Promise<string | null>;
        encryptContent: (
          content: string,
          passphrase?: string,
        ) => Promise<{ ok: boolean; encrypted?: string; error?: string }>;
        restoreSnapshot?: (rows: Record<string, string>) => Promise<{ ok: boolean; error?: string }>;
        decryptContent: (
          content: string,
          passphrase?: string,
        ) => Promise<{
          ok: boolean;
          plaintext?: string;
          error?:
            | "passphrase_required"
            | "decrypt_failed"
            | "not_authorized"
            | "invalid_input";
        }>;
      };
      app: {
        onRunCloseBackup: (cb: () => void) => () => void;
        closeBackupDone: () => void;
      };
      updates?: {
        getStatus: () => Promise<{
          ok: boolean;
          phase: "idle" | "checking" | "available" | "downloading" | "downloaded" | "installing" | "error";
          release: DesktopUpdateRelease | null;
          downloadPercent: number;
          error: string | null;
          lastCheckAt: string | null;
          preferences: {
            autoCheck: boolean;
            autoDownload: boolean;
            autoInstallOnQuit: boolean;
          };
          currentVersion: string;
          canSkip: boolean;
          blocked: boolean;
          persistent: boolean;
        }>;
        checkNow: () => Promise<{
          ok: boolean;
          updateAvailable?: boolean;
          skipped?: boolean;
          release?: DesktopUpdateRelease;
          error?: string;
        }>;
        download: () => Promise<{ ok: boolean; error?: string }>;
        cancelDownload: () => Promise<{ ok: boolean }>;
        install: () => Promise<{ ok: boolean }>;
        skipRelease: (releaseId: string) => Promise<{ ok: boolean; error?: string }>;
        getPreferences: () => Promise<{
          ok: boolean;
          preferences: {
            autoCheck: boolean;
            autoDownload: boolean;
            autoInstallOnQuit: boolean;
          };
        }>;
        setPreferences: (prefs: Partial<{
          autoCheck: boolean;
          autoDownload: boolean;
          autoInstallOnQuit: boolean;
        }>) => Promise<{
          ok: boolean;
          preferences?: {
            autoCheck: boolean;
            autoDownload: boolean;
            autoInstallOnQuit: boolean;
          };
          error?: string;
        }>;
        onStateChanged: (
          // Mirrors broadcastUpdateState()'s payload in electron/main.cjs —
          // these five fields are always present; only extra ad-hoc keys
          // (e.g. from a specific event) are ever added on top.
          cb: (state: {
            phase: "idle" | "checking" | "available" | "downloading" | "downloaded" | "installing" | "error";
            release: DesktopUpdateRelease | null;
            downloadPercent: number;
            error: string | null;
            lastCheckAt: string | null;
          }) => void
        ) => () => void;
        onAvailable: (cb: (data: { release: DesktopUpdateRelease; canSkip: boolean; persistent: boolean }) => void) => () => void;
        onDownloadProgress: (cb: (data: { percent: number; bytesPerSecond: number; transferred: number; total: number }) => void) => () => void;
        onDownloaded: (cb: (data: { release: DesktopUpdateRelease; blocked: boolean }) => void) => () => void;
        onBlocked: (cb: (data: { release: DesktopUpdateRelease }) => void) => () => void;
      };
      lan?: {
        getStatus: () => Promise<LanStatusSnapshot>;
        startHost: (options?: { port?: number; bindAddress?: string; persist?: boolean }) => Promise<LanStatusSnapshot>;
        stopHost: () => Promise<LanStatusSnapshot>;
        createPairing: (payload?: { label?: string; branchId?: string; advertiseHost?: string }) => Promise<LanPairingResult>;
        listTerminals: () => Promise<{ ok: boolean; terminals?: LanTerminalSummary[]; error?: string }>;
        revokeTerminal: (terminalId: string) => Promise<{ ok: boolean; terminal?: LanTerminalSummary; error?: string }>;
        pairTerminal: (payload: { pairingToken: string; label?: string }) => Promise<LanStatusSnapshot>;
        disconnectClient: () => Promise<LanStatusSnapshot>;
        reconnectClient: () => Promise<LanStatusSnapshot>;
        onStatusChanged: (cb: (status: LanStatusSnapshot) => void) => () => void;
        onRemoteRevision: (cb: (event: LanRemoteRevisionEvent) => void) => () => void;
      };
    };
  }
}
