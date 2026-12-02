import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, PlugZap, Save, ShieldCheck } from "lucide-react";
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

interface EtaForm {
  enabled: boolean;
  autoEnqueue: boolean;
  autoSubmit: boolean;
  taxInclusive: boolean;
  vatRate: number;
  currency: string;
  issuerType: "B" | "P" | "F";
  issuerName: string;
  taxRegistrationNumber: string;
  branchCode: string;
  taxpayerActivityCode: string;
  defaultItemType: "GS1" | "EGS";
  defaultItemCodePrefix: string;
  taxType: string;
  taxSubType: string;
  documentVersion: "0.9" | "1.0";
  enableEReceipt: boolean;
  posSerial: string;
  posOsVersion: string;
  signerMode: "mock" | "local-signer-service";
  signerUrl: string;
  signerTokenPinLabel: string;
  clientId: string;
  address: {
    country: string;
    governorate: string;
    city: string;
    district: string;
    street: string;
    buildingNumber: string;
    postalCode: string;
  };
}

const DEFAULT_FORM: EtaForm = {
  enabled: false,
  autoEnqueue: true,
  autoSubmit: false,
  taxInclusive: true,
  vatRate: 14,
  currency: "EGP",
  issuerType: "B",
  issuerName: "",
  taxRegistrationNumber: "",
  branchCode: "0",
  taxpayerActivityCode: "4530",
  defaultItemType: "EGS",
  defaultItemCodePrefix: "",
  taxType: "T1",
  taxSubType: "V009",
  documentVersion: "1.0",
  enableEReceipt: false,
  posSerial: "",
  posOsVersion: "Windows",
  signerMode: "mock",
  signerUrl: "http://127.0.0.1:18085/sign",
  signerTokenPinLabel: "",
  clientId: "",
  address: {
    country: "EG",
    governorate: "Cairo",
    city: "Cairo",
    district: "",
    street: "",
    buildingNumber: "1",
    postalCode: "",
  },
};

export function EtaConfigPanel({
  branchId,
  environment,
  canConfigure,
  onRequestProductionConfirm,
  onSaved,
}: Props) {
  const toast = useToast();
  const [view, setView] = useState<EInvoicingConfigView | null>(null);
  const [form, setForm] = useState<EtaForm>(DEFAULT_FORM);
  const [clientSecret, setClientSecret] = useState("");
  const [usbPin, setUsbPin] = useState("");
  const [signerSharedSecret, setSignerSharedSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [wasEnabled, setWasEnabled] = useState(false);

  const load = useCallback(async () => {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    const res = await window.desktopAPI.integrations.einvoicing.getConfig({
      branchId,
      platform: "eta",
      environment,
    });
    if (res.ok && res.data) {
      setView(res.data);
      const cfg = res.data.config as Partial<EtaForm>;
      setForm({
        ...DEFAULT_FORM,
        ...cfg,
        address: { ...DEFAULT_FORM.address, ...(cfg.address || {}) },
      });
      setWasEnabled(Boolean(res.data.enabled));
      setClientSecret("");
      setUsbPin("");
      setSignerSharedSecret("");
    }
  }, [branchId, environment]);

  useEffect(() => {
    void load();
  }, [load]);

  async function doSave(productionConfirmed = false) {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setSaving(true);
    try {
      const res = await window.desktopAPI.integrations.einvoicing.saveConfig({
        branchId,
        platform: "eta",
        environment,
        productionConfirmed,
        config: form as unknown as Record<string, unknown>,
        secrets: {
          ...(clientSecret.trim() ? { clientSecret: clientSecret.trim() } : {}),
          ...(usbPin.trim() ? { usbPin: usbPin.trim() } : {}),
          ...(signerSharedSecret.trim() ? { signerSharedSecret: signerSharedSecret.trim() } : {}),
        },
      });
      if (!res.ok) {
        const details = res.validationErrors?.join(" • ") || res.error || "تعذر حفظ الإعدادات";
        toast.error("لم يتم الحفظ", details);
        return;
      }
      if (res.data) {
        setView(res.data);
        setWasEnabled(Boolean(res.data.enabled));
      }
      setClientSecret("");
      setUsbPin("");
      setSignerSharedSecret("");
      toast.success("تم حفظ إعدادات مصلحة الضرائب المصرية (ETA)");
      onSaved?.();
    } finally {
      setSaving(false);
    }
  }

  function handleSaveClick() {
    if (environment === "production" && form.enabled && !wasEnabled) {
      onRequestProductionConfirm(() => void doSave(true));
      return;
    }
    void doSave(false);
  }

  async function handleTest() {
    if (!window.desktopAPI?.integrations?.einvoicing) return;
    setTesting(true);
    try {
      const res = await window.desktopAPI.integrations.einvoicing.testConnection({
        branchId,
        platform: "eta",
        environment,
      });
      if (res.ok) {
        toast.success("نجح الاتصال بـ ETA", res.message || "تمت المصادقة عبر OAuth2 بنجاح");
      } else {
        toast.error("فشل الاتصال بـ ETA", res.error || "تأكد من Client ID وClient Secret");
      }
    } finally {
      setTesting(false);
    }
  }

  const secretStatus = view?.secrets || {};

  return (
    <Card>
      <CardHeader
        title="إعدادات مصلحة الضرائب المصرية — ETA"
        subtitle="الفاتورة الإلكترونية JSON v1.0 والإيصال الإلكتروني (e-Receipt) مع تشفير الأسرار بـ safeStorage"
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={form.enabled ? "emerald" : "slate"}>
              {form.enabled ? "مفعّل" : "معطّل"}
            </Badge>
            <Button size="sm" variant="outline" disabled={!canConfigure || testing} onClick={handleTest}>
              <PlugZap className="w-4 h-4" /> {testing ? "جارٍ الاختبار..." : "اختبار الاتصال"}
            </Button>
            <Button size="sm" disabled={!canConfigure || saving} onClick={handleSaveClick}>
              <Save className="w-4 h-4" /> {saving ? "جارٍ الحفظ..." : "حفظ الإعدادات"}
            </Button>
          </div>
        }
      />
      <CardBody className="space-y-5">
        {/* التفعيل وخيارات الضريبة */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-3 rounded-xl border border-line bg-surface-muted/20">
          <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={form.enabled}
              disabled={!canConfigure}
              onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
              className="w-4 h-4 accent-brand-600"
            />
            تفعيل الربط لبيئة {environment.toUpperCase()}
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={form.autoEnqueue}
              disabled={!canConfigure}
              onChange={(e) => setForm((f) => ({ ...f, autoEnqueue: e.target.checked }))}
              className="w-4 h-4 accent-brand-600"
            />
            إدراج تلقائي في الطابور بعد البيع
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={form.taxInclusive}
              disabled={!canConfigure}
              onChange={(e) => setForm((f) => ({ ...f, taxInclusive: e.target.checked }))}
              className="w-4 h-4 accent-brand-600"
            />
            الأسعار شاملة الضريبة (موصى به)
          </label>
          <Field label="نسبة ضريبة القيمة المضافة (%)">
            <Input
              type="number"
              min={0}
              max={100}
              step="0.5"
              disabled={!canConfigure}
              value={form.vatRate}
              onChange={(e) => setForm((f) => ({ ...f, vatRate: Number(e.target.value) || 0 }))}
            />
          </Field>
        </div>

        {/* بيانات الممول */}
        <div>
          <h4 className="text-sm font-bold text-ink mb-2">بيانات الممول والنشاط الضريبي</h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="اسم الشركة / الممول" required>
              <Input
                disabled={!canConfigure}
                value={form.issuerName}
                onChange={(e) => setForm((f) => ({ ...f, issuerName: e.target.value }))}
                placeholder="اسم المنشأة المسجل بالضرائب"
              />
            </Field>
            <Field label="رقم التسجيل الضريبي (9 أرقام)" required>
              <Input
                disabled={!canConfigure}
                value={form.taxRegistrationNumber}
                onChange={(e) => setForm((f) => ({ ...f, taxRegistrationNumber: e.target.value.replace(/\D/g, "").slice(0, 9) }))}
                placeholder="123456789"
                dir="ltr"
                className="font-mono"
              />
            </Field>
            <Field label="كود النشاط الضريبي (Activity Code)" required>
              <Input
                disabled={!canConfigure}
                value={form.taxpayerActivityCode}
                onChange={(e) => setForm((f) => ({ ...f, taxpayerActivityCode: e.target.value }))}
                placeholder="4530"
                dir="ltr"
                className="font-mono"
              />
            </Field>
            <Field label="كود الفرع (Branch ID)">
              <Input
                disabled={!canConfigure}
                value={form.branchCode}
                onChange={(e) => setForm((f) => ({ ...f, branchCode: e.target.value }))}
                dir="ltr"
                className="font-mono"
              />
            </Field>
            <Field label="معيار كود الأصناف الافتراضي">
              <Select
                disabled={!canConfigure}
                value={form.defaultItemType}
                onChange={(e) => setForm((f) => ({ ...f, defaultItemType: e.target.value as "GS1" | "EGS" }))}
              >
                <option value="EGS">EGS (الأكواد المصرية)</option>
                <option value="GS1">GS1 (الباركود العالمي)</option>
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="كود الضريبة">
                <Input
                  disabled={!canConfigure}
                  value={form.taxType}
                  onChange={(e) => setForm((f) => ({ ...f, taxType: e.target.value }))}
                  dir="ltr"
                  className="font-mono"
                />
              </Field>
              <Field label="النوع الفرعي">
                <Input
                  disabled={!canConfigure}
                  value={form.taxSubType}
                  onChange={(e) => setForm((f) => ({ ...f, taxSubType: e.target.value }))}
                  dir="ltr"
                  className="font-mono"
                />
              </Field>
            </div>
          </div>
        </div>

        {/* بيانات OAuth2 */}
        <div className="p-3.5 rounded-xl border border-line bg-surface-muted/15 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-ink">
            <ShieldCheck className="w-4 h-4 text-brand-600" />
            بيانات الربط السرية (OAuth2 — مشفّرة عبر safeStorage)
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Client ID" required>
              <Input
                disabled={!canConfigure}
                value={form.clientId}
                onChange={(e) => setForm((f) => ({ ...f, clientId: e.target.value }))}
                dir="ltr"
                className="font-mono"
              />
            </Field>
            <Field
              label="Client Secret"
              hint={
                secretStatus.clientSecret?.isConfigured
                  ? `محفوظ ومشفّر (${secretStatus.clientSecret.masked}) — اتركه فارغاً للإبقاء عليه`
                  : "غير محفوظ بعد"
              }
            >
              <Input
                type="password"
                disabled={!canConfigure}
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={secretStatus.clientSecret?.isConfigured ? "•••••••• (اتركه فارغاً لعدم التغيير)" : "أدخل Client Secret"}
                dir="ltr"
                className="font-mono"
              />
            </Field>
          </div>
        </div>

        {/* التوقيع الإلكتروني (EtaSigner Bridge) */}
        <div className="p-3.5 rounded-xl border border-line space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-ink">جسر التوقيع الإلكتروني (USB Token / PKCS#11)</h4>
            <Badge tone={form.signerMode === "local-signer-service" ? "blue" : "amber"}>
              {form.signerMode === "local-signer-service" ? "خدمة توقيع محلية (Loopback)" : "وضع تجريبي / Sandbox"}
            </Badge>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="وضع التوقيع">
              <Select
                disabled={!canConfigure}
                value={form.signerMode}
                onChange={(e) => setForm((f) => ({ ...f, signerMode: e.target.value as "mock" | "local-signer-service" }))}
              >
                <option value="mock">Sandbox / تجريبي (Mock)</option>
                <option value="local-signer-service">خدمة توقيع محلية (127.0.0.1 USB Token)</option>
              </Select>
            </Field>
            <Field label="إصدار المستند">
              <Select
                disabled={!canConfigure}
                value={form.documentVersion}
                onChange={(e) => setForm((f) => ({ ...f, documentVersion: e.target.value as "0.9" | "1.0" }))}
              >
                <option value="1.0">v1.0 (موقّع — مطلوب في Production)</option>
                <option value="0.9">v0.9 (بدون توقيع — Preprod فقط)</option>
              </Select>
            </Field>
            <Field label="عنوان خدمة التوقيع (Loopback فقط)">
              <Input
                disabled={!canConfigure || form.signerMode !== "local-signer-service"}
                value={form.signerUrl}
                onChange={(e) => setForm((f) => ({ ...f, signerUrl: e.target.value }))}
                dir="ltr"
                className="font-mono"
              />
            </Field>
            {form.signerMode === "local-signer-service" ? (
              <>
                <Field
                  label="رمز PIN للتوكن (USB PIN)"
                  hint={secretStatus.usbPin?.isConfigured ? `محفوظ ومشفّر (${secretStatus.usbPin.masked})` : "اختياري"}
                >
                  <Input
                    type="password"
                    disabled={!canConfigure}
                    value={usbPin}
                    onChange={(e) => setUsbPin(e.target.value)}
                    placeholder="••••"
                    dir="ltr"
                    className="font-mono"
                  />
                </Field>
                <Field
                  label="مفتاح حماية الخدمة المحلية (Shared Secret)"
                  hint={secretStatus.signerSharedSecret?.isConfigured ? "محفوظ ومشفّر" : "اختياري"}
                >
                  <Input
                    type="password"
                    disabled={!canConfigure}
                    value={signerSharedSecret}
                    onChange={(e) => setSignerSharedSecret(e.target.value)}
                    dir="ltr"
                    className="font-mono"
                  />
                </Field>
              </>
            ) : null}
          </div>
        </div>

        {/* الإيصال الإلكتروني e-Receipt */}
        <div className="p-3.5 rounded-xl border border-line space-y-3">
          <label className="flex items-center gap-2 text-sm font-bold text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={form.enableEReceipt}
              disabled={!canConfigure}
              onChange={(e) => setForm((f) => ({ ...f, enableEReceipt: e.target.checked }))}
              className="w-4 h-4 accent-brand-600"
            />
            تفعيل الإيصال الإلكتروني (e-Receipt) لمبيعات نقاط البيع B2C
          </label>
          {form.enableEReceipt ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="الرقم التسلسلي لجهاز POS (posserial)">
                <Input
                  disabled={!canConfigure}
                  value={form.posSerial}
                  onChange={(e) => setForm((f) => ({ ...f, posSerial: e.target.value }))}
                  dir="ltr"
                  className="font-mono"
                />
              </Field>
              <Field label="إصدار النظام (pososversion)">
                <Input
                  disabled={!canConfigure}
                  value={form.posOsVersion}
                  onChange={(e) => setForm((f) => ({ ...f, posOsVersion: e.target.value }))}
                  dir="ltr"
                  className="font-mono"
                />
              </Field>
            </div>
          ) : null}
        </div>

        {/* العنوان */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <Field label="المحافظة">
            <Input
              disabled={!canConfigure}
              value={form.address.governorate}
              onChange={(e) => setForm((f) => ({ ...f, address: { ...f.address, governorate: e.target.value } }))}
            />
          </Field>
          <Field label="المدينة / المنطقة">
            <Input
              disabled={!canConfigure}
              value={form.address.city}
              onChange={(e) => setForm((f) => ({ ...f, address: { ...f.address, city: e.target.value } }))}
            />
          </Field>
          <Field label="الشارع">
            <Input
              disabled={!canConfigure}
              value={form.address.street}
              onChange={(e) => setForm((f) => ({ ...f, address: { ...f.address, street: e.target.value } }))}
            />
          </Field>
          <Field label="رقم المبنى">
            <Input
              disabled={!canConfigure}
              value={form.address.buildingNumber}
              onChange={(e) => setForm((f) => ({ ...f, address: { ...f.address, buildingNumber: e.target.value } }))}
              dir="ltr"
            />
          </Field>
        </div>

        {view?.config?.lastTestedAt ? (
          <div className="flex items-center gap-2 text-xs text-ink-muted">
            <CheckCircle2 className={`w-4 h-4 ${view.config.lastTestOk ? "text-emerald-600" : "text-rose-600"}`} />
            آخر اختبار اتصال: {String(view.config.lastTestedAt)} ({view.config.lastTestOk ? "ناجح" : "فاشل"})
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
