import { useState } from "react";
import { Button } from "../../components/ui/Button";
import { Select } from "../../components/ui/Input";
import type { SahlCatalogReview, SahlCatalogStatus } from "../../types/dataImport";

const pageSize = 25;
const counts = new Intl.NumberFormat("ar-EG");
const statuses: Record<SahlCatalogStatus, string> = {
  new: "جديد", unchanged: "مطابق", changed: "مختلف", conflict: "متعارض",
};

export function SahlCatalogReviewTable({
  review,
  fields,
  issueText,
  additionsOnly = false,
  selectedUpdateKeys = [],
  onToggleUpdateKey,
  onSelectAllChanged,
  onClearSelectedUpdates,
}: {
  review: SahlCatalogReview;
  fields: Record<"products" | "customers" | "suppliers", Record<string, string>>;
  issueText: (code: string) => string;
  additionsOnly?: boolean;
  selectedUpdateKeys?: string[];
  onToggleUpdateKey?: (key: string) => void;
  onSelectAllChanged?: () => void;
  onClearSelectedUpdates?: () => void;
}) {
  const [filter, setFilter] = useState<"all" | SahlCatalogStatus>("all");
  const [page, setPage] = useState(0);
  const selectedSet = new Set(selectedUpdateKeys);
  const canSelectUpdates = !additionsOnly && Boolean(onToggleUpdateKey) && review.counts.changed > 0;
  const rows = additionsOnly
    ? review.rows.filter(row => row.status === "new" || (row.status === "changed" && selectedSet.has(row.key ?? `${row.kind}:${row.row}`)))
    : filter === "all"
      ? review.rows
      : review.rows.filter(row => row.status === filter);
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
      <div className="flex flex-wrap items-end justify-between gap-2">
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
        {canSelectUpdates && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-ink-muted">
              محدد للتحديث: {counts.format(selectedSet.size)} / {counts.format(review.counts.changed)}
            </span>
            {onSelectAllChanged && (
              <Button type="button" size="sm" variant="outline" onClick={onSelectAllChanged}>
                تحديد كل المختلف
              </Button>
            )}
            {onClearSelectedUpdates && selectedSet.size > 0 && (
              <Button type="button" size="sm" variant="ghost" onClick={onClearSelectedUpdates}>
                إلغاء تحديد التحديثات
              </Button>
            )}
          </div>
        )}
      </div>
    </>}
    {rows.length ? <>
      <div className="overflow-auto rounded-lg border border-line focus-ring" tabIndex={0} role="region" aria-label="جدول مطابقة سهل">
        <table className="w-full min-w-[32rem] text-start text-sm">
          <thead className="bg-surface-muted">
            <tr>
              {canSelectUpdates && <th scope="col" className="w-10 px-3 py-2 text-start">تحديث</th>}
              <th scope="col" className="px-3 py-2 text-start">سجل سهل</th>
              <th scope="col" className="px-3 py-2 text-start">الحالة</th>
              <th scope="col" className="px-3 py-2 text-start">التفاصيل</th>
            </tr>
          </thead>
          <tbody>{rows.slice(safePage * pageSize, (safePage + 1) * pageSize).map(row => {
            const rowKey = row.key ?? `${row.kind}:${row.row}`;
            const isSelected = selectedSet.has(rowKey);
            return (
              <tr key={rowKey} className="border-t border-line align-top">
                {canSelectUpdates && (
                  <td className="px-3 py-2">
                    {row.status === "changed" ? (
                      <input
                        type="checkbox"
                        className="focus-ring accent-brand-600"
                        aria-label={`اعتماد تحديث ${row.code || row.name}`}
                        checked={isSelected}
                        onChange={() => onToggleUpdateKey?.(rowKey)}
                      />
                    ) : "—"}
                  </td>
                )}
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
            );
          })}</tbody>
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
