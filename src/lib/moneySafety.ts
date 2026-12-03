
// Monetary fields from the existing model. No precision/business cap is imposed.
const fields = new Set<string>("amount total subtotal price costPrice purchasePrice avgCost wholesalePrice retailPrice sahlPrice3 sahlPrice4 sellingPrice amountPaid amountReceived remaining overpayment discount shippingFee balance openingBalance openingCash expectedCash closingCashActual difference totalSalesAmount totalCashAdditions totalCashSales totalVisaSales totalCreditSales totalRefunds totalExpenses fee commission salary minOrderTotal maxDiscount retailUnitPrice codAmount codSettledAmount cashOnDeliveryFee returnFee replacementCost monthlySalary monthlySalesTarget threshold commissionValue target bonus penalty advance commissionPct salesCommissionPct creditLimit basicSalary compensationAmount adjustmentPct minMarginPct".split(" "));
export function assertMoney(value: unknown, path = "input"): void {
  if (!value || typeof value !== "object") return;
  if ("price" in value && "quantity" in value) {
    const line = value as { price: unknown; quantity: unknown };
    if (typeof line.price !== "number" || typeof line.quantity !== "number" || !Number.isFinite(line.price * line.quantity)) throw new Error(`invalid_line_value:${path}`);
  }
  if ("costPrice" in value && "quantity" in value && value.costPrice !== undefined) {
    const line = value as { costPrice: unknown; quantity: unknown };
    if (typeof line.costPrice !== "number" || typeof line.quantity !== "number" || !Number.isFinite(line.costPrice * line.quantity)) throw new Error(`invalid_cost_value:${path}`);
  }
  for (const [key, item] of Object.entries(value)) {
    if ((fields.has(key) || (key === "value" && "code" in value)) && item !== undefined && (typeof item !== "number" || !Number.isFinite(item))) throw new Error(`invalid_money:${path}.${key}`);
    if (typeof item === "number" && !Number.isFinite(item)) throw new Error(`invalid_number:${path}.${key}`);
    if (item && typeof item === "object") assertMoney(item, `${path}.${key}`);
  }
}


/** Explain storage precision rejection without suggesting a retry can change the outcome. */
export function financialErrorMessage(error: unknown): string | undefined {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : undefined;
  if (message?.startsWith("linked_invoice_edit_locked:")) return "تغيّرت حالة الفاتورة. أعد فتحها لمراجعة الملاحظات المتاحة للتعديل.";
  if (message === "invalid_sale_due_date") return "اختر موعد سداد من تاريخ البيع أو بعده";
  if (message === "invalid_sales_vat") return "اختر طريقة ضريبة القيمة المضافة وأدخل نسبة من 0 إلى 100.";
  if (message === "invalid_sahl_price_tier") return "سعر سهل المختار غير متاح لهذه الوحدة. اختر سعرًا متاحًا للصنف.";
  if (message === "walk_in_requires_paid_pickup") return "اختر عميلاً مسجلاً للبيع الآجل أو التوصيل، أو حصّل الإجمالي للاستلام من المحل.";
  if (message === "shift_not_open") return "افتح وردية كاشير قبل إتمام البيع.";
  if (message?.includes("invalid_money:precision_loss")) return "لا يمكن حفظ هذه العملية بدقة مع القيم الحالية. لم يتم تسجيل أي مبلغ أو تغيير الفاتورة.";
  if(message?.includes('invalid_piece_quantity'))return 'الكمية يجب أن تمثل عددًا صحيحًا من القطع.';
  if(message?.includes('invalid_sale_cost'))return 'تكلفة الصنف يجب أن تكون رقمًا غير سالب.';
  if(message?.includes('cannot_change_returned_line_unit_or_quantity'))return 'لا يمكن تغيير وحدة بند سبق إرجاعه أو خفض كميته عن الكمية المرتجعة.';
  if(message?.includes('returned_line_provenance_required'))return 'تعذر مطابقة المرتجع ببند الفاتورة الأصلية. راجع البيانات قبل التعديل.';
  if(message?.includes('branch_stock_reconciliation_required'))return 'رصيد فروع هذا الصنف يحتاج إلى مراجعة قبل تنفيذ العملية.';
  if(message?.includes('invalid_money:derived_'))return 'القيمة الناتجة غير مدعومة للتخزين بدقة. لم يتم تسجيل العملية.';
  return message;
}
