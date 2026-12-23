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

type PaymentDeclaration = { id: string; studentId: string; name: string; at: string; alertId?: string; unread?: boolean };

export function StationAlertsTab({ pin, station, onAlertCount }: {
  pin: string;
  station: boolean;
  onAlertCount: (count: number) => void;
}) {
  const runSave = useBackgroundSettingsSave();
  const [alerts, setAlerts] = useState<QuotaAlerts | null>(null);
  const [payments, setPayments] = useState<PaymentDeclaration[] | null>(null);
  const [declarationBlocks, setDeclarationBlocks] = useState<PaymentDeclaration[]>([]);
  const [handlingPayment, setHandlingPayment] = useState("");
  const [updatingBlock, setUpdatingBlock] = useState(false);
  const [markingRead, setMarkingRead] = useState<string | null>(null);
  const [students, setStudents] = useState<RegisteredStudent[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
  const [linking, setLinking] = useState<Unlinked | null>(null);
  const [studentId, setStudentId] = useState("");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const headers = managementHeaders(pin, station);
    let paymentLoading = false;
    async function loadPaymentAlerts(reportError: boolean) {
      if (paymentLoading || controller.signal.aborted) return;
      paymentLoading = true;
      try {
        const response = await fetch("/api/usage-quotas?view=payment-alerts", {
          headers, cache: "no-store", signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "טעינת הצהרות התשלום נכשלה.");
        if (!controller.signal.aborted) {
          setPayments(data.paymentDeclarations ?? []);
          setDeclarationBlocks(data.declarationBlocks ?? []);
          onAlertCount(data.alertCount ?? data.count ?? 0);
        }
      } catch (error) {
        if (reportError && !controller.signal.aborted) setError(error instanceof Error ? error.message : "טעינת הצהרות התשלום נכשלה.");
      } finally {
        paymentLoading = false;
      }
    }
    void loadPaymentAlerts(true);
    const polling = window.setInterval(() => void loadPaymentAlerts(false), 20_000);
    Promise.all([
      fetch("/api/usage-quotas?view=alerts", {
        headers: managementHeaders(pin, station), cache: "no-store", signal: controller.signal,
      }).then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "טעינת ההתראות נכשלה.");
        return result as QuotaAlerts;
      }),
      fetchRegisteredStudents(pin, station, controller.signal),
    ]).then(([data, roster]) => {
      if (controller.signal.aborted) return;
      if (!roster.students) throw new Error(roster.error || "טעינת רשימת התלמידים נכשלה.");
      setAlerts(data);
      setStudents(roster.students);
    }).catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => { controller.abort(); window.clearInterval(polling); };
  }, [pin, version, station, onAlertCount]);

  function refresh() {
    setAlerts(null);
    setError("");
    setVersion((value) => value + 1);
  }

  async function markAlertRead(alertId: string) {
    setMarkingRead(alertId);
    setError("");
    try {
      const response = await fetch("/api/usage-quotas", {
        method: "PATCH",
        headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
        body: JSON.stringify({ action: "read-alert", alertId }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.alertCount !== "number") throw new Error(result.error || "סימון הקריאה נכשל.");
      const update = <T extends { alertId?: string; unread?: boolean }>(row: T) =>
        row.alertId === alertId ? { ...row, unread: false } : row;
      setPayments(current => current?.map(update) ?? null);
      setAlerts(current => current && ({ ...current, overages: current.overages.map(update), unlinked: current.unlinked.map(update) }));
      onAlertCount(result.alertCount);
      setVersion(current => current + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "סימון הקריאה נכשל.");
    } finally {
      setMarkingRead(null);
    }
  }

  function readButton(row: { alertId?: string; unread?: boolean }) {
    const id = row.alertId;
    return id && row.unread ? (
      <button type="button" className={buttonClass} disabled={Boolean(markingRead)}
        onClick={() => void markAlertRead(id)}>קראתי</button>
    ) : null;
  }

  async function reviewPayment(payment: PaymentDeclaration, block: boolean) {
    setError("");
    setNotice("");
    setHandlingPayment(payment.id);
    try {
      const response = await fetch("/api/usage-quotas", {
        method: "PATCH",
        headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
        body: JSON.stringify({ action: "review-payment", id: payment.id, block }),
      });
      const result = await response.json();
      if (!response.ok || !result.resolved) throw new Error(result.error || "עדכון ההתראה נכשל.");
      setNotice(result.resolved === "blocked" ? "שליחת סריקות והגהות נחסמה לתלמיד." : "ההצהרה סומנה כנבדקה.");
      setPayments((current) => current?.filter((entry) => entry.id !== payment.id) ?? null);
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "עדכון ההתראה נכשל.");
    } finally {
      setHandlingPayment("");
    }
  }

  async function setBlock(student: RegisteredStudent, blocked: boolean) {
    const success = blocked ? "שליחת סריקות והגהות נחסמה לתלמיד." : "חסימת השליחה הוסרה.";
    const failure = blocked ? "חסימת התלמיד נכשלה." : "ביטול החסימה נכשל.";
    setUpdatingBlock(true);
    setError("");
    setNotice("");
    try {
      await runSave(success, async () => {
        const result = await updateRegisteredStudent(pin, station, student, { ...student, blocked });
        if (!result.success) throw new Error(result.error || failure);
      });
      setStudents((current) => current.map((row) => row.id === student.id ? { ...row, blocked } : row));
      setNotice(success);
    } catch (error) {
      setError(error instanceof Error ? error.message : failure);
    } finally {
      setUpdatingBlock(false);
    }
  }

  async function link(row: Unlinked) {
    setError("");
    setNotice("");
    try {
      const result = await runSave("השיוך לתלמיד נשמר", async () => {
        const response = await fetch("/api/usage-quotas", {
          method: "PATCH",
          headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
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

  const studentsById = new Map(students.map((student) => [student.id, student]));
  const busy = updatingBlock || Boolean(handlingPayment);
  const unit = "יחידות";
  const amount = (value: number) => format.format(value / CHARACTERS_PER_UNIT);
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
      {!station && !payments && !error && <p role="status">טוען הצהרות תשלום…</p>}
      {!station && payments?.length === 0 && <p>אין הצהרות תשלום שממתינות לבדיקה.</p>}
      {payments && payments.length > 0 && (
        <SectionCard title="הצהרות על רכישת יחידות שממתינות לבדיקה" icon={<Bell className="h-4 w-4 text-red-400" />}>
          <ul className="divide-y divide-white/10">
            {payments.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-bold">{payment.name} <bdi>{payment.studentId}</bdi></p>
                  <time dateTime={payment.at}>{new Date(payment.at).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" })}</time>
                </div>
                <div className="flex flex-wrap gap-2">
                  {readButton(payment)}
                  <button type="button" className={buttonClass} disabled={busy}
                    onClick={() => void reviewPayment(payment, false)}>סמן כנבדק</button>
                  {studentsById.get(payment.studentId)?.blocked
                    ? <button type="button" className={buttonClass} disabled={busy} onClick={() => {
                      const student = studentsById.get(payment.studentId);
                      if (student?.blocked) void setBlock(student, false);
                    }}>בטל חסימה</button>
                    : <button type="button" className={buttonClass} disabled={busy}
                      onClick={() => void reviewPayment(payment, true)}>חסום שליחה</button>}
                </div>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
      {declarationBlocks.length > 0 && (
        <SectionCard title="חסימות בעקבות הצהרות תשלום" icon={<Bell className="h-4 w-4 text-red-400" />}>
          <ul className="divide-y divide-white/10">
            {declarationBlocks.map((payment) => (
              <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <p className="font-bold">{payment.name || "תלמיד"} <bdi>{payment.studentId}</bdi></p>
                  <time dateTime={payment.at}>{new Date(payment.at).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" })}</time>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-amber-300">השליחה נחסמה בעקבות הצהרת תשלום</span>
                  {studentsById.get(payment.studentId)?.blocked && (
                    <button type="button" className={buttonClass} disabled={busy} onClick={() => {
                      const student = studentsById.get(payment.studentId);
                      if (student?.blocked) void setBlock(student, false);
                    }}>בטל חסימה</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
      {station && !alerts && !error && <p role="status">טוען התראות…</p>}
      {alerts && !alerts.enabled && <p>מעקב המכסות כבוי.</p>}
      {alerts?.enabled && (
        <>
          <SectionCard title={"חריגה מהמכסה · " + alerts.monthLabel} icon={<Bell className="h-4 w-4 text-gold-400" />}>
            {!alerts.overages.length && <p>אין תלמידים שחרגו מהמכסה בחודש הנוכחי.</p>}
            <ul className="divide-y divide-white/10">
              {alerts.overages.map((row) => {
                const student = studentsById.get(row.id);
                return (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <p className="font-bold">{student?.fullName || row.name} <bdi className="text-slate-400">{row.id}</bdi></p>
                      <p>נוצלו {amount(row.used)} מתוך {amount(row.limit)} {unit}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {student?.blocked && <span className="text-amber-300">השליחה חסומה</span>}
                      {readButton(row)}
                      <button type="button" className={buttonClass} disabled={busy || !student}
                        onClick={() => student && void setBlock(student, !student.blocked)}>
                        {student?.blocked ? "בטל חסימה" : "חסום שליחה"}
                      </button>
                    </div>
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
                    <div className="flex flex-wrap items-center gap-2">
                    {readButton(row)}
                    {row.duplicate ? <span className="text-amber-300">כפילות בדוח המקור</span> :
                      <button type="button" className={buttonClass}
                        onClick={() => { setLinking(row); setStudentId(""); setQuery(""); setError(""); }}>בחר תלמיד לשיוך</button>}
                    </div>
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
