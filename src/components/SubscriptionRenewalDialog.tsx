import { Copy, MessageCircle } from "lucide-react";
import { Dialog } from "./ui/Dialog";
import { Button } from "./ui/Button";
import { useToast } from "./ui/Toast";
import { formatDate } from "../lib/format";
import type { LicenseStatus } from "../types";

const SUPPORT_WHATSAPP = "201118445625";

export function SubscriptionRenewalDialog({
  open,
  onClose,
  licenseStatus,
  companyName,
  remainingDays,
}: {
  open: boolean;
  onClose: () => void;
  licenseStatus: LicenseStatus | null;
  companyName: string;
  remainingDays: number | null;
}) {
  const toast = useToast();
  const machineCode = licenseStatus?.machineCode;
  const expiry = licenseStatus?.license?.subscriptionExpiresAt;
  const message = [
    "السلام عليكم، أريد تجديد اشتراك PartFlow — By Dar Tech.",
    `اسم الشركة / المحل: ${companyName || "غير محدد"}`,
    `كود الجهاز: ${machineCode || "غير متاح"}`,
    ...(expiry ? [`تاريخ انتهاء الاشتراك: ${formatDate(expiry)}`] : []),
    ...(remainingDays !== null ? [`المتبقي في الاشتراك: ${remainingDays} يوم`] : []),
    "برجاء توضيح مدة التجديد والتكلفة وطريقة الدفع وخطوات التفعيل.",
  ].join("\n");

  async function copyMachineCode() {
    if (!machineCode) return;
    try {
      await navigator.clipboard.writeText(machineCode);
      toast.success("تم نسخ كود الجهاز");
    } catch {
      toast.error("تعذر نسخ كود الجهاز", "حدد الكود الظاهر وانسخه يدويًا، أو استخدم زر واتساب لإرساله مع طلب التجديد.");
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="تجديد اشتراك النظام"
      subtitle="تواصل مع فريق Dar Tech لإتمام التجديد"
      width="lg"
      footer={
        <div dir="rtl" className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={onClose}>لاحقًا</Button>
          <Button autoFocus onClick={() => window.open(`https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer")}>
            <MessageCircle className="h-4 w-4 shrink-0" /> تواصل على واتساب للتجديد
          </Button>
        </div>
      }
    >
      <div dir="rtl" className="space-y-5 text-sm leading-7 text-ink">
        <p className="text-ink-muted">
          لتجديد اشتراكك، تواصل معنا على واتساب. سنوضح لك خيارات التجديد والتكلفة وطريقة الدفع، ونساعدك في تفعيل الاشتراك الجديد.
        </p>
        <ol className="list-decimal space-y-3 ps-5 marker:font-bold marker:text-brand-600">
          <li>اضغط «تواصل على واتساب للتجديد». ستفتح محادثة برسالة جاهزة تحتوي على بيانات اشتراكك وكود الجهاز؛ أرسلها للدعم.</li>
          <li>اتفق مع فريق الدعم على مدة التجديد، ثم اتبع تعليمات الدفع التي يرسلها لك.</li>
          <li>بعد استلام سيريال التجديد، أدخله من صفحة «الترخيص والتحديثات» لتفعيل الاشتراك الجديد.</li>
        </ol>
        <div className="border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">كود الجهاز</span>
            <Button size="sm" variant="outline" disabled={!machineCode} onClick={() => void copyMachineCode()}>
              <Copy className="h-3.5 w-3.5" /> نسخ كود الجهاز
            </Button>
          </div>
          <div dir="ltr" className="mt-2 select-text break-all rounded-lg bg-surface-muted px-3 py-2 text-center font-mono text-xs text-ink">
            {machineCode || "كود الجهاز غير متاح حاليًا؛ تواصل مع الدعم للمساعدة."}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-ink-muted">
            <span>واتساب الدعم: <bdi className="select-text tabular-nums">+{SUPPORT_WHATSAPP}</bdi></span>
            {expiry ? <span>انتهاء الاشتراك: {formatDate(expiry)}</span> : null}
          </div>
        </div>
        <p className="text-xs text-ink-muted">فتح واتساب لا يجدد الاشتراك تلقائيًا. يتم التجديد بعد إتمامه مع الدعم وتفعيل السيريال الجديد.</p>
      </div>
    </Dialog>
  );
}
