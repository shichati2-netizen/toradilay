"use client";

import { useRef, useState } from "react";
import { UI_COPY_CHANGED } from "../UiCopy";
import { UI_COPY_FILE, UI_COPY_LIMIT } from "@/lib/ui-copy";

export function UiCopyTab({ pin }: { pin: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ error: boolean; message: string } | null>(null);

  async function applyFile(file: File) {
    if (file.size > UI_COPY_LIMIT) {
      setStatus({ error: true, message: "יש לבחור קובץ נוסחים עד 1MB." });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const response = await fetch("/api/ui-copy", {
        method: "POST",
        headers: { "x-admin-pin": pin, "Content-Type": "text/csv; charset=utf-8" },
        body: file,
      });
      const result = await response.json() as { error?: string; count?: number };
      if (!response.ok || result.count === undefined) throw new Error(result.error || "הקובץ לא נטען.");
      window.dispatchEvent(new Event(UI_COPY_CHANGED));
      setStatus({
        error: false,
        message: result.count ? "הנוסחים עודכנו בעמדה. מספר השינויים: " + result.count : "נוסחי ברירת המחדל שוחזרו.",
      });
    } catch (error) {
      setStatus({ error: true, message: error instanceof Error ? error.message : "הקובץ לא נטען." });
    } finally {
      if (input.current) input.current.value = "";
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-white/10 p-4 text-sm">
      <h3 className="text-base font-bold">עריכת נוסחי התוכנה</h3>
      <p>ערוך את עמודת ״נוסח חדש״ בלבד ושמור כ־CSV UTF-8. שמור סימונים כמו {"{1}"} בתוך הנוסח. העלה תמיד את הקובץ המלא שמכיל את כל העריכות שלך.</p>
      <div className="flex flex-wrap gap-2">
        <a href={"/" + UI_COPY_FILE} download={UI_COPY_FILE} className="rounded-xl border border-white/15 px-3 py-2 font-bold">הורד קובץ נוסחים</a>
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="rounded-xl border border-white/15 px-3 py-2 font-bold disabled:opacity-50">
          {busy ? "מעדכן נוסחים…" : "טען קובץ ועדכן"}
        </button>
        <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void applyFile(file);
        }} />
      </div>
      <p>כדי לחזור לנוסח המקורי של שורה, רוקן את עמודת ״נוסח חדש״ באותה שורה וטען שוב את הקובץ.</p>
      {status && <p role={status.error ? "alert" : "status"}>{status.message}</p>}
    </section>
  );
}
