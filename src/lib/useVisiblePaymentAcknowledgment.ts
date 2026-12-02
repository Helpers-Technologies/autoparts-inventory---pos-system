import { useEffect } from 'react';

/** Effects run after the success toast/dialog-close has reached the DOM. */
export function useVisiblePaymentAcknowledgment(operationId: string | undefined, dialogOpen: boolean): void {
  useEffect(() => {
    if (!operationId || dialogOpen) return;
    const acknowledge = window.desktopAPI?.payments?.acknowledgeVisible;
    if (!acknowledge) return;
    void acknowledge({ operationId }).then(result => {
      if (!result.ok) return;
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith('partflow_pending_payment:')) continue;
        try {
          if (JSON.parse(localStorage.getItem(key) || 'null')?.operationId === operationId) localStorage.removeItem(key);
        } catch { /* Keep an unreadable intent for recovery, never invent a new ID. */ }
      }
    }).catch(() => {
      // A kill/lost acknowledgment leaves the native intent available for replay.
    });
  }, [operationId, dialogOpen]);
}
