import { moneySubtract, moneySum } from "@partflow/decimal-money";
import type { CashEntry, DeliveryOrder } from "../types";

export function driverDeliverySummaries(orders: DeliveryOrder[], cashEntries: CashEntry[], month?: string) {
  const payouts = new Map<string, CashEntry[]>();
  for (const entry of cashEntries) {
    if (!entry.referenceId?.startsWith("driver-delivery:") || entry.amount >= 0) continue;
    const group = payouts.get(entry.referenceId) ?? [];
    group.push(entry);
    payouts.set(entry.referenceId, group);
  }
  const amounts = new Map<string, { earned: number[]; paid: number[] }>();
  for (const order of orders) {
    if (order.method !== "branch_driver" || !order.driverId) continue;
    const eligible = order.status === "delivered" || Boolean(order.driverFeePaidAt);
    if (!eligible) continue;
    const payments = payouts.get(`driver-delivery:${order.id}`) ?? [];
    const date = payments[0]?.date || order.driverFeePaidAt || order.codSettledAt || order.events?.find((event) => event.status === "delivered")?.occurredAt || order.updatedAt;
    if (month && date.slice(0, 7) !== month) continue;
    const group = amounts.get(order.driverId) ?? { earned: [], paid: [] };
    group.earned.push(order.driverFeePaidAmount ?? order.shippingFee);
    group.paid.push(...payments.map((entry) => -entry.amount));
    amounts.set(order.driverId, group);
  }
  return new Map([...amounts].map(([id, group]) => {
    const earned = moneySum(group.earned);
    const paid = moneySum(group.paid);
    return [id, { earned, paid, remaining: Math.max(0, moneySubtract(earned, paid)) }];
  }));
}

export function driverDeliverySummary(driverId: string, orders: DeliveryOrder[], cashEntries: CashEntry[], month?: string) {
  return driverDeliverySummaries(orders, cashEntries, month).get(driverId) ?? { earned: 0, paid: 0, remaining: 0 };
}
