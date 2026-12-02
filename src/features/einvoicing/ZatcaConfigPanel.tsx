import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, KeyRound, PlugZap, Rocket, Save, ShieldCheck } from "lucide-react";
import { Card, CardBody, CardHeader } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { Field, Input, Select } from "../../components/ui/Input";
import { useToast } from "../../components/ui/Toast";
import type { EInvoicingConfigView, EInvoicingEnvironment } from "../../types";

interface Props {
  branchId: string;
  environment: EInvoicingEnvironment;
  canConfigure: boolean;
  onRequestProductionConfirm: (onConfirmed: () => void) => void;
  onSaved?: () => void;
}

interface ZatcaForm {
  enabled: boolean;
  autoEnqueue: boolean;
  autoSubmit: boolean;
  taxInclusive: boolean;
  vatRate: number;
  currency: string;
  sellerName: string;
  vatNumber: string;
  crNumber: string;
  organizationUnitName: string;
  commonName: string;
  egsSerialNumber: string;
  invoiceType: "1100" | "1000" | "0100";
  businessCategory: string;
  phase: "phase1" | "phase2";
  address: {
    country: string;
    city: string;
    district: string;
    street: string;
    buildingNumber: string;
    postalCode: string;
    additionalNumber: string;
  };
}

const DEFAULT_FORM: ZatcaForm = {
  enabled: false,
  autoEnqueue: true,
  autoSubmit: false,
  taxInclusive: true,
  vatRate: 15,
  currency: "SAR",
  sellerName: "",
  vatNumber: "",
  crNumber: "",
  organizationUnitName: "Main Branch",
  commonName: "",
  egsSerialNumber: "",
  invoiceType: "1100",
  businessCategory: "Auto Parts Retail",
  phase: "phase2",
  address: {
    country: "SA",
    city: "Riyadh",
    district: "",
    street: "",
    buildingNumber: "",
    postalCode: "",
    additionalNumber: "",
  },
};

export function ZatcaConfigPanel({
  branchId,
  environment,
  canConfigure,
  onRequestProductionConfirm,
  onSaved,
}: Props) {
  const toast = useToast();
  const [view, setView] = useState<EInvoicingConfigView | null>(null);
  const [form, setForm] = useState<ZatcaForm>(DEFAULT_FORM);
  const [otp, setOtp] = useState("");
  const [busyStep, setBusyStep] = useState<string>("");
  const [wasEnabled, setWasEnabled] = useState(false);

  const load = useCallback(async () => {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    const res = await window.desktopAPI.integrations.einvoicing.getConfig({
      branchId,
      platform: "zatca",
      environment,
    });
    if (res.ok && res.data) {
      setView(res.data);
      const cfg = res.data.config as Partial<ZatcaForm>;
      setForm({
        ...DEFAULT_FORM,
        ...cfg,
        address: { ...DEFAULT_FORM.address, ...(cfg.address || {}) },
      });
      setWasEnabled(Boolean(res.data.enabled));
    }
  }, [branchId, environment]);

  useEffect(() => {
    void load();
  }, [load]);

  async function doSave(productionConfirmed = false) {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setBusyStep("save");
    try {
      const res = await window.desktopAPI.integrations.einvoicing.saveConfig({
        branchId,
        platform: "zatca",
        environment,
        productionConfirmed,
        config: form as unknown as Record<string, unknown>,
      });
      if (!res.ok) {
        toast.error("لم يتم الحفظ", res.validationErrors?.join(" • ") || res.error || "تعذر الحفظ");
        return;
      }
      if (res.data) {
        setView(res.data);
        setWasEnabled(Boolean(res.data.enabled));
      }
      toast.success("تم حفظ إعدادات ZATCA");
      onSaved?.();
    } finally {
      setBusyStep("");
    }
  }

  function handleSaveClick() {
    if (environment === "production" && form.enabled && !wasEnabled) {
      onRequestProductionConfirm(() => void doSave(true));
      return;
    }
    void doSave(false);
  }

  async function handleGenerateCsr() {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setBusyStep("csr");
    try {
      await doSave(false);
      const res = await window.desktopAPI.integrations.einvoicing.zatcaGenerateCsr({
        branchId,
        environment,
      });
      if (res.ok) {
        if (res.data) setView(res.data);
        toast.success("تم توليد زوج المفاتيح (secp256k1) وطلب CSR بنجاح");
      } else {
        toast.error("فشل توليد CSR", res.error || "تحقق من الرقم الضريبي واسم المنشأة");
      }
    } finally {
      setBusyStep("");
    }
  }

  async function handleOnboardCompliance() {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setBusyStep("compliance");
    try {
      const res = await window.desktopAPI.integrations.einvoicing.zatcaOnboardCompliance({
        branchId,
        environment,
        otp: otp.trim(),
      });
      if (res.ok) {
        if (res.data) setView(res.data);
        setOtp("");
        toast.success("تم الحصول على شهادة الامتثال (Compliance CSID)");
      } else {
        toast.error("فشل الحصول على Compliance CSID", res.error || "تحقق من رمز OTP");
      }
    } finally {
      setBusyStep("");
    }
  }

  async function handleRunChecks() {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setBusyStep("checks");
    try {
      const res = await window.desktopAPI.integrations.einvoicing.zatcaRunComplianceChecks({
        branchId,
        environment,
      });
      if (res.ok) {
        if (res.data) setView(res.data);
        toast.success("اجتاز النظام فحوصات الامتثال بنجاح", res.reportingStatus || "PASSED");
      } else {
        toast.error("فشل فحص الامتثال", res.error || "راجع بيانات العنوان والرقم الضريبي");
      }
    } finally {
      setBusyStep("");
    }
  }

  async function handleOnboardProduction() {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setBusyStep("production");
    try {
      const res = await window.desktopAPI.integrations.einvoicing.zatcaOnboardProduction({
        branchId,
        environment,
      });
      if (res.ok) {
        if (res.data) setView(res.data);
        toast.success("تم تفعيل شهادة الإنتاج (Production CSID) وحفظها مشفّرة");
      } else {
        toast.error("فشل ترقية Production CSID", res.error || "تأكد من إتمام خطوات الامتثال");
      }
    } finally {
      setBusyStep("");
    }
  }

  async function handleTest() {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setBusyStep("test");
    try {
      const res = await window.desktopAPI.integrations.einvoicing.testConnection({
        branchId,
        platform: "zatca",
        environment,
      });
      if (res.ok) {
        toast.success("نجح اختبار ZATCA", res.message || "الربط جاهز");
      } else {
        toast.error("فشل اختبار ZATCA", res.error || "تأكد من إتمام خطوات Onboarding");
      }
    } finally {
      setBusyStep("");
    }
  }

  const secrets = view?.secrets || {};
  const hasCsr = Boolean(secrets.privateKey?.isConfigured && secrets.csrPem?.isConfigured);
  const hasCompliance = Boolean(secrets.complianceBinarySecurityToken?.isConfigured);
  const hasProduction = Boolean(secrets.productionBinarySecurityToken?.isConfigured);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="إعدادات هيئة الزكاة والضريبة والجمارك — ZATCA (فاتورة)"
          subtitle="المرحلة الأولى (TLV QR) والمرحلة الثانية للربط والتكامل (UBL 2.1 + ECDSA secp256k1 + XMLDSig + ICV/PIH)"
          actions={
            <div className="flex items-center gap-2">
              <Badge tone={form.enabled ? "emerald" : "slate"}>
                {form.enabled ? "مفعّل" : "معطّل"}
              </Badge>
              <Button size="sm" variant="outline" disabled={!canConfigure || Boolean(busyStep)} onClick={handleTest}>
                <PlugZap className="w-4 h-4" /> اختبار الاتصال
              </Button>
              <Button size="sm" disabled={!canConfigure || Boolean(busyStep)} onClick={handleSaveClick}>
                <Save className="w-4 h-4" /> {busyStep === "save" ? "جارٍ الحفظ..." : "حفظ الإعدادات"}
              </Button>
            </div>
          }
        />
        <CardBody className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-3 rounded-xl border border-line bg-surface-muted/20">
            <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={form.enabled}
                disabled={!canConfigure}
                onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
                className="w-4 h-4 accent-brand-600"
              />
              تفعيل ZATCA لبيئة {environment.toUpperCase()}
            </label>
            <Field label="المرحلة">
              <Select
                disabled={!canConfigure}
                value={form.phase}
                onChange={(e) => setForm((f) => ({ ...f, phase: e.target.value as "phase1" | "phase2" }))}
              >
                <option value="phase2">المرحلة الثانية (الربط والتكامل UBL + XMLDSig)</option>
                <option value="phase1">المرحلة الأولى (رمز QR TLV فقط)</option>
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={form.taxInclusive}
                disabled={!canConfigure}
                onChange={(e) => setForm((f) => ({ ...f, taxInclusive: e.target.checked }))}
                className="w-4 h-4 accent-brand-600"
              />
              الأسعار شاملة الضريبة (15%)
            </label>
            <Field label="نسبة الضريبة (%)">
              <Input
                type="number"
                min={0}
                max={100}
                disabled={!canConfigure}
                value={form.vatRate}
                onChange={(e) => setForm((f) => ({ ...f, vatRate: Number(e.target.value) || 0 }))}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="اسم المنشأة (البائع)" required>
              <Input
                disabled={!canConfigure}
                value={form.sellerName}
                onChange={(e) => setForm((f) => ({ ...f, sellerName: e.target.value }))}
              />
            </Field>
            <Field label="الرقم الضريبي (15 رقم يبدأ وينتهي بـ 3)" required>
              <Input
                disabled={!canConfigure}
                value={form.vatNumber}
                onChange={(e) => setForm((f) => ({ ...f, vatNumber: e.target.value.replace(/\D/g, "").slice(0, 15) }))}
                placeholder="300000000000003"
                dir="ltr"
                className="font-mono"
              />
            </Field>
            <Field label="رقم السجل التجاري (CRN)">
              <Input
                disabled={!canConfigure}
                value={form.crNumber}
                onChange={(e) => setForm((f) => ({ ...f, crNumber: e.target.value }))}
                dir="ltr"
                className="font-mono"
              />
            </Field>
            <Field label="اسم الفرع / الوحدة (OU)">
              <Input
                disabled={!canConfigure}
                value={form.organizationUnitName}
                onChange={(e) => setForm((f) => ({ ...f, organizationUnitName: e.target.value }))}
              />
            </Field>
            <Field label="أنواع الفواتير المدعومة (CSR Title)">
              <Select
                disabled={!canConfigure}
                value={form.invoiceType}
                onChange={(e) => setForm((f) => ({ ...f, invoiceType: e.target.value as "1100" | "1000" | "0100" }))}
              >
                <option value="1100">1100 — قياسية (B2B) ومبسطة (B2C)</option>
                <option value="1000">1000 — قياسية B2B فقط</option>
                <option value="0100">0100 — مبسطة B2C فقط</option>
              </Select>
            </Field>
            <Field label="النشاط التجاري (Business Category)">
              <Input
                disabled={!canConfigure}
                value={form.businessCategory}
                onChange={(e) => setForm((f) => ({ ...f, businessCategory: e.target.value }))}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <Field label="المدينة">
              <Input
                disabled={!canConfigure}
                value={form.address.city}
                onChange={(e) => setForm((f) => ({ ...f, address: { ...f.address, city: e.target.value } }))}
              />
            </Field>
            <Field label="الحي">
              <Input
                disabled={!canConfigure}
                value={form.address.district}
                onChange={(e) => setForm((f) => ({ ...f, address: { ...f.address, district: e.target.value } }))}
              />
            </Field>
            <Field label="الشارع">
              <Input
                disabled={!canConfigure}
                value={form.address.street}
                onChange={(e) => setForm((f) => ({ ...f, address: { ...f.address, street: e.target.value } }))}
              />
            </Field>
            <Field label="رقم المبنى (4 أرقام)">
              <Input
                disabled={!canConfigure}
                value={form.address.buildingNumber}
                onChange={(e) => setForm((f) => ({ ...f, address: { ...f.address, buildingNumber: e.target.value } }))}
                dir="ltr"
                className="font-mono"
              />
            </Field>
            <Field label="الرمز البريدي (5 أرقام)">
              <Input
                disabled={!canConfigure}
                value={form.address.postalCode}
                onChange={(e) => setForm((f) => ({ ...f, address: { ...f.address, postalCode: e.target.value } }))}
                dir="ltr"
                className="font-mono"
              />
            </Field>
          </div>

          {/* سلسلة ICV / PIH */}
          {view?.chain ? (
            <div className="rounded-xl border border-line bg-surface-muted/20 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="text-ink-muted">عدّاد الفواتير التسلسلي (ICV) لهذا الفرع/البيئة: </span>
                <strong className="font-mono text-ink">{view.chain.icv}</strong>
              </div>
              <div className="font-mono text-ink-muted truncate max-w-md" dir="ltr">
                PIH: {view.chain.pih.slice(0, 32)}…
              </div>
            </div>
          ) : null}
        </CardBody>
      </Card>

      {/* معالج Onboarding المرحلة الثانية */}
      {form.phase === "phase2" ? (
        <Card>
          <CardHeader
            title="معالج التسجيل والاعتماد — ZATCA Phase 2 Onboarding Wizard"
            subtitle="توليد مفتاح secp256k1 ← طلب CSR ← رمز OTP من بوابة فاتورة ← اختبارات الامتثال ← شهادة الإنتاج CSID"
          />
          <CardBody>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              {/* Step 1: CSR */}
              <div className="rounded-xl border border-line p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink">1. توليد المفتاح وCSR</span>
                  <Badge tone={hasCsr ? "emerald" : "slate"}>{hasCsr ? "مكتمل" : "مطلوب"}</Badge>
                </div>
                <p className="text-xs text-ink-muted">
                  يُولّد مفتاح ECDSA secp256k1 خاصاً ويحفظه مشفّراً بـ safeStorage دون عرضه أبداً.
                </p>
                <Button size="sm" variant="outline" className="w-full" disabled={!canConfigure || Boolean(busyStep)} onClick={handleGenerateCsr}>
                  <KeyRound className="w-4 h-4" /> {busyStep === "csr" ? "جارٍ التوليد..." : hasCsr ? "إعادة توليد CSR" : "توليد CSR"}
                </Button>
              </div>

              {/* Step 2: Compliance CSID */}
              <div className="rounded-xl border border-line p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink">2. شهادة الامتثال (OTP)</span>
                  <Badge tone={hasCompliance ? "emerald" : "slate"}>{hasCompliance ? "مكتمل" : "مطلوب"}</Badge>
                </div>
                <Input
                  placeholder="رمز OTP (6 أرقام)"
                  value={otp}
                  disabled={!canConfigure || !hasCsr}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  dir="ltr"
                  className="font-mono text-center"
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  disabled={!canConfigure || !hasCsr || otp.length !== 6 || Boolean(busyStep)}
                  onClick={handleOnboardCompliance}
                >
                  <ShieldCheck className="w-4 h-4" /> {busyStep === "compliance" ? "جارٍ التفعيل..." : "تفعيل Compliance CSID"}
                </Button>
              </div>

              {/* Step 3: Compliance Checks */}
              <div className="rounded-xl border border-line p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink">3. اختبارات الامتثال</span>
                  <Badge tone={view?.config?.complianceChecksPassedAt ? "emerald" : "slate"}>
                    {view?.config?.complianceChecksPassedAt ? "ناجح" : "قيد الانتظار"}
                  </Badge>
                </div>
                <p className="text-xs text-ink-muted">
                  يرسل فاتورة اختبارية موقّعة إلى بوابة ZATCA للتحقق من مطابقة XMLDSig وQR.
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full"
                  disabled={!canConfigure || !hasCompliance || Boolean(busyStep)}
                  onClick={handleRunChecks}
                >
                  <CheckCircle2 className="w-4 h-4" /> {busyStep === "checks" ? "جارٍ الفحص..." : "تشغيل فحص الامتثال"}
                </Button>
              </div>

              {/* Step 4: Production CSID */}
              <div className="rounded-xl border border-line p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink">4. شهادة الإنتاج CSID</span>
                  <Badge tone={hasProduction ? "emerald" : "slate"}>{hasProduction ? "مفعّلة" : "غير مفعّلة"}</Badge>
                </div>
                <p className="text-xs text-ink-muted">
                  يحصل على Production CSID النهائية اللازمة للربط والتكامل (Clearance & Reporting).
                </p>
                <Button
                  size="sm"
                  className="w-full"
                  disabled={!canConfigure || !hasCompliance || Boolean(busyStep)}
                  onClick={handleOnboardProduction}
                >
                  <Rocket className="w-4 h-4" /> {busyStep === "production" ? "جارٍ الترقية..." : "إصدار Production CSID"}
                </Button>
              </div>
            </div>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
