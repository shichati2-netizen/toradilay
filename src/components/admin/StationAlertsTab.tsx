"use client";

import { useEffect, useState } from "react";
import { Bell, Link2 } from "lucide-react";
import type { RegisteredStudent } from "@/lib/types";
import { CHARACTERS_PER_UNIT, type QuotaAlerts } from "@/lib/usage-quotas";
import { fetchRegisteredStudents, managementHeaders, updateRegisteredStudent } from "@/lib/client/api";
import { useBackgroundSettingsSave } from "./settings-save";
import { SectionCard, inputClass } from "./ui";

const buttonClass = "rounded-lg border border-white/15 px-3 py-2 text-sm font-bold text-slate-100 hover:bg-white/10 disabled:opacity-40";
const format = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 3 });
type Unlinked = QuotaAlerts["unlinked"][number];
const alertKey = (row: Unlinked) => row.month + ":" + row.name;

export function StationAlertsTab({ pin }: { pin: string }) {
  const runSave = useBackgroundSettingsSave();
  const [alerts, setAlerts] = useState<QuotaAlerts | null>(null);
  const [students, setStudents] = useState<RegisteredStudent[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
  const [linking, setLinking] = useState<Unlinked | null>(null);
  const [studentId, setStudentId] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetch("/api/usage-quotas?view=alerts", {
        headers: managementHeaders(pin, true), cache: "no-store", signal: controller.signal,
      }).then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "טעינת ההתראות נכשלה.");
        return result as QuotaAlerts;
      }),
      fetchRegisteredStudents(pin, true, controller.signal),
    ]).then(([data, roster]) => {
      if (controller.signal.aborted) return;
      if (!roster.students) throw new Error(roster.error || "טעינת רשימת התלמידים נכשלה.");
      setAlerts(data);
      setStudents(roster.students);
    }).catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [pin, version]);

  function refresh() {
    setAlerts(null);
    setError("");
    setVersion((value) => value + 1);
  }

  async function block(student: RegisteredStudent) {
    setError("");
    setNotice("");
    try {
      await runSave("שליחת סריקות והגהות נחסמה לתלמיד", async () => {
        const result = await updateRegisteredStudent(pin, true, student, { ...student, blocked: true });
        if (!result.success) throw new Error(result.error || "חסימת התלמיד נכשלה.");
      });
      setStudents((current) => current.map((row) => row.id === student.id ? { ...row, blocked: true } : row));
      setNotice("שליחת סריקות והגהות נחסמה לתלמיד. אפשר לבטל את החסימה ברשימת התלמידים.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "חסימת התלמיד נכשלה.");
    }
  }

  async function link(row: Unlinked) {
    setError("");
    setNotice("");
    try {
      const result = await runSave("השיוך לתלמיד נשמר", async () => {
        const response = await fetch("/api/usage-quotas", {
          method: "PATCH",
          headers: { ...managementHeaders(pin, true), "Content-Type": "application/json" },
          body: JSON.stringify({ action: "link-student", sourceName: row.name, month: row.month, studentId }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "שמירת השיוך נכשלה.");
        return result as { synced: boolean };
      });
      setLinking(null);
      setNotice(result.synced ? "השיוך נשמר והדוח עודכן." : "השיוך נשמר. הדוח יתעדכן בסנכרון הבא.");
      if (result.synced) refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "שמירת השיוך נכשלה.");
    }
  }

  const unit = alerts?.usageBasis === "credits" ? "קרדיטים" : "תווים";
  const amount = (value: number) => format.format(value / (unit === "קרדיטים" ? CHARACTERS_PER_UNIT : 1));
  const term = query.trim().toLowerCase();
  const matches = students.filter(({ id, fullName }) => id.includes(term) || fullName.toLowerCase().includes(term));

  return (
    <div className="space-y-4 text-sm text-slate-200">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-xl font-bold text-white">התראות</h3>
        <button type="button" className={buttonClass} onClick={refresh}>רענן התראות</button>
      </div>
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {notice && <p role="status" className="text-emerald-300">{notice}</p>}
      {!alerts && !error && <p role="status">טוען התראות…</p>}
      {alerts && !alerts.enabled && <p>מעקב המכסות כבוי.</p>}
      {alerts?.enabled && (
        <>
          <SectionCard title={"חריגה מהמכסה · " + alerts.monthLabel} icon={<Bell className="h-4 w-4 text-gold-400" />}>
            {!alerts.overages.length && <p>אין תלמידים שחרגו מהמכסה בחודש הנוכחי.</p>}
            <ul className="divide-y divide-white/10">
              {alerts.overages.map((row) => {
                const student = students.find(({ id }) => id === row.id);
                return (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <p className="font-bold">{student?.fullName || row.name} <bdi className="text-slate-400">{row.id}</bdi></p>
                      <p>נוצלו {amount(row.used)} מתוך {amount(row.limit)} {unit}</p>
                    </div>
                    {student?.blocked ? <span className="text-amber-300">השליחה חסומה</span> :
                      <button type="button" className={buttonClass} disabled={!student} onClick={() => student && void block(student)}>
                        חסום שליחה
                      </button>}
                  </li>
                );
              })}
            </ul>
          </SectionCard>
          <SectionCard title="שימוש שטרם שויך" icon={<Link2 className="h-4 w-4 text-sky-300" />}>
            {!alerts.unlinked.length && <p>אין שורות שימוש שממתינות לשיוך.</p>}
            <ul className="divide-y divide-white/10">
              {alerts.unlinked.map((row) => (
                <li key={alertKey(row)} className="space-y-2 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold">{row.name}</p>
                      <p>{row.monthLabel} · {amount(row.used)} {unit}</p>
                    </div>
                    {row.duplicate ? <span className="text-amber-300">כפילות בדוח המקור</span> :
                      <button type="button" className={buttonClass}
                        onClick={() => { setLinking(row); setStudentId(""); setQuery(""); setError(""); }}>בחר תלמיד לשיוך</button>}
                  </div>
                  {linking && alertKey(linking) === alertKey(row) && (
                    <form className="grid gap-2 rounded-xl border border-white/10 p-3"
                      onSubmit={(event) => { event.preventDefault(); void link(row); }}>
                      <input aria-label="חיפוש תלמיד לשיוך" placeholder="חיפוש לפי שם או תעודת זהות" className={inputClass}
                        value={query} onChange={(event) => { setQuery(event.target.value); setStudentId(""); }} />
                      <select aria-label="תלמיד לשיוך" className={inputClass} required value={studentId}
                        onChange={(event) => setStudentId(event.target.value)}>
                        <option value="">בחר תלמיד</option>
                        {matches.map(({ id, fullName }, index) => <option key={id + ":" + index} value={id}>{fullName} · {id}</option>)}
                      </select>
                      <div className="flex gap-2">
                        <button type="submit" className={buttonClass} disabled={!studentId}>שמור שיוך</button>
                        <button type="button" className={buttonClass} onClick={() => setLinking(null)}>ביטול</button>
                      </div>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </SectionCard>
        </>
      )}
    </div>
  );
}
