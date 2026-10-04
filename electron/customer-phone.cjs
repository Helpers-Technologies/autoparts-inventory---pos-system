"use strict";

/** One canonical key for local/international Egyptian mobile spellings. */
function normalizeCustomerPhone(value) {
  if (typeof value !== "string") return "";
  const digits = value.replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x6f0)).replace(/\D/g, "");
  if (/^00201\d{9}$/.test(digits)) return "0" + digits.slice(4);
  if (/^201\d{9}$/.test(digits)) return "0" + digits.slice(2);
  return digits;
}

class CustomerPhoneConflictError extends Error {
  constructor(customer) {
    super(`رقم الموبايل مسجل بالفعل للعميل «${customer.name || customer.code || customer.id}»؛ استخدم رقمًا مختلفًا`);
    this.code = "duplicate_customer_phone";
    this.customerId = customer.id;
  }
}
function findCustomerPhoneConflict(customers, phone, excludeId) {
  const key = normalizeCustomerPhone(phone);
  return key ? customers.find(customer => customer.id !== excludeId && normalizeCustomerPhone(customer.phone) === key) : undefined;
}
function assertCustomerPhoneAvailable(customers, phone, excludeId) {
  const conflict = findCustomerPhoneConflict(customers, phone, excludeId);
  if (conflict) throw new CustomerPhoneConflictError(conflict);
  return normalizeCustomerPhone(phone);
}

/** Preserve old duplicates for correction; reject creating any new conflict. */
function assertCustomerPhoneChanges(before, after) {
  const old = new Map(before.map(customer => [customer.id, normalizeCustomerPhone(customer.phone)]));
  const byPhone = new Map();
  for (const customer of after) {
    const key = normalizeCustomerPhone(customer.phone);
    if (!key) continue;
    const group = byPhone.get(key) || [];
    group.push(customer);
    byPhone.set(key, group);
  }
  for (const customer of after) {
    const key = normalizeCustomerPhone(customer.phone);
    if (!key || (old.has(customer.id) && old.get(customer.id) === key)) continue;
    const conflict = byPhone.get(key).find(other => other.id !== customer.id);
    if (conflict) throw new CustomerPhoneConflictError(conflict);
  }
}

module.exports = { normalizeCustomerPhone, findCustomerPhoneConflict, assertCustomerPhoneAvailable, assertCustomerPhoneChanges, CustomerPhoneConflictError };
