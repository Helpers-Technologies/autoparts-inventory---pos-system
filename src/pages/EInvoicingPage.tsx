import { useState } from "react";
import { AlertTriangle, Building2, FileCheck2, Landmark, ShieldAlert } from "lucide-react";
import { PageHeader } from "../components/layout/AppLayout";
import { Button } from "../components/ui/Button";
import { Badge } from "../components/ui/Badge";
import { Dialog } from "../components/ui/Dialog";
import { Field, Input, Select } from "../components/ui/Input";
import { useAuth } from "../store/AuthContext";
import { useAutoPartsPro } from "../store/AutoPartsProContext";
import { hasPermission } from "../lib/permissions";
import { EInvoicingQueuePanel } from "../features/einvoicing/EInvoicingQueuePanel";
import { ZatcaConfigPanel } from "../features/einvoicing/ZatcaConfigPanel";
import { EtaConfigPanel } from "../features/einvoicing/EtaConfigPanel";
import type { EInvoicingEnvironment } from "../types";

type Tab = "queue" | "zatca" | "eta";

export function EInvoicingPage() {
  const { currentUser } = useAuth();
  const { branches } = useAutoPartsPro();
  const assignedBranch = currentUser?.role === "owner" ? "" : currentUser?.branchId || "";
  const defaultBranchId = assignedBranch || branches.find((b) => b.isMain)?.id || branches[0]?.id || "default";

  const [tab, setTab] = useState<Tab>("queue");
  const [branchId, setBranchId] = useState<string>(defaultBranchId);
  const [environment, setEnvironment] = useState<EInvoicingEnvironment>("sandbox");
  const [prodDialogOpen, setProdDialogOpen] = useState(false);
  const [prodConfirmInput, setProdConfirmInput] = useState("");
  const [pendingProdAction, setPendingProdAction] = useState<(() => void) | null>(null);

  const canConfigure = hasPermission(currentUser, "einvoicing", "configure");
  const canSubmit = hasPermission(currentUser, "einvoicing", "submit");
  const canCancel = hasPermission(currentUser, "einvoicing", "cancel");

  function requestProductionConfirm(onConfirmed: () => void) {
    setProdConfirmInput("");
    setPendingProdAction(() => onConfirmed);
    setProdDialogOpen(true);
  }

  function confirmProduction() {
    if (prodConfirmInput.trim().toUpperCase() !== "PRODUCTION") return;
    setProdDialogOpen(false);
    const fn = pendingProdAction;
    setPendingProdAction(null);
    fn?.();
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="الفاتورة الإلكترونية والربط الضريبي"
        description="دعم الربط الرسمي مع مصلحة الضرائب المصرية (ETA) وهيئة الزكاة والضريبة والجمارك السعودية (ZATCA Phase 1 & 2)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {!assignedBranch && branches.length > 0 ? (
              <div className="flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-ink-muted" />
                <Select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="min-w-[160px]">
                  <option value="default">الإعداد العام للشركة</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </Select>
              </div>
            ) : null}
            <Select
              value={environment}
              onChange={(e) => setEnvironment(e.target.value as EInvoicingEnvironment)}
              className="min-w-[170px]"
            >
              <option value="sandbox">بيئة التجربة (Sandbox)</option>
              <option value="simulation">بيئة المحاكاة (Simulation)</option>
              <option value="production">بيئة الإنتاج الفعلية (Production)</option>
            </Select>
          </div>
        }
      />

      {/* شريط تحذيري يميّز بين Sandbox و Production */}
      {environment === "production" ? (
        <div className="rounded-xl border-2 border-rose-500/60 bg-rose-500/10 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-rose-800 dark:text-rose-300">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <div>
              <strong>تنبيه: أنت في بيئة الإنتاج الفعلية (PRODUCTION)</strong> — أي فاتورة تُرسل هنا تُسجّل رسمياً لدى الجهة الضريبية ولا يمكن تعديلها أو حذفها بعد الاعتماد.
            </div>
          </div>
          <Badge tone="red">PRODUCTION</Badge>
        </div>
      ) : (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              أنت تعمل حالياً على <strong>بيئة الاختبار ({environment.toUpperCase()})</strong> — الفواتير والعدادات (ICV/PIH) معزولة تماماً عن بيئة الإنتاج.
            </span>
          </div>
          <Badge tone="amber">{environment.toUpperCase()}</Badge>
        </div>
      )}

      {/* التبويبات */}
      <div className="flex flex-wrap gap-2 border-b border-line pb-2">
        <Button variant={tab === "queue" ? "primary" : "outline"} size="sm" onClick={() => setTab("queue")}>
          <FileCheck2 className="w-4 h-4" /> لوحة المتابعة والطابور
        </Button>
        <Button variant={tab === "zatca" ? "primary" : "outline"} size="sm" onClick={() => setTab("zatca")}>
          <Landmark className="w-4 h-4" /> السعودية — ZATCA (فاتورة)
        </Button>
        <Button variant={tab === "eta" ? "primary" : "outline"} size="sm" onClick={() => setTab("eta")}>
          <Landmark className="w-4 h-4" /> مصر — ETA (مصلحة الضرائب)
        </Button>
      </div>

      {tab === "queue" ? (
        <EInvoicingQueuePanel
          branchId={branchId}
          environment={environment}
          canSubmit={canSubmit}
          canCancel={canCancel}
        />
      ) : null}

      {tab === "zatca" ? (
        <ZatcaConfigPanel
          branchId={branchId}
          environment={environment}
          canConfigure={canConfigure}
          onRequestProductionConfirm={requestProductionConfirm}
        />
      ) : null}

      {tab === "eta" ? (
        <EtaConfigPanel
          branchId={branchId}
          environment={environment}
          canConfigure={canConfigure}
          onRequestProductionConfirm={requestProductionConfirm}
        />
      ) : null}

      {/* نافذة التأكيد المزدوج لتفعيل Production */}
      <Dialog
        open={prodDialogOpen}
        onClose={() => { setProdDialogOpen(false); setPendingProdAction(null); }}
        title="تأكيد مزدوج لتفعيل بيئة الإنتاج الفعلية (Production)"
        footer={
          <>
            <Button variant="outline" onClick={() => { setProdDialogOpen(false); setPendingProdAction(null); }}>
              إلغاء
            </Button>
            <Button
              variant="danger"
              disabled={prodConfirmInput.trim().toUpperCase() !== "PRODUCTION"}
              onClick={confirmProduction}
            >
              تأكيد وتفعيل Production
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">
            تفعيل بيئة الإنتاج سيبدأ بإرسال الفواتير رسمياً إلى الهيئة الضريبية. للمتابعة، اكتب كلمة{" "}
            <strong className="font-mono text-rose-600">PRODUCTION</strong> في الحقل أدناه:
          </p>
          <Field label="اكتب PRODUCTION للتأكيد">
            <Input
              value={prodConfirmInput}
              onChange={(e) => setProdConfirmInput(e.target.value)}
              placeholder="PRODUCTION"
              dir="ltr"
              className="font-mono text-center"
            />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
