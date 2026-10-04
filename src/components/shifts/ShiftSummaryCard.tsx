import { useId, useState } from "react";
import { Info } from "lucide-react";
import { formatCurrency } from "../../lib/format";
import type { ShiftCardSelection } from "../../lib/shiftActivity";

export function ShiftSummaryCard({ card, currency, tone, onOpen }: {
  card: ShiftCardSelection;
  currency: string;
  tone: string;
  onOpen: () => void;
}) {
  const [showExplanation, setShowExplanation] = useState(false);
  const explanationId = useId();
  return (
    <div className="relative rounded-xl border border-line bg-surface hover:border-brand-400 transition-colors">
      <button type="button" onClick={onOpen} aria-label={`عرض تفاصيل ${card.title}`}
        className="w-full p-3 pl-10 text-right rounded-xl focus-ring space-y-1">
        <span className={`block text-[11px] font-medium ${tone}`}>{card.title}</span>
        <span className={`block text-sm font-bold ${tone}`}>{formatCurrency(card.total, currency)}</span>
        <span className="block text-[10px] text-ink-faint">اضغط لعرض التفاصيل</span>
      </button>
      <button type="button" aria-label={`شرح ${card.title}`} aria-expanded={showExplanation}
        aria-controls={explanationId} title={card.explanation} onClick={() => setShowExplanation((value) => !value)}
        className="absolute left-2 top-3 p-1 rounded-md text-ink-faint hover:text-brand-500 focus-ring">
        <Info className="h-4 w-4" />
      </button>
      {showExplanation && <p id={explanationId} className="mx-3 mb-3 pt-2 border-t border-line text-xs leading-relaxed text-ink-muted">{card.explanation}</p>}
    </div>
  );
}
