import { useState, useSyncExternalStore } from "react";
import { Button } from "../../components/ui/Button";
import { pendingInvoiceEvent, type InvoiceCreateKind } from "../../lib/invoiceOperation";
import { useInvoicing } from "../../store/InvoicingContext";
import type { PurchaseInvoice, SalesInvoice } from "../../types";

function subscribe(onChange: () => void) {
  window.addEventListener(pendingInvoiceEvent, onChange);
  return () => window.removeEventListener(pendingInvoiceEvent, onChange);
}

export function InvoiceRecoveryButton({ kind, onRecovered, onError }: {
  kind: InvoiceCreateKind;
  onRecovered: (invoice: PurchaseInvoice | SalesInvoice) => void;
  onError: (message: string) => void;
}) {
  const { pendingInvoiceCreate, recoverPendingInvoiceCreate } = useInvoicing();
  const pending = useSyncExternalStore(subscribe, () => pendingInvoiceCreate?.(kind) ?? false);
  const [recovering, setRecovering] = useState(false);
  if (!pending) return null;
  return <Button type="button" variant="outline" disabled={recovering} onClick={async () => {
    setRecovering(true);
    try {
      const invoice = await recoverPendingInvoiceCreate(kind);
      if (invoice) onRecovered(invoice);
      else onError("لم يُسجل الحفظ السابق. يمكنك حفظ الفاتورة الآن.");
    } catch (error) {
      onError(error instanceof Error ? error.message : "تعذّرت استعادة الفاتورة");
    } finally {
      setRecovering(false);
    }
  }}>استعادة الفاتورة</Button>;
}
