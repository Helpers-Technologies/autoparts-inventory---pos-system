import type { InvoiceEditLock } from "@partflow/invoice-edit-protection";
import { Button } from "../../components/ui/Button";
import { Card, CardBody } from "../../components/ui/Card";
import { Textarea } from "../../components/ui/Input";

const reasons: Record<InvoiceEditLock, string> = {
  return: "يوجد مرتجع مرتبط بهذه الفاتورة.",
  payment: "توجد دفعة لاحقة مرتبطة بهذه الفاتورة.",
  stock: "توجد حركة مخزون لاحقة على أحد أصناف هذه الفاتورة.",
};

export function LockedInvoiceNotes({ reason, notes, busy, onChange, onSave, onBack }: {
  reason: InvoiceEditLock;
  notes: string;
  busy: boolean;
  onChange: (notes: string) => void;
  onSave: () => Promise<void>;
  onBack: () => void;
}) {
  return (
    <Card>
      <CardBody className="space-y-4">
        <div role="status" className="rounded-lg bg-surface-muted p-3 text-sm text-ink">
          <p className="font-semibold">{reasons[reason]}</p>
          <p>يمكنك تعديل الملاحظات الداخلية فقط.</p>
        </div>
        <label className="block space-y-2 text-sm font-medium text-ink">
          <span>الملاحظات الداخلية</span>
          <Textarea value={notes} onChange={event => onChange(event.target.value)} rows={4} disabled={busy} />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void onSave()}>حفظ الملاحظات</Button>
          <Button disabled={busy} variant="outline" onClick={onBack}>رجوع للفاتورة</Button>
        </div>
      </CardBody>
    </Card>
  );
}
