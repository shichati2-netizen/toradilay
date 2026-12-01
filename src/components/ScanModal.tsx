"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export function ScanModal({ title, fitContent, onClose, children }: {
  title: string;
  fitContent?: boolean;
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
    <dialog ref={dialog} dir="rtl" aria-labelledby={headingId} onCancel={(event) => {
      event.preventDefault();
      onClose();
    }} className={"m-auto rounded-2xl border border-white/15 bg-slate-900 p-4 text-white shadow-2xl backdrop:bg-slate-950/85 " + (fitContent ? "w-fit max-w-[calc(100%_-_2rem)]" : "w-[calc(100%_-_2rem)] max-w-md")}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={headingId} className="text-lg font-bold">{title}</h2>
        <button type="button" autoFocus onClick={onClose} className="rounded-lg bg-white/10 px-3 py-2 text-sm font-bold hover:bg-white/20">סגור</button>
      </div>
      {children}
    </dialog>
  );
}
