import { useSyncExternalStore } from "react";
import type { LicensePayload } from "../types";
import { getLicenseTiming } from "./licenseTiming";

// Every visible licence counter uses the same clock snapshot, including when
// the day changes while the app stays open or the computer resumes from sleep.
let now = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();
function updateClock() {
  now = Date.now();
  listeners.forEach(listener => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    now = Date.now();
    timer = setInterval(updateClock, 60_000);
    window.addEventListener("focus", updateClock);
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
      window.removeEventListener("focus", updateClock);
    }
  };
}
const snapshot = () => now;

export function useLicenseTiming(license?: LicensePayload | null) {
  return getLicenseTiming(license, useSyncExternalStore(subscribe, snapshot, snapshot));
}
