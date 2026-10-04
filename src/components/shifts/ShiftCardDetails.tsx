import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Info, Search, SlidersHorizontal } from "lucide-react";
import { buildShiftCardRows, EMPTY_SHIFT_FILTERS, filterShiftCardRows } from "../../lib/shiftActivity";
import type { ShiftActivityFilters, ShiftActivityInput, ShiftCardSelection } from "../../lib/shiftActivity";
import { formatCurrency, formatDateTime, PAYMENT_METHOD_LABELS } from "../../lib/format";
import { Field, Input, Select } from "../ui/Input";
import { Button } from "../ui/Button";
import { Table, THead, TBody, TR, TH, TD } from "../ui/Table";

export function ShiftCardDetails({ input, card, currency }: {
  input: ShiftActivityInput;
  card: ShiftCardSelection;
  currency: string;
}) {
  const [filters, setFilters] = useState<ShiftActivityFilters>({ ...EMPTY_SHIFT_FILTERS });
  const [advanced, setAdvanced] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [expanded, setExpanded] = useState<string | null>(null);
  const { shift, salesInvoices, cashEntries, salesReturns } = input;
  const rows = useMemo(() => buildShiftCardRows({ shift, salesInvoices, cashEntries, salesReturns }, card),
    [shift, salesInvoices, cashEntries, salesReturns, card]);
  const filtered = useMemo(() => filterShiftCardRows(rows, filters), [rows, filters]);
  const total = Math.round(filtered.reduce((sum, row) => sum + row.amount, 0) * 100) / 100;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const methods = [...new Set(rows.map((row) => row.method))];
  const types = [...new Set(rows.map((row) => row.type))];
  const parties = [...new Set(rows.map((row) => row.party).filter((party) => party !== "—"))].sort((a, b) => a.localeCompare(b, "ar"));
  const activeCount = Object.entries(filters).filter(([key, value]) => key !== "sort" && value !== "").length;
  const invalidRange = (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) ||
    (filters.minAmount && filters.maxAmount && Number(filters.minAmount) > Number(filters.maxAmount));

  function changeFilter(key: keyof ShiftActivityFilters, value: string) {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
    setExpanded(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2 p-3 rounded-xl border border-brand-200 dark:border-brand-500/20 bg-brand-50/30 dark:bg-brand-500/5 text-xs leading-relaxed text-ink-muted">
        <Info className="h-4 w-4 shrink-0 mt-0.5 text-brand-500" />
        <p>{card.explanation}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-line p-3">
          <div className="text-xs text-ink-muted">إجمالي الكارت</div>
          <div className="text-lg font-bold text-ink">{formatCurrency(card.total, currency)}</div>
          <div className="text-xs text-ink-faint">{rows.length} عملية في الوردية</div>
        </div>
        <div className="rounded-xl border border-brand-200 dark:border-brand-500/20 p-3">
          <div className="text-xs text-ink-muted">إجمالي النتائج بعد الفلترة</div>
          <div className="text-lg font-bold text-brand-600">{formatCurrency(total, currency)}</div>
          <div className="text-xs text-ink-faint" aria-live="polite">{filtered.length} نتيجة من {rows.length}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="absolute right-3 top-2.5 h-4 w-4 text-ink-faint" />
          <Input autoFocus className="pr-9 text-right" value={filters.query} onChange={(e) => changeFilter("query", e.target.value)}
            aria-label="بحث في تفاصيل الكارت" placeholder="ابحث بالمرجع أو العميل أو الوصف أو الملاحظات..." />
        </div>
        <Select aria-label="ترتيب تفاصيل الكارت" value={filters.sort} onChange={(e) => changeFilter("sort", e.target.value)} className="w-44">
          <option value="date-desc">الأحدث أولًا</option><option value="date-asc">الأقدم أولًا</option>
          <option value="amount-desc">المبلغ: الأعلى أولًا</option><option value="amount-asc">المبلغ: الأقل أولًا</option>
          <option value="reference-asc">المرجع: تصاعدي</option><option value="party-asc">العميل / الاسم: أ ← ي</option>
        </Select>
        <Button variant="outline" onClick={() => setAdvanced((value) => !value)} aria-expanded={advanced} aria-controls="shift-card-filters">
          <SlidersHorizontal className="h-4 w-4 ml-1" />فلاتر متقدمة{activeCount ? ` (${activeCount})` : ""}
        </Button>
        {activeCount > 0 && <Button variant="ghost" onClick={() => { setFilters({ ...EMPTY_SHIFT_FILTERS }); setPage(1); setExpanded(null); }}>مسح الفلاتر</Button>}
      </div>
      {advanced && (
        <div id="shift-card-filters" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 rounded-xl border border-line bg-surface-muted p-3">
          <Field label="من تاريخ"><Input aria-label="من تاريخ" type="date" value={filters.dateFrom} onChange={(e) => changeFilter("dateFrom", e.target.value)} /></Field>
          <Field label="إلى تاريخ"><Input aria-label="إلى تاريخ" type="date" value={filters.dateTo} onChange={(e) => changeFilter("dateTo", e.target.value)} /></Field>
          <Field label="وسيلة الدفع"><Select aria-label="فلتر وسيلة الدفع" value={filters.method} onChange={(e) => changeFilter("method", e.target.value)}>
            <option value="">كل الوسائل</option>{methods.map((method) => <option key={method} value={method}>{PAYMENT_METHOD_LABELS[method] ?? method}</option>)}
          </Select></Field>
          <Field label="أقل مبلغ"><Input aria-label="أقل مبلغ" type="number" min={0} step="0.01" value={filters.minAmount} onChange={(e) => changeFilter("minAmount", e.target.value)} /></Field>
          <Field label="أعلى مبلغ"><Input aria-label="أعلى مبلغ" type="number" min={0} step="0.01" value={filters.maxAmount} onChange={(e) => changeFilter("maxAmount", e.target.value)} /></Field>
          <Field label="نوع الحركة"><Select aria-label="فلتر نوع الحركة" value={filters.type} onChange={(e) => changeFilter("type", e.target.value)}>
            <option value="">كل الأنواع</option>{types.map((type) => <option key={type} value={type}>{type}</option>)}
          </Select></Field>
          <Field label="العميل / الاسم"><Select aria-label="فلتر العميل أو الاسم" value={filters.party} onChange={(e) => changeFilter("party", e.target.value)}>
            <option value="">كل الأسماء</option>{parties.map((party) => <option key={party} value={party}>{party}</option>)}
          </Select></Field>
        </div>
      )}
      {invalidRange && <p role="alert" className="text-xs text-rose-600">بداية الفترة أو أقل مبلغ يجب ألا تتجاوز النهاية أو أعلى مبلغ.</p>}
      <Table aria-label={`عمليات ${card.title}`}>
        <THead><TR><TH>التاريخ والوقت</TH><TH>المرجع</TH><TH>العميل / الاسم</TH><TH>الوصف</TH><TH>نوع الحركة</TH><TH>وسيلة الدفع</TH><TH>المبلغ</TH><TH>التفاصيل</TH></TR></THead>
        <TBody>
          {visible.map((row) => (
            <Fragment key={row.id}>
              <TR>
                <TD className="whitespace-nowrap text-xs">{formatDateTime(row.date)}</TD>
                <TD className="font-medium whitespace-nowrap">{row.reference}</TD><TD>{row.party}</TD>
                <TD className="min-w-[140px] text-xs">{row.description}</TD><TD className="text-xs">{row.type}</TD>
                <TD className="text-xs whitespace-nowrap">{PAYMENT_METHOD_LABELS[row.method] ?? row.method}</TD>
                <TD className="font-bold whitespace-nowrap">{formatCurrency(row.amount, currency)}</TD>
                <TD><Button variant="ghost" size="sm" aria-label={`تفاصيل العملية ${row.reference}`} aria-expanded={expanded === row.id}
                  onClick={() => setExpanded((prev) => prev === row.id ? null : row.id)}>
                  {expanded === row.id ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </Button></TD>
              </TR>
              {expanded === row.id && <TR><TD colSpan={8} className="bg-surface-muted">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div>المرجع: <strong>{row.reference}</strong></div><div>مبلغ الحركة: <strong>{formatCurrency(row.amount, currency)}</strong></div>
                  <div>الوصف: {row.description}</div>
                  {row.invoiceTotal !== undefined && <div>إجمالي الفاتورة: <strong>{formatCurrency(row.invoiceTotal, currency)}</strong></div>}
                  {row.received !== undefined && <div>المحصل على الفاتورة: <strong>{formatCurrency(row.received, currency)}</strong></div>}
                  {row.remaining !== undefined && <div>المتبقي على الفاتورة: <strong>{formatCurrency(row.remaining, currency)}</strong></div>}
                  {row.lineCount !== undefined && <div>عدد بنود الفاتورة: {row.lineCount}</div>}
                  {row.notes && <div className="sm:col-span-3 whitespace-pre-wrap">ملاحظات: {row.notes}</div>}
                </div>
              </TD></TR>}
            </Fragment>
          ))}
          {visible.length === 0 && <TR><TD colSpan={8} className="py-10 text-center text-ink-muted">
            {rows.length === 0 ? "لا توجد عمليات لهذا الكارت في الوردية." : "لا توجد نتائج مطابقة للبحث والفلاتر."}
          </TD></TR>}
        </TBody>
      </Table>
      <div className="flex flex-wrap justify-between items-center gap-2 text-xs text-ink-muted">
        <span>صفحة {currentPage} من {pages} — {filtered.length} نتيجة</span>
        <div className="flex items-center gap-2">
          <Select className="w-28" aria-label="عدد النتائج في الصفحة" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}>
            <option value={10}>10 نتائج</option><option value={20}>20 نتيجة</option><option value={50}>50 نتيجة</option>
          </Select>
          <Button variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => { setPage(currentPage - 1); setExpanded(null); }}>السابق</Button>
          <Button variant="outline" size="sm" disabled={currentPage >= pages} onClick={() => { setPage(currentPage + 1); setExpanded(null); }}>التالي</Button>
        </div>
      </div>
    </div>
  );
}
