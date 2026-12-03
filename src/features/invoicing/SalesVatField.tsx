import { Input, Select } from "../../components/ui/Input";
import { formatCurrency } from "../../lib/format";
import type { SalesVat, SalesVatInput } from "../../types";

interface Props {
  value?: SalesVatInput;
  calculated?: SalesVat;
  currency: string;
  onChange: (value: SalesVatInput | undefined) => void;
}

export function SalesVatField({ value, calculated, currency, onChange }: Props) {
  return (
    <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_minmax(5rem,0.5fr)] gap-x-2 gap-y-1 px-3 py-2 text-sm">
      <label className="col-span-full flex flex-col gap-1 sm:col-span-1">
        <span>طريقة ضريبة القيمة المضافة</span>
        <Select
          value={value?.mode ?? ""}
          className="h-8 text-xs"
          onChange={(event) => {
            const mode = event.target.value;
            onChange(mode === "inclusive" || mode === "exclusive" ? { mode, rate: value?.rate ?? 0 } : undefined);
          }}
        >
          <option value="">بدون ضريبة قيمة مضافة</option>
          <option value="exclusive">السعر غير شامل الضريبة</option>
          <option value="inclusive">السعر شامل الضريبة</option>
        </Select>
      </label>
      {value && (
        <label className="col-span-full flex flex-col gap-1 sm:col-span-1">
          <span>نسبة الضريبة (%)</span>
          <Input
            type="number"
            min={0}
            max={100}
            step="any"
            inputMode="decimal"
            className="h-8"
            value={value.rate}
            onChange={(event) => onChange({ ...value, rate: Number(event.target.value) })}
          />
        </label>
      )}
      {calculated && (
        <div className="col-span-full flex justify-between gap-2 text-xs text-ink-muted">
          <span>قيمة ضريبة القيمة المضافة</span>
          <output>{formatCurrency(calculated.amount, currency)}</output>
        </div>
      )}
    </div>
  );
}
