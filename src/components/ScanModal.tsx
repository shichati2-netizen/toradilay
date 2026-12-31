"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export function ScanModal({ title, fullScreen, compact, wide, icon, announceTitle, actions, hideCloseButton, onClose, children }: {
  title: string;
  fullScreen?: boolean;
  compact?: boolean;
  wide?: boolean;
  icon?: ReactNode;
  announceTitle?: boolean;
  actions?: ReactNode;
  hideCloseButton?: boolean;
  onClose: () => void;
  children?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} dir="rtl" aria-labelledby={headingId} onClick={compact ? onClose : undefined} onCancel={(event) => {
      event.preventDefault();
      onClose();
    }} className={"bg-slate-900 p-4 text-white backdrop:bg-slate-950/85 " + (fullScreen
      ? "fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden open:flex open:flex-col"
      : "m-auto w-[calc(100%_-_2rem)] rounded-2xl border border-white/15 shadow-2xl " + (wide ? "max-w-2xl" : "max-w-md"))}>
      <div className={"flex shrink-0 items-center gap-3 " + (compact ? "justify-center" : "justify-between")}>
        {icon}
        <h2 id={headingId} aria-live={announceTitle ? "polite" : undefined} className="text-lg font-bold">{title}</h2>
        {!compact && <div className="flex items-center gap-2">
          {actions}
          {!hideCloseButton && <button type="button" autoFocus onClick={onClose} className="rounded-lg bg-white/10 px-3 py-2 text-sm font-bold hover:bg-white/20">סגור</button>}
        </div>}
      </div>
      {children}
    </dialog>
  );
}
