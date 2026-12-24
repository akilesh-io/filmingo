import { useEffect } from "react";

// Past this many pixels a press becomes a drag, so a slightly shaky click still opens the card.
const DRAG_THRESHOLD_PX = 5;

// Click and drag a horizontal row with the mouse to slide it (desktop and laptop). Touch
// screens already swipe rows natively, so only a real mouse is handled. A drag doesn't open
// the card it started on, and while dragging, other cards don't grow or preview.
export default function useDragToScroll(rowRef) {
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;

    let press = null; // { pointerId, startX, startScroll, dragging }

    const onPointerDown = (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      press = { pointerId: e.pointerId, startX: e.clientX, startScroll: row.scrollLeft, dragging: false };
    };

    const onPointerMove = (e) => {
      if (!press || e.pointerId !== press.pointerId) return;
      const moved = e.clientX - press.startX;
      if (!press.dragging) {
        if (Math.abs(moved) < DRAG_THRESHOLD_PX) return;
        press.dragging = true;
        // Every pointer event now goes to the row: no card under the mouse grows or previews.
        row.setPointerCapture(e.pointerId);
        row.dataset.dragging = "true";
      }
      row.scrollLeft = press.startScroll - moved;
    };

    const onPointerUp = () => {
      if (!press) return;
      if (press.dragging) {
        delete row.dataset.dragging;
        // The click that ends a drag isn't a click on a card.
        window.addEventListener("click", stopClick, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", stopClick, { capture: true }));
      }
      press = null;
    };

    const stopClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };

    // The browser's own drag of a card's image would take over the mouse.
    const stopImageDrag = (e) => e.preventDefault();

    row.addEventListener("pointerdown", onPointerDown);
    row.addEventListener("pointermove", onPointerMove);
    row.addEventListener("pointerup", onPointerUp);
    row.addEventListener("pointercancel", onPointerUp);
    row.addEventListener("dragstart", stopImageDrag);
    return () => {
      row.removeEventListener("pointerdown", onPointerDown);
      row.removeEventListener("pointermove", onPointerMove);
      row.removeEventListener("pointerup", onPointerUp);
      row.removeEventListener("pointercancel", onPointerUp);
      row.removeEventListener("dragstart", stopImageDrag);
      window.removeEventListener("click", stopClick, { capture: true });
    };
  }, [rowRef]);
}
