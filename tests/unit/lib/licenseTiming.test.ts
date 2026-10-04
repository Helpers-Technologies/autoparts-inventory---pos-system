import { describe, expect, it } from "vitest";
import type { LicensePayload } from "../../../src/types";
import { formatLicenseDays, getLicenseTiming, licensePeriodDays, licenseRemainingDays } from "../../../src/lib/licenseTiming";

const license = (overrides: Partial<LicensePayload> = {}): LicensePayload => ({
  licenseId: "test", machineHash: "test", issuedAt: "2026-09-28T00:00:00Z", signature: "test",
  subscriptionType: "limited", subscriptionStartDate: "2026-09-28T00:00:00Z", subscriptionExpiresAt: "2026-10-05T00:00:00Z",
  warrantyStartDate: null, warrantyExpiresAt: null, ...overrides,
});
const now = Date.parse("2026-10-04T00:00:00Z");

describe("signed licence day counters", () => {
  it("reproduces the misleading 24 days caused by reconstructing a calendar month", () => {
    const oldEnd = new Date("2026-09-28T00:00:00Z");
    oldEnd.setUTCMonth(oldEnd.getUTCMonth() + 1);
    expect(Math.ceil((oldEnd.getTime() - now) / 86400000)).toBe(24);
    expect(getLicenseTiming(license(), now)).toMatchObject({ subscriptionDurationDays: 7, subscriptionDurationLabel: "7 يوم", subscriptionRemainingDays: 1 });
  });

  it("reports 24 days when 24 days genuinely remain in the signed expiry", () => {
    expect(getLicenseTiming(license({ subscriptionExpiresAt: "2026-10-28T00:00:00Z" }), now)).toMatchObject({ subscriptionDurationDays: 30, subscriptionDurationLabel: "30 يوم", subscriptionRemainingDays: 24 });
  });

  it.each([
    ["2026-01-31T00:00:00Z", "2026-02-28T00:00:00Z", 28],
    ["2024-02-01T00:00:00Z", "2024-03-01T00:00:00Z", 29],
    ["2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z", 365],
    ["2026-10-04T00:00:00+03:00", "2026-10-05T00:00:00+03:00", 1],
  ])("counts exact days between %s and %s", (start, end, days) => {
    expect(licensePeriodDays(start, end)).toBe(days);
  });

  it("uses the signed time and timezone rather than midnight or rounded months", () => {
    expect(licenseRemainingDays("2026-10-05T03:00:00+03:00", now)).toBe(1);
    expect(licenseRemainingDays("2026-10-05T00:00:01Z", now)).toBe(2);
    expect(licenseRemainingDays("2026-10-04T00:00:01Z", now)).toBe(1);
    expect(licenseRemainingDays("2026-10-04T00:00:00Z", now)).toBe(0);
    expect(licenseRemainingDays("2026-10-03T23:59:59Z", now)).toBe(0);
  });

  it("does not present malformed or missing dates as zero days or NaN", () => {
    expect(licensePeriodDays("bad", "bad")).toBeNull();
    expect(licensePeriodDays("2026-10-05", "2026-10-04")).toBeNull();
    expect(licenseRemainingDays("bad", now)).toBeNull();
    expect(licenseRemainingDays(null, now)).toBeNull();
    expect(formatLicenseDays(null)).toBe("غير محدد");
  });

  it("keeps lifetime licences without an expiry counter", () => {
    expect(getLicenseTiming(license({ subscriptionType: "lifetime", subscriptionExpiresAt: null }), now)).toMatchObject({ subscriptionDurationLabel: "مدى الحياة", subscriptionRemainingDays: null });
  });

  it("also calculates support warranty from its actual expiry", () => {
    expect(getLicenseTiming(license({ warrantyStartDate: "2026-09-28T00:00:00Z", warrantyExpiresAt: "2026-10-07T00:00:00Z" }), now)).toMatchObject({ warrantyDurationDays: 9, warrantyRemainingDays: 3 });
  });
});
