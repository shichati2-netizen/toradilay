"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Bell, X } from "lucide-react";
import type { RegisteredStudent } from "@/lib/types";
import { CHARACTERS_PER_UNIT, type QuotaAlerts } from "@/lib/usage-quotas";
import { fetchRegisteredStudents, managementHeaders, updateRegisteredStudent } from "@/lib/client/api";
import { useBackgroundSettingsSave } from "./settings-save";
import { QuotaStudentEditor } from "./QuotaStudentEditor";
import { SectionCard, inputClass } from "./ui";

const buttonClass = "rounded-lg border border-white/15 px-3 py-2 text-sm font-bold text-slate-100 hover:bg-white/10 disabled:opacity-40";
const format = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 3 });
type Unlinked = QuotaAlerts["unlinked"][number];
const alertKey = (row: Unlinked) => row.month + ":" + row.name;
type ReadState = { alertId?: string; unread?: boolean };
type NedarimPayment = ReadState & {
  transaction: string; at: string; studentId: string; name: string; cents: number; units: number;
};
type NedarimVerification = ReadState & {
  transaction: string; date: string; at: string; name?: string; studentId: string; originalStudentId: string; payerName: string;
  phone: string; email: string; receipt: string; comments: string; cents: number | null;
  amount: string; currency: string; category: string; confirmation: string; type: string;
  installments: string; estimatedUnits: number | null; detail: string; sourceAvailable: boolean;
};
type AlertHistory = ReadState & { title: string; at: string; status: string; monthLabel: string;
  name: string; studentId: string; units: string; details?: Partial<NedarimVerification & NedarimPayment> & { used?: number; limit?: number; monthLabel?: string } };
type AlertRow = ReadState & { key: string; kind: string; title: string; name: string; studentId: string; at?: string; body: ReactNode };
const alertKinds = [
  ["verification", "עסקאות טעונות אימות"], ["nedarim", "תשלומי נדרים"], ["payment", "הצהרות תשלום"],
  ["quota", "חריגות ממכסה"], ["unlinked", "שימוש ללא שיוך"],
] as const;
const readFilters = [["all", "כל ההתראות"], ["unread", "לא נקראו"], ["read", "נקראו"]] as const;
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
  const [history, setHistory] = useState<AlertHistory[]>([]);
  const [view, setView] = useState<(typeof readFilters)[number][0]>("all");
  const [kind, setKind] = useState("");
  const [order, setOrder] = useState("unread");
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const [quotaQuery, setQuotaQuery] = useState<string | null>(null);
  const [readOverrides, setReadOverrides] = useState<Record<string, boolean>>({});
  const [handlingPayment, setHandlingPayment] = useState("");
  const [updatingBlock, setUpdatingBlock] = useState(false);
  const [markingRead, setMarkingRead] = useState<string | null>(null);
  const [students, setStudents] = useState<RegisteredStudent[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [version, setVersion] = useState(0);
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
          setPayments(data.paymentDeclarations ?? []);
          setHistory(data.alertHistory ?? []);
          if (!station) {
            setNedarimPayments(data.nedarimPayments ?? []);
            setNedarimVerification(data.nedarimVerificationAlerts ?? []);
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
        if (!controller.signal.aborted) setAlerts(data);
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

  async function markAlertRead(alertId: string, handled = false, unread = false) {
    setMarkingRead(alertId);
    setError("");
    try {
      const response = await fetch("/api/usage-quotas", {
        method: "PATCH",
        headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
        body: JSON.stringify({ action: "read-alert", alertId, handled, unread }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.alertCount !== "number") throw new Error(result.error || "סימון הקריאה נכשל.");
      setReadOverrides(current => ({ ...current, [alertId]: unread }));
      onAlertCount(result.alertCount);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "סימון הקריאה נכשל.");
    } finally {
      setMarkingRead(null);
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
      setNotice(result.synced ? "השיוך נשמר והדוח עודכן." : "השיוך נשמר. הדוח יתעדכן בסנכרון הבא.");
      setAlerts(current => current && ({ ...current, unlinked: current.unlinked.filter(item => alertKey(item) !== alertKey(row)) }));
      setVersion(current => current + 1);
    } catch (error) {
      setError(error instanceof Error ? error.message : "שמירת השיוך נכשלה.");
    }
  }

  const studentsById = new Map(students.map((student) => [student.id, student]));
  const busy = updatingBlock || Boolean(handlingPayment || markingRead);
  const unit = "יחידות";
  const amount = (value: number) => format.format(value / CHARACTERS_PER_UNIT);
  const term = query.trim().toLowerCase();
  const matches = students.filter(({ id, fullName }) => id.includes(term) || fullName.toLowerCase().includes(term));

  function verificationDetails(payment: Partial<NedarimVerification>) {
    const subtotal = payment.cents === undefined || payment.cents === null ? payment.amount || "לא זמין" :
      ["ILS", "1", "ש״ח"].includes(payment.currency ?? "") ? shekels.format(payment.cents / 100) :
        [format.format(payment.cents / 100), payment.currency || "מטבע לא ידוע"].join(" ");
    const details = [
      ["מספר עסקה", payment.transaction], ["תאריך העסקה", payment.date || "לא זמין"],
      ["שם המשלם", payment.payerName || "לא זמין"], ["תעודת זהות", payment.studentId || "חסרה"],
      ["תעודת זהות בעת הקליטה", payment.originalStudentId !== payment.studentId ? payment.originalStudentId : ""],
      ["טלפון", payment.phone], ["סכום", subtotal],
      ["יחידות לפי ₪1.80 ליחידה (טרם זוכו)", payment.estimatedUnits == null ? "" : format.format(payment.estimatedUnits)],
      ["מייל", payment.email], ["מספר אישור", payment.confirmation], ["מספר קבלה", payment.receipt],
      ["סוג עסקה", payment.type], ["מספר תשלומים", payment.installments],
      ["קטגוריה", payment.category], ["הערות", payment.comments],
    ];
    return <div className="space-y-3">
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {details.map(([label, value]) => (typeof value === "string" || typeof value === "number") && value !== "" && <div key={label} className="break-words">
          <dt className="font-semibold">{label}</dt><dd className="whitespace-pre-wrap"><bdi>{value}</bdi></dd>
        </div>)}
      </dl>
      {payment.detail && <p>{payment.detail}</p>}
      {payment.sourceAvailable === false && <p>פרטי המקור חלקיים.</p>}
    </div>;
  }

  const items: AlertRow[] = [
    ...nedarimVerification.map(payment => ({
      ...payment, key: payment.alertId || "verification:" + payment.transaction, kind: "verification",
      title: "עסקה טעונת אימות", name: payment.name || payment.payerName,
      body: <>{verificationDetails(payment)}
        <button type="button" className={buttonClass} onClick={() => setQuotaQuery(studentsById.has(payment.studentId) ? payment.studentId : "")}>
          עדכון מכסה לבחור
        </button>
      </>,
    })),
    ...nedarimPayments.map(payment => ({
      ...payment, key: payment.alertId || "nedarim:" + payment.transaction, kind: "nedarim",
      title: "תשלום נדרים ממתין לאישור",
      body: <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (!approvingNedarim && !markingRead) void approveNedarim(payment); }}>
        <p>{shekels.format(payment.cents / 100)} · {format.format(payment.units)} יחידות לפי ₪1.80 ליחידה</p>
        <label className="block">יחידות להוספה
          <input type="number" min="1" max="10000000" step="1" required dir="ltr" className={inputClass}
            disabled={Boolean(approvingNedarim)} value={nedarimUnits[payment.transaction] ?? String(payment.units)}
            onChange={event => setNedarimUnits(current => ({ ...current, [payment.transaction]: event.target.value }))} />
        </label>
        <button type="submit" className={buttonClass} disabled={Boolean(approvingNedarim || markingRead)}>אשר והוסף למכסה</button>
      </form>,
    })),
    ...(payments ?? []).map(payment => ({
      ...payment, key: payment.alertId || "payment:" + payment.id, kind: "payment", title: "הצהרה על רכישת יחידות",
      body: <><p>התלמיד הצהיר על רכישת יחידות בנדרים פלוס.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void reviewPayment(payment, false)}>סמן כנבדק</button>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => {
            const student = studentsById.get(payment.studentId);
            if (student?.blocked) void setBlock(student, false, payment.alertId);
            else void reviewPayment(payment, true);
          }}>{studentsById.get(payment.studentId)?.blocked ? "בטל חסימה" : "חסום שליחה"}</button>
        </div></>,
    })),
    ...(alerts?.overages ?? []).map(row => {
      const student = studentsById.get(row.id);
      return { ...row, key: row.alertId || "quota:" + row.id, kind: "quota", title: "חריגה מהמכסה",
        name: student?.fullName || row.name, studentId: row.id,
        body: <><p>{alerts?.monthLabel} · נוצלו {amount(row.used)} מתוך {amount(row.limit)} {unit}</p>
          <button type="button" className={buttonClass} disabled={busy || !student}
            onClick={() => student && void setBlock(student, !student.blocked, row.alertId)}>
            {student?.blocked ? "בטל חסימה" : "חסום שליחה"}</button></> };
    }),
    ...(alerts?.unlinked ?? []).map(row => ({
      ...row, key: row.alertId || "unlinked:" + alertKey(row), kind: "unlinked",
      title: "שימוש שטרם שויך", studentId: "",
      body: <><p>{row.monthLabel} · {amount(row.used)} {unit}</p>
        {row.duplicate ? <p>כפילות בדוח המקור</p> : (
          <form className="grid gap-2" onSubmit={event => { event.preventDefault(); if (studentId) void link(row); }}>
            <input aria-label="חיפוש תלמיד לשיוך" placeholder="חיפוש לפי שם או תעודת זהות" className={inputClass}
              value={query} onChange={event => { setQuery(event.target.value); setStudentId(""); }} />
            <select aria-label="תלמיד לשיוך" className={inputClass} required value={studentId} onChange={event => setStudentId(event.target.value)}>
              <option value="">בחר תלמיד</option>
              {matches.map(({ id, fullName }, index) => <option key={id + ":" + index} value={id}>{fullName} · {id}</option>)}
            </select>
            <button type="submit" className={buttonClass} disabled={!studentId}>שמור שיוך</button>
          </form>
        )}
      </>,
    })),
  ];
  const activeIds = new Set(items.flatMap(item => item.alertId ? [item.alertId] : []));
  for (const item of history) {
    if (!item.alertId || activeIds.has(item.alertId)) continue;
    const kind = item.title === "עסקת נדרים טעונה אימות" ? "verification" : item.title.includes("נדרים") ? "nedarim" :
      item.title === "הצהרת תשלום" ? "payment" : item.title === "חריגה מהמכסה" ? "quota" : "unlinked";
    const details = item.details;
    items.push({ ...item, key: item.alertId, kind, body: <>
      <p>{item.status} · {item.monthLabel}</p>
      {kind === "verification" && details && verificationDetails(details)}
      {kind === "verification" && !station && <button type="button" className={buttonClass}
        onClick={() => setQuotaQuery(studentsById.has(item.studentId) ? item.studentId : "")}>עדכון מכסה לבחור</button>}
      {kind === "nedarim" && details && typeof details.cents === "number" && <p>{shekels.format(details.cents / 100)} · {details.units} יחידות</p>}
      {item.units && <p>נוצלו {item.units} יחידות{typeof details?.limit === "number" ? " מתוך " + amount(details.limit) : ""}</p>}
    </> });
  }
  const isUnread = (item: AlertRow) => readOverrides[item.key] ?? (item.unread !== false);
  const terms = search.normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean);
  const time = (item: AlertRow) => Date.parse(item.at || "") || 0;
  const visible = items.filter(item => {
    if (item.key === opened) return true;
    if (kind && item.kind !== kind) return false;
    if (view !== "all" && isUnread(item) !== (view === "unread")) return false;
    const text = [item.title, item.name, item.studentId].join(" ").normalize("NFKC").toLowerCase();
    return terms.every(term => text.includes(term));
  }).sort((a, b) => {
    if (order === "name") return (a.name || a.title).localeCompare(b.name || b.title, "he") || time(b) - time(a);
    if (order === "old") return time(a) - time(b);
    if (order === "unread" && isUnread(a) !== isUnread(b)) return Number(isUnread(b)) - Number(isUnread(a));
    return time(b) - time(a);
  });

  function open(row: AlertRow) {
    setOpened(current => current === row.key ? null : row.key);
    setQuery("");
    setStudentId("");
    setQuotaQuery(null);
    if (opened !== row.key && isUnread(row) && row.alertId && !markingRead) void markAlertRead(row.alertId);
  }

  return <SectionCard title="התראות" icon={<Bell className="size-5" aria-hidden="true" />}
    action={<button type="button" className={buttonClass} onClick={refresh}>רענן התראות</button>}>
    {error && <p role="alert" className="mb-3 text-red-700">{error}</p>}
    {notice && <p role="status" className="mb-3">{notice}</p>}
    <div className="mb-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        {readFilters.map(([key, label]) => <button key={key} type="button" aria-pressed={view === key}
          className={buttonClass + (view === key ? " bg-[#c6a778]/25" : "")}
          onClick={() => { setView(key); setOpened(null); }}>{label}</button>)}
      </div>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_1fr_1fr]">
        <input type="search" className={inputClass} aria-label="חיפוש התראות" placeholder="חיפוש לפי כותרת, שם או תעודת זהות"
          value={search} onChange={event => { setSearch(event.target.value); setOpened(null); }} />
        <select className={inputClass} aria-label="סוג התראה" value={kind}
          onChange={event => { setKind(event.target.value); setOpened(null); }}>
          <option value="">כל סוגי ההתראות</option>
          {alertKinds.filter(([key]) => !station || !["verification", "nedarim"].includes(key))
            .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select className={inputClass} aria-label="מיון התראות" value={order} onChange={event => setOrder(event.target.value)}>
          <option value="unread">לא נקראו תחילה</option>
          <option value="new">מהחדשות לישנות</option>
          <option value="old">מהישנות לחדשות</option>
          <option value="name">לפי שם הבחור</option>
        </select>
      </div>
    </div>
    {!alerts && !payments && !error && <p role="status">טוען התראות…</p>}
    {(alerts || payments) && !visible.length && <p>אין התראות מתאימות.</p>}
    <ul className="divide-y divide-[#c6a778]/50 overflow-hidden rounded-xl border border-[#c6a778]/70">
      {visible.map(row => <li key={row.key} className={isUnread(row) ? "bg-white text-[#46331c]" : "bg-[#c6a778]/10"}>
        <button type="button" aria-expanded={opened === row.key} disabled={Boolean(markingRead)} onClick={() => open(row)}
          className="grid w-full gap-x-4 gap-y-1 px-3 py-3 text-start sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_8rem]">
          <span className="truncate font-bold">{row.title}</span>
          <span className="truncate">{row.name || "ללא שם"}</span>
          <bdi>{row.studentId || "תעודת זהות חסרה"}</bdi>
        </button>
        {opened === row.key && <div className="space-y-3 border-t border-[#c6a778]/40 p-4">
          {row.at && Number.isFinite(Date.parse(row.at)) && <time dateTime={row.at}>
            {new Date(row.at).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" })}
          </time>}
          {row.body}
          {quotaQuery !== null && <QuotaStudentEditor pin={pin} station={station} initialQuery={quotaQuery}
            basis={alerts?.usageBasis ?? "credits"} monthLabel={alerts?.monthLabel ?? ""} />}
          <div className="flex flex-wrap gap-2">
            {row.alertId && <button type="button" className={buttonClass} disabled={Boolean(markingRead)} onClick={() => {
              if (row.alertId) void markAlertRead(row.alertId, false, !isUnread(row));
            }}>{isUnread(row) ? "סמן כנקראה" : "סמן כלא נקראה"}</button>}
            <button type="button" className={buttonClass} onClick={() => setOpened(null)}><X className="inline size-4" /> סגור</button>
          </div>
        </div>}
      </li>)}
    </ul>
  </SectionCard>;
}
