import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const { installWindowZoom } = createRequire(import.meta.url)("../../../electron/window-zoom.cjs");

function harness(defaultFactor = 1) {
  type Handler = (event?: { preventDefault: () => void }, input?: Record<string, unknown>) => void;
  const handlers = new Map<string, Handler>();
  let factor = 1;
  const contents = {
    on: (event: string, handler: Handler) => handlers.set(event, handler),
    getZoomFactor: () => factor,
    setZoomFactor: (value: number) => { factor = value; },
  };
  installWindowZoom(contents, defaultFactor);
  handlers.get("did-finish-load")!();
  return {
    factor: () => factor,
    reload: () => handlers.get("did-finish-load")!(),
    key: (key: string, extra = {}) => {
      const event = { preventDefault: vi.fn() };
      handlers.get("before-input-event")!(event, { type: "keyDown", control: true, key, ...extra });
      return event;
    },
  };
}

describe("desktop window zoom", () => {
  it("zooms above 100%, supports shifted +, = and keypad, and resets", () => {
    const h = harness();
    expect(h.key("+", { shift: true }).preventDefault).toHaveBeenCalledOnce();
    h.key("=");
    h.key("Add", { code: "NumpadAdd" });
    expect(h.factor()).toBe(1.3);
    h.key("-");
    expect(h.factor()).toBe(1.2);
    h.reload();
    expect(h.factor()).toBe(1.2);
    h.key("0");
    expect(h.factor()).toBe(1);
  });
  it("bounds both directions and keeps Linux's baseline", () => {
    const h = harness(1.3);
    for (let i = 0; i < 50; i++) h.key("+");
    expect(h.factor()).toBe(3);
    for (let i = 0; i < 50; i++) h.key("Subtract", { code: "NumpadSubtract" });
    expect(h.factor()).toBe(0.5);
    h.key("0");
    expect(h.factor()).toBe(1.3);
  });
  it("does not intercept ordinary typing, key-up or other shortcuts", () => {
    const h = harness();
    for (const [key, extra] of [["+", { control: false }], ["+", { type: "keyUp" }], ["+", { alt: true }], ["K", {}]] as const) {
      expect(h.key(key, extra).preventDefault).not.toHaveBeenCalled();
    }
    expect(h.factor()).toBe(1);
  });
});
