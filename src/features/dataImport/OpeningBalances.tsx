import { useCallback, useEffect, useState } from "react";
import { createDecimalMoneyAccumulator, decimalMoneyNumber } from "@partflow/decimal-money";
import { Button } from "../../components/ui/Button";
import { Input, Select } from "../../components/ui/Input";
import { formatCurrency } from "../../lib/format";
import { useSettings } from "../../store/SettingsContext";
import { useInvoicing } from "../../store/InvoicingContext";
import type { StatementRow } from "../invoices/StatementPrintLayout";
import type { OpeningBalance, OpeningBalancesApi, OpeningPartyType, OpeningSettlement } from "../../types/dataImport";

export function useOpeningBalances(partyType?: OpeningPartyType, partyId?: string) {
  const [balances, setBalances] = useState<OpeningBalance[]>([]);
  const [settlements, setSettlements] = useState<OpeningSettlement[]>([]);
  const reload = useCallback(async () => {
    if (partyType && !partyId) return;
    const result = await window.desktopAPI?.openingBalances?.list({ partyType, partyId });
    if (result?.ok) { setBalances(result.balances); setSettlements(result.settlements); }
  }, [partyType, partyId]);
  useEffect(() => { void reload().catch(() => {}); }, [reload]);
  return { balances, settlements, reload };
}

export function rowsWithOpeningBalances(rows: StatementRow[], balances: OpeningBalance[], settlements: OpeningSettlement[]): StatementRow[] {
  if (!balances.length) return rows;
  const opening = balances.map(row => ({ key: row.id, date: row.date, sortKey: `${row.date}-0-opening-${row.id}`,
    description: `رصيد افتتاحي · ${row.branchName}`, madin: Math.max(0, row.amount), daen: Math.max(0, -row.amount), balance: 0 }));
  const byId = new Map(balances.map(row => [row.id, row]));
  const payments = settlements.flatMap(row => {
    const balance = byId.get(row.balanceId);
    if (!balance) return [];
    const delta = balance.partyType === "customers" ? -row.signedAmount : row.signedAmount;
    return [{ key: row.id, date: row.date, sortKey: `${row.date}-5-opening-${row.id}`,
      description: `تسوية رصيد افتتاحي · ${balance.branchName}`, madin: Math.max(0, delta), daen: Math.max(0, -delta), balance: 0 }];
  });
  const running = createDecimalMoneyAccumulator();
  return [...rows, ...opening, ...payments].sort((a, b) => a.sortKey.localeCompare(b.sortKey)).map(row => {
    running.add(row.madin);
    running.add(row.daen, -1);
    return { ...row, balance: decimalMoneyNumber(running.value()) };
  });
}

type Method = Parameters<OpeningBalancesApi["settle"]>[0]["method"];

export function OpeningBalancesPanel() {
  const { balances, reload } = useOpeningBalances();
  const { settings } = useSettings();
  const { settleOpeningBalance } = useInvoicing();
  const [selected, setSelected] = useState<OpeningBalance>();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method>("cash");
  const [operationId, setOperationId] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [notice, setNotice] = useState("");

  const begin = (row: OpeningBalance) => {
    setSelected(row);
    setAmount("");
    setMethod("cash");
    setOperationId(crypto.randomUUID());
    setNotice("");
  };
  const settle = async () => {
    if (!selected || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await settleOpeningBalance({
        balanceId: selected.id, operationId, amount: Number(amount), method,
      });
      if (!result?.ok) {
        setNotice(result?.error === "not_authorized" ? "ليست لديك صلاحية التسوية" : "تعذّر حفظ التسوية. راجع الرصيد والمبلغ.");
        setUncertain(false);
        return;
      }
      setSelected(undefined);
      setUncertain(false);
      setNotice("تم حفظ التسوية");
      await reload();
    } catch {
      setUncertain(true);
      setNotice("تعذّر تأكيد النتيجة. أعد طلب الحفظ بنفس البيانات.");
    } finally { setBusy(false); }
  };
  if (!balances.length) return null;
  return (
    <section className="space-y-3 rounded-xl border border-line bg-surface p-4" aria-label="الأرصدة الافتتاحية">
      <h2 className="font-bold">الأرصدة الافتتاحية</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-start text-sm">
          <thead><tr><th scope="col" className="text-start">الطرف</th><th scope="col" className="text-start">الفرع</th>
            <th scope="col" className="text-start">الرصيد المتبقي</th><th scope="col"><span className="sr-only">الإجراء</span></th></tr></thead>
          <tbody>{balances.map(row => {
            const collect = row.partyType === "customers" ? row.remaining > 0 : row.remaining < 0;
            return <tr key={row.id} className="border-t border-line">
              <td className="py-2">{row.partyName} <span className="text-ink-muted">· {row.partyType === "customers" ? "عميل" : "مورد"}</span></td>
              <td>{row.branchName}</td>
              <td className="tabular-nums">{formatCurrency(Math.abs(row.remaining), settings.currency)} {row.remaining !== 0 && (collect ? "للتحصيل" : "للسداد")}</td>
              <td>{row.remaining !== 0 && <Button type="button" variant="outline" size="sm" onClick={() => begin(row)} disabled={busy || uncertain}>
                {collect ? "تحصيل افتتاحي" : "سداد افتتاحي"}
              </Button>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {selected && <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void settle(); }}>
        <label className="w-40">مبلغ التسوية
          <Input type="number" min="0.01" step="any" max={Math.abs(selected.remaining)} required value={amount}
            onChange={event => setAmount(event.target.value)} disabled={busy || uncertain} />
        </label>
        <label className="w-36">طريقة الدفع
          <Select value={method} onChange={event => setMethod(event.target.value as Method)} disabled={busy || uncertain}>
            <option value="cash">نقدي</option><option value="card">بطاقة</option>
            <option value="vodafone">فودافون</option><option value="instapay">إنستاباي</option>
          </Select>
        </label>
        <Button type="submit" disabled={busy}>حفظ التسوية</Button>
        <Button type="button" variant="outline" onClick={() => setSelected(undefined)} disabled={busy || uncertain}>إلغاء</Button>
      </form>}
      {notice && <div role="status" className="text-sm">{notice}</div>}
    </section>
  );
}
