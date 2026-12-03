"use strict";

const { createHash, randomUUID } = require("node:crypto");
const statusByCode = require("./bosta-states.json");
const BOSTA_PROVIDER_ID = "shipping_bosta";
const terminal = new Set(["delivered", "returned", "cancelled"]);
const protectedFields = ["bostaSubmission", "providerId", "providerName", "status", "externalShipmentId", "trackingNumber",
  "trackingUrl", "externalStateCode", "promisedDate", "exceptionReason", "codSettledAt", "codSettledAmount", "codSettlementMethod"];

function isBostaOrder(order) {
  return order.method === "shipping_company" && (order.providerId === BOSTA_PROVIDER_ID || order.providerName === "Bosta");
}

function shipmentReference(order) {
  return "PF-" + createHash("sha256").update(order.id).digest("hex").slice(0, 32);
}

function shipmentData(data) {
  const sources = [data?.delivery, data?.data?.delivery, data?.data, data];
  function field(...names) {
    for (const source of sources) {
      for (const name of names) {
        const value = source?.[name];
        if ((typeof value === "string" || typeof value === "number") && String(value).trim()) return String(value).trim();
      }
    }
  }
  const state = Number(field("state") ?? data?.currentStatus?.code);
  const occurred = Number(field("timeStamp", "timestamp"));
  const safeId = (value) => /^[A-Za-z0-9_-]{3,120}$/.test(value ?? "") ? value : undefined;
  return {
    externalShipmentId: safeId(field("_id", "id")), trackingNumber: safeId(field("trackingNumber")),
    reference: field("businessReference")?.slice(0, 120),
    code: Number.isSafeInteger(state) && state > 0 ? state : undefined,
    eventAt: Number.isSafeInteger(occurred) && occurred > 0 && occurred < 8.64e15 ? occurred : undefined,
    exceptionReason: field("exceptionReason")?.slice(0, 500), promisedDate: field("deliveryPromiseDate")?.slice(0, 50),
  };
}

function compatibleShipment(order, snapshot) {
  return ["externalShipmentId", "trackingNumber"].every(key => !order[key] || !snapshot[key] || order[key] === snapshot[key]);
}

function findBostaOrder(orders, snapshot) {
  const matches = orders.filter(order => isBostaOrder(order) && compatibleShipment(order, snapshot) && (
    (snapshot.reference && snapshot.reference === (order.bostaSubmission?.reference ?? order.invoiceNumber)) ||
    (snapshot.externalShipmentId && snapshot.externalShipmentId === order.externalShipmentId) ||
    (snapshot.trackingNumber && snapshot.trackingNumber === order.trackingNumber)
  ));
  return matches.length === 1 ? matches[0] : null;
}

function mergeBostaShipment(order, snapshot, timestamp) {
  if (!compatibleShipment(order, snapshot)) return null;
  const externalShipmentId = order.externalShipmentId ?? snapshot.externalShipmentId;
  const trackingNumber = order.trackingNumber ?? snapshot.trackingNumber;
  if (!externalShipmentId && !trackingNumber) return null;
  const previousEventAt = order.bostaSubmission?.eventAt;
  const newer = snapshot.eventAt !== undefined ? snapshot.eventAt > (previousEventAt ?? 0) : !previousEventAt && !terminal.has(order.status);
  const useState = newer && snapshot.code !== undefined;
  const mapped = statusByCode[snapshot.code];
  const status = useState && mapped ? mapped.status : order.bostaSubmission?.state === "pending" && !terminal.has(order.status) ? "pickup_requested" : order.status;
  const stateChanged = useState && (order.externalStateCode !== snapshot.code || order.exceptionReason !== snapshot.exceptionReason || order.promisedDate !== snapshot.promisedDate);
  const eventAt = newer ? snapshot.eventAt : previousEventAt;
  if (order.bostaSubmission?.state === "confirmed" && !stateChanged && eventAt === previousEventAt &&
      order.trackingNumber === trackingNumber && order.externalShipmentId === externalShipmentId) return order;
  const showEvent = stateChanged || status !== order.status;
  return {
    ...order, providerId: BOSTA_PROVIDER_ID, providerName: "Bosta", externalShipmentId, trackingNumber, status,
    trackingUrl: trackingNumber ? `https://bosta.co/ar-eg/tracking-shipments?shipment-number=${encodeURIComponent(trackingNumber)}` : order.trackingUrl,
    ...(useState ? { externalStateCode: snapshot.code, promisedDate: snapshot.promisedDate, exceptionReason: snapshot.exceptionReason } : {}),
    bostaSubmission: { reference: order.bostaSubmission?.reference ?? order.invoiceNumber, state: "confirmed", ...(eventAt === undefined ? {} : { eventAt }) },
    updatedAt: timestamp,
    events: showEvent ? [{ id: randomUUID(), status, label: mapped?.label ?? "تم تأكيد الشحنة من بوسطه",
      occurredAt: snapshot.eventAt ? new Date(snapshot.eventAt).toISOString() : timestamp, source: "bosta",
      ...(useState ? { externalCode: snapshot.code } : {}), ...(snapshot.exceptionReason ? { note: snapshot.exceptionReason } : {}) }, ...(order.events ?? [])] : order.events,
  };
}

function preserveBostaOrders(stored, proposed) {
  const previous = new Map(stored.filter(order => order.bostaSubmission).map(order => [order.id, order]));
  const merged = proposed.map(order => {
    const prior = previous.get(order.id);
    if (!prior) {
      const { bostaSubmission: _submitted, ...unmanaged } = order;
      return unmanaged;
    }
    previous.delete(order.id);
    const result = { ...order };
    for (const name of protectedFields) {
      if (prior[name] === undefined) delete result[name];
      else result[name] = prior[name];
    }
    const oldEvents = new Set((prior.events ?? []).map(event => event.id));
    result.events = [...(order.events ?? []).filter(event => event.source !== "bosta" && !oldEvents.has(event.id)), ...(prior.events ?? [])];
    if (prior.updatedAt > (result.updatedAt ?? "")) result.updatedAt = prior.updatedAt;
    return result;
  });
  if (previous.size > 0) throw new Error("bosta_shipment_history_immutable");
  return merged;
}

module.exports = { isBostaOrder, shipmentReference, shipmentData, findBostaOrder, mergeBostaShipment, preserveBostaOrders };
