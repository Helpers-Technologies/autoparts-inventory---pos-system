import type { LicensePayload } from "../types";

const DAY_MS = 86_400_000;
function timestamp(value?: string | null): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

/** Count signed elapsed days; never reconstruct expiry from calendar months. */
export function licensePeriodDays(start?: string | null, end?: string | null): number | null {
  const startMs = timestamp(start), endMs = timestamp(end);
  if (startMs === null || endMs === null || endMs < startMs) return null;
  return Math.ceil((endMs - startMs) / DAY_MS);
}

export function licenseRemainingDays(end?: string | null, now = Date.now()): number | null {
  const endMs = timestamp(end);
  if (endMs === null || !Number.isFinite(now)) return null;
  return Math.max(0, Math.ceil((endMs - now) / DAY_MS));
}

export function formatLicenseDays(days: number | null): string {
  return days === null ? "غير محدد" : `${days} يوم`;
}

export function getLicenseTiming(license?: LicensePayload | null, now = Date.now()) {
  const limited = license?.subscriptionType === "limited";
  const subscriptionDurationDays = limited ? licensePeriodDays(license.subscriptionStartDate, license.subscriptionExpiresAt) : null;
  return {
    subscriptionDurationDays,
    subscriptionDurationLabel: license?.subscriptionType === "lifetime" ? "مدى الحياة" : formatLicenseDays(subscriptionDurationDays),
    subscriptionRemainingDays: limited ? licenseRemainingDays(license.subscriptionExpiresAt, now) : null,
    warrantyDurationDays: licensePeriodDays(license?.warrantyStartDate, license?.warrantyExpiresAt),
    warrantyRemainingDays: licenseRemainingDays(license?.warrantyExpiresAt, now),
  };
}
