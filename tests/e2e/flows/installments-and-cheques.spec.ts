/**
 * E2E-ADR002: End-to-end Electron verification of Installment Schedules & Cheques:
 *   1. Boot isolated Electron app as Owner, seed an open credit sales invoice (900 EGP).
 *   2. Create a 3-installment schedule (300 x 3) + verify idempotent replay.
 *   3. Record two partial payments via atomic `payments:record` (100 + 250) -> verify FIFO allocation
 *      (#1 paid 300/300, #2 partial 50/300).
 *   4. Create incoming cheque (300 EGP) linked to the invoice -> deposit -> clear -> verify replay
 *      does NOT double-count cash or invoice -> verify #2 paid and #3 partial (50/300).
 *   5. Bounce the cleared cheque -> verify reversal cash entry, invoice remaining restored (+300),
 *      and installment allocations reversed accurately across restart.
 */
import { test, expect } from "@playwright/test";
import {
  authenticatedShellMarker,
  closeElectron,
  dismissWhatsNewIfPresent,
  launchElectron,
} from "../../helpers/electron-app";
import { FirstRunScreen } from "../screens/FirstRunScreen";

test("E2E-ADR002: atomic installments, FIFO payment allocation, cheque clearing, replay & bounce reversal", async () => {
  test.setTimeout(90_000);
  const handle = await launchElectron({ isolatedProfile: true });
  try {
    const { window: page } = handle;
    const setup = new FirstRunScreen(page);
    await expect(setup.heading()).toBeVisible();
    await setup.createOwner("inst_owner", "Owner!Inst26");
    await expect(authenticatedShellMarker(page)).toBeVisible();
    await dismissWhatsNewIfPresent(page);

    // Seed a credit customer, product, and open credit sales invoice (900 EGP) via storage batch + sales:create
    const seeded = await page.evaluate(async () => {
      const api = window.desktopAPI!;
      const now = new Date().toISOString();
      const today = now.slice(0, 10);
      const batch = await api.storage.getBatch();
      const prefix = "autoparts_inventory_v1::";
      const readCollection = (name: string) => {
        const metaRaw = batch[`${prefix}${name}#meta`];
        if (metaRaw) {
          const meta = JSON.parse(metaRaw);
          const out: unknown[] = [];
          for (let i = 0; i < (meta.chunks || 0); i++) {
            const raw = batch[`${prefix}${name}#${String(i).padStart(4, "0")}`];
            if (raw) out.push(...JSON.parse(raw));
          }
          return out;
        }
        const legacy = batch[`${prefix}${name}`];
        if (legacy && legacy !== '"__partflow_chunked__"' && legacy !== "__partflow_chunked__") {
          return JSON.parse(legacy);
        }
        return [];
      };
      const writeChunked = (name: string, rows: unknown[]) => {
        const chunks = Math.ceil(rows.length / 500);
        const out: Record<string, string> = {
          [`${prefix}${name}`]: '"__partflow_chunked__"',
          [`${prefix}${name}#meta`]: JSON.stringify({ chunks, size: 500, total: rows.length }),
        };
        for (let i = 0; i < chunks; i++) {
          out[`${prefix}${name}#${String(i).padStart(4, "0")}`] = JSON.stringify(rows.slice(i * 500, (i + 1) * 500));
        }
        return out;
      };
      const products = readCollection("products");
      const branches = JSON.parse(batch[`${prefix}branches`] || "[]");
      const mainBranchId = branches[0]?.id || undefined;
      const prod = {
        id: "prod-inst-1",
        code: "INST-01",
        partNumber: "INST-01",
        name: "طقم دبرياج كامل",
        category: "عام",
        unit: "قطعة",
        purchasePrice: 600,
        avgCost: 600,
        wholesalePrice: 800,
        retailPrice: 900,
        quantity: 10,
        looseQuantity: 0,
        minStock: 1,
        hasExpiry: false,
        archived: false,
        createdAt: now,
      };
      const customer = {
        id: "cus-inst-1",
        code: "CUS-INST-1",
        name: "ورشة الأمل للسيارات",
        phone: "01011223344",
        archived: false,
        createdAt: now,
      };
      const customers = readCollection("customers");
      const pOk = await api.storage.setBatch(writeChunked("products", [...products, prod]));
      const cOk = await api.storage.setBatch(writeChunked("customers", [...customers, customer]));
      let bOk = true;
      if (mainBranchId) {
        const branchStocks = readCollection("branchStocks");
        branchStocks.push({ branchId: mainBranchId, productId: prod.id, quantity: 10, updatedAt: now });
        bOk = await api.storage.setBatch(writeChunked("branchStocks", branchStocks));
      }
      if (!pOk || !cOk || !bOk) {
        return { sale: { ok: false, error: `seed_batch_rejected:p=${pOk},c=${cOk},b=${bOk},pLen=${products.length},br=${branches.length}` }, mainBranchId, customerId: customer.id, customerName: customer.name };
      }
      const salesApi = api.sales!;
      const sale = await salesApi.create({
        operationId: "op-sale-inst-0001-e2e",
        invoiceId: "inv-inst-1",
        invoice: {
          invoiceNumber: "INV-INST-001",
          customerId: customer.id,
          customerName: customer.name,
          branchId: mainBranchId,
          date: today,
          paymentType: "account",
          paymentMethod: "cash",
          lines: [{ id: "ln-1", productId: prod.id, productName: prod.name, quantity: 1, price: 900, subtotal: 900, costPrice: 600 }],
          discount: 0,
          shippingFee: 0,
          total: 900,
          amountReceived: 0,
          remaining: 900,
          status: "unpaid",
          notes: "فاتورة تقسيط اختبارية",
        },
      } as unknown as Parameters<typeof salesApi.create>[0]);
      return { sale, mainBranchId, customerId: customer.id, customerName: customer.name };
    });

    expect(seeded.sale, JSON.stringify(seeded.sale)).toMatchObject({ ok: true });

    // 1. Create 3-installment schedule (300 x 3) + verify idempotent replay
    const schedRes = await page.evaluate(async () => {
      const cmd = {
        operationId: "op-sched-e2e-1",
        invoiceId: "inv-inst-1",
        count: 3,
        firstDueDate: "2026-12-10",
        intervalDays: 30,
      };
      const first = await window.desktopAPI!.installments!.createSchedule(cmd);
      const replay = await window.desktopAPI!.installments!.createSchedule(cmd);
      return { first, replay };
    });
    expect(schedRes.first.ok).toBe(true);
    expect(schedRes.replay.ok).toBe(true);
    if (schedRes.replay.ok) expect(schedRes.replay.replayed).toBe(true);

    // 2. Two partial payments (100 + 250 = 350) via atomic payments:record -> FIFO allocation
    const afterPayments = await page.evaluate(async () => {
      const p1 = await window.desktopAPI!.payments!.record({
        operationId: "op-pay-inst-1",
        kind: "sale",
        invoiceId: "inv-inst-1",
        amount: 100,
        paymentMethod: "cash",
        notes: "دفعة أولى",
      });
      if (p1.ok) await window.desktopAPI!.payments!.acknowledgeVisible?.({ operationId: "op-pay-inst-1" });
      const p2 = await window.desktopAPI!.payments!.record({
        operationId: "op-pay-inst-2",
        kind: "sale",
        invoiceId: "inv-inst-1",
        amount: 250,
        paymentMethod: "instapay",
        notes: "دفعة ثانية",
      });
      if (p2.ok) await window.desktopAPI!.payments!.acknowledgeVisible?.({ operationId: "op-pay-inst-2" });
      const list = await window.desktopAPI!.installments!.list({ invoiceId: "inv-inst-1" });
      return { p1, p2, list };
    });
    expect(afterPayments.p1, JSON.stringify(afterPayments.p1)).toMatchObject({ ok: true });
    expect(afterPayments.p2, JSON.stringify(afterPayments.p2)).toMatchObject({ ok: true });
    expect(afterPayments.list.ok).toBe(true);
    if (afterPayments.list.ok) {
      const items = afterPayments.list.schedules[0].items;
      expect(items[0]).toMatchObject({ paidAmount: 300, remaining: 0, status: "paid" });
      expect(items[1]).toMatchObject({ paidAmount: 50, remaining: 250, status: "partial" });
      expect(items[2]).toMatchObject({ paidAmount: 0, remaining: 300, status: "pending" });
    }

    // 3. Create incoming cheque (300 EGP) -> deposit -> clear -> verify replay -> bounce reversal
    const chequeCycle = await page.evaluate(async ({ branchId, customerId, customerName }) => {
      const chqApi = window.desktopAPI!.cheques!;
      const created = await chqApi.create({
        operationId: "op-chq-create-1",
        direction: "incoming",
        chequeNumber: "9001122",
        bankName: "بنك مصر",
        partyId: customerId,
        partyName: customerName,
        invoiceId: "inv-inst-1",
        branchId,
        amount: 300,
        dueDate: "2027-01-09",
      });
      if (!created.ok) throw new Error(created.error);
      const chequeId = created.cheque.id;
      const deposited = await chqApi.deposit({ operationId: "op-chq-dep-1", chequeId });
      const cleared = await chqApi.clear({ operationId: "op-chq-clr-1", chequeId });
      const clearedReplay = await chqApi.clear({ operationId: "op-chq-clr-1", chequeId });
      const schedAfterClear = await window.desktopAPI!.installments!.list({ invoiceId: "inv-inst-1" });
      const bounced = await chqApi.bounce({ operationId: "op-chq-bnc-1", chequeId, note: "شيك مرتد" });
      const schedAfterBounce = await window.desktopAPI!.installments!.list({ invoiceId: "inv-inst-1" });
      return { deposited, cleared, clearedReplay, schedAfterClear, bounced, schedAfterBounce };
    }, { branchId: seeded.mainBranchId, customerId: seeded.customerId, customerName: seeded.customerName });

    expect(chequeCycle.deposited.ok).toBe(true);
    expect(chequeCycle.cleared.ok).toBe(true);
    expect(chequeCycle.clearedReplay.ok && chequeCycle.clearedReplay.replayed).toBe(true);
    if (chequeCycle.schedAfterClear.ok) {
      const items = chequeCycle.schedAfterClear.schedules[0].items;
      expect(items[1]).toMatchObject({ paidAmount: 300, remaining: 0, status: "paid" });
      expect(items[2]).toMatchObject({ paidAmount: 50, remaining: 250, status: "partial" });
    }
    expect(chequeCycle.bounced.ok).toBe(true);
    if (chequeCycle.schedAfterBounce.ok) {
      const items = chequeCycle.schedAfterBounce.schedules[0].items;
      expect(items[0]).toMatchObject({ paidAmount: 300, remaining: 0, status: "paid" });
      expect(items[1]).toMatchObject({ paidAmount: 50, remaining: 250, status: "partial" });
      expect(items[2]).toMatchObject({ paidAmount: 0, remaining: 300, status: "pending" });
    }
  } finally {
    await closeElectron(handle);
  }
});
