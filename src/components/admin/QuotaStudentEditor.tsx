"use client";

import { useEffect, useRef, useState } from "react";
import { CHARACTERS_PER_UNIT, type QuotaBalance, type QuotaStudentMatch, type QuotaUsageBasis } from "@/lib/usage-quotas";
import { managementHeaders } from "@/lib/client/api";
import { ScanModal } from "../ScanModal";
import { useBackgroundSettingsSave } from "./settings-save";

const inputClass = "w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-slate-100";
const buttonClass = "shrink-0 rounded-lg border border-sky-400/30 bg-sky-900 px-4 py-2 font-bold text-sky-100 active:scale-[0.97] disabled:opacity-40";
const formatter = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 3 });
const unitsLabel = (characters: number) => formatter.format(characters / CHARACTERS_PER_UNIT);

export function QuotaStudentEditor({ pin, monthLabel, basis, station = false, studentId = "", studentName = "" }: {
  pin: string; monthLabel?: string; basis?: QuotaUsageBasis; station?: boolean; studentId?: string; studentName?: string;
}) {
  const runSave = useBackgroundSettingsSave();
  const [query, setQuery] = useState(studentId);
  const [results, setResults] = useState<{ month: string; monthLabel: string; students: QuotaStudentMatch[]; usageBasis?: QuotaUsageBasis } | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [units, setUnits] = useState("");
  const [extra, setExtra] = useState("");
  const [pending, setPending] = useState<string[]>([]);
  const writes = useRef(new Set<string>());
  const searchVersion = useRef(0);
  const [searching, setSearching] = useState(Boolean(studentId));
  const [showSearch, setShowSearch] = useState(!studentId);
  const selectionVersion = useRef(0);
  const editVersion = useRef(0);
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

  async function search(value = query, exactOnly = false) {
    const version = ++searchVersion.current;
    selectionVersion.current++;
    setSearching(true);
    setFeedback("");
    setError("");
    setExtra("");
    setSelectedId("");
    setResults(null);
    try {
      const found = await request({ query: value.trim() });
      if (version !== searchVersion.current) return;
      const exact = found.students.find((entry: QuotaStudentMatch) => entry.id === value.trim());
      if (exactOnly) {
        if (!exact) throw new Error("לא נמצאה מכסה לתעודת הזהות של התלמיד.");
        setResults({ ...found, students: [exact] });
        setSelectedId(exact.id);
        setUnits(String(exact.limit / CHARACTERS_PER_UNIT));
        return;
      }
      setResults(found);
      const exactNames = found.students.filter((entry: QuotaStudentMatch) => entry.name.trim().toLowerCase() === value.trim().toLowerCase());
      const match: QuotaStudentMatch | undefined = exact ?? (exactNames.length === 1 ? exactNames[0] : found.students.length === 1 ? found.students[0] : undefined);
      if (match) {
        setSelectedId(match.id);
        setUnits(String(match.limit / CHARACTERS_PER_UNIT));
      }
    } catch (err) {
      if (version === searchVersion.current) setError(err instanceof Error ? err.message : "החיפוש נכשל.");
    } finally {
      if (version === searchVersion.current) setSearching(false);
    }
  }

  useEffect(() => {
    if (!studentId) return;
    const timer = window.setTimeout(() => void search(studentId, true), 0);
    return () => { window.clearTimeout(timer); searchVersion.current++; };
    // The launch query is fixed for each editor instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId]);

  async function save(reset = false, adding = false) {
    if (!results || !student || writes.current.has(student.id)) return;
    if (reset && !student.hasPersonalLimit) return;
    if (!reset && !adding && !units.trim()) return;
    const next = adding
      ? (student.limit + Math.round(Number(extra) * CHARACTERS_PER_UNIT)) / CHARACTERS_PER_UNIT
      : Number(units);
    if (adding && (!Number.isInteger(Number(extra) * 10) || Number(extra) <= 0 || next > 10000000)) {
      setError("יש להזין תוספת חיובית בקפיצות של 0.1 יחידה, עד מכסה של 10,000,000 יחידות.");
      return;
    }
    writes.current.add(student.id);
    setPending(current => [...current, student.id]);
    const selection = selectionVersion.current;
    const edits = editVersion.current;
    setFeedback("");
    setError("");
    try {
      const saved = reset ? "המכסה האישית הוסרה. מכסת ברירת המחדל חלה כעת על התלמיד." : "המכסה נשמרה.";
      const result = await runSave<{ balance: QuotaBalance | null; limit: number; synced: boolean; hasPersonalLimit?: boolean }>(saved, () => request({
        studentId: student.id, month: results.month, expectedLimit: student.limit,
        expectedPersonalLimit: student.hasPersonalLimit, usageBasis: results.usageBasis ?? basis, units: reset ? null : next,
      }), (updated) => updated.synced ? undefined : "הדוח יתרענן בסנכרון הבא.");
      setResults(current => current?.month === results.month ? { ...current, students: current.students.map(entry =>
        entry.id === student.id ? {
          ...entry, limit: result.limit, balance: result.balance, hasPersonalLimit: result.hasPersonalLimit,
        } : entry) } : current);
      if (selectionVersion.current === selection && editVersion.current === edits) {
        setExtra("");
        setUnits(String(result.limit / CHARACTERS_PER_UNIT));
        setFeedback(saved + (result.synced ? "" : " הדוח יתרענן בסנכרון הבא."));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "השמירה נכשלה.");
    } finally {
      writes.current.delete(student.id);
      setPending(current => current.filter(id => id !== student.id));
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-slate-700 p-4">
      <h4 className="font-bold text-white">עדכון מכסה אישית{(results?.monthLabel || monthLabel) && " · " + (results?.monthLabel || monthLabel)}</h4>
      {studentId && <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{student?.name || studentName} · <bdi>{student?.id || studentId}</bdi></p>
        {!showSearch && <button type="button" className={buttonClass} onClick={() => {
          setQuery("");
          setShowSearch(true);
        }}>בחר תלמיד אחר</button>}
      </div>}
      {studentId && !showSearch && searching && <p role="status">טוען את המכסה של התלמיד…</p>}
      {studentId && !showSearch && !searching && !student && error &&
        <button type="button" className={buttonClass} onClick={() => void search(studentId, true)}>טען שוב</button>}
      {showSearch && <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void search(); }}>
        <input aria-label="חפש בחור לפי שם או תעודת זהות" placeholder="שם הבחור או תעודת זהות"
          className={inputClass} minLength={2} maxLength={120} required
          value={query} onChange={(event) => setQuery(event.target.value)} />
        <button className={buttonClass} aria-busy={searching} disabled={query.trim().length < 2}>חפש</button>
      </form>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {feedback && <p role="status" className="text-emerald-300">{feedback}</p>}
      {results?.students.length === 0 && <p role="status">לא נמצאו בחורים מתאימים.</p>}
      {showSearch && Boolean(results?.students.length) && (
        <label className="block">בחר בחור
          <select className={inputClass} value={selectedId} onChange={(event) => {
            selectionVersion.current++;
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
            {balance && <>
              <dt>{unit} שנוצלו</dt><dd>{unitsLabel(balance.used)}</dd>
              <dt>חריגה ב{unit}</dt><dd>{unitsLabel(Math.max(0, balance.used - balance.limit))}</dd>
            </>}
          </dl>
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void save(false, true); }}>
            <label className="grow">תוספת לחודש הנוכחי ביחידות
              <input className={inputClass} type="number" min="0.1" step="0.1" required dir="ltr" placeholder="0.5"
                value={extra} onChange={(event) => { editVersion.current++; setExtra(event.target.value); }} />
            </label>
            <button className={buttonClass} aria-busy={pending.includes(selectedId)} disabled={!extra}>הוסף יחידות</button>
          </form>
          <p>יחידה אחת היא 1,000 תווים. בדוח הספק 1.5 קרדיטים שווים ליחידה אחת.</p>
          <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <label className="block">מכסת {unit} חדשה לחודש הזה
            <input className={inputClass} required type="number" min={0} max={10000000} step={0.001}
              value={units} onChange={(event) => { editVersion.current++; setUnits(event.target.value); }} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className={buttonClass} aria-busy={pending.includes(selectedId)} disabled={units.trim() === ""}>שמור מכסה אישית</button>
            {student.hasPersonalLimit && (
              <button type="button" className={buttonClass} aria-busy={pending.includes(selectedId)} onClick={() => void save(true)}>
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

export function QuotaStudentDialog({ pin, station, studentId, studentName, onClose }: {
  pin: string; station: boolean; studentId: string; studentName?: string; onClose: () => void;
}) {
  return <ScanModal title="מכסת תלמיד" wide onClose={onClose}>
    <div className="mt-3"><QuotaStudentEditor key={studentId} pin={pin} station={station} studentId={studentId} studentName={studentName} /></div>
  </ScanModal>;
}
