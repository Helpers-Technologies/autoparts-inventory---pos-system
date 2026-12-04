export type InvoiceCreateKind = "sale" | "purchase";
export const pendingInvoiceEvent = "partflow:pending-invoice-changed";

export function invoiceOperationKey(actorId: string, kind: InvoiceCreateKind): string {
  return `partflow_pending_invoice:${actorId}:${kind}`;
}

export function financialInvoiceCreateError(code?: string): string | undefined {
  const messages: Record<string, string> = {
    invoice_reply_lost: "تعذّر تأكيد نتيجة الحفظ. اضغط استعادة الفاتورة للتحقق من العملية قبل تسجيلها مرة أخرى.",
    invoice_operation_pending: "توجد فاتورة بانتظار تأكيد الحفظ. استعدها أولًا.",
    invoice_operation_conflict: "استُخدم معرّف عملية الحفظ مع بيانات مختلفة.",
    invoice_receipt_unavailable: "سبق تسجيل العملية، لكن الفاتورة غير متاحة في قاعدة البيانات الحالية.",
    invoice_recovery_failed: "تعذّر استعادة إيصال الفاتورة. أعد المحاولة.",
    inventory_unit_changed: "تغيّر معامل الوحدة. أعد اختيارها قبل حفظ الفاتورة.",
    invalid_inventory_unit: "بيانات وحدة الصنف غير صالحة.",
    invalid_piece_quantity: "أدخل عددًا صحيحًا من العبوات أو القطع.",
    shift_access_denied: "الوردية المحددة لا تخصّك أو لا تتبع فرع الفاتورة. اختر فرع الوردية أو افتح وردية للفرع المطلوب.",
  };
  return code ? messages[code] : undefined;
}

export function clearPendingInvoice(key: string): void {
  localStorage.removeItem(key);
  window.dispatchEvent(new Event(pendingInvoiceEvent));
}

export async function sendInvoiceCreate<T extends { ok: boolean; error?: string }>(
  key: string,
  create: (command: unknown) => Promise<T>,
  command: object,
): Promise<T> {
  if (localStorage.getItem(key)) throw new Error(financialInvoiceCreateError("invoice_operation_pending"));
  const operationId = crypto.randomUUID();
  localStorage.setItem(key, operationId);
  window.dispatchEvent(new Event(pendingInvoiceEvent));
  let result: T;
  try {
    result = await create({ ...command, operationId });
  } catch {
    throw new Error(financialInvoiceCreateError("invoice_reply_lost"));
  }
  if (result.error === "invoice_reply_lost") throw new Error(financialInvoiceCreateError(result.error));
  if (!result.ok) clearPendingInvoice(key);
  return result;
}
