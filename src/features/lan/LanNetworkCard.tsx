import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Link2Off,
  Monitor,
  Power,
  RefreshCw,
  Server,
  ShieldCheck,
  Wifi,
  WifiOff,
  AlertTriangle,
} from "lucide-react";
import { Card, CardBody, CardHeader } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { Field, Input, Select } from "../../components/ui/Input";
import { ConfirmDialog } from "../../components/ui/Dialog";
import { useToast } from "../../components/ui/Toast";
import { AuthContext } from "../../store/AuthContext";
import { useOptionalAutoPartsPro } from "../../store/AutoPartsProContext";
import { formatDateTime } from "../../lib/format";
import type { LanPairingResult, LanStatusSnapshot, LanTerminalSummary } from "../../types/desktop";
import { formatFingerprintShort, translateLanError } from "./lanErrors";

const DEFAULT_PORT = "47845";

export function LanNetworkCard({ isOwnerOverride }: { isOwnerOverride?: boolean } = {}) {
  if (!window.desktopAPI?.lan) return null;
  return <LanNetworkCardInner isOwnerOverride={isOwnerOverride} />;
}

function LanNetworkCardInner({ isOwnerOverride }: { isOwnerOverride?: boolean }) {
  const toast = useToast();
  const authCtx = useContext(AuthContext);
  const pro = useOptionalAutoPartsPro();
  const branches = useMemo(() => pro?.branches ?? [], [pro?.branches]);
  const lanApi = window.desktopAPI?.lan;
  const isOwner = isOwnerOverride ?? authCtx?.currentUser?.role === "owner";

  const [status, setStatus] = useState<LanStatusSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Host setup state
  const [portInput, setPortInput] = useState(DEFAULT_PORT);
  const [pairingLabel, setPairingLabel] = useState("");
  const [pairingBranchId, setPairingBranchId] = useState("");
  const [pairingResult, setPairingResult] = useState<LanPairingResult | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<LanTerminalSummary | null>(null);

  // Client pairing state
  const [pairingTokenInput, setPairingTokenInput] = useState("");
  const [clientLabelInput, setClientLabelInput] = useState("");
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);

  const branchNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of branches) map.set(b.id, b.name);
    return map;
  }, [branches]);

  const refreshStatus = useCallback(async () => {
    if (!lanApi) {
      setLoading(false);
      return;
    }
    try {
      const next = await lanApi.getStatus();
      if (next) {
        setStatus(next);
        if (next.host?.port) setPortInput(String(next.host.port));
      }
    } catch {
      // Ignore transient fetch errors
    } finally {
      setLoading(false);
    }
  }, [lanApi]);

  useEffect(() => {
    void refreshStatus();
    if (!lanApi?.onStatusChanged) return;
    return lanApi.onStatusChanged((next) => {
      setStatus(next);
      if (next.host?.port) setPortInput(String(next.host.port));
    });
  }, [lanApi, refreshStatus]);

  async function handleStartHost() {
    if (!lanApi) return;
    const port = Number(portInput.trim() || DEFAULT_PORT);
    setBusy(true);
    try {
      const res = await lanApi.startHost({ port });
      if (!res.ok) {
        toast.error("تعذر تشغيل السيرفر المحلي", translateLanError(res.error));
        return;
      }
      setStatus(res);
      toast.success("تم تشغيل الشبكة المحلية", `الجهاز يعمل الآن كسيرفر رئيسي على المنفذ ${res.host.port}.`);
    } catch (err) {
      toast.error("تعذر تشغيل السيرفر المحلي", translateLanError(err instanceof Error ? err.message : undefined));
    } finally {
      setBusy(false);
    }
  }

  async function handleStopHost() {
    if (!lanApi) return;
    setBusy(true);
    try {
      const res = await lanApi.stopHost();
      if (!res.ok) {
        toast.error("تعذر إيقاف السيرفر المحلي", translateLanError(res.error));
        return;
      }
      setPairingResult(null);
      setStatus(res);
      toast.info("تم إيقاف السيرفر المحلي", "عاد الجهاز للعمل في الوضع المستقل.");
    } catch (err) {
      toast.error("تعذر إيقاف السيرفر المحلي", translateLanError(err instanceof Error ? err.message : undefined));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePairing() {
    if (!lanApi) return;
    setBusy(true);
    try {
      const res = await lanApi.createPairing({
        label: pairingLabel.trim() || "نقطة بيع فرعية",
        branchId: pairingBranchId,
      });
      if (!res.ok || !res.pairingToken) {
        toast.error("تعذر توليد كود الربط", translateLanError(res.error));
        return;
      }
      setPairingResult(res);
      toast.success("تم توليد كود الربط", "انسخ الكود والصقه في الجهاز الفرعي خلال 10 دقائق.");
    } catch (err) {
      toast.error("تعذر توليد كود الربط", translateLanError(err instanceof Error ? err.message : undefined));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyToken(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("تم النسخ", `تم نسخ ${label} إلى الحافظة.`);
    } catch {
      toast.error("تعذر النسخ التلقائي", "حدّد النص وانسخه يدويًا باستخدام Ctrl+C.");
    }
  }

  async function handleConfirmRevoke() {
    if (!lanApi || !revokeTarget) return;
    setBusy(true);
    try {
      const res = await lanApi.revokeTerminal(revokeTarget.id);
      if (!res.ok) {
        toast.error("تعذر إلغاء ربط الجهاز", translateLanError(res.error));
        return;
      }
      toast.success("تم إلغاء الربط فورًا", `تم فصل «${revokeTarget.label}» ومنعه من الاتصال مجددًا.`);
      setRevokeTarget(null);
      await refreshStatus();
    } catch (err) {
      toast.error("تعذر إلغاء ربط الجهاز", translateLanError(err instanceof Error ? err.message : undefined));
    } finally {
      setBusy(false);
    }
  }

  async function handlePairClient() {
    if (!lanApi) return;
    const token = pairingTokenInput.trim();
    if (!token) {
      toast.error("أدخل كود الربط", "الصق كود الربط القادم من الجهاز الرئيسي (يبدأ بـ PFLAN.).");
      return;
    }
    setBusy(true);
    try {
      const res = await lanApi.pairTerminal({
        pairingToken: token,
        label: clientLabelInput.trim() || undefined,
      });
      if (!res.ok) {
        toast.error("فشل ربط الجهاز", translateLanError(res.error));
        return;
      }
      setPairingTokenInput("");
      setStatus(res);
      toast.success("تم ربط الجهاز بنجاح", "سيتم إعادة تحميل النظام لتسجيل الدخول على السيرفر الرئيسي.");
      window.setTimeout(() => window.location.reload(), 600);
    } catch (err) {
      toast.error("فشل ربط الجهاز", translateLanError(err instanceof Error ? err.message : undefined));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnectClient() {
    if (!lanApi) return;
    setBusy(true);
    try {
      const res = await lanApi.disconnectClient();
      setDisconnectConfirmOpen(false);
      setStatus(res);
      toast.info("تم فصل الارتباط", "عاد هذا الجهاز للعمل في الوضع المستقل.");
      window.setTimeout(() => window.location.reload(), 500);
    } catch (err) {
      toast.error("تعذر فصل الارتباط", translateLanError(err instanceof Error ? err.message : undefined));
    } finally {
      setBusy(false);
    }
  }

  async function handleReconnectClient() {
    if (!lanApi) return;
    setBusy(true);
    try {
      const res = await lanApi.reconnectClient();
      if (res.ok) {
        setStatus(res);
        toast.info("جاري إعادة الاتصال", "يتم الآن فحص الاتصال بالسيرفر الرئيسي...");
      } else {
        toast.error("تعذر إعادة الاتصال", translateLanError(res.error));
      }
    } catch (err) {
      toast.error("تعذر إعادة الاتصال", translateLanError(err instanceof Error ? err.message : undefined));
    } finally {
      setBusy(false);
    }
  }

  if (!lanApi) {
    return null;
  }

  const mode = status?.mode ?? "standalone";
  const host = status?.host;
  const client = status?.client;
  const activeTerminals = host?.terminals ?? [];

  const modeBadge =
    mode === "host" && host?.running ? (
      <Badge tone="green">سيرفر رئيسي (LAN Host)</Badge>
    ) : mode === "client" ? (
      client?.status === "connected" ? (
        <Badge tone="blue">نقطة بيع فرعية — متصل</Badge>
      ) : client?.status === "revoked" ? (
        <Badge tone="red">تم إلغاء صلاحية الجهاز</Badge>
      ) : (
        <Badge tone="amber">نقطة بيع فرعية — غير متصل</Badge>
      )
    ) : (
      <Badge tone="slate">جهاز مستقل (Standalone)</Badge>
    );

  return (
    <Card>
      <CardHeader
        title="الشبكة المحلية وتعدد الأجهزة (LAN Multi-Terminal)"
        subtitle="تشغيل أكثر من كاشير أو جهاز مخزن على نفس قاعدة البيانات داخل المحل عبر اتصال مشفّر TLS 1.2/1.3 بدون إنترنت"
        actions={
          <div className="flex items-center gap-2">
            {modeBadge}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void refreshStatus()}
              disabled={busy}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              تحديث
            </Button>
          </div>
        }
      />
      <CardBody className="space-y-5">
        {loading ? (
          <div className="text-sm text-ink-muted py-4">جاري فحص حالة الشبكة المحلية...</div>
        ) : (
          <>
            {/* ── Client Mode Active Banner ── */}
            {mode === "client" && client ? (
              <div className="rounded-2xl border border-brand-500/30 bg-brand-500/5 p-4 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-brand-600/15 text-brand-600 grid place-items-center shrink-0">
                      {client.status === "connected" ? (
                        <Wifi className="w-5 h-5" />
                      ) : (
                        <WifiOff className="w-5 h-5 text-amber-600" />
                      )}
                    </div>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-ink">
                          متصل بالسيرفر الرئيسي: {client.shopName || "PartFlow"}
                        </h3>
                        <Badge
                          tone={
                            client.status === "connected"
                              ? "green"
                              : client.status === "revoked"
                                ? "red"
                                : "amber"
                          }
                        >
                          {client.status === "connected"
                            ? "متصل ومزامن لحظيًا"
                            : client.status === "reconnecting" || client.status === "connecting"
                              ? "جاري إعادة الاتصال..."
                              : client.status === "revoked"
                                ? "تم إلغاء الربط"
                                : "غير متصل بالسيرفر"}
                        </Badge>
                      </div>
                      <p className="text-xs text-ink-muted">
                        عنوان السيرفر:{" "}
                        <span className="font-mono text-ink" dir="ltr">
                          {client.host}:{client.port}
                        </span>{" "}
                        • اسم الجهاز: <strong className="text-ink">{client.label || client.terminalId}</strong>
                        {client.branchId ? (
                          <>
                            {" "}
                            • مقيّد بالفرع:{" "}
                            <strong className="text-ink">
                              {branchNameById.get(client.branchId) || client.branchId}
                            </strong>
                          </>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-ink-faint flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        بصمة الشهادة المثبّتة (TLS Pin):{" "}
                        <span className="font-mono" dir="ltr">
                          {formatFingerprintShort(client.fingerprint)}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {client.status !== "revoked" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleReconnectClient()}
                        disabled={busy}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        إعادة الاتصال
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => setDisconnectConfirmOpen(true)}
                      disabled={busy}
                    >
                      <Link2Off className="w-3.5 h-3.5" />
                      فصل الارتباط
                    </Button>
                  </div>
                </div>

                {client.status === "offline" || client.status === "reconnecting" ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <strong>انقطع الاتصال بالجهاز الرئيسي:</strong> لا يمكن اعتماد فواتير بيع أو تحصيل جديدة قبل عودة الاتصال منعًا لبيع نفس القطعة مرتين. تأكد من تشغيل الجهاز الرئيسي واتصال الشبكة المحلية.
                    </div>
                  </div>
                ) : null}

                {client.status === "revoked" ? (
                  <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <strong>تم إلغاء صلاحية هذا الجهاز من السيرفر الرئيسي.</strong> افصل الارتباط ثم اطلب كود ربط جديد من صاحب المتجر إذا كنت تريد إعادة توصيله.
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* ── Host Mode Management (Owner Only) ── */}
            {mode !== "client" && isOwner ? (
              <div className="rounded-2xl border border-line bg-surface-muted/40 p-4 space-y-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 grid place-items-center shrink-0">
                      <Server className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-ink">تشغيل هذا الجهاز كسيرفر رئيسي (LAN Host)</h3>
                      <p className="text-xs text-ink-muted mt-0.5">
                        يحتفظ هذا الجهاز بقاعدة البيانات المشفّرة ويخدم أجهزة الكاشير والمخازن على نفس الشبكة المحلية مع ضمان عدم تكرار الفواتير أو البيع بالسالب.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!host?.running ? (
                      <>
                        <div className="w-28">
                          <Input
                            aria-label="منفذ الشبكة المحلية"
                            value={portInput}
                            onChange={(e) => setPortInput(e.target.value.replace(/[^0-9]/g, ""))}
                            placeholder="47845"
                            dir="ltr"
                          />
                        </div>
                        <Button onClick={() => void handleStartHost()} disabled={busy}>
                          <Power className="w-4 h-4" />
                          تشغيل السيرفر المحلي
                        </Button>
                      </>
                    ) : (
                      <Button variant="danger" onClick={() => void handleStopHost()} disabled={busy}>
                        <Power className="w-4 h-4" />
                        إيقاف السيرفر المحلي
                      </Button>
                    )}
                  </div>
                </div>

                {host?.running ? (
                  <>
                    {/* Host Connection Metadata */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="rounded-xl border border-line bg-surface p-3">
                        <div className="text-[11px] text-ink-faint">عناوين الجهاز على الشبكة المحلية</div>
                        <div className="mt-1 font-mono text-xs text-ink space-y-0.5" dir="ltr">
                          {(host.localAddresses.length ? host.localAddresses : ["127.0.0.1"]).map((ip) => (
                            <div key={ip}>
                              {ip}:{host.port}
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="rounded-xl border border-line bg-surface p-3">
                        <div className="text-[11px] text-ink-faint">بصمة شهادة الأمان (TLS SHA-256)</div>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="font-mono text-xs text-ink truncate" dir="ltr">
                            {formatFingerprintShort(host.fingerprint)}
                          </span>
                          <button
                            type="button"
                            className="text-xs text-brand-600 hover:underline shrink-0"
                            onClick={() => void handleCopyToken(host.fingerprint, "بصمة الشهادة")}
                          >
                            نسخ
                          </button>
                        </div>
                      </div>
                      <div className="rounded-xl border border-line bg-surface p-3">
                        <div className="text-[11px] text-ink-faint">الأجهزة المتصلة الآن</div>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-lg font-bold text-ink">{host.onlineCount}</span>
                          <span className="text-xs text-ink-muted">
                            من إجمالي {activeTerminals.filter((t) => !t.revokedAt).length} جهاز مربوط
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Generate Single-Use Pairing Token */}
                    <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <KeyRound className="w-4 h-4 text-brand-600" />
                        <h4 className="text-sm font-semibold text-ink">إضافة جهاز كاشير أو مخزن جديد</h4>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                        <Field label="اسم الجهاز الفرعي">
                          <Input
                            value={pairingLabel}
                            onChange={(e) => setPairingLabel(e.target.value)}
                            placeholder="مثال: كاشير 2 أو جهاز المخزن"
                          />
                        </Field>
                        <Field label="تقييد الجهاز بفرع محدد (اختياري)">
                          <Select
                            value={pairingBranchId}
                            onChange={(e) => setPairingBranchId(e.target.value)}
                          >
                            <option value="">كل الفروع (حسب صلاحية المستخدم)</option>
                            {branches.map((branch) => (
                              <option key={branch.id} value={branch.id}>
                                {branch.name}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <div>
                          <Button
                            className="w-full"
                            onClick={() => void handleCreatePairing()}
                            disabled={busy}
                          >
                            <Link2 className="w-4 h-4" />
                            توليد كود ربط (لمرة واحدة)
                          </Button>
                        </div>
                      </div>

                      {pairingResult?.ok && pairingResult.pairingToken ? (
                        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="w-4 h-4" />
                              كود الربط جاهز — صالح لمرة واحدة حتى{" "}
                              {pairingResult.expiresAt ? formatDateTime(pairingResult.expiresAt) : "10 دقائق"}
                            </div>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                void handleCopyToken(pairingResult.pairingToken || "", "كود الربط")
                              }
                            >
                              <Copy className="w-3.5 h-3.5" />
                              نسخ كود الربط
                            </Button>
                          </div>
                          <div
                            className="rounded-lg border border-line bg-surface p-2 font-mono text-[11px] break-all select-all text-ink"
                            dir="ltr"
                            data-testid="lan-pairing-token-output"
                          >
                            {pairingResult.pairingToken}
                          </div>
                        </div>
                      ) : null}
                    </div>

                    {/* Paired Terminals List */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-ink-muted">الأجهزة الفرعية المربوطة ({activeTerminals.length})</h4>
                      {activeTerminals.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-ink-faint">
                          لم يتم ربط أي جهاز فرعي حتى الآن. ولّد كود ربط من الأعلى والصقه في الجهاز الثاني.
                        </div>
                      ) : (
                        <div className="divide-y divide-line rounded-xl border border-line bg-surface">
                          {activeTerminals.map((term) => (
                            <div
                              key={term.id}
                              className="p-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="flex items-start gap-2.5 min-w-0">
                                <Monitor className="w-4 h-4 text-ink-muted mt-0.5 shrink-0" />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-sm font-semibold text-ink">{term.label}</span>
                                    <Badge
                                      tone={
                                        term.status === "online"
                                          ? "green"
                                          : term.status === "revoked"
                                            ? "red"
                                            : "slate"
                                      }
                                    >
                                      {term.status === "online"
                                        ? "متصل الآن"
                                        : term.status === "revoked"
                                          ? "ملغي"
                                          : "مربوط"}
                                    </Badge>
                                    {term.branchId ? (
                                      <Badge tone="blue">
                                        فرع: {branchNameById.get(term.branchId) || term.branchId}
                                      </Badge>
                                    ) : null}
                                  </div>
                                  <div className="text-[11px] text-ink-faint mt-0.5">
                                    {term.lastUserName ? `آخر مستخدم: ${term.lastUserName} • ` : ""}
                                    {term.lastSeenAt
                                      ? `آخر نشاط: ${formatDateTime(term.lastSeenAt)}`
                                      : `أُضيف: ${formatDateTime(term.createdAt)}`}
                                  </div>
                                </div>
                              </div>
                              {!term.revokedAt ? (
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => setRevokeTarget(term)}
                                  disabled={busy}
                                >
                                  إلغاء الربط
                                </Button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            {/* ── Connect as Client Terminal (when Standalone) ── */}
            {mode === "standalone" ? (
              <div className="rounded-2xl border border-line bg-surface-muted/30 p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-brand-600/10 text-brand-600 grid place-items-center shrink-0">
                    <Monitor className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-ink">ربط هذا الجهاز كنقطة بيع فرعية بجهاز رئيسي</h3>
                    <p className="text-xs text-ink-muted mt-0.5">
                      إذا كان لديك جهاز رئيسي يعمل بالفعل داخل المحل، الصق كود الربط (<span dir="ltr" className="font-mono">PFLAN.</span>) للاتصال به فورًا.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                  <Field label="كود الربط من الجهاز الرئيسي" className="md:col-span-2">
                    <Input
                      value={pairingTokenInput}
                      onChange={(e) => setPairingTokenInput(e.target.value)}
                      placeholder="PFLAN.eyJ2IjoxLC..."
                      dir="ltr"
                      data-testid="lan-pairing-token-input"
                    />
                  </Field>
                  <Field label="اسم هذا الجهاز (اختياري)">
                    <Input
                      value={clientLabelInput}
                      onChange={(e) => setClientLabelInput(e.target.value)}
                      placeholder="مثال: كاشير الاستقبال"
                    />
                  </Field>
                </div>
                <div>
                  <Button
                    variant="secondary"
                    onClick={() => void handlePairClient()}
                    disabled={busy || !pairingTokenInput.trim()}
                  >
                    <Link2 className="w-4 h-4" />
                    ربط الجهاز بالسيرفر الرئيسي
                  </Button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </CardBody>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="إلغاء ربط الجهاز الفرعي"
        message={`هل أنت متأكد من إلغاء صلاحية «${revokeTarget?.label ?? ""}»؟ سيتم قطع اتصاله فورًا ولن يتمكن من الدخول أو إصدار فواتير مجددًا.`}
        confirmText="نعم، إلغاء الربط فورًا"
        cancelText="تراجع"
        variant="danger"
        onConfirm={() => void handleConfirmRevoke()}
        onClose={() => setRevokeTarget(null)}
      />

      <ConfirmDialog
        open={disconnectConfirmOpen}
        title="فصل الارتباط بالسيرفر الرئيسي"
        message="سيتم فصل هذا الجهاز عن الشبكة المحلية والعودة للعمل في الوضع المستقل. يمكنك إعادة ربطه لاحقًا بكود جديد."
        confirmText="فصل الارتباط"
        cancelText="إلغاء"
        variant="danger"
        onConfirm={() => void handleDisconnectClient()}
        onClose={() => setDisconnectConfirmOpen(false)}
      />
    </Card>
  );
}
