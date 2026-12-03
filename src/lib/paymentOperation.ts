import type { PaymentMethod } from '../types';

export interface PaymentCommand {
  operationId: string;
  kind: 'sale' | 'purchase';
  invoiceId: string;
  amount: number;
  paymentMethod: PaymentMethod;
  notes?: string;
}

/** A retry journal, never the authority for balances or successful payments. */
export function pendingPaymentCommand(actorId: string, request: Omit<PaymentCommand, 'operationId'>): { key: string; command: PaymentCommand } {
  const key = `partflow_pending_payment:${actorId}:${request.kind}:${request.invoiceId}`;
  const normalized = { ...request, notes: request.notes?.trim() || undefined };
  try {
    const stored = localStorage.getItem(key);
    if (stored) {
      const command = JSON.parse(stored) as PaymentCommand;
      const { operationId, ...prior } = command;
      if (typeof operationId === 'string' && JSON.stringify(prior) === JSON.stringify(normalized)) return { key, command };
    }
  } catch { /* Native intents also recover a lost/corrupt browser cache. */ }
  const command: PaymentCommand = { operationId: `payment_${crypto.randomUUID()}`, ...normalized };
  // SQLite reserves the authoritative intent before posting money. Browser
  // storage is only an advisory retry cache, not the durability boundary.
  try { localStorage.setItem(key, JSON.stringify(command)); } catch { /* Native recovery remains available. */ }
  return { key, command };
}
