import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Input";
import type { SahlCatalogReview, SahlCatalogStatus } from "../../types/dataImport";

const pageSize = 25;
const counts = new Intl.NumberFormat("ar-EG");
const statuses: Record<SahlCatalogStatus, string> = {
  new: "جديد", unchanged: "مطابق", changed: "مختلف", conflict: "متعارض",
};

export function SahlCatalogReviewTable({ review, fields, issueText, additionsOnly = false }: {
  review: SahlCatalogReview;
  fields: Record<"products" | "customers", Record<string, string>>;
  issueText: (code: string) => string;
  additionsOnly?: boolean;
}) {
  const [filter, setFilter] = useState<"all" | SahlCatalogStatus>("all");
  const [page, setPage] = useState(0);
  const status = additionsOnly ? "new" : filter;
  const rows = status === "all" ? review.rows : review.rows.filter(row => row.status === status);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);

  return <div className="space-y-3">
    {!additionsOnly && <>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Object.entries(review.counts).map(([key, count]) => (
          <div key={key} className="rounded-lg border border-line p-3">
            <dt className="text-sm text-ink-muted">{statuses[key as SahlCatalogStatus]}</dt>
            <dd className="text-lg font-semibold text-ink">{counts.format(count)}</dd>
          </div>
        ))}
      </dl>
      <label className="block max-w-xs text-sm font-semibold">
        حالة المطابقة
        <Select className="mt-1" value={filter} onChange={event => {
          setFilter(event.target.value as typeof filter);
          setPage(0);
        }}>
          <option value="all">كل الحالات</option>
          {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </Select>
      </label>
    </>}
    {rows.length ? <>
      <div className="overflow-auto rounded-lg border border-line focus-ring" tabIndex={0} role="region" aria-label="جدول مطابقة سهل">
        <table className="w-full min-w-[32rem] text-start text-sm">
          <thead className="bg-surface-muted">
            <tr>
              <th scope="col" className="px-3 py-2 text-start">سجل سهل</th>
              <th scope="col" className="px-3 py-2 text-start">الحالة</th>
              <th scope="col" className="px-3 py-2 text-start">التفاصيل</th>
            </tr>
          </thead>
          <tbody>{rows.slice(safePage * pageSize, (safePage + 1) * pageSize).map(row => (
            <tr key={row.kind + ":" + row.row} className="border-t border-line align-top">
              <td className="px-3 py-2">
                <bdi className="block font-semibold">{row.code || row.externalId || "—"} · {row.name || "—"}</bdi>
                <span className="text-xs text-ink-muted">{row.sheet} · صف {counts.format(row.row)}</span>
              </td>
              <td className="px-3 py-2">{statuses[row.status]}</td>
              <td className="space-y-1 px-3 py-2">
                {row.reason && <p>{issueText(row.reason)}</p>}
                {row.changes.map(change => <div key={change.field}>
                  <p className="font-medium">{fields[row.kind][change.field] ?? change.field}</p>
                  <p className="text-xs text-ink-muted">PartFlow <bdi>{change.before === "" ? "—" : change.before}</bdi></p>
                  <p className="text-xs text-ink-muted">سهل <bdi>{change.after}</bdi></p>
                </div>)}
                {!row.reason && !row.changes.length && "—"}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {pageCount > 1 && <div className="flex items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>السابق</Button>
        <span aria-live="polite" className="text-sm">{counts.format(safePage + 1)} / {counts.format(pageCount)}</span>
        <Button type="button" size="sm" variant="outline" disabled={safePage + 1 >= pageCount} onClick={() => setPage(safePage + 1)}>التالي</Button>
      </div>}
    </> : <p role="status" className="text-sm text-ink-muted">لا توجد سجلات لهذه الحالة.</p>}
  </div>;
}
