import { useEffect, useState } from "react";
import { Headset, MessageCircle, Monitor, X, Copy } from "lucide-react";
import { Button } from "../ui/Button";
import { useToast } from "../ui/Toast";

interface SupportToolItem {
  id: string;
  label: string;
  installed: boolean;
}

interface SupportToolsModalProps {
  open: boolean;
  onClose: () => void;
  machineCode?: string;
}

export function SupportToolsModal({ open, onClose, machineCode }: SupportToolsModalProps) {
  const toast = useToast();
  const [tools, setTools] = useState<SupportToolItem[]>([
    { id: "anydesk", label: "التحكم عن بعد AnyDesk", installed: false },
    { id: "rustdesk", label: "التحكم عن بعد RustDesk", installed: false },
    { id: "teamviewer", label: "التحكم عن بعد TeamViewer", installed: false },
  ]);

  useEffect(() => {
    if (!open || !window.desktopAPI?.support) return;
    void window.desktopAPI.support.listTools().then((list) => {
      if (Array.isArray(list) && list.length > 0) setTools(list);
    });
  }, [open]);

  if (!open) return null;

  async function handleLaunch(toolId: "anydesk" | "rustdesk" | "teamviewer") {
    if (!window.desktopAPI?.support) return;
    const res = await window.desktopAPI.support.launchTool(toolId);
    if (res.ok) {
      toast.success("جاري فتح أداة الدعم عن بُعد", "شارك رقم الجلسة مع فريق دعم دار تيك.");
    } else {
      toast.error("تعذّر فتح الأداة", res.error);
    }
  }

  async function handleCopyMachine() {
    if (!machineCode) return;
    await navigator.clipboard.writeText(machineCode);
    toast.success("تم نسخ كود الجهاز");
  }

  return (
    <div
      className="fixed inset-0 z-[92] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      dir="rtl"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between bg-gradient-to-l from-slate-900 to-blue-900 px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <Headset className="h-5 w-5 text-emerald-300" />
            <div>
              <h2 className="text-sm font-black">الدعم الفني الفوري — دار تيك (DarTech)</h2>
              <p className="text-[11px] text-slate-300">اتصال مباشر مع مهندس الدعم أو فتح أدوات التحكم عن بُعد</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-white/80 hover:bg-white/15"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {machineCode && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-100 px-3 py-2 text-xs dark:bg-slate-800">
              <div className="truncate font-mono text-[11px] text-slate-700 dark:text-slate-200" dir="ltr">
                {machineCode}
              </div>
              <button
                type="button"
                onClick={handleCopyMachine}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-slate-700 shadow-sm hover:bg-slate-50 dark:bg-slate-700 dark:text-white"
              >
                <Copy className="h-3 w-3" />
                نسخ الكود
              </button>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-600 dark:text-slate-300">أدوات التحكم عن بُعد:</div>
            {tools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => void handleLaunch(tool.id as "anydesk" | "rustdesk" | "teamviewer")}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-bold text-slate-800 transition hover:border-blue-400 hover:bg-blue-50/40 dark:border-slate-800 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <span className="flex items-center gap-2">
                  <Monitor className="h-4 w-4 text-blue-600" />
                  {tool.label}
                </span>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                  {tool.installed ? "جاهز — فتح الآن" : "تحميل رسمي"}
                </span>
              </button>
            ))}
          </div>

          <Button
            type="button"
            className="w-full bg-emerald-600 hover:bg-emerald-700"
            onClick={() => void window.desktopAPI?.support?.openWhatsapp()}
          >
            <MessageCircle className="ml-1.5 h-4 w-4" />
            تواصل مباشر مع الدعم الفني واتساب (01118445625)
          </Button>
        </div>
      </div>
    </div>
  );
}
