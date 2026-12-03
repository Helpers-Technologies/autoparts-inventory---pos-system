"use strict";

const WALK_IN_CUSTOMER = Object.freeze({
  id: "__partflow_walk_in__", name: "عميل نقدي", code: "", createdAt: "",
});

function assertWalkInSale(invoice, tender) {
  if (invoice.customerId !== WALK_IN_CUSTOMER.id) return;
  if (invoice.paymentType !== "cash" || tender.remaining !== 0 || (tender.overpayment ?? 0) !== 0 ||
    (invoice.deliveryMethod && invoice.deliveryMethod !== "pickup") || invoice.deliveryOrderId ||
    invoice.collectOnDelivery || invoice.shippingFee || invoice.paymentDueDate || invoice.expectedCollectionMethod) {
    throw new Error("walk_in_requires_paid_pickup");
  }
}

module.exports = { WALK_IN_CUSTOMER, assertWalkInSale };
