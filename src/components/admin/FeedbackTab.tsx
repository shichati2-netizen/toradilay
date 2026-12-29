"use client";

import { useEffect, useState } from "react";
import { MessageSquareText, RefreshCw, X } from "lucide-react";
import { managementHeaders } from "@/lib/client/api";
import { inputClass, SectionCard } from "./ui";

type Entry = {
  id: string; at: string; studentId: string; name: string; subject: string;
  message: string; reply: string; replyAt: string; seenAt: string; adminReadAt?: string;
};
type Inbox = { entries: Entry[]; hasMore: boolean; pendingCount: number };
type Operation = "read" | "unread" | "trash" | "restore";
const button = "rounded-lg border border-current/25 px-3 py-2 text-sm font-bold hover:bg-current/5 disabled:opacity-45";

export function FeedbackTab({ pin, station, onCount }: { pin: string; station: boolean; onCount: (count: number) => void }) {
  const [data, setData] = useState<Inbox | null>(null);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [view, setView] = useState<"unread" | "read" | "trash">("unread");
  const trash = view === "trash";
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [opened, setOpened] = useState<Entry | null>(null);
  const [reply, setReply] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ id: string; students: { id: string; fullName: string }[] } | null>(null);
  const [recipient, setRecipient] = useState("");
  const [recipientQuery, setRecipientQuery] = useState("");
  const [noticeSubject, setNoticeSubject] = useState("");
  const [noticeMessage, setNoticeMessage] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page), view, q: search });
    void fetch("/api/feedback?" + query, { headers: managementHeaders(pin, station), signal: controller.signal })
      .then(async response => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "טעינת הפניות נכשלה.");
        if (!controller.signal.aborted) {
          setData(result);
          if (typeof result.pendingCount === "number") onCount(result.pendingCount);
        }
      }).catch(reason => { if (!controller.signal.aborted) setError(reason.message); });
    return () => controller.abort();
  }, [page, pin, station, revision, onCount, search, view]);

  function load(next = page) {
    setSelected([]);
    setPage(next);
    setRevision(value => value + 1);
  }

  async function submit(payload: Record<string, unknown>, after: (result: { recipientCount?: number }) => void) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/feedback", {
        method: "POST",
        headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "עדכון הפנייה נכשל.");
      if (typeof result.pendingCount === "number") onCount(result.pendingCount);
      after(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "עדכון הפנייה נכשל.");
    } finally {
      setBusy(false);
    }
  }

  function open(item: Entry) {
    setOpened(item);
    setError("");
    setReply("");
    if (view === "unread" && !item.adminReadAt) void submit({ operation: "read", ids: [item.id] }, () => load(0));
  }

  function bulk(operation: Operation) {
    void submit({ ids: selected, operation }, () => load(0));
  }

  async function compose() {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/feedback?view=recipients", { headers: managementHeaders(pin, station) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "טעינת רשימת התלמידים נכשלה.");
      setRecipient("");
      setRecipientQuery("");
      setNoticeSubject("");
      setNoticeMessage("");
      setNotice({ id: crypto.randomUUID(), students: result.students });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "טעינת רשימת התלמידים נכשלה.");
    } finally {
      setBusy(false);
    }
  }

  const recipientTerms = recipientQuery.normalize("NFKC").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matchingRecipients = notice?.students.filter(({ id, fullName }) => {
    const searchText = (fullName + " " + id).normalize("NFKC").toLowerCase();
    return recipientTerms.every(term => searchText.includes(term));
  });

  return <SectionCard title={trash ? "אשפת פניות" : "פניות למערכת"} icon={<MessageSquareText className="size-5" aria-hidden="true" />}
    hint={data ? `${data.pendingCount} פניות חדשות שלא נקראו` : undefined}
    action={<button type="button" className={button} disabled={busy} onClick={() => load()}><RefreshCw className="inline size-4" aria-hidden="true" /> רענון</button>}>
    {status && <p role="status" className="mb-3">{status}</p>}
    {error && !opened && !notice && <p role="alert" className="mb-3 text-red-700">{error}</p>}
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <button type="button" className={button} disabled={busy} onClick={() => void compose()}>הודעה חדשה</button>
      {([["unread", "פניות חדשות"], ["read", "פניות שנקראו"], ["trash", "אשפה"]] as const).map(([nextView, label]) => (
        <button key={nextView} type="button" className={button + (view === nextView ? " bg-[#c6a778]/25" : "")}
          aria-pressed={view === nextView} disabled={busy} onClick={() => {
            if (view !== nextView) { setView(nextView); setError(""); setData(null); load(0); }
          }}>{label}</button>
      ))}
      {trash
        ? <button type="button" className={button} disabled={!selected.length || busy} onClick={() => bulk("restore")}>שחזר לפניות</button>
        : <>
          {view === "unread"
            ? <button type="button" className={button} disabled={!selected.length || busy} onClick={() => bulk("read")}>סמן כנקרא</button>
            : <button type="button" className={button} disabled={!selected.length || busy || !data?.entries.some(item => selected.includes(item.id) && !item.reply)}
              onClick={() => void submit({ ids: selected.filter(id => !data?.entries.find(item => item.id === id)?.reply), operation: "unread" }, () => load(0))}>סמן כלא נקרא</button>}
          <button type="button" className={button} disabled={!selected.length || busy} onClick={() => bulk("trash")}>העבר לאשפה</button>
        </>}
    </div>
    <form className="mb-3 flex flex-wrap gap-2" onSubmit={event => {
      event.preventDefault();
      setData(null); setError(""); setSearch(searchInput.trim()); load(0);
    }}>
      <input type="search" value={searchInput} maxLength={120} aria-label="חיפוש בפניות" placeholder="חיפוש לפי שם, תעודת זהות, כותרת או תוכן"
        onChange={event => setSearchInput(event.target.value)} className={inputClass + " min-w-48 flex-1"} />
      <button className={button} disabled={busy}>חפש</button>
      {search && <button type="button" className={button} onClick={() => {
        setData(null); setError(""); setSearchInput(""); setSearch(""); load(0);
      }}>נקה חיפוש</button>}
    </form>
    {!data && !error && <p role="status">טוען פניות…</p>}
    {data?.entries.length === 0 && <p>{search ? 'לא נמצאו פניות שמתאימות לחיפוש.' : 'אין פניות להצגה.'}</p>}
    <ul className="divide-y divide-[#c6a778]/50 rounded-xl border border-[#c6a778]/70">
      {data?.entries.map(item => <li key={item.id} className={`flex items-center gap-3 px-3 ${!item.adminReadAt && !item.reply && !trash ? "bg-white text-[#46331c]" : "bg-[#c6a778]/10"}`}>
        <input type="checkbox" aria-label={`בחירת ${item.subject}`} checked={selected.includes(item.id)}
          onChange={event => setSelected(current => event.target.checked ? [...current, item.id] : current.filter(id => id !== item.id))} />
        <button type="button" disabled={busy} className="grid min-w-0 flex-1 gap-x-4 gap-y-1 py-3 text-start sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,2fr)_auto]"
          onClick={() => open(item)}>
          <span className="truncate font-bold">{item.name}</span><bdi className="text-sm">{item.studentId}</bdi>
          <span className="truncate font-semibold">{item.subject}</span>
          <span className="text-xs opacity-80">{item.reply ? "נענתה" : item.adminReadAt ? "ממתינה למענה" : "חדשה"}</span>
        </button>
      </li>)}
    </ul>
    {data && (page > 0 || data.hasMore) && <div className="mt-3 flex gap-2">
      <button type="button" className={button} disabled={page === 0 || busy} onClick={() => load(page - 1)}>הקודם</button>
      <button type="button" className={button} disabled={!data.hasMore || busy} onClick={() => load(page + 1)}>הבא</button>
    </div>}
    {notice && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-4">
      <form role="dialog" aria-modal="true" aria-labelledby="feedback-notice-title" dir="rtl"
        className="max-h-[85vh] w-full max-w-xl space-y-4 overflow-auto rounded-xl border border-[#c6a778] bg-[#fff9ed] p-5 text-[#46331c] shadow-xl"
        onSubmit={event => {
          event.preventDefault();
          if (!busy && recipient) void submit({ id: notice.id, notice: true, all: recipient === "all",
            studentId: recipient, subject: noticeSubject, message: noticeMessage }, result => {
            setNotice(null);
            setStatus(`ההודעה נשלחה ל־${result.recipientCount ?? 0} נמענים.`);
          });
        }}>
        <div className="flex justify-between gap-4">
          <h3 id="feedback-notice-title" className="text-lg font-bold">הודעה יזומה לתלמידים</h3>
          <button type="button" className={button} disabled={busy} onClick={() => setNotice(null)} aria-label="סגור הודעה"><X className="size-4" /></button>
        </div>
        <label className="block">חיפוש נמען
          <input type="search" value={recipientQuery} placeholder="שם או תעודת זהות" disabled={busy}
            onChange={event => { setRecipientQuery(event.target.value); setRecipient(""); }} className={inputClass + " mt-1 block w-full"} />
        </label>
        <label className="block">נמען
          <select value={recipient} onChange={event => setRecipient(event.target.value)} required disabled={busy} className={inputClass + " mt-1 block w-full"}>
            <option value="">{matchingRecipients?.length ? "בחר נמען" : "לא נמצאו נמענים"}</option>
            {!recipientTerms.length && <option value="all">כל התלמידים</option>}
            {matchingRecipients?.map(student => <option value={student.id} key={student.id}>{student.fullName} · {student.id}</option>)}
          </select>
        </label>
        <label className="block">נושא
          <input required maxLength={120} value={noticeSubject} onChange={event => setNoticeSubject(event.target.value)} disabled={busy} className={inputClass + " mt-1 block w-full"} />
        </label>
        <label className="block">תוכן ההודעה
          <textarea required maxLength={2000} rows={4} value={noticeMessage} onChange={event => setNoticeMessage(event.target.value)} disabled={busy} className={inputClass + " mt-1 block w-full"} />
        </label>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button type="submit" className={button} disabled={busy || !recipient || !noticeSubject.trim() || !noticeMessage.trim()}>
          {recipient === "all" ? "שלח לכל התלמידים" : "שלח הודעה"}
        </button>
      </form>
    </div>}
    {opened && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-4" onKeyDown={event => {
      if (event.key === "Escape" && !busy) setOpened(null);
    }}>
      <section role="dialog" aria-modal="true" aria-labelledby="feedback-item-title" dir="rtl"
        className="max-h-[85vh] w-full max-w-xl space-y-4 overflow-auto rounded-xl border border-[#c6a778] bg-[#fff9ed] p-5 text-[#46331c] shadow-xl">
        <div className="flex justify-between gap-4">
          <h3 id="feedback-item-title" className="break-words text-lg font-bold">{opened.subject}</h3>
          <button type="button" className={button} disabled={busy} onClick={() => setOpened(null)} aria-label="סגור פנייה"><X className="size-4" /></button>
        </div>
        <p className="text-sm">{opened.name} · <bdi>{opened.studentId}</bdi></p>
        <p className="whitespace-pre-wrap break-words">{opened.message}</p>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {opened.reply ? <p className="whitespace-pre-wrap break-words rounded-lg border border-[#c6a778] p-3">{opened.reply}</p> : !trash && <form className="space-y-2" onSubmit={event => {
          event.preventDefault();
          if (!busy && reply.trim()) void submit({ id: opened.id, reply }, () => { setOpened(null); load(0); });
        }}>
          <label className="block">מענה לפנייה
            <textarea value={reply} onChange={event => setReply(event.target.value)} required rows={4} maxLength={2000}
              className={inputClass + " mt-1 block w-full resize-y"} disabled={busy} />
          </label>
          <button type="submit" className={button} disabled={busy || !reply.trim()}>שלח מענה</button>
        </form>}
      </section>
    </div>}
  </SectionCard>;
}
