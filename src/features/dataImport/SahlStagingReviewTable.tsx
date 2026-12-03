import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Pencil, Trash2, Wand2, X } from "lucide-react";
import { Button } from "../../components/ui/Button";
import type {
  DataImportApi,
  ImportIssue,
  ImportMapping,
  ImportSheet,
  StagingEditOperation,
  StagingQuickFixAction,
  StagingRow,
} from "../../types/dataImport";

const PAGE_SIZE = 50;

interface SahlStagingReviewTableProps {
  api: DataImportApi;
  inputId: string;
  sheets: ImportSheet[];
  mappings: ImportMapping[];
  errors: ImportIssue[];
  issueText: (code: string) => string;
  disabled?: boolean;
  onDataMutated: (updatedSheets: ImportSheet[]) => Promise<void>;
}

export function SahlStagingReviewTable({
  api,
  inputId,
  sheets,
  mappings,
  errors,
  issueText,
  disabled,
  onDataMutated,
}: SahlStagingReviewTableProps) {
  const mappedSheets = useMemo(
    () => sheets.filter(s => mappings.some(m => m.sheetId === s.id)),
    [sheets, mappings],
  );

  const errorCountBySheet = useMemo(() => {
    const counts = new Map<string, number>();
    for (const err of errors) {
      counts.set(err.sheet, (counts.get(err.sheet) ?? 0) + 1);
    }
    return counts;
  }, [errors]);

  const [activeSheetId, setActiveSheetId] = useState<string>(
    () => mappedSheets.find(s => (errorCountBySheet.get(s.name) ?? 0) > 0)?.id ?? mappedSheets[0]?.id ?? "",
  );
  const [onlyErrors, setOnlyErrors] = useState<boolean>(() => errors.length > 0);
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<StagingRow[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [totalRows, setTotalRows] = useState(0);
  const [loading, setLoading] = useState(false);
  const [localError, setLocalError] = useState("");
  const [editing, setEditing] = useState<{ rowNumber: number; colIndex: number; value: string } | null>(null);

  const activeSheet = mappedSheets.find(s => s.id === activeSheetId) ?? mappedSheets[0];

  useEffect(() => {
    if (!activeSheet && mappedSheets[0]) {
      setActiveSheetId(mappedSheets[0].id);
    }
  }, [activeSheet, mappedSheets]);

  useEffect(() => {
    if (errors.length === 0 && onlyErrors) {
      setOnlyErrors(false);
    }
  }, [errors.length, onlyErrors]);

  const errorsForActiveRow = useMemo(() => {
    const map = new Map<number, string[]>();
    if (!activeSheet) return map;
    for (const err of errors) {
      if (err.sheet !== activeSheet.name) continue;
      const list = map.get(err.row) ?? [];
      list.push(err.code);
      map.set(err.row, list);
    }
    return map;
  }, [errors, activeSheet]);

  const loadPage = useCallback(async () => {
    if (!api.getSheetRows || !activeSheet) return;
    setLoading(true);
    setLocalError("");
    try {
      const res = await api.getSheetRows({
        inputId,
        sheetId: activeSheet.id,
        offset,
        limit: PAGE_SIZE,
        onlyErrorRows: onlyErrors,
      });
      if (!res.ok) {
        setLocalError(issueText(res.error));
        return;
      }
      setHeaders(res.headers);
      setRows(res.rows);
      setTotalRows(res.totalRows);
      setFilteredTotal(res.filteredTotal);
    } catch {
      setLocalError("تعذّر تحميل صفوف المراجعة");
    } finally {
      setLoading(false);
    }
  }, [api, inputId, activeSheet, offset, onlyErrors, issueText]);

  useEffect(() => {
    void loadPage();
  }, [loadPage, errors]);

  const runOperations = async (operations: StagingEditOperation[]) => {
    if (!api.editRows) return;
    setLoading(true);
    setLocalError("");
    try {
      const res = await api.editRows({ inputId, operations, mappings });
      if (!res.ok) {
        setLocalError(issueText(res.error));
        return;
      }
      setEditing(null);
      await onDataMutated(res.sheets);
    } catch {
      setLocalError("تعذّر حفظ التعديل");
    } finally {
      setLoading(false);
    }
  };

  const quickFixOptions = useMemo(() => {
    const codes = new Set(errors.map(e => e.code));
    const stockSheetNames = new Set(sheets.filter(sheet =>
      sheet.suggestedKind === "stock" || mappings.some(mapping => mapping.sheetId === sheet.id && mapping.kind === "stock"),
    ).map(sheet => sheet.name));
    const removable = errors.filter(issue => !stockSheetNames.has(issue.sheet) ||
      !["duplicate_opening_balance", "stock_merge_confirmation_required"].includes(issue.code));
    const list: { action: StagingQuickFixAction; label: string }[] = [];
    if (codes.has("identifier_requires_text")) {
      list.push({ action: "convert_numeric_ids_to_text", label: "تحويل الأكواد والأرقام لنص" });
    }
    if (codes.has("missing_code")) {
      list.push({ action: "generate_missing_codes", label: "توليد أكواد ناقصة تلقائياً" });
    }
    if (errors.some(e => e.code === "invalid_number" && stockSheetNames.has(e.sheet))) {
      list.push({ action: "zero_negative_stock", label: "تصفير الأرصدة السالبة" });
    }
    if (removable.some(issue => ["duplicate_identity", "duplicate_opening_balance"].includes(issue.code))) {
      list.push({ action: "remove_duplicate_rows", label: "حذف الصفوف المكررة" });
    }
    if (removable.length > 0) {
      list.push({ action: "remove_error_rows", label: `استبعاد الصفوف القابلة للحذف (${removable.length})` });
    }
    return list;
  }, [errors, mappings, sheets]);

  if (!api.getSheetRows || !api.editRows || !mappedSheets.length || !activeSheet) {
    return null;
  }

  const totalPages = Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE));
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-ink">المراجعة والتعديل التفاعلي قبل الاعتماد</h3>
          <p className="text-xs text-ink-muted">اضغط على أي خلية لتعديلها مباشرة أو احذف الصفوف غير المطلوبة قبل الحفظ النهائي.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={!onlyErrors ? "primary" : "outline"}
            disabled={disabled || loading}
            onClick={() => { setOnlyErrors(false); setOffset(0); }}
          >
            الكل ({totalRows})
          </Button>
          <Button
            type="button"
            size="sm"
            variant={onlyErrors ? "primary" : "outline"}
            disabled={disabled || loading || errors.length === 0}
            onClick={() => { setOnlyErrors(true); setOffset(0); }}
          >
            يحتاج مراجعة ({errorCountBySheet.get(activeSheet.name) ?? 0})
          </Button>
        </div>
      </div>

      {/* Sheet tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-line pb-2" role="tablist" aria-label="أوراق المراجعة">
        {mappedSheets.map(sheet => {
          const sheetErrs = errorCountBySheet.get(sheet.name) ?? 0;
          const isActive = sheet.id === activeSheet.id;
          return (
            <button
              key={sheet.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              disabled={disabled || loading}
              onClick={() => { setActiveSheetId(sheet.id); setOffset(0); setEditing(null); }}
              className={
                "focus-ring inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition " +
                (isActive
                  ? "border-brand-500 bg-brand-500/10 text-brand-700 dark:text-brand-300"
                  : "border-line bg-surface-muted/40 text-ink-muted hover:text-ink")
              }
            >
              <span>{sheet.name}</span>
              <span className="rounded bg-surface px-1.5 py-0.5 text-[11px]">{sheet.count}</span>
              {sheetErrs > 0 && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] text-amber-800 dark:text-amber-200">
                  {sheetErrs} تنبيه
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Contextual One-Click Quick Fixes */}
      {quickFixOptions.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2">
          <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-900 dark:text-amber-200">
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" /> إصلاح سريع:
          </span>
          {quickFixOptions.map(opt => (
            <Button
              key={opt.action}
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || loading}
              onClick={() => void runOperations([{ type: "quickFix", action: opt.action }])}
            >
              {opt.label}
            </Button>
          ))}
        </div>
      )}

      {localError && <p role="alert" className="text-xs font-semibold text-red-600">{localError}</p>}

      {/* Interactive Table */}
      <div className="max-h-80 overflow-auto rounded-lg border border-line" tabIndex={0} role="region" aria-label={"جدول مراجعة " + activeSheet.name}>
        <table className="w-full border-collapse whitespace-nowrap text-start text-xs">
          <thead className="sticky top-0 z-10 bg-surface-muted">
            <tr>
              <th scope="col" className="px-2 py-2 text-start">صف</th>
              <th scope="col" className="px-2 py-2 text-start">إجراء</th>
              {headers.map((h, i) => (
                <th key={i} scope="col" className="px-2.5 py-2 text-start">{h || `عمود ${i + 1}`}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={headers.length + 2} className="px-3 py-6 text-center text-ink-muted">
                  {loading ? "جارٍ التحميل..." : onlyErrors ? "لا توجد صفوف بها أخطاء في هذه الورقة." : "لا توجد صفوف في هذه الورقة."}
                </td>
              </tr>
            ) : (
              rows.map(row => {
                const rowErrs = errorsForActiveRow.get(row.number) ?? [];
                return (
                  <tr
                    key={row.number}
                    className={
                      "border-t border-line " +
                      (rowErrs.length ? "bg-amber-500/10" : "hover:bg-surface-muted/35")
                    }
                  >
                    <th scope="row" className="px-2 py-1.5 text-start font-mono">
                      <div>{row.number}</div>
                      {rowErrs.length > 0 && (
                        <div className="mt-0.5 max-w-44 whitespace-normal text-[10px] font-normal text-amber-800 dark:text-amber-200">
                          {rowErrs.map(issueText).join(" · ")}
                        </div>
                      )}
                    </th>
                    <td className="px-2 py-1.5">
                      <button
                        type="button"
                        disabled={disabled || loading}
                        aria-label={`حذف الصف ${row.number}`}
                        title="استبعاد/حذف هذا الصف من النقل"
                        onClick={() => void runOperations([{ type: "deleteRow", sheetId: activeSheet.id, rowNumber: row.number }])}
                        className="focus-ring rounded p-1 text-ink-muted hover:bg-red-500/10 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </td>
                    {headers.map((_, colIndex) => {
                      const cellVal = row.cells[colIndex] ?? "";
                      const isEditing = editing?.rowNumber === row.number && editing?.colIndex === colIndex;
                      return (
                        <td key={colIndex} className="max-w-52 px-2 py-1">
                          {isEditing ? (
                            <div className="flex items-center gap-1">
                              <input
                                type="text"
                                autoFocus
                                aria-label={`تعديل صف ${row.number} عمود ${headers[colIndex] || colIndex + 1}`}
                                value={editing.value}
                                onChange={e => setEditing({ ...editing, value: e.target.value })}
                                onKeyDown={e => {
                                  if (e.key === "Enter") {
                                    void runOperations([{
                                      type: "updateCell",
                                      sheetId: activeSheet.id,
                                      rowNumber: row.number,
                                      colIndex,
                                      value: editing.value,
                                    }]);
                                  } else if (e.key === "Escape") {
                                    setEditing(null);
                                  }
                                }}
                                className="w-36 rounded border border-brand-500 bg-surface px-1.5 py-0.5 text-xs text-ink outline-none"
                              />
                              <button
                                type="button"
                                aria-label="حفظ التعديل"
                                onClick={() => void runOperations([{
                                  type: "updateCell",
                                  sheetId: activeSheet.id,
                                  rowNumber: row.number,
                                  colIndex,
                                  value: editing.value,
                                }])}
                                className="rounded p-0.5 text-emerald-600 hover:bg-emerald-500/10"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="إلغاء التعديل"
                                onClick={() => setEditing(null)}
                                className="rounded p-0.5 text-ink-muted hover:bg-surface-muted"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={disabled || loading}
                              onClick={() => setEditing({ rowNumber: row.number, colIndex, value: cellVal })}
                              title={cellVal || "اضغط للتعديل"}
                              className="group flex w-full items-center justify-between gap-1 truncate rounded px-1 py-0.5 text-start hover:bg-surface-muted"
                            >
                              <span className="truncate">{cellVal || <span className="text-ink-muted/60">—</span>}</span>
                              <Pencil className="h-3 w-3 shrink-0 opacity-0 group-hover:opacity-60" aria-hidden="true" />
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-ink-muted">
          <span>صفحة {currentPage} من {totalPages} · إجمالي المعروض {filteredTotal} صف</span>
          <div className="flex gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || loading || offset === 0}
              onClick={() => setOffset(o => Math.max(0, o - PAGE_SIZE))}
            >
              السابق
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || loading || offset + PAGE_SIZE >= filteredTotal}
              onClick={() => setOffset(o => o + PAGE_SIZE)}
            >
              التالي
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
