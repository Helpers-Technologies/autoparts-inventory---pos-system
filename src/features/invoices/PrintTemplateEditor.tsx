import { Button } from "../../components/ui/Button";
import { Field, Select } from "../../components/ui/Input";
import {
  printColumnLabels, printFields, resolveInvoicePrintTemplate, type InvoicePrintTemplate, type PrintTemplateKind,
} from "../../lib/invoicePrintTemplate";
import type { Settings } from "../../types";

const fieldLabels = { logo: "الشعار", partNumber: "رقم القطعة", notes: "الملاحظات", footer: "ذيل الفاتورة" };

export function PrintTemplateEditor({ kind, settings, onChange }: {
  kind: PrintTemplateKind;
  settings: Settings;
  onChange: (value: InvoicePrintTemplate) => void;
}) {
  const template = resolveInvoicePrintTemplate(settings, kind);
  const { version, paper, fields, columns } = template;
  const update = (patch: Partial<InvoicePrintTemplate>) => onChange({ version, paper, fields, columns, ...patch });
  return <fieldset className="space-y-3">
    <legend className="font-semibold">{kind === "receipt" ? "قالب الإيصال" : "قالب الفاتورة"}</legend>
    <Field label={kind === "receipt" ? "مقاس الإيصال" : "مقاس الورق"}>
      <Select aria-label={kind === "receipt" ? "مقاس الإيصال" : "مقاس الورق"} value={paper}
        onChange={event => update({ paper: event.target.value as InvoicePrintTemplate["paper"] })}>
        {kind === "receipt" ? <>
          <option value="80mm">80 مم</option>
          <option value="57mm">57 مم</option>
        </> : <>
          <option value="A4">A4</option>
          <option value="A5">A5</option>
          <option value="dotMatrix">DotMatrix ‏210 × 279.4 مم</option>
        </>}
      </Select>
    </Field>
    <div className="flex flex-wrap gap-3 text-sm">
      {printFields.map(field => <label key={field} className="flex items-center gap-1.5">
        <input type="checkbox" checked={fields.includes(field)} onChange={event => update({
          fields: event.target.checked ? [...fields, field] : fields.filter(value => value !== field),
        })} />
        {fieldLabels[field]}
      </label>)}
    </div>
    <ol className="space-y-1 text-sm" aria-label="ترتيب أعمدة الطباعة">
      {columns.map((column, index) => <li key={column} className="flex items-center justify-between gap-2">
        {printColumnLabels[column]}
        <Button type="button" size="sm" variant="ghost" disabled={index === 0}
          aria-label={`تقديم عمود ${printColumnLabels[column]}`}
          onClick={() => {
            const reordered = [...columns];
            [reordered[index - 1], reordered[index]] = [reordered[index], reordered[index - 1]];
            update({ columns: reordered });
          }}>↑</Button>
      </li>)}
    </ol>
  </fieldset>;
}
