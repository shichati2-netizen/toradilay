"use client";

import { useRef, useState } from "react";
import { FxButton } from "./FxButton";
import { ScanModal } from "./ScanModal";

const field = "w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2";
export type FeedbackReply = { id: string; subject: string; reply: string; replyAt: string };

export function StudentTour({ audio, handwriting, feedback, introduction, onClose }: {
  audio: boolean; handwriting: boolean; feedback: boolean; introduction: boolean; onClose: () => void;
}) {
  const [step, setStep] = useState(introduction ? -1 : 0);
  const steps = [
    ["המסמכים שלי", "בתיקייה אפשר לפתוח מסמך לתצוגה מקדימה, להדפיס אותו או להעתיק אותו לדיסק און קי."],
    ...(handwriting ? [["סריקות כתבי יד", "לחץ על ״סרוק קבצים״. אחרי הסריקה אפשר לסדר את הדפים, להסיר דפים מיותרים ולשלוח לתמלול או להגהה."]] : []),
    ...(audio ? [["תמלול קולי", "בתיקיית התמלול הקולי אפשר לעיין בתוצאות שנשמרו בחשבון."]] : []),
    ...(feedback ? [["משוב למערכת", "אם נתקלת בבעיה או יש לך בקשה, לחץ על שלח משוב למערכת. המענה יופיע בכניסה הבאה."]] : []),
    ["סיום ויציאה", "בסיום לחץ על סיום ויציאה כדי לחזור למסך הכניסה."],
  ];
  const current = steps[step];
  return <ScanModal title={current?.[0] ?? "סיור קצר במערכת"} onClose={onClose}>
    <p className="my-4">{current?.[1] ?? "רוצה לראות הדרכה קצרה על האפשרויות העיקריות במערכת?"}</p>
    {step >= 0 && <p className="mb-3 text-sm text-slate-300">שלב {step + 1} מתוך {steps.length}</p>}
    <div className="flex flex-wrap gap-2">
      <FxButton variant="gold" onClick={() => step + 1 === steps.length ? onClose() : setStep(step + 1)}>
        {step < 0 ? "התחל סיור" : step + 1 === steps.length ? "סיום" : "הבא"}
      </FxButton>
      {step > 0 && <FxButton variant="ghost" onClick={() => setStep(step - 1)}>הקודם</FxButton>}
      <FxButton variant="ghost" onClick={onClose}>דלג</FxButton>
    </div>
  </ScanModal>;
}

export function StudentFeedbackForm({ onClose }: { onClose: () => void }) {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef("");
  return <ScanModal title="שליחת פנייה למערכת" onClose={busy ? () => {} : onClose}>
    {sent ? <p className="mt-4 font-bold" role="status">פנייתך התקבלה בהצלחה!</p> :
      <form className="mt-4 space-y-4" onSubmit={async (event) => {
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
        <p className="font-bold">הפניות מיועדות אך ורק לדיווח על בעיות במערכת או לבקשות הקשורות למערכת.</p>
        <label className="block space-y-1">נושא הפנייה
          <input className={field} value={subject} maxLength={120} required disabled={busy}
            onChange={event => setSubject(event.target.value)} />
        </label>
        <label className="block space-y-1">תוכן הפנייה
          <textarea className={field} rows={5} value={message} maxLength={2000} required disabled={busy}
            onChange={event => setMessage(event.target.value)} />
        </label>
        {error && <p role="alert" className="text-red-300">{error}</p>}
        <FxButton type="submit" variant="gold" disabled={busy || !subject.trim() || !message.trim()}>
          {busy ? "שולח…" : "שלח"}
        </FxButton>
      </form>}
  </ScanModal>;
}

export function StudentFeedbackReplies({ replies, onRead, onClose }: {
  replies: FeedbackReply[]; onRead: (id: string) => void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const current = replies[0];
  return <ScanModal title="מענה לפנייתך" onClose={busy ? () => {} : onClose}>
    <h3 className="mt-4 font-bold">{current.subject}</h3>
    <p className="my-3 max-h-60 overflow-auto whitespace-pre-wrap break-words">{current.reply}</p>
    {error && <p role="alert" className="mb-3 text-red-300">{error}</p>}
    <FxButton variant="gold" disabled={busy} onClick={async () => {
      if (busy) return;
      setBusy(true);
      setError("");
      try {
        const response = await fetch("/api/feedback", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: current.id, acknowledge: true }),
        });
        if (!response.ok) throw new Error("שמירת אישור הקריאה נכשלה. אפשר לנסות שוב.");
        onRead(current.id);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "שמירת אישור הקריאה נכשלה.");
      } finally {
        setBusy(false);
      }
    }}>{replies.length > 1 ? "קראתי, למענה הבא" : "קראתי"}</FxButton>
  </ScanModal>;
}
