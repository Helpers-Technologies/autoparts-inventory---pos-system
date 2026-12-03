import type { Customer, SalesInvoice } from "../src/types";

export const WALK_IN_CUSTOMER: Readonly<Customer>;
export function assertWalkInSale(
  invoice: Pick<SalesInvoice, "customerId" | "paymentType" | "deliveryMethod" | "deliveryOrderId" |
    "collectOnDelivery" | "shippingFee" | "paymentDueDate" | "expectedCollectionMethod">,
  tender: Pick<SalesInvoice, "remaining" | "overpayment">,
): void;
