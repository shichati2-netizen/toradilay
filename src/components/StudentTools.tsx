"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, MessageSquare, X } from "lucide-react";

const field = "block w-full min-w-0 rounded-xl border border-[#c4aa83] bg-[#fffdf8] px-4 py-3 text-base text-[#382613] outline-none focus-visible:border-[#8d6122] focus-visible:ring-2 focus-visible:ring-[#d6ae65]";
const action = "inline-flex min-h-11 max-w-full items-center justify-center whitespace-normal break-words rounded-lg border border-[#916429] bg-[#ddba76] px-5 py-2.5 text-center text-sm font-bold leading-snug text-[#35210f] hover:bg-[#ebca90] disabled:opacity-50";
export type FeedbackReply = { id: string; subject: string; reply: string; replyAt: string; kind?: string; broadcast?: boolean; providerNotice?: boolean };

function FeedbackDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} dir="rtl" aria-labelledby={heading} onCancel={event => { event.preventDefault(); onClose(); }}
    className="m-auto max-h-[calc(100dvh-2rem)] w-[min(35rem,calc(100%-2rem))] max-w-none overflow-y-auto rounded-2xl border border-[#b99a70] bg-[#fff8eb] p-0 text-[#382613] shadow-2xl backdrop:bg-[#2e1d12]/55">
    <header className="flex items-center gap-3 border-b border-[#dac6a8] bg-[#f3e5cc] px-4 py-4 sm:px-6">
      <MessageSquare className="size-5 shrink-0 text-[#7a501b]" aria-hidden="true" />
      <h2 id={heading} className="min-w-0 flex-1 text-xl font-extrabold leading-tight">{title}</h2>
      <button type="button" className="rounded-lg border border-transparent p-2 hover:border-[#b99a70]" onClick={onClose} aria-label="סגור">
        <X className="size-5" />
      </button>
    </header>
    <div className="p-4 sm:p-6">{children}</div>
  </dialog>;
}

export function StudentFeedbackForm({ onClose }: { onClose: () => void }) {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef("");
  return <FeedbackDialog title="שליחת פנייה למערכת" onClose={busy ? () => {} : onClose}>
    {sent ? <p className="flex items-center gap-2 rounded-xl border border-[#a4ba95] bg-[#edf3e6] p-4 font-bold text-[#30522e]" role="status"><CheckCircle2 className="size-5 shrink-0" /> פנייתך התקבלה בהצלחה!</p> :
      <form className="space-y-4" onSubmit={async (event) => {
        event.preventDefault();
        if (busy || !subject.trim() || !message.trim()) return;
        requestId.current ||= crypto.randomUUID();
        setBusy(true);
        setError("");
        try {
          const response = await fetch("/api/feedback", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: requestId.current, subject, message }),
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "שליחת הפנייה נכשלה.");
          setSent(true);
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "שליחת הפנייה נכשלה.");
        } finally {
          setBusy(false);
        }
      }}>
        <p className="rounded-xl border border-[#dac6a8] bg-[#f7ecd7] p-3 text-sm font-semibold leading-relaxed">הפניות מיועדות אך ורק לדיווח על בעיות במערכת או לבקשות הקשורות למערכת.</p>
        <label className="block space-y-1.5 text-sm font-semibold">נושא הפנייה
          <input className={field} value={subject} maxLength={120} required disabled={busy}
            onChange={event => setSubject(event.target.value)} />
        </label>
        <label className="block space-y-1.5 text-sm font-semibold">תוכן הפנייה
          <textarea className={field} rows={5} value={message} maxLength={2000} required disabled={busy}
            onChange={event => setMessage(event.target.value)} />
        </label>
        {error && <p role="alert" className="text-[#932f24]">{error}</p>}
        <button className={action} type="submit" disabled={busy || !subject.trim() || !message.trim()}>
          {busy ? "שולח…" : "שלח"}
        </button>
      </form>}
  </FeedbackDialog>;
}

function FeedbackMessage({ message }: { message: FeedbackReply }) {
  const date = new Date(message.replyAt);
  const when = Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jerusalem" }).format(date) : "";
  return <div className="rounded-xl border border-[#d9c09a] bg-[#fffdf8]">
    <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#ead9be] px-4 py-3">
      <h3 className="min-w-0 break-words text-base font-extrabold">{message.subject}</h3>
      {when && <time className="text-xs text-[#735735]" dateTime={message.replyAt}>{when}</time>}
    </header>
    <p className="max-h-60 overflow-auto whitespace-pre-wrap break-words px-4 py-4 text-base leading-relaxed">{message.reply}</p>
  </div>;
}

export function StudentFeedbackInbox({ replies, onRead, onClose }: {
  replies: FeedbackReply[]; onRead: (id: string) => Promise<void>; onClose: () => void;
}) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [showSubjects, setShowSubjects] = useState(false);
  const [opened, setOpened] = useState<FeedbackReply | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const prominent = (message: FeedbackReply) => message.broadcast === true || message.providerNotice === true;
  const direct = replies.find(message => prominent(message) && !skipped.includes(message.id));
  const personal = replies.filter(message => !prominent(message));

  async function read(message: FeedbackReply) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onRead(message.id);
      if (prominent(message) && !replies.some(other => other.id !== message.id && !skipped.includes(other.id))) onClose();
    } catch {
      setError("אישור הקריאה לא נשמר. אפשר לנסות שוב.");
    } finally {
      setSaving(false);
    }
  }

  function skipDirect(message: FeedbackReply) {
    if (saving) return;
    setError("");
    setSkipped(current => [...current, message.id]);
    if (!replies.some(other => other.id !== message.id && !skipped.includes(other.id))) onClose();
  }

  function openPersonal(message: FeedbackReply) {
    setOpened(message);
    void read(message);
  }

  function closePersonal() {
    if (saving) return;
    setError("");
    setOpened(null);
    if (!personal.length) onClose();
    else setShowSubjects(true);
  }

  if (direct) return <FeedbackDialog title={direct.providerNotice ? "הערה מהיא שיחתי" : "הודעה ממערכת כתבי דעת"} onClose={() => skipDirect(direct)}>
    <FeedbackMessage message={direct} />
    {error && <p className="mt-3 text-sm text-[#932f24]" role="alert">{error}</p>}
    <button className={action + " mt-4"} type="button" disabled={saving} onClick={() => void read(direct)}>
      {saving ? "שומר…" : "קראתי"}
    </button>
  </FeedbackDialog>;

  if (opened) return <FeedbackDialog title={opened.kind === "notice" ? "הודעה אישית" : "מענה לפנייתך"} onClose={closePersonal}>
    <FeedbackMessage message={opened} />
    {error && <p className="mt-3 text-sm text-[#932f24]" role="alert">{error}</p>}
    <div className="mt-4 flex flex-wrap gap-2">
      {error && <button className={action} type="button" disabled={saving} onClick={() => void read(opened)}>נסה שוב</button>}
      <button className={action} type="button" disabled={saving} onClick={closePersonal}>
        {saving ? "שומר…" : personal.length ? "חזור לרשימת ההודעות" : "סגור"}
      </button>
    </div>
  </FeedbackDialog>;

  if (!personal.length) return null;
  return <FeedbackDialog title={personal.length === 1 ? "יש לך הודעה חדשה" : `יש לך ${personal.length} הודעות חדשות`} onClose={onClose}>
    {showSubjects ? <ul className="divide-y divide-[#dac6a8] rounded-xl border border-[#dac6a8] bg-[#fffdf8]">
      {personal.map(message => <li key={message.id}>
        <button type="button" className="block w-full break-words px-4 py-3 text-start font-bold hover:bg-[#f7ecd7] focus-visible:outline-2 focus-visible:outline-[#8d6122]"
          onClick={() => openPersonal(message)}>{message.subject}</button>
      </li>)}
    </ul> : <button type="button" className={action} onClick={() => personal.length === 1 ? openPersonal(personal[0]) : setShowSubjects(true)}>
      {personal.length === 1 ? "קרא את ההודעה" : "קרא את ההודעות"}
    </button>}
  </FeedbackDialog>;
}
