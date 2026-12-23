"use client";

import { useEffect, useState } from "react";
import { managementHeaders } from "@/lib/client/api";
import { inputClass, SectionCard } from "./ui";

type Entry = { id: string; at: string; studentId: string; name: string; subject: string; message: string; reply: string; replyAt: string; seenAt: string };
const dateFormat = new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jerusalem" });
const button = "rounded-lg border border-white/20 px-3 py-2 text-sm font-bold hover:bg-white/10 disabled:opacity-45";

export function FeedbackTab({ pin, station }: { pin: string; station: boolean }) {
  const [data, setData] = useState<{ entries: Entry[]; hasMore: boolean } | null>(null);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/feedback?page=" + page, { headers: managementHeaders(pin, station), signal: controller.signal })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "טעינת הפניות נכשלה.");
        if (!controller.signal.aborted) setData(result);
      }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [page, pin, station, revision]);

  function load(next: number) {
    setError("");
    setEditing("");
    setData(null);
    setPage(next);
    setRevision(value => value + 1);
  }
  return <div className="space-y-4">
    <SectionCard title="פניות" action={<button type="button" className={button} disabled={busy} onClick={() => load(page)}>רענן פניות</button>}>
      {error && <p role="alert" className="mb-3 text-red-300">{error}</p>}
      {!data && !error && <p role="status">טוען פניות…</p>}
      {data?.entries.length === 0 && <p>אין פניות להצגה.</p>}
      <div className="space-y-3">
        {data?.entries.map(item => <article key={item.id} className="space-y-2 rounded-lg border border-white/15 p-3">
          <h3 className="font-bold">{item.subject}</h3>
          <p className="text-sm text-slate-300">{item.name} · <bdi>{item.studentId}</bdi> · {dateFormat.format(new Date(item.at))}</p>
          <p className="whitespace-pre-wrap break-words">{item.message}</p>
          {item.reply ? <div className="border-t border-white/10 pt-2">
            <p className="font-bold">מענה {item.seenAt ? "· נקרא" : "· טרם נקרא"}</p>
            <p className="whitespace-pre-wrap break-words">{item.reply}</p>
          </div> : editing === item.id ? <form className="space-y-2" onSubmit={async event => {
            event.preventDefault();
            if (busy || !reply.trim()) return;
            setBusy(true);
            setError("");
            try {
              const response = await fetch("/api/feedback", {
                method: "POST",
                headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
                body: JSON.stringify({ id: item.id, reply }),
              });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || "שליחת המענה נכשלה.");
              load(page);
            } catch (reason) {
              setError(reason instanceof Error ? reason.message : "שליחת המענה נכשלה.");
            } finally {
              setBusy(false);
            }
          }}>
            <label className="block">מענה לפנייה
              <textarea className={inputClass} value={reply} onChange={event => setReply(event.target.value)}
                required maxLength={2000} rows={4} disabled={busy} />
            </label>
            <button type="submit" className={button} disabled={!reply.trim() || busy}>שלח מענה</button>
          </form> : <button type="button" className={button} disabled={busy} onClick={() => { setEditing(item.id); setReply(""); }}>ענה לפנייה</button>}
        </article>)}
      </div>
      {data && (page > 0 || data.hasMore) && <div className="mt-3 flex gap-2">
        <button type="button" className={button} disabled={page === 0 || busy} onClick={() => load(page - 1)}>פניות חדשות יותר</button>
        <button type="button" className={button} disabled={!data.hasMore || busy} onClick={() => load(page + 1)}>פניות קודמות</button>
      </div>}
    </SectionCard>
  </div>;
}
