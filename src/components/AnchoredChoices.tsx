"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

export function AnchoredChoices({ anchor, label, onClose, children, list = false, single = false }: {
  anchor: HTMLButtonElement;
  label: string;
  onClose: () => void;
  children: ReactNode;
  list?: boolean;
  single?: boolean;
}) {
  const popup = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = popup.current;
    if (!element) return;
    const place = () => {
      const button = anchor.getBoundingClientRect();
      const { offsetWidth: width, offsetHeight: height } = element;
      const gap = 8;
      const below = button.bottom + gap;
      const above = button.top - height - gap;
      const preferredTop = below + height <= window.innerHeight - gap ? below : above;
      element.style.left = `${Math.max(gap, Math.min(button.right - width, window.innerWidth - width - gap))}px`;
      element.style.top = `${Math.max(gap, Math.min(preferredTop, window.innerHeight - height - gap))}px`;
    };
    const closeIfHidden = () => {
      if (!element.matches(":popover-open")) onClose();
    };
    element.showPopover();
    place();
    element.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    element.addEventListener("toggle", closeIfHidden);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      element.removeEventListener("toggle", closeIfHidden);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      if (element.matches(":popover-open")) element.hidePopover();
    };
  }, [anchor, onClose]);

  return createPortal(
    <div ref={popup} popover="auto" role="dialog" aria-label={label} dir="rtl"
      className={"fixed inset-auto m-0 w-[calc(100%_-_1rem)] rounded-2xl border border-white/15 bg-slate-950 p-2.5 text-white shadow-2xl " +
        (single ? "max-w-36" : "max-w-72")}>
      <div className={list ? "grid grid-cols-1 gap-1.5" : single ? "grid grid-cols-1" : "grid grid-cols-2 gap-2.5"}>{children}</div>
    </div>,
    document.body,
  );
}
