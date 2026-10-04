// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { AppProvider, useApp } from "../../../src/store/AppContext";
import { lsClearAll, lsSet } from "../../../src/lib/storage";

const wrapper = ({ children }: { children: ReactNode }) => <AppProvider>{children}</AppProvider>;
beforeEach(() => { localStorage.clear(); lsClearAll(); });
afterEach(cleanup);

describe("customer phone invariants in the real store", () => {
  it("rejects the screenshot's two customers sharing a phone before changing state or codes", () => {
    const { result } = renderHook(() => useApp(), { wrapper });
    act(() => { result.current.addCustomer({ name: "Amr", phone: "01009092374", archived: false }); });
    const before = { customers: result.current.customers, code: result.current.nextCustomerCode, audit: result.current.auditLogs };
    act(() => { expect(() => result.current.addCustomer({ name: "Eid", phone: "01009092374", archived: false })).toThrow("Amr"); });
    expect(result.current.customers).toBe(before.customers);
    expect(result.current.nextCustomerCode).toBe(before.code);
    expect(result.current.auditLogs).toBe(before.audit);
  });

  it("prevents same-event CSV duplicates and duplicates through an older retained action", () => {
    const { result } = renderHook(() => useApp(), { wrapper });
    const add = result.current.addCustomer;
    act(() => {
      add({ name: "Amr", phone: "01009092374", archived: false });
      expect(() => add({ name: "Eid", phone: "+20 1009092374", archived: false })).toThrow();
      add({ name: "Other", phone: "01111111111", archived: false });
    });
    act(() => { expect(() => add({ name: "Third", phone: "٠١٠٠٩٠٩٢٣٧٤", archived: false })).toThrow(); });
    expect(result.current.customers).toHaveLength(2);
  });

  it("blocks changing to another customer's phone and allows retaining one's own phone", () => {
    const { result } = renderHook(() => useApp(), { wrapper });
    let first = "", second = "";
    act(() => {
      first = result.current.addCustomer({ name: "Amr", phone: "01009092374", archived: true }).id;
      second = result.current.addCustomer({ name: "Eid", phone: "01111111111", archived: false }).id;
    });
    const before = result.current.customers;
    act(() => { expect(() => result.current.updateCustomer(second, { phone: "00201009092374" })).toThrow(); });
    expect(result.current.customers).toBe(before);
    act(() => { result.current.updateCustomer(first, { phone: "+201009092374", name: "Amr edited" }); });
    expect(result.current.customers.find(customer => customer.id === first)).toMatchObject({ phone: "01009092374", name: "Amr edited" });
  });

  it("normalizes stored phones and allows several customers without a phone", () => {
    const { result } = renderHook(() => useApp(), { wrapper });
    act(() => {
      result.current.addCustomer({ name: "Amr", phone: "+20 100 909 2374", archived: false });
      result.current.addCustomer({ name: "Blank 1", archived: false });
      result.current.addCustomer({ name: "Blank 2", phone: "", archived: false });
    });
    expect(result.current.customers.find(customer => customer.name === "Amr")?.phone).toBe("01009092374");
    expect(result.current.customers).toHaveLength(3);
  });

  it("preserves pre-existing duplicate records and supports correcting one", () => {
    lsSet("customers", [{ id: "amr", name: "Amr", phone: "01009092374", createdAt: "2026-10-04" }, { id: "eid", name: "Eid", phone: "01009092374", createdAt: "2026-10-04" }]);
    const { result } = renderHook(() => useApp(), { wrapper });
    expect(result.current.customers).toHaveLength(2);
    act(() => { result.current.updateCustomer("eid", { phone: "01111111111" }); });
    expect(result.current.customers.find(customer => customer.id === "amr")?.phone).toBe("01009092374");
    expect(result.current.customers.find(customer => customer.id === "eid")?.phone).toBe("01111111111");
  });
});
