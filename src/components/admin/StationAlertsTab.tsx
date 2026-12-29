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
const isOpenAlert = (row: { unread?: boolean }) => row.unread !== false;

type NedarimMode = "ידני" | "אוטומטי";
type NedarimPayment = {
  transaction: string; at: string; studentId: string; name: string; cents: number; units: number;
};
type NedarimVerification = {
  transaction: string; date: string; at: string; studentId: string; originalStudentId: string; payerName: string;
  phone: string; email: string; receipt: string; comments: string; cents: number | null;
  amount: string; currency: string; category: string; confirmation: string; type: string;
  installments: string; estimatedUnits: number | null; detail: string; sourceAvailable: boolean;
};
const shekels = new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS" });

type PaymentDeclaration = { id: string; studentId: string; name: string; at: string; alertId?: string; unread?: boolean };

export function StationAlertsTab({ pin, station, onAlertCount }: {
  pin: string;
  station: boolean;
  onAlertCount: (count: number) => void;
}) {
  const runSave = useBackgroundSettingsSave();
  const [alerts, setAlerts] = useState<QuotaAlerts | null>(null);
  const [payments, setPayments] = useState<PaymentDeclaration[] | null>(null);
  const [nedarimPayments, setNedarimPayments] = useState<NedarimPayment[]>([]);
  const [nedarimVerification, setNedarimVerification] = useState<NedarimVerification[]>([]);
  const [nedarimUnits, setNedarimUnits] = useState<Record<string, string>>({});
  const [approvingNedarim, setApprovingNedarim] = useState("");
  const [nedarimMode, setNedarimMode] = useState<NedarimMode | null>(null);
  const [confirmAutomatic, setConfirmAutomatic] = useState(false);
  const [savingNedarimMode, setSavingNedarimMode] = useState(false);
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
    let quotaLoading = false;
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
          setPayments((data.paymentDeclarations ?? []).filter(isOpenAlert));
          if (!station) {
            setNedarimPayments(data.nedarimPayments ?? []);
            setNedarimVerification(data.nedarimVerificationAlerts ?? []);
            setNedarimMode(data.nedarimMode ?? null);
          }
          onAlertCount(data.alertCount ?? data.count ?? 0);
        }
      } catch (error) {
        if (reportError && !controller.signal.aborted) setError(error instanceof Error ? error.message : "טעינת הצהרות התשלום נכשלה.");
      } finally {
        paymentLoading = false;
      }
    }
    async function loadQuotaAlerts(reportError: boolean) {
      if (quotaLoading || controller.signal.aborted) return;
      quotaLoading = true;
      try {
        const response = await fetch("/api/usage-quotas?view=alerts", { headers, cache: "no-store", signal: controller.signal });
        const data = await response.json() as QuotaAlerts & { error?: string };
        if (!response.ok) throw new Error(data.error || "טעינת ההתראות נכשלה.");
        if (!controller.signal.aborted) setAlerts({ ...data, overages: data.overages.filter(isOpenAlert), unlinked: data.unlinked.filter(isOpenAlert) });
      } catch (error) {
        if (reportError && !controller.signal.aborted) setError(error instanceof Error ? error.message : "טעינת ההתראות נכשלה.");
      } finally {
        quotaLoading = false;
      }
    }
    void loadPaymentAlerts(true);
    void loadQuotaAlerts(true);
    const polling = window.setInterval(() => { void loadPaymentAlerts(false); void loadQuotaAlerts(false); }, 20_000);
    fetchRegisteredStudents(pin, station, controller.signal).then(roster => {
      if (controller.signal.aborted) return;
      if (!roster.students) throw new Error(roster.error || "טעינת רשימת התלמידים נכשלה.");
      setStudents(roster.students);
    }).catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => { controller.abort(); window.clearInterval(polling); };
  }, [pin, version, station, onAlertCount]);

  function refresh() {
    setAlerts(null);
    setError("");
    setVersion((value) => value + 1);
  }

  async function markAlertRead(alertId: string, handled = false) {
    setMarkingRead(alertId);
    setError("");
    try {
      const response = await fetch("/api/usage-quotas", {
        method: "PATCH",
        headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
        body: JSON.stringify({ action: "read-alert", alertId, handled }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.alertCount !== "number") throw new Error(result.error || "סימון הקריאה נכשל.");
      const keep = (row: { alertId?: string }) => row.alertId !== alertId;
      setPayments(current => current?.filter(keep) ?? null);
      setAlerts(current => current && ({ ...current, overages: current.overages.filter(keep), unlinked: current.unlinked.filter(keep) }));
      setLinking(current => current?.alertId === alertId ? null : current);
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

  async function saveNedarimMode(mode: NedarimMode) {
    if (!nedarimMode || mode === nedarimMode || savingNedarimMode) return;
    setSavingNedarimMode(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/usage-quotas", {
        method: "PATCH",
        headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set-nedarim-mode", mode, expectedMode: nedarimMode, confirm: true }),
      });
      const result = await response.json();
      if (!response.ok || result.nedarimMode !== mode) throw new Error(result.error || "עדכון מצב הזיכוי נכשל.");
      setNedarimMode(mode);
      setConfirmAutomatic(false);
      setNotice(mode === "אוטומטי" ? "זיכוי אוטומטי הופעל לתשלומים חדשים." : "תשלומים חדשים ימתינו לאישור.");
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "עדכון מצב הזיכוי נכשל.");
    } finally {
      setSavingNedarimMode(false);
    }
  }

  async function approveNedarim(payment: NedarimPayment) {
    const units = Number(nedarimUnits[payment.transaction] ?? payment.units);
    if (!Number.isSafeInteger(units) || units < 1 || units > 10_000_000) return;
    setApprovingNedarim(payment.transaction);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/usage-quotas", {
        method: "PATCH",
        headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve-nedarim", transaction: payment.transaction, studentId: payment.studentId,
          expectedCents: payment.cents, units, confirm: true,
        }),
      });
      const result = await response.json();
      if (!response.ok || !Number.isSafeInteger(result.creditedUnits) || result.creditedUnits < 1) {
        throw new Error(result.error || "זיכוי התשלום לא הושלם.");
      }
      setNedarimPayments(current => current.filter(row => row.transaction !== payment.transaction));
      setNotice(`${format.format(result.creditedUnits)} יחידות נוספו למכסה של ${payment.name}.`);
      refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "זיכוי התשלום לא הושלם.");
    } finally {
      setApprovingNedarim("");
    }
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

  async function setBlock(student: RegisteredStudent, blocked: boolean, alertId?: string) {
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
      if (alertId) await markAlertRead(alertId, true);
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
      setAlerts(current => current && ({ ...current, unlinked: current.unlinked.filter(item => alertKey(item) !== alertKey(row)) }));
      setVersion(current => current + 1);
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
      {!station && (nedarimMode || nedarimPayments.length > 0) && (
        <SectionCard title="תשלומי נדרים פלוס" icon={<Bell className="h-4 w-4 text-gold-400" />}>
          {nedarimMode && <div className="mb-2 flex flex-wrap items-center gap-2">
            <span>מצב זיכוי: {nedarimMode}</span>
            {nedarimMode === "ידני" && !confirmAutomatic && <button type="button" className={buttonClass}
              disabled={savingNedarimMode} onClick={() => setConfirmAutomatic(true)}>הפעל זיכוי אוטומטי</button>}
            {nedarimMode === "אוטומטי" && <button type="button" className={buttonClass}
              disabled={savingNedarimMode} onClick={() => void saveNedarimMode("ידני")}>חזור לאישור ידני</button>}
          </div>}
          {confirmAutomatic && nedarimMode === "ידני" && <div role="group" aria-label="אישור הפעלת זיכוי אוטומטי" className="mb-3 space-y-2">
            <p>תשלומים תקינים חדשים יזוכו אוטומטית. תשלומים שכבר ממתינים ימשיכו להמתין לאישור.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={buttonClass} disabled={savingNedarimMode}
                onClick={() => void saveNedarimMode("אוטומטי")}>אשר זיכוי אוטומטי</button>
              <button type="button" className={buttonClass} disabled={savingNedarimMode}
                onClick={() => setConfirmAutomatic(false)}>ביטול</button>
            </div>
          </div>}
          {nedarimPayments.length === 0 && <p>אין תשלומי נדרים שממתינים לאישור.</p>}
          <ul className="divide-y divide-white/10">
            {nedarimPayments.map(payment => (
              <li key={payment.transaction} className="py-3">
                <form className="flex flex-wrap items-end justify-between gap-3" onSubmit={event => {
                  event.preventDefault();
                  if (!approvingNedarim) void approveNedarim(payment);
                }}>
                  <div>
                    <p className="font-bold">{payment.name} <bdi>{payment.studentId}</bdi></p>
                    <p>{shekels.format(payment.cents / 100)} · {format.format(payment.units)} יחידות לפי התשלום</p>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="grid gap-1">
                      <span>יחידות להוספה</span>
                      <input type="number" min="1" max="10000000" step="1" required dir="ltr"
                        className={inputClass + " w-28"} disabled={Boolean(approvingNedarim)}
                        value={nedarimUnits[payment.transaction] ?? String(payment.units)}
                        onChange={event => setNedarimUnits(current => ({ ...current, [payment.transaction]: event.target.value }))} />
                    </label>
                    <button type="submit" className={buttonClass} disabled={Boolean(approvingNedarim)}>
                      {approvingNedarim === payment.transaction ? "מאשר…" : "אשר והוסף"}
                    </button>
                  </div>
                </form>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
      {!station && nedarimVerification.length > 0 && (
        <SectionCard title="עסקאות נדרים הטעונות אימות" icon={<Bell className="h-4 w-4 text-amber-400" />}>
          <p className="mb-2">עסקאות שלא ניתן להתאים לתלמיד רשום. לא בוצע זיכוי; יש לברר את פרטי המשלם.</p>
          <ul className="divide-y divide-white/10">
            {nedarimVerification.map(payment => (
              <li key={payment.transaction} className="space-y-2 py-3">
                <p className="font-bold text-amber-300">עסקה טעונת אימות · <bdi>{payment.transaction}</bdi></p>
                <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
                  <div><dt className="inline font-semibold">תאריך העסקה: </dt><dd className="inline"><bdi>{payment.date || "לא זמין"}</bdi></dd></div>
                  <div><dt className="inline font-semibold">שם המשלם: </dt><dd className="inline">{payment.payerName || "לא זמין"}</dd></div>
                  <div><dt className="inline font-semibold">ת.ז.: </dt><dd className="inline"><bdi>{payment.studentId || "חסרה"}</bdi></dd></div>
                  {payment.originalStudentId !== payment.studentId && <div><dt className="inline font-semibold">ת.ז. בעת הקליטה: </dt><dd className="inline"><bdi>{payment.originalStudentId || "חסרה"}</bdi></dd></div>}
                  <div><dt className="inline font-semibold">טלפון: </dt><dd className="inline"><bdi>{payment.phone || "לא זמין"}</bdi></dd></div>
                  <div><dt className="inline font-semibold">סכום: </dt><dd className="inline"><bdi>{payment.cents === null ? payment.amount || "לא זמין" : ["ILS", "1", "ש״ח"].includes(payment.currency) ? shekels.format(payment.cents / 100) : [format.format(payment.cents / 100), payment.currency || "מטבע לא ידוע"].join(" ")}</bdi></dd></div>
                  {payment.estimatedUnits !== null && <div><dt className="inline font-semibold">יחידות לפי הסכום (טרם זוכו): </dt><dd className="inline">{format.format(payment.estimatedUnits)}</dd></div>}
                  {payment.email && <div><dt className="inline font-semibold">מייל: </dt><dd className="inline break-all"><bdi>{payment.email}</bdi></dd></div>}
                  {payment.confirmation && <div><dt className="inline font-semibold">מספר אישור: </dt><dd className="inline"><bdi>{payment.confirmation}</bdi></dd></div>}
                  {payment.receipt && <div><dt className="inline font-semibold">מספר קבלה: </dt><dd className="inline"><bdi>{payment.receipt}</bdi></dd></div>}
                  {payment.type && <div><dt className="inline font-semibold">סוג עסקה: </dt><dd className="inline">{payment.type}{payment.installments && " · " + payment.installments + " תשלומים"}</dd></div>}
                  {payment.category && <div className="sm:col-span-2"><dt className="inline font-semibold">קטגוריה: </dt><dd className="inline">{payment.category}</dd></div>}
                  {payment.comments && <div className="sm:col-span-2"><dt className="inline font-semibold">הערות: </dt><dd className="inline whitespace-pre-wrap break-words">{payment.comments}</dd></div>}
                </dl>
                <p className="text-amber-300">{payment.detail}</p>
                {!payment.sourceAvailable && <p>פרטי המקור אינם זמינים באופן חד-משמעי; יש לבדוק ביומן נדרים.</p>}
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
      {alerts?.enabled && (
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
      )}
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
                      if (student?.blocked) void setBlock(student, false, payment.alertId);
                    }}>בטל חסימה</button>
                    : <button type="button" className={buttonClass} disabled={busy}
                      onClick={() => void reviewPayment(payment, true)}>חסום שליחה</button>}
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
                        onClick={() => student && void setBlock(student, !student.blocked, row.alertId)}>
                        {student?.blocked ? "בטל חסימה" : "חסום שליחה"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </SectionCard>
        </>
      )}
    </div>
  );
}
