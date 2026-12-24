"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

/** How close to the window's edge a drag scrolls the page, in px. */
const EDGE = 110;

type Drag = { from: number; to: number; offset: number; size: number };

/**
 * Sorting a vertical list by dragging the handle of a row – with mouse,
 * finger or the arrow keys. While dragging, rows are only shifted by CSS;
 * the list itself changes when the row is dropped.
 */
export function useDragSort(move: (from: number, to: number) => void) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const stop = useRef<((drop: boolean) => void) | null>(null);
  useEffect(() => () => stop.current?.(false), []);

  function start(event: PointerEvent<HTMLElement>, from: number) {
    const list = event.currentTarget.closest("ul");
    if (event.button !== 0 || !list || stop.current) return;
    const handle: HTMLElement = event.currentTarget;
    handle.setPointerCapture(event.pointerId);

    // Positions in the document, so scrolling along doesn't matter.
    const rows = [...list.children].map((row) => {
      const { top, height } = row.getBoundingClientRect();
      return { top: top + window.scrollY, middle: top + window.scrollY + height / 2 };
    });
    const last = list.children[rows.length - 1].getBoundingClientRect();
    const end = last.bottom + window.scrollY;
    const own = list.children[from].getBoundingClientRect();
    const gap = rows.length > 1 ? rows[1].top - rows[0].top - list.children[0].getBoundingClientRect().height : 0;

    let pointerY = event.clientY;
    const grabbedAt = pointerY + window.scrollY;
    let current: Drag = { from, to: from, offset: 0, size: own.height + gap };

    const update = () => {
      const offset = Math.min(
        Math.max(pointerY + window.scrollY - grabbedAt, rows[0].top - rows[from].top),
        end - (rows[from].top + own.height),
      );
      const middle = rows[from].middle + offset;
      const to = rows.filter((row, index) => index !== from && row.middle < middle).length;
      if (offset === current.offset && to === current.to) return;
      current = { ...current, offset, to };
      setDrag(current);
    };
    let frame = 0;
    const scroll = () => {
      if (pointerY < EDGE) window.scrollBy(0, -10);
      else if (pointerY > window.innerHeight - EDGE) window.scrollBy(0, 10);
      update();
      frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);

    const listening = new AbortController();
    const { signal } = listening;
    stop.current = (drop) => {
      stop.current = null;
      cancelAnimationFrame(frame);
      listening.abort();
      setDrag(null);
      if (drop && current.to !== from) move(from, current.to);
    };
    handle.addEventListener("pointermove", (e) => { pointerY = e.clientY; }, { signal });
    handle.addEventListener("pointerup", () => { update(); stop.current?.(true); }, { signal });
    handle.addEventListener("pointercancel", () => stop.current?.(false), { signal });
    setDrag(current);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>, from: number, count: number) {
    const to = event.key === "ArrowUp" ? from - 1 : event.key === "ArrowDown" ? from + 1 : -1;
    if (to < 0 || to >= count) return;
    event.preventDefault();
    const handle = event.currentTarget;
    move(from, to);
    // Moving the row in the page takes the focus away.
    requestAnimationFrame(() => handle.focus());
  }

  function style(index: number): CSSProperties | undefined {
    if (!drag) return undefined;
    const { from, to, offset, size } = drag;
    if (index === from) return { transform: `translateY(${offset}px)`, position: "relative", zIndex: 1 };
    const shift = index > from && index <= to ? -size : index < from && index >= to ? size : 0;
    return { transform: `translateY(${shift}px)`, transition: "transform 150ms" };
  }

  return { dragging: drag?.from ?? null, start, onKeyDown, style };
}
