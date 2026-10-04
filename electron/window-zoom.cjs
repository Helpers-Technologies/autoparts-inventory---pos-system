"use strict";

// Handle '+' without Shift, keyboard layouts with '=', and the numeric keypad.
function installWindowZoom(webContents, defaultFactor = 1) {
  let factor = defaultFactor;
  const apply = (next) => {
    factor = Math.min(3, Math.max(0.5, Math.round(next * 100) / 100));
    webContents.setZoomFactor(factor);
  };
  webContents.on("did-finish-load", () => apply(factor));
  webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || !(input.control || input.meta) || input.alt) return;
    const key = input.key;
    let direction;
    if (["+", "="].includes(key) || ["Equal", "NumpadAdd"].includes(input.code)) direction = 1;
    else if (["-", "_"].includes(key) || ["Minus", "NumpadSubtract"].includes(input.code)) direction = -1;
    else if (key === "0" || ["Digit0", "Numpad0"].includes(input.code)) direction = 0;
    else return;
    event.preventDefault();
    apply(direction === 0 ? defaultFactor : webContents.getZoomFactor() + direction * 0.1);
  });
}

module.exports = { installWindowZoom };
