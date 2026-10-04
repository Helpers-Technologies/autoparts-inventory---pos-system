interface CustomerPhoneRecord { id: string; phone?: string; name?: string; code?: string }
export function normalizeCustomerPhone(value?: string | null): string;
export function findCustomerPhoneConflict<T extends CustomerPhoneRecord>(customers: readonly T[], phone?: string | null, excludeId?: string): T | undefined;
export function assertCustomerPhoneAvailable(customers: readonly CustomerPhoneRecord[], phone?: string | null, excludeId?: string): string;
export function assertCustomerPhoneChanges(before: readonly CustomerPhoneRecord[], after: readonly CustomerPhoneRecord[]): void;
export class CustomerPhoneConflictError extends Error { constructor(customer: CustomerPhoneRecord); code: string; customerId: string }
