"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock3, MessageSquareText, RefreshCw, Send } from "lucide-react";
import { managementHeaders } from "@/lib/client/api";
import { inputClass, SectionCard } from "./ui";

type Entry = { id: string; at: string; studentId: string; name: string; subject: string; message: string; reply: string; replyAt: string; seenAt: string; adminReadAt?: string };
const dateFormat = new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jerusalem" });
const button = "rounded-lg border border-white/20 px-3 py-2 text-sm font-bold hover:bg-white/10 disabled:opacity-45";

export function FeedbackTab({ pin, station, onCount }: { pin: string; station: boolean; onCount: (count: number) => void }) {
  const [data, setData] = useState<{ entries: Entry[]; hasMore: boolean; pendingCount?: number } | null>(null);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState("");
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [marking, setMarking] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/feedback?page=" + page, { headers: managementHeaders(pin, station), signal: controller.signal })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "טעינת הפניות נכשלה.");
        if (!controller.signal.aborted) {
          setData(result);
          if (typeof result.pendingCount === "number") onCount(result.pendingCount);
        }
      }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [page, pin, station, revision, onCount]);

  function load(next: number) {
    setError("");
    setEditing("");
    setData(null);
    setPage(next);
    setRevision(value => value + 1);
  }
  async function markRead(id: string) {
    setMarking(id);
    setError("");
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
        body: JSON.stringify({ id, acknowledgeAdmin: true }),
      });
      const result = await response.json();
      if (!response.ok || !result.adminReadAt) throw new Error(result.error || "סימון הקריאה נכשל.");
      setData(current => current && ({
        ...current, pendingCount: result.pendingCount,
        entries: current.entries.map(entry => entry.id === id ? { ...entry, adminReadAt: result.adminReadAt } : entry),
      }));
      if (typeof result.pendingCount === "number") onCount(result.pendingCount);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "סימון הקריאה נכשל.");
    } finally {
      setMarking(null);
    }
  }
  return <div className="space-y-4">
    <SectionCard title="פניות למערכת" icon={<MessageSquareText className="size-5" aria-hidden="true" />}
      hint={data?.pendingCount !== undefined ? `${data.pendingCount} פניות חדשות שלא נקראו` : undefined}
      action={<button type="button" className={button + " inline-flex items-center gap-2"} disabled={busy} onClick={() => load(page)}>
        <RefreshCw className="size-4" aria-hidden="true" /> רענן פניות
      </button>}>
      {error && <p role="alert" className="mb-3 text-red-300">{error}</p>}
      {!data && !error && <p role="status">טוען פניות…</p>}
      {data?.entries.length === 0 && <p>אין פניות להצגה.</p>}
      <div className="space-y-3">
        {data?.entries.map(item => <article key={item.id} className="overflow-hidden rounded-xl border border-[#c6a778]/70 bg-white/5">
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#c6a778]/35 bg-[#c6a778]/10 px-4 py-3">
            <div className="min-w-0 flex-1">
              <h3 className="break-words text-base font-extrabold">{item.subject}</h3>
              <p className="mt-1 text-xs text-slate-300">{item.name} · <bdi>{item.studentId}</bdi> · {dateFormat.format(new Date(item.at))}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#b9996c] px-2.5 py-1 text-xs font-bold">
              {item.reply ? <CheckCircle2 className="size-3.5" aria-hidden="true" /> : <Clock3 className="size-3.5" aria-hidden="true" />}
              {item.reply ? item.seenAt ? "נענה ונקרא" : "מענה נשלח" : item.adminReadAt ? "נקראה · ממתינה למענה" : "פנייה חדשה"}
            </span>
            {!item.reply && !item.adminReadAt && (
              <button type="button" className={button} disabled={marking !== null || busy}
                onClick={() => void markRead(item.id)}>קראתי</button>
            )}
          </header>
          <div className="space-y-3 p-4">
            <p className="whitespace-pre-wrap break-words leading-relaxed">{item.message}</p>
          {item.reply ? <div className="rounded-lg border border-[#c6a778]/50 bg-[#c6a778]/10 p-3">
            <p className="font-bold">מענה {item.seenAt ? "· נקרא" : "· טרם נקרא"}</p>
            <p className="whitespace-pre-wrap break-words">{item.reply}</p>
          </div> : editing === item.id ? <form className="space-y-2 rounded-lg border border-[#c6a778]/50 p-3" onSubmit={async event => {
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
              <textarea className={inputClass + " mt-1 block w-full resize-y"} value={reply} onChange={event => setReply(event.target.value)}
                required maxLength={2000} rows={4} disabled={busy} />
            </label>
            <button type="submit" className={button + " inline-flex items-center gap-2 border-[#b9996c] bg-[#c6a778]/20"} disabled={!reply.trim() || busy}><Send className="size-4" aria-hidden="true" />{busy ? "שולח…" : "שלח מענה"}</button>
          </form> : <button type="button" className={button} disabled={busy} onClick={() => { setEditing(item.id); setReply(""); }}>ענה לפנייה</button>}
          </div>
        </article>)}
      </div>
      {data && (page > 0 || data.hasMore) && <div className="mt-3 flex gap-2">
        <button type="button" className={button} disabled={page === 0 || busy} onClick={() => load(page - 1)}>פניות חדשות יותר</button>
        <button type="button" className={button} disabled={!data.hasMore || busy} onClick={() => load(page + 1)}>פניות קודמות</button>
      </div>}
    </SectionCard>
  </div>;
}
