import { Info } from "lucide-react";

export function CustomerCreditorInfo() {
  return <div className="flex items-start gap-2 rounded-lg border border-line bg-surface-muted p-3 text-xs leading-relaxed text-ink-muted">
    <Info className="h-4 w-4 shrink-0 mt-0.5 text-brand-500" />
    <p>المبلغ الدائن هو فلوس مستحقة للعميل عند المحل، مثل مبلغ مدفوع زيادة أو تسوية تاريخية. يظل محفوظًا للمتابعة والرد، ولا يُستخدم كوسيلة دفع في فواتير جديدة. المديونية هي المبالغ التي لم يسددها العميل بعد.</p>
  </div>;
}
