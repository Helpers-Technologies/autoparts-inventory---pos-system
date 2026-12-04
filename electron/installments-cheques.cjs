"use strict";

const crypto = require("node:crypto");
const {
  moneyAdd,
  moneySubtract,
  moneySum,
} = require("./decimal-money.cjs");

const VALID_DATE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_OP_ID = /^[A-Za-z0-9_-]{1,128}$/;

function assertIsoDate(value, label = "dueDate") {
  if (typeof value !== "string" || !VALID_DATE.test(value)) {
    throw new Error(`invalid_date:${label}`);
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error(`invalid_date:${label}`);
  }
  return value;
}

function addDaysIso(isoDate, days) {
  const base = new Date(`${assertIsoDate(isoDate)}T00:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function assertPositiveMoney(value, label = "amount") {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`invalid_money:${label}`);
  }
  const normalized = moneyAdd(value, 0);
  if (normalized <= 0) throw new Error(`invalid_money:${label}`);
  return normalized;
}

function assertOperationId(opId) {
  if (typeof opId !== "string" || !VALID_OP_ID.test(opId)) {
    throw new Error("invalid_operation_id");
  }
  return opId;
}

function decimalParts(value) {
  const [mantissa, exponent = "0"] = String(value).toLowerCase().split("e");
  const fraction = (mantissa.split(".")[1] || "").length;
  const scale = fraction - Number(exponent);
  const coefficient = BigInt(mantissa.replace(".", ""));
  return scale < 0 ? [coefficient * 10n ** BigInt(-scale), 0] : [coefficient, scale];
}

function scaledBigIntToNumber(coefficient, scale) {
  const result = Number(`${coefficient}e-${scale}`);
  if (!Number.isFinite(result)) throw new Error("invalid_money:derived_overflow");
  return result;
}

/**
 * Generates `count` equal installments whose exact decimal sum equals `totalAmount`.
 * Any indivisible minor-unit remainder is absorbed into the final installment.
 */
function generateEqualInstallments({ totalAmount, count, firstDueDate, intervalDays = 30 }) {
  const total = assertPositiveMoney(totalAmount, "totalAmount");
  if (!Number.isSafeInteger(count) || count < 1 || count > 60) {
    throw new Error("invalid_installment_count");
  }
  if (!Number.isSafeInteger(intervalDays) || intervalDays < 1 || intervalDays > 365) {
    throw new Error("invalid_installment_interval");
  }
  const start = assertIsoDate(firstDueDate, "firstDueDate");
  // Exact BigInt decimal scaling: preserve all decimal places of `total` (at least 2).
  const [rawCoeff, rawScale] = decimalParts(total);
  const scale = Math.max(2, rawScale);
  const totalMinor = rawCoeff * 10n ** BigInt(scale - rawScale);
  const n = BigInt(count);
  const baseMinor = totalMinor / n;
  const remainderMinor = totalMinor - baseMinor * n;

  const items = [];
  for (let i = 0; i < count; i++) {
    const isLast = i === count - 1;
    const minor = isLast ? baseMinor + remainderMinor : baseMinor;
    const amount = scaledBigIntToNumber(minor, scale);
    if (amount <= 0) throw new Error("invalid_installment_amount");
    items.push({
      id: `inst_${crypto.randomUUID().slice(0, 12)}`,
      sequence: i + 1,
      dueDate: addDaysIso(start, i * intervalDays),
      amount,
      paidAmount: 0,
      remaining: amount,
      status: "pending",
      allocations: [],
    });
  }
  // Exact conservation check
  if (moneySum(items.map((item) => item.amount)) !== total) {
    throw new Error("installment_sum_mismatch");
  }
  return items;
}

function itemStatus(item) {
  if (item.amount === 0) return "cancelled";
  if (item.remaining === 0) return "paid";
  if (item.paidAmount > 0) return "partial";
  return "pending";
}

function createInstallmentSchedule({
  invoice,
  count,
  firstDueDate,
  intervalDays = 30,
  customItems,
  actor,
  now = new Date().toISOString(),
}) {
  if (!invoice || typeof invoice !== "object" || !invoice.id) {
    throw new Error("invoice_not_found");
  }
  if (invoice.cancelled) throw new Error("invoice_cancelled");
  if (invoice.paymentType !== "account") throw new Error("installments_require_credit_invoice");
  const remaining = assertPositiveMoney(invoice.remaining, "remaining");

  let items;
  if (Array.isArray(customItems) && customItems.length > 0) {
    if (customItems.length > 60) throw new Error("invalid_installment_count");
    items = customItems.map((raw, idx) => {
      const amount = assertPositiveMoney(Number(raw.amount), "installment_amount");
      const dueDate = assertIsoDate(raw.dueDate, "dueDate");
      return {
        id: `inst_${crypto.randomUUID().slice(0, 12)}`,
        sequence: idx + 1,
        dueDate,
        amount,
        paidAmount: 0,
        remaining: amount,
        status: "pending",
        allocations: [],
      };
    });
    const sum = moneySum(items.map((it) => it.amount));
    if (sum !== remaining) {
      throw new Error("installment_sum_mismatch");
    }
  } else {
    items = generateEqualInstallments({
      totalAmount: remaining,
      count: Number(count),
      firstDueDate,
      intervalDays: Number(intervalDays),
    });
  }

  return {
    id: `sched_${crypto.randomUUID().slice(0, 12)}`,
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber || "",
    customerId: invoice.customerId || "",
    customerName: invoice.customerName || "",
    branchId: invoice.branchId || "",
    originalScheduledTotal: remaining,
    items,
    adjustments: [],
    createdByUserId: actor?.id || "",
    createdByUserName: actor?.name || "",
    createdAt: now,
    updatedAt: now,
  };
}

function scheduleRemainingTotal(schedule) {
  return moneySum((schedule?.items ?? []).map((item) => item.remaining ?? 0));
}

function schedulePaidTotal(schedule) {
  return moneySum((schedule?.items ?? []).map((item) => item.paidAmount ?? 0));
}

/**
 * Allocates a payment across open installments oldest-due-first (FIFO).
 * Idempotent on `paymentOperationId`.
 */
function allocatePaymentToSchedule(schedule, { amount, paymentOperationId, date, chequeId }) {
  const opId = assertOperationId(paymentOperationId);
  const payAmount = assertPositiveMoney(amount, "amount");
  const at = date || new Date().toISOString();

  // Idempotency guard: if this paymentOperationId was already allocated, do nothing
  const alreadyPresent = schedule.items.some((item) =>
    (item.allocations ?? []).some((alloc) => alloc.paymentOperationId === opId),
  );
  if (alreadyPresent) {
    return { schedule, allocated: 0, alreadyAllocated: true };
  }

  const orderedIndices = schedule.items
    .map((item, index) => ({ index, dueDate: item.dueDate, sequence: item.sequence }))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.sequence - b.sequence)
    .map((entry) => entry.index);

  const nextItems = schedule.items.map((item) => ({
    ...item,
    allocations: [...(item.allocations ?? [])],
  }));

  let left = payAmount;
  let totalAllocated = 0;

  for (const idx of orderedIndices) {
    if (left <= 0) break;
    const item = nextItems[idx];
    if (item.remaining <= 0) continue;
    const take = Math.min(left, item.remaining);
    if (take <= 0) continue;
    item.paidAmount = moneyAdd(item.paidAmount, take);
    item.remaining = Math.max(0, moneySubtract(item.amount, item.paidAmount));
    item.status = itemStatus(item);
    item.allocations.push({
      paymentOperationId: opId,
      amount: take,
      date: at,
      ...(chequeId ? { chequeId } : {}),
    });
    left = Math.max(0, moneySubtract(left, take));
    totalAllocated = moneyAdd(totalAllocated, take);
  }

  return {
    schedule: {
      ...schedule,
      items: nextItems,
      updatedAt: at,
    },
    allocated: totalAllocated,
    alreadyAllocated: false,
  };
}

/**
 * Reverses every installment allocation created by a specific paymentOperationId
 * (e.g., when a previously cleared cheque bounces).
 */
function reversePaymentFromSchedule(schedule, paymentOperationId, { reason = "cheque_bounced", chequeId, actorId = "", at = new Date().toISOString() } = {}) {
  const opId = assertOperationId(paymentOperationId);
  let reversedTotal = 0;

  const nextItems = schedule.items.map((item) => {
    const matching = (item.allocations ?? []).filter((a) => a.paymentOperationId === opId);
    if (!matching.length) return { ...item, allocations: [...(item.allocations ?? [])] };
    const removedAmount = moneySum(matching.map((a) => a.amount));
    reversedTotal = moneyAdd(reversedTotal, removedAmount);
    const kept = (item.allocations ?? []).filter((a) => a.paymentOperationId !== opId);
    const paidAmount = Math.max(0, moneySubtract(item.paidAmount, removedAmount));
    const remaining = Math.max(0, moneySubtract(item.amount, paidAmount));
    const next = {
      ...item,
      paidAmount,
      remaining,
      allocations: kept,
    };
    next.status = itemStatus(next);
    return next;
  });

  if (reversedTotal === 0) {
    return { schedule, reversed: 0 };
  }

  const adjustment = {
    id: `adj_${crypto.randomUUID().slice(0, 10)}`,
    at,
    reason,
    ...(chequeId ? { chequeId } : {}),
    paymentOperationId: opId,
    delta: reversedTotal,
    actorId,
  };

  return {
    schedule: {
      ...schedule,
      items: nextItems,
      adjustments: [...(schedule.adjustments ?? []), adjustment],
      updatedAt: at,
    },
    reversed: reversedTotal,
  };
}

/**
 * Reduces open installments starting from the furthest dueDate first when a
 * sales return reduces the invoice's remaining debt.
 * Preserves already-paid portions and keeps SUM(item.remaining) === newInvoiceRemaining.
 */
function applyReturnToSchedule(schedule, { returnId, newInvoiceRemaining, actorId = "", at = new Date().toISOString() }) {
  if (typeof newInvoiceRemaining !== "number" || !Number.isFinite(newInvoiceRemaining) || newInvoiceRemaining < 0) {
    throw new Error("invalid_money:newInvoiceRemaining");
  }
  const currentRemaining = scheduleRemainingTotal(schedule);
  if (newInvoiceRemaining >= currentRemaining) {
    return { schedule, reduced: 0 };
  }

  let toReduce = moneySubtract(currentRemaining, newInvoiceRemaining);
  const reverseIndices = schedule.items
    .map((item, index) => ({ index, dueDate: item.dueDate, sequence: item.sequence }))
    .sort((a, b) => b.dueDate.localeCompare(a.dueDate) || b.sequence - a.sequence)
    .map((entry) => entry.index);

  const nextItems = schedule.items.map((item) => ({
    ...item,
    allocations: [...(item.allocations ?? [])],
  }));

  let actualReduced = 0;
  for (const idx of reverseIndices) {
    if (toReduce <= 0) break;
    const item = nextItems[idx];
    if (item.remaining <= 0) continue;
    const cut = Math.min(toReduce, item.remaining);
    if (cut <= 0) continue;
    item.amount = Math.max(item.paidAmount, moneySubtract(item.amount, cut));
    item.remaining = Math.max(0, moneySubtract(item.amount, item.paidAmount));
    item.status = itemStatus(item);
    toReduce = Math.max(0, moneySubtract(toReduce, cut));
    actualReduced = moneyAdd(actualReduced, cut);
  }

  const adjustment = {
    id: `adj_${crypto.randomUUID().slice(0, 10)}`,
    at,
    reason: "sales_return",
    ...(returnId ? { returnId } : {}),
    delta: -actualReduced,
    actorId,
  };

  return {
    schedule: {
      ...schedule,
      items: nextItems,
      adjustments: [...(schedule.adjustments ?? []), adjustment],
      updatedAt: at,
    },
    reduced: actualReduced,
  };
}

/**
 * Decorates open installments with `overdue` display status without mutating stored totals.
 */
function withComputedOverdueStatus(schedule, todayIso = new Date().toISOString().slice(0, 10)) {
  return {
    ...schedule,
    items: (schedule.items ?? []).map((item) => {
      if (item.remaining > 0 && item.dueDate < todayIso) {
        return { ...item, status: "overdue" };
      }
      return item;
    }),
  };
}

// ── Cheques ────────────────────────────────────────────────────────────────

const CHEQUE_TRANSITIONS = {
  received: new Set(["deposited", "cleared", "bounced", "cancelled"]),
  issued: new Set(["cleared", "bounced", "cancelled"]),
  deposited: new Set(["cleared", "bounced", "cancelled"]),
  cleared: new Set(["bounced"]), // Reversal only
  bounced: new Set([]),
  cancelled: new Set([]),
};

function createChequeRecord({
  direction,
  chequeNumber,
  bankName,
  partyId,
  partyName = "",
  invoiceId = "",
  invoiceNumber = "",
  branchId = "",
  amount,
  issueDate,
  dueDate,
  notes = "",
  actor,
  now = new Date().toISOString(),
}) {
  if (!["incoming", "outgoing"].includes(direction)) {
    throw new Error("invalid_cheque_direction");
  }
  const cleanNumber = String(chequeNumber || "").trim();
  const cleanBank = String(bankName || "").trim();
  const cleanPartyId = String(partyId || "").trim();
  if (!cleanNumber || cleanNumber.length > 80) throw new Error("invalid_cheque_number");
  if (!cleanBank || cleanBank.length > 120) throw new Error("invalid_cheque_bank");
  if (!cleanPartyId) throw new Error("invalid_cheque_party");
  const cleanAmount = assertPositiveMoney(Number(amount), "cheque_amount");
  const cleanDueDate = assertIsoDate(dueDate, "dueDate");
  const cleanIssueDate = issueDate ? assertIsoDate(issueDate, "issueDate") : now.slice(0, 10);
  const initialStatus = direction === "incoming" ? "received" : "issued";

  return {
    id: `chq_${crypto.randomUUID().slice(0, 12)}`,
    direction,
    chequeNumber: cleanNumber,
    bankName: cleanBank,
    partyId: cleanPartyId,
    partyName: String(partyName || "").trim(),
    invoiceId: String(invoiceId || "").trim() || undefined,
    invoiceNumber: String(invoiceNumber || "").trim() || undefined,
    branchId: String(branchId || "").trim(),
    amount: cleanAmount,
    issueDate: cleanIssueDate,
    dueDate: cleanDueDate,
    status: initialStatus,
    notes: String(notes || "").trim().slice(0, 500),
    createdByUserId: actor?.id || "",
    createdByUserName: actor?.name || "",
    createdAt: now,
    updatedAt: now,
    history: [
      {
        to: initialStatus,
        at: now,
        userId: actor?.id || "",
        userName: actor?.name || "",
        note: String(notes || "").trim() || (direction === "incoming" ? "استلام شيك وارد" : "إصدار شيك صادر"),
      },
    ],
  };
}

function transitionChequeRecord(cheque, nextStatus, { actor, at = new Date().toISOString(), note = "", extra = {} } = {}) {
  if (!cheque || typeof cheque !== "object") throw new Error("cheque_not_found");
  const allowed = CHEQUE_TRANSITIONS[cheque.status];
  if (!allowed || !allowed.has(nextStatus)) {
    throw new Error(`invalid_cheque_transition:${cheque.status}->${nextStatus}`);
  }
  return {
    ...cheque,
    ...extra,
    status: nextStatus,
    updatedAt: at,
    history: [
      ...(cheque.history ?? []),
      {
        from: cheque.status,
        to: nextStatus,
        at,
        userId: actor?.id || "",
        userName: actor?.name || "",
        ...(note ? { note: String(note).trim().slice(0, 300) } : {}),
      },
    ],
  };
}

// ── SQLite Idempotency Helper for Installments & Cheques ───────────────────

function ensureOperationsSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS installment_cheque_operations (
      operation_id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      request TEXT NOT NULL,
      receipt TEXT NOT NULL,
      created_at TEXT NOT NULL
    )
  `);
}

function lookupOperation(db, operationId, kind, requestIdentity) {
  ensureOperationsSchema(db);
  const row = db
    .prepare("SELECT kind, request, receipt FROM installment_cheque_operations WHERE operation_id = ?")
    .get(operationId);
  if (!row) return null;
  if (row.kind !== kind || row.request !== requestIdentity) {
    throw new Error("operation_conflict");
  }
  return JSON.parse(row.receipt);
}

function recordOperation(db, operationId, kind, requestIdentity, receipt, now) {
  ensureOperationsSchema(db);
  db.prepare(
    "INSERT INTO installment_cheque_operations (operation_id, kind, request, receipt, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(operationId, kind, requestIdentity, JSON.stringify(receipt), now);
}

module.exports = {
  generateEqualInstallments,
  createInstallmentSchedule,
  scheduleRemainingTotal,
  schedulePaidTotal,
  allocatePaymentToSchedule,
  reversePaymentFromSchedule,
  applyReturnToSchedule,
  withComputedOverdueStatus,
  createChequeRecord,
  transitionChequeRecord,
  ensureOperationsSchema,
  lookupOperation,
  recordOperation,
  assertOperationId,
};
