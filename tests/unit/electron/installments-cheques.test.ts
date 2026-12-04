import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const Database = require("better-sqlite3-multiple-ciphers");
const {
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
  lookupOperation,
  recordOperation,
} = require("../../../electron/installments-cheques.cjs");

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length) {
    fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe("ADR 002 — Installments & Cheques pure domain + SQLite idempotency", () => {
  const actor = { id: "usr-owner", name: "صاحب المحل" };
  const sampleInvoice = {
    id: "inv-sale-1",
    invoiceNumber: "INV-0001",
    customerId: "cus-1",
    customerName: "ورشة النصر",
    branchId: "main",
    paymentType: "account",
    cancelled: false,
    total: 900,
    amountReceived: 0,
    remaining: 900,
  };

  it("Gate 1: splits uneven decimal totals cleanly into exact piastres conserving total", () => {
    const items = generateEqualInstallments({
      totalAmount: 100,
      count: 3,
      firstDueDate: "2026-12-10",
      intervalDays: 30,
    });
    expect(items.map((i: { amount: number }) => i.amount)).toEqual([33.33, 33.33, 33.34]);
    expect(items[0].dueDate).toBe("2026-12-10");
    expect(items[1].dueDate).toBe("2027-01-09");
    expect(items[2].dueDate).toBe("2027-02-08");
  });

  it("Gate 2 & 3: handles two payments on one installment AND one payment spanning two installments (FIFO + idempotent)", () => {
    let schedule = createInstallmentSchedule({
      invoice: sampleInvoice,
      count: 3,
      firstDueDate: "2026-12-01",
      intervalDays: 30,
      actor,
    });
    expect(scheduleRemainingTotal(schedule)).toBe(900);

    // Two partial payments on installment #1 (100 + 200 = 300)
    const p1 = allocatePaymentToSchedule(schedule, { amount: 100, paymentOperationId: "op-p1", date: "2026-12-02" });
    schedule = p1.schedule;
    expect(schedule.items[0]).toMatchObject({ paidAmount: 100, remaining: 200, status: "partial" });

    // Replaying exact same op-p1 is a no-op
    const p1Replay = allocatePaymentToSchedule(schedule, { amount: 100, paymentOperationId: "op-p1", date: "2026-12-02" });
    expect(p1Replay.alreadyAllocated).toBe(true);
    expect(schedulePaidTotal(p1Replay.schedule)).toBe(100);

    const p2 = allocatePaymentToSchedule(schedule, { amount: 200, paymentOperationId: "op-p2", date: "2026-12-03" });
    schedule = p2.schedule;
    expect(schedule.items[0]).toMatchObject({ paidAmount: 300, remaining: 0, status: "paid" });
    expect(schedule.items[0].allocations).toHaveLength(2);

    // Single payment of 450 spans installment #2 (300) + half of installment #3 (150)
    const p3 = allocatePaymentToSchedule(schedule, { amount: 450, paymentOperationId: "op-p3", date: "2026-12-05" });
    schedule = p3.schedule;
    expect(schedule.items[1]).toMatchObject({ paidAmount: 300, remaining: 0, status: "paid" });
    expect(schedule.items[2]).toMatchObject({ paidAmount: 150, remaining: 150, status: "partial" });
    expect(scheduleRemainingTotal(schedule)).toBe(150);
    expect(schedulePaidTotal(schedule)).toBe(750);
  });

  it("Gate 4: sales return reduces open installments furthest-due-first while preserving paid amounts", () => {
    let schedule = createInstallmentSchedule({
      invoice: sampleInvoice,
      count: 3,
      firstDueDate: "2026-11-01",
      intervalDays: 30,
      actor,
    });
    // Collect 150 on installment #1 → remaining = 750
    schedule = allocatePaymentToSchedule(schedule, { amount: 150, paymentOperationId: "op-init", date: "2026-11-05" }).schedule;
    expect(scheduleRemainingTotal(schedule)).toBe(750);

    // Return of 400 brings invoice remaining from 750 down to 350
    const res = applyReturnToSchedule(schedule, {
      returnId: "ret-1",
      newInvoiceRemaining: 350,
      actorId: actor.id,
      at: "2026-12-04T10:00:00.000Z",
    });
    schedule = res.schedule;
    expect(res.reduced).toBe(400);
    // Furthest installment (#3: 300) reduced to 0 (cancelled), #2 (300) reduced by 100 to 200, #1 untouched (paid 150, remaining 150)
    expect(schedule.items[2]).toMatchObject({ amount: 0, paidAmount: 0, remaining: 0, status: "cancelled" });
    expect(schedule.items[1]).toMatchObject({ amount: 200, paidAmount: 0, remaining: 200, status: "pending" });
    expect(schedule.items[0]).toMatchObject({ amount: 300, paidAmount: 150, remaining: 150, status: "partial" });
    expect(scheduleRemainingTotal(schedule)).toBe(350);
    expect(schedule.adjustments).toHaveLength(1);
    expect(schedule.adjustments[0]).toMatchObject({ reason: "sales_return", returnId: "ret-1", delta: -400 });

    // Overdue computation flags past-due open installment #1 without mutating totals
    const decorated = withComputedOverdueStatus(schedule, "2026-11-15");
    expect(decorated.items[0].status).toBe("overdue");
    expect(decorated.items[1].status).toBe("pending");
  });

  it("Gate 5: cheque lifecycle (received -> deposited -> cleared -> bounced reversal) + SQLite operation idempotency", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "partflow-chq-"));
    tmpDirs.push(dir);
    const db = new Database(path.join(dir, "chq.sqlite"));
    try {
      let schedule = createInstallmentSchedule({
        invoice: sampleInvoice,
        count: 3,
        firstDueDate: "2026-12-10",
        intervalDays: 30,
        actor,
      });

      let cheque = createChequeRecord({
        direction: "incoming",
        chequeNumber: "CHQ-778899",
        bankName: "البنك الأهلي المصري",
        partyId: "cus-1",
        partyName: "ورشة النصر",
        invoiceId: sampleInvoice.id,
        branchId: "main",
        amount: 350,
        dueDate: "2026-12-10",
        actor,
      });
      expect(cheque.status).toBe("received");
      expect(cheque.history).toHaveLength(1);

      cheque = transitionChequeRecord(cheque, "deposited", { actor, note: "إيداع بالبنك" });
      expect(cheque.status).toBe("deposited");

      // Clear cheque + allocate to schedule + record SQLite idempotency receipt
      const clearOp = "op-clear-chq-1";
      const clearIdentity = JSON.stringify({ chequeId: cheque.id });
      const alloc = allocatePaymentToSchedule(schedule, {
        amount: cheque.amount,
        paymentOperationId: clearOp,
        date: "2026-12-10",
        chequeId: cheque.id,
      });
      schedule = alloc.schedule;
      cheque = transitionChequeRecord(cheque, "cleared", { actor, extra: { clearingOperationId: clearOp } });
      recordOperation(db, clearOp, "cheques:clear", clearIdentity, { chequeId: cheque.id, cleared: true }, "2026-12-10T10:00:00.000Z");

      expect(schedule.items[0]).toMatchObject({ paidAmount: 300, remaining: 0, status: "paid" });
      expect(schedule.items[1]).toMatchObject({ paidAmount: 50, remaining: 250, status: "partial" });

      // Idempotent lookup returns original receipt; conflicting payload throws operation_conflict
      expect(lookupOperation(db, clearOp, "cheques:clear", clearIdentity)).toEqual({ chequeId: cheque.id, cleared: true });
      expect(() => lookupOperation(db, clearOp, "cheques:clear", JSON.stringify({ chequeId: "other" }))).toThrow("operation_conflict");

      // Bounce cleared cheque -> reverses allocations cleanly back to 900 remaining
      const rev = reversePaymentFromSchedule(schedule, clearOp, { chequeId: cheque.id, actorId: actor.id });
      schedule = rev.schedule;
      expect(rev.reversed).toBe(350);
      expect(scheduleRemainingTotal(schedule)).toBe(900);
      expect(schedulePaidTotal(schedule)).toBe(0);
      expect(schedule.items[0].status).toBe("pending");
      expect(schedule.items[1].status).toBe("pending");

      cheque = transitionChequeRecord(cheque, "bounced", { actor, note: "عدم كفاية الرصيد" });
      expect(cheque.status).toBe("bounced");
      expect(cheque.history).toHaveLength(4);

      // Terminal state cannot be cleared again
      expect(() => transitionChequeRecord(cheque, "cleared", { actor })).toThrow("invalid_cheque_transition:bounced->cleared");
    } finally {
      db.close();
    }
  });
});
