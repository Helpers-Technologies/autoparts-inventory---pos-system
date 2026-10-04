import { describe, expect, it } from "vitest";
import { assertCustomerPhoneAvailable, assertCustomerPhoneChanges, findCustomerPhoneConflict, normalizeCustomerPhone } from "../../../electron/customer-phone.cjs";
import { normalizePhoneInput } from "../../../src/lib/utils";

const eid = { id: "eid", name: "Eid", phone: "01009092374", archived: true };
const amr = { id: "amr", name: "Amr", phone: "01111111111" };

describe("unique customer mobile numbers", () => {
  it.each(["01009092374", "0100 909 2374", "+20 100 909 2374", "00201009092374", "٢٠١٠٠٩٠٩٢٣٧٤", "٠١٠٠٩٠٩٢٣٧٤", "۰۱۰۰۹۰۹۲۳۷۴"])("normalizes %s to the same customer key", (phone) => {
    expect(normalizeCustomerPhone(phone)).toBe("01009092374");
    expect(normalizePhoneInput(phone)).toBe("01009092374");
    expect(() => assertCustomerPhoneAvailable([eid], phone)).toThrow("Eid");
  });

  it("ignores blank phones and excludes the customer currently being edited", () => {
    expect(findCustomerPhoneConflict([eid], "")).toBeUndefined();
    expect(findCustomerPhoneConflict([eid], undefined)).toBeUndefined();
    expect(findCustomerPhoneConflict([eid], "+201009092374", "eid")).toBeUndefined();
    expect(findCustomerPhoneConflict([eid], "+201009092374")).toBe(eid);
  });

  it("rejects a new or changed duplicate even when the existing owner is archived", () => {
    expect(() => assertCustomerPhoneChanges([eid], [eid, { ...amr, phone: "+201009092374" }])).toThrow();
    expect(() => assertCustomerPhoneChanges([eid, amr], [eid, { ...amr, phone: "01009092374" }])).toThrow();
  });

  it("keeps historical duplicates editable and allows correcting them without deleting history", () => {
    const before = [eid, { ...amr, phone: eid.phone }];
    expect(() => assertCustomerPhoneChanges(before, before.map(customer => ({ ...customer, name: customer.name + " edited" })))).not.toThrow();
    expect(() => assertCustomerPhoneChanges(before, [eid, amr])).not.toThrow();
    expect(() => assertCustomerPhoneChanges(before, [...before, { id: "third", phone: eid.phone }])).toThrow();
  });
});
