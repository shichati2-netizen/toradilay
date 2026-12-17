"use client";

import { useState } from "react";
import { CHARACTERS_PER_UNIT, type QuotaBalance, type QuotaStudentMatch, type QuotaUsageBasis } from "@/lib/usage-quotas";
import { managementHeaders } from "@/lib/client/api";
import { useBackgroundSettingsSave } from "./settings-save";

const inputClass = "w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-slate-100";
const buttonClass = "shrink-0 rounded-lg border border-sky-400/30 bg-sky-900 px-4 py-2 font-bold text-sky-100 disabled:opacity-40";
const formatter = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 3 });
const shekels = new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS" });
const quotaValue = (characters: number) => shekels.format(Math.round(characters * 179 / CHARACTERS_PER_UNIT) / 100);
const unitsLabel = (characters: number) => formatter.format(characters / CHARACTERS_PER_UNIT);

export function QuotaStudentEditor({ pin, monthLabel, basis, station = false }: { pin: string; monthLabel: string; basis: QuotaUsageBasis; station?: boolean }) {
  const runSave = useBackgroundSettingsSave();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ month: string; monthLabel: string; students: QuotaStudentMatch[] } | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [units, setUnits] = useState("");
  const [extra, setExtra] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  const student = results?.students.find(({ id }) => id === selectedId);
  const balance = student?.balance;
  const unit = "יחידות";

  async function request(payload: Record<string, unknown>) {
    const response = await fetch("/api/usage-quotas", {
      method: "PATCH",
      headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "הפעולה נכשלה.");
    return result;
  }

  async function search() {
    setBusy(true);
    setFeedback("");
    setError("");
    setExtra("");
    setSelectedId("");
    setResults(null);
    try {
      setResults(await request({ query: query.trim() }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "החיפוש נכשל.");
    } finally {
      setBusy(false);
    }
  }

  async function save(reset = false, adding = false) {
    if (!results || !student || busy) return;
    if (reset && !student.hasPersonalLimit) return;
    if (!reset && !adding && !units.trim()) return;
    const next = adding
      ? (student.limit + Math.round(Number(extra) * CHARACTERS_PER_UNIT)) / CHARACTERS_PER_UNIT
      : Number(units);
    if (adding && (!Number.isInteger(Number(extra) * 10) || Number(extra) <= 0 || next > 10000000)) {
      setError("יש להזין תוספת חיובית בקפיצות של 0.1 יחידה, עד מכסה של 10,000,000 יחידות.");
      return;
    }
    setBusy(true);
    setFeedback("");
    setError("");
    try {
      const saved = reset ? "המכסה האישית הוסרה. מכסת ברירת המחדל חלה כעת על התלמיד." : "המכסה נשמרה.";
      const result = await runSave<{ balance: QuotaBalance | null; limit: number; synced: boolean; hasPersonalLimit?: boolean }>(saved, () => request({
        studentId: student.id, month: results.month, expectedLimit: student.limit,
        expectedPersonalLimit: student.hasPersonalLimit, usageBasis: basis, units: reset ? null : next,
      }), (updated) => updated.synced ? undefined : "הדוח יתרענן בסנכרון הבא.");
      setResults({ ...results, students: results.students.map((entry) =>
        entry.id === selectedId ? {
          ...entry, limit: result.limit, balance: result.balance, hasPersonalLimit: result.hasPersonalLimit,
        } : entry) });
      setExtra("");
      setUnits(String(result.limit / CHARACTERS_PER_UNIT));
      setFeedback(saved + (result.synced ? "" : " הדוח יתרענן בסנכרון הבא."));
    } catch (err) {
      setError(err instanceof Error ? err.message : "השמירה נכשלה.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-slate-700 p-4">
      <h4 className="font-bold text-white">עדכון מכסה אישית · {results?.monthLabel ?? monthLabel}</h4>
      <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void search(); }}>
        <input aria-label="חפש בחור לפי שם או תעודת זהות" placeholder="שם הבחור או תעודת זהות"
          className={inputClass} minLength={2} maxLength={120} required disabled={busy}
          value={query} onChange={(event) => setQuery(event.target.value)} />
        <button className={buttonClass} disabled={busy || query.trim().length < 2}>חפש</button>
      </form>
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {feedback && <p role="status" className="text-emerald-300">{feedback}</p>}
      {results?.students.length === 0 && <p role="status">לא נמצאו בחורים מתאימים.</p>}
      {Boolean(results?.students.length) && (
        <label className="block">בחר בחור
          <select className={inputClass} value={selectedId} disabled={busy} onChange={(event) => {
            const id = event.target.value;
            const entry = results?.students.find((match) => match.id === id);
            setExtra("");
            setSelectedId(id);
            setUnits(entry ? String(entry.limit / CHARACTERS_PER_UNIT) : "");
            setFeedback("");
            setError("");
          }}>
            <option value="">בחר מתוצאות החיפוש</option>
            {results?.students.map(({ id, name }) => <option key={id} value={id}>{name} · {id}</option>)}
          </select>
        </label>
      )}
      {student && !balance && <p role="status">נתוני השימוש של הבחור אינם זמינים בדוח כרגע.</p>}
      {student && (
        <div className="space-y-3">
          <dl className="grid grid-cols-2 gap-2">
            <dt>מכסה נוכחית ב{unit}</dt><dd>{unitsLabel(student.limit)}</dd>
            <dt>שווי המכסה</dt><dd>{quotaValue(student.limit)}</dd>
            {balance && <>
              <dt>שווי השימוש</dt><dd>{quotaValue(balance.used)}</dd>
              <dt>{unit} שנוצלו</dt><dd>{unitsLabel(balance.used)}</dd>
              <dt>חריגה ב{unit}</dt><dd>{unitsLabel(Math.max(0, balance.used - balance.limit))}</dd>
            </>}
          </dl>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void save(false, true); }}>
            <label className="grow">תוספת לחודש הנוכחי ביחידות
              <input className={inputClass} type="number" min="0.1" step="0.1" required dir="ltr" placeholder="0.5"
                disabled={busy} value={extra} onChange={(event) => setExtra(event.target.value)} />
            </label>
            <button className={buttonClass} disabled={busy || !extra}>הוסף יחידות</button>
          </form>
          <p>יחידה אחת היא 1,000 תווים, שהם 1.5 קרדיטים בשווי 1.79 ₪. עשירית יחידה היא 100 תווים.</p>
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <label className="block">מכסת {unit} חדשה לחודש הזה
            <input className={inputClass} required disabled={busy} type="number" min={0} max={10000000} step={0.001}
              value={units} onChange={(event) => setUnits(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className={buttonClass} disabled={busy || units.trim() === ""}>שמור מכסה אישית</button>
            {student.hasPersonalLimit && (
              <button type="button" className={buttonClass} disabled={busy} onClick={() => void save(true)}>
                החזר למכסת ברירת המחדל
              </button>
            )}
          </div>
          </form>
        </div>
      )}
    </section>
  );
}
