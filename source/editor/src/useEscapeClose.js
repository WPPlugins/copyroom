"use client";

import { useEffect, useRef } from "react";
import { pushDismiss } from "./dismiss";

/**
 * Escape closes a floating panel while it is open, wherever the focus sits among the panel, the control that opened it
 * (`opener` selector) or the page body, and on the very first open too. The panel joins the shared layer stack (`dismiss.js`), whose
 * window capture listener is the first to see every Escape: a plain document listener never ran when another layer (the Details
 * pane, the outline) sat on the stack, because that listener swallowed the key to close the layer instead. The panel is the newest
 * layer, so it is served first; it takes only the Escape pressed in it, on its opener or on the idle page, and does nothing for
 * Escape pressed elsewhere (that still reaches the layers beneath and the editor's own handling).
 */
export default function useEscapeClose(panelRef, onClose, opener) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const accepts = e => {
      const el = e.target;
      const panel = panelRef.current;
      const inPanel = !!(panel && el && panel.contains(el));
      const onOpener = !!(opener && el && el.closest && el.closest(opener));
      const idle = el === document.body || el === document.documentElement;
      return inPanel || onOpener || idle;
    };
    return pushDismiss(() => closeRef.current(), accepts);
  }, [panelRef, opener]);
}
