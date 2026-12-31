"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Bell, X } from "lucide-react";
import type { RegisteredStudent } from "@/lib/types";
import { CHARACTERS_PER_UNIT, type QuotaAlerts } from "@/lib/usage-quotas";
import { fetchRegisteredStudents, managementHeaders, updateRegisteredStudent } from "@/lib/client/api";
import { ScanModal } from "../ScanModal";
import { useBackgroundSettingsSave } from "./settings-save";
import { SectionCard, inputClass } from "./ui";

const buttonClass = "rounded-lg border border-white/15 px-3 py-2 text-sm font-bold text-slate-100 hover:bg-white/10 active:scale-[0.97] disabled:opacity-40";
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
  installments: string; estimatedUnits: number | null; suggestedStudentId?: string; suggestedStudentName?: string; detail: string; sourceAvailable: boolean; canAssign?: boolean; assigned?: boolean; sourceRevision?: string;
};
type AlertHistory = ReadState & { title: string; at: string; status: string; monthLabel: string;
  name: string; studentId: string; units: string; details?: Partial<NedarimVerification & NedarimPayment> & { used?: number; limit?: number; monthLabel?: string } };
type AlertRow = ReadState & { key: string; kind: string; title: string; name: string; studentId: string; at?: string; body: ReactNode; historyStatus?: string; suggestedStudentId?: string; actions?: ReactNode; operationKey?: string };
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
  const [topupDetails, setTopupDetails] = useState<AlertHistory | null>(null);
  const [nedarimMode, setNedarimMode] = useState<"ידני" | "אוטומטי" | null>(null);
  const operations = useRef(new Set<string>());
  const [pendingOperations, setPendingOperations] = useState<string[]>([]);
  const readWrites = useRef(new Map<string, symbol>());
  const [history, setHistory] = useState<AlertHistory[]>([]);
  const [view, setView] = useState<(typeof readFilters)[number][0]>("all");
  const [kind, setKind] = useState("");
  const [order, setOrder] = useState("unread");
  const [search, setSearch] = useState("");
  const [approval, setApproval] = useState<NedarimPayment | null>(null);
  const [chooseAnother, setChooseAnother] = useState(false);
  const [opened, setOpened] = useState<string | null>(null);
  const [readOverrides, setReadOverrides] = useState<Record<string, boolean>>({});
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
            setNedarimMode(data.nedarimMode === "אוטומטי" || data.nedarimMode === "ידני" ? data.nedarimMode : null);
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
    setError("");
    setVersion((value) => value + 1);
  }

  async function writeAlert<T>(body: Record<string, unknown>, validate: (result: T) => boolean, failure: string) {
    const response = await fetch("/api/usage-quotas", {
      method: "PATCH",
      headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok || !validate(result)) throw new Error(result.error || failure);
    return result as T;
  }

  async function runOperation(key: string, action: () => Promise<void>) {
    if (operations.current.has(key)) return;
    operations.current.add(key);
    setPendingOperations(current => [...current, key]);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "העדכון נכשל.");
    } finally {
      operations.current.delete(key);
      setPendingOperations(current => current.filter(item => item !== key));
    }
  }

  async function markAlertRead(alertId: string, handled = false, unread = false) {
    const write = Symbol(alertId);
    readWrites.current.set(alertId, write);
    setReadOverrides(current => ({ ...current, [alertId]: unread }));
    try {
      const result = await runSave("", () => writeAlert<{ alertCount: number }>({
        action: "read-alert", alertId, handled, unread,
      }, data => typeof data.alertCount === "number", "סימון הקריאה נכשל."));
      onAlertCount(result.alertCount);
    } catch (reason) {
      if (readWrites.current.get(alertId) === write) {
        setReadOverrides(current => {
          const next = { ...current };
          delete next[alertId];
          return next;
        });
        refresh();
        setError(reason instanceof Error ? reason.message : "סימון הקריאה נכשל.");
      }
    } finally {
      if (readWrites.current.get(alertId) === write) readWrites.current.delete(alertId);
    }
  }

  async function approveNedarim(payment: NedarimPayment, targetStudentId: string) {
    const units = Number(nedarimUnits[payment.transaction] ?? payment.units);
    if (!/^\d{9}$/.test(targetStudentId) || !Number.isSafeInteger(units) || units < 1 || units > 10_000_000) return;
    await runOperation("nedarim:" + payment.transaction, async () => {
      const result = await runSave("המכסה עודכנה", () => writeAlert<{ creditedUnits: number; studentName?: string }>({
        action: "approve-nedarim", transaction: payment.transaction, studentId: payment.studentId,
        expectedCents: payment.cents, units, targetStudentId, confirm: true,
      }, data => Number.isSafeInteger(data.creditedUnits) && data.creditedUnits > 0, "זיכוי התשלום לא הושלם."),
      data => `${format.format(data.creditedUnits)} יחידות נוספו למכסה של ${data.studentName || payment.name}.`);
      setNedarimPayments(current => current.filter(row => row.transaction !== payment.transaction));
      setNotice(`${format.format(result.creditedUnits)} יחידות נוספו למכסה של ${result.studentName || payment.name}.`);
      setApproval(null);
      refresh();
    });
  }

  async function assignNedarim(payment: NedarimVerification, selectedId: string) {
    if (!payment.canAssign || !payment.sourceRevision || !nedarimMode || !selectedId || payment.cents === null) return;
    await runOperation("nedarim:" + payment.transaction, async () => {
      const result = await runSave("העסקה שויכה לתלמיד", () => writeAlert<{
        ok: boolean; pendingPayment: NedarimPayment | null; creditedUnits: number; studentName: string; creditError?: string;
      }>({
        action: "assign-nedarim", transaction: payment.transaction, studentId: selectedId,
        expectedCents: payment.cents, expectedMode: nedarimMode, sourceRevision: payment.sourceRevision, confirm: true,
      }, data => data.ok === true && Number.isSafeInteger(data.creditedUnits), "שיוך העסקה נכשל."),
      data => data.creditError || (data.creditedUnits ? `${format.format(data.creditedUnits)} יחידות נוספו למכסה של ${data.studentName}.` : data.studentName));
      if (!result.creditError) {
        setNedarimVerification(current => current.filter(row => row.transaction !== payment.transaction));
        const pending = result.pendingPayment;
        if (pending) setNedarimPayments(current => [pending, ...current.filter(row => row.transaction !== pending.transaction)]);
      }
      refresh();
      if (result.creditError) setError(`העסקה שויכה ל${result.studentName}. הזיכוי ממתין. ${result.creditError}`);
      else if (result.creditedUnits) setNotice(`${format.format(result.creditedUnits)} יחידות נוספו למכסה של ${result.studentName}.`);
      else setNotice(`העסקה שויכה ל${result.studentName} וממתינה לעדכון המכסה.`);
    });
  }

  async function reviewPayment(payment: PaymentDeclaration, block: boolean) {
    await runOperation("payment:" + payment.id, async () => {
      const result = await runSave(block ? "שליחת סריקות והגהות נחסמה לתלמיד." : "ההצהרה סומנה כנבדקה.", () =>
        writeAlert<{ resolved?: string }>({ action: "review-payment", id: payment.id, block },
          data => Boolean(data.resolved), "עדכון ההתראה נכשל."));
      setNotice(result.resolved === "blocked" ? "שליחת סריקות והגהות נחסמה לתלמיד." : "ההצהרה סומנה כנבדקה.");
      setPayments(current => current?.filter(entry => entry.id !== payment.id) ?? null);
      refresh();
    });
  }

  async function setBlock(student: RegisteredStudent, blocked: boolean, alertId?: string) {
    const success = blocked ? "שליחת סריקות והגהות נחסמה לתלמיד." : "חסימת השליחה הוסרה.";
    const failure = blocked ? "חסימת התלמיד נכשלה." : "ביטול החסימה נכשל.";
    await runOperation("student:" + student.id, async () => {
      await runSave(success, async () => {
        const result = await updateRegisteredStudent(pin, station, student, { ...student, blocked });
        if (!result.success) throw new Error(result.error || failure);
      });
      setStudents(current => current.map(row => row.id === student.id ? { ...row, blocked } : row));
      setNotice(success);
      if (alertId) void markAlertRead(alertId, true);
    });
  }

  async function link(row: Unlinked) {
    await runOperation("unlinked:" + alertKey(row), async () => {
      const result = await runSave("השיוך לתלמיד נשמר", () => writeAlert<{ synced: boolean }>({
        action: "link-student", sourceName: row.name, month: row.month, studentId,
      }, data => typeof data.synced === "boolean", "שמירת השיוך נכשלה."));
      setNotice(result.synced ? "השיוך נשמר והדוח עודכן." : "השיוך נשמר. הדוח יתעדכן בסנכרון הבא.");
      setAlerts(current => current && ({ ...current, unlinked: current.unlinked.filter(item => alertKey(item) !== alertKey(row)) }));
      refresh();
    });
  }

  const studentsById = new Map(students.map((student) => [student.id, student]));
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
    ...nedarimVerification.map(payment => {
      const formId = `assign-nedarim-${payment.transaction}`;
      const selectedId = payment.assigned ? payment.studentId : studentId;
      return {
        ...payment, key: payment.alertId || "verification:" + payment.transaction, kind: "verification",
        title: "עסקה טעונת אימות", name: payment.name || payment.payerName, operationKey: "nedarim:" + payment.transaction,
        body: <>{verificationDetails(payment)}
          {payment.canAssign && !payment.assigned && nedarimMode && <form id={formId} className="space-y-2"
            onSubmit={event => { event.preventDefault(); void assignNedarim(payment, selectedId); }}>
            {payment.suggestedStudentName && <p>הצעת שיוך מההערות: {payment.suggestedStudentName} · <bdi>{payment.suggestedStudentId}</bdi></p>}
              <input aria-label="חיפוש תלמיד לשיוך העסקה" placeholder="חיפוש לפי שם או תעודת זהות" className={inputClass}
                value={query} onChange={event => { setQuery(event.target.value); setStudentId(""); }} />
              <select aria-label="תלמיד לשיוך העסקה" className={inputClass} required value={studentId}
                onChange={event => setStudentId(event.target.value)}>
                <option value="">בחר תלמיד</option>
                {matches.map(({ id, fullName }, index) => <option key={id + ":" + index} value={id}>{fullName} · {id}</option>)}
              </select>
          </form>}
          {payment.assigned && <p>העסקה שויכה ל{payment.name || payment.studentId}.</p>}
        </>,
        actions: payment.canAssign && !payment.assigned && nedarimMode && <button type="submit" form={formId} className={buttonClass} disabled={!selectedId}>
          שייך תלמיד
        </button>,
      };
    }),
    ...nedarimPayments.map(payment => ({
      ...payment, key: payment.alertId || "nedarim:" + payment.transaction, kind: "nedarim",
      title: "תשלום נדרים ממתין לאישור", operationKey: "nedarim:" + payment.transaction,
      body: <p>{shekels.format(payment.cents / 100)} · {format.format(payment.units)} יחידות לפי ₪1.80 ליחידה</p>,
      actions: <button type="button" className={buttonClass} onClick={() => {
        setQuery(""); setStudentId(""); setChooseAnother(false); setApproval(payment);
      }}>עדכן מכסה</button>,
    })),
    ...(payments ?? []).map(payment => ({
      ...payment, key: payment.alertId || "payment:" + payment.id, kind: "payment", title: "הצהרה על רכישת יחידות",
      operationKey: "payment:" + payment.id,
      body: <p>התלמיד הצהיר על רכישת יחידות בנדרים פלוס.</p>,
      actions: <>
        <button type="button" className={buttonClass} onClick={() => void reviewPayment(payment, false)}>סמן כנבדק</button>
        <button type="button" className={buttonClass} onClick={() => {
          const student = studentsById.get(payment.studentId);
          if (student?.blocked) void setBlock(student, false, payment.alertId);
          else void reviewPayment(payment, true);
        }}>{studentsById.get(payment.studentId)?.blocked ? "בטל חסימה" : "חסום שליחה"}</button>
      </>,
    })),
    ...(alerts?.overages ?? []).map(row => {
      const student = studentsById.get(row.id);
      return { ...row, key: row.alertId || "quota:" + row.id, kind: "quota", title: "חריגה מהמכסה",
        name: student?.fullName || row.name, studentId: row.id, operationKey: "student:" + row.id,
        body: <p>{alerts?.monthLabel} · נוצלו {amount(row.used)} מתוך {amount(row.limit)} {unit}</p>,
        actions: <button type="button" className={buttonClass} disabled={!student}
          onClick={() => student && void setBlock(student, !student.blocked, row.alertId)}>
          {student?.blocked ? "בטל חסימה" : "חסום שליחה"}</button> };
    }),
    ...(alerts?.unlinked ?? []).map(row => ({
      ...row, key: row.alertId || "unlinked:" + alertKey(row), kind: "unlinked",
      title: "שימוש שטרם שויך", studentId: "", operationKey: "unlinked:" + alertKey(row),
      body: <><p>{row.monthLabel} · {amount(row.used)} {unit}</p>
        {row.duplicate ? <p>כפילות בדוח המקור</p> : (
          <form id="link-unassigned-usage" className="grid gap-2" onSubmit={event => { event.preventDefault(); if (studentId) void link(row); }}>
            <input aria-label="חיפוש תלמיד לשיוך" placeholder="חיפוש לפי שם או תעודת זהות" className={inputClass}
              value={query} onChange={event => { setQuery(event.target.value); setStudentId(""); }} />
            <select aria-label="תלמיד לשיוך" className={inputClass} required value={studentId} onChange={event => setStudentId(event.target.value)}>
              <option value="">בחר תלמיד</option>
              {matches.map(({ id, fullName }, index) => <option key={id + ":" + index} value={id}>{fullName} · {id}</option>)}
            </select>
          </form>
        )}
      </>,
      actions: !row.duplicate && <button type="submit" form="link-unassigned-usage" className={buttonClass} disabled={!studentId}>שמור שיוך</button>,
    })),
  ];
  const activeIds = new Set(items.flatMap(item => item.alertId ? [item.alertId] : []));
  for (const item of history) {
    if (!item.alertId || activeIds.has(item.alertId)) continue;
    const verifiedTopup = item.title === "הטענה נקלטה";
    const kind = item.title === "עסקת נדרים טעונה אימות" ? "verification" : (verifiedTopup || item.title.includes("נדרים")) ? "nedarim" :
      item.title === "הצהרת תשלום" ? "payment" : item.title === "חריגה מהמכסה" ? "quota" : "unlinked";
    const details = item.details;
    items.push({ ...item, unread: item.unread === true, key: item.alertId, kind, historyStatus: item.status, body: <>
      <p>{item.status} · {item.monthLabel}</p>
      {kind === "verification" && details && verificationDetails(details)}
      {kind === "nedarim" && details && typeof details.cents === "number" && <p>{shekels.format(details.cents / 100)} · {details.units} יחידות</p>}
      {item.units && <p>נוצלו {item.units} יחידות{typeof details?.limit === "number" ? " מתוך " + amount(details.limit) : ""}</p>}
    </>, actions: verifiedTopup && details?.transaction ? <button type="button" className={buttonClass}
      onClick={() => setTopupDetails(item)}>פרטי העסקה</button> : undefined });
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
    setStudentId(row.suggestedStudentId || "");
    if (opened !== row.key && isUnread(row) && row.alertId) void markAlertRead(row.alertId);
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
        <button type="button" aria-expanded={opened === row.key} onClick={() => open(row)}
          className="grid w-full gap-x-4 gap-y-1 px-3 py-3 text-start sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_8rem]">
          <span className="min-w-0">
            <span className="block truncate font-bold">{row.title}</span>
            {row.historyStatus && !isUnread(row) && <span className="text-xs">{row.historyStatus || "נקראה"}</span>}
          </span>
          <span className="truncate">{row.name || "ללא שם"}</span>
          <bdi>{row.studentId || "תעודת זהות חסרה"}</bdi>
        </button>
        {opened === row.key && <div className="space-y-3 border-t border-[#c6a778]/40 p-4">
          {row.at && Number.isFinite(Date.parse(row.at)) && <time dateTime={row.at}>
            {new Date(row.at).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" })}
          </time>}
          {row.body}
          {row.operationKey && pendingOperations.includes(row.operationKey) && <p role="status" className="text-sm">העדכון מתבצע ברקע…</p>}
          <div className="flex flex-nowrap gap-2 overflow-x-auto whitespace-nowrap [&>button]:shrink-0">
            {row.actions}
            {row.alertId && <button type="button" className={buttonClass} onClick={() => {
              if (row.alertId) void markAlertRead(row.alertId, false, !isUnread(row));
            }}>{isUnread(row) ? "סמן כנקראה" : "סמן כלא נקראה"}</button>}
            <button type="button" className={buttonClass} onClick={() => setOpened(null)}><X className="inline size-4" /> סגור</button>
          </div>
        </div>}
      </li>)}
    </ul>
    {topupDetails && <ScanModal wide title="פרטי העסקה" onClose={() => setTopupDetails(null)}>
      <dl className="mt-4 grid grid-cols-2 gap-2 text-sm">
        <dt>תלמיד</dt><dd>{topupDetails.name} · <bdi>{topupDetails.studentId}</bdi></dd>
        <dt>מספר עסקה</dt><dd>{topupDetails.details?.transaction}</dd>
        <dt>מועד העסקה</dt><dd>{topupDetails.details?.date}</dd>
        <dt>סכום</dt><dd>{typeof topupDetails.details?.cents === "number" ? shekels.format(topupDetails.details.cents / 100) : "—"}</dd>
        <dt>יחידות שזוכו</dt><dd>{topupDetails.details?.units}</dd>
        <dt>מספר אישור</dt><dd>{topupDetails.details?.confirmation}</dd>
        <dt>קטגוריה</dt><dd>{topupDetails.details?.category}</dd>
      </dl>
    </ScanModal>}
    {approval && <ScanModal wide title="אישור שיוך ועדכון מכסה" onClose={() => setApproval(null)}>
      <form className="mt-4 space-y-3" onSubmit={event => {
        event.preventDefault();
        void approveNedarim(approval, chooseAnother ? studentId : approval.studentId);
      }}>
        <p>{shekels.format(approval.cents / 100)} · התלמיד המשויך: {approval.name} · <bdi>{approval.studentId}</bdi></p>
        <label className="block">יחידות להוספה
          <input type="number" min="1" max="10000000" step="1" required dir="ltr" className={inputClass}
            value={nedarimUnits[approval.transaction] ?? String(approval.units)}
            onChange={event => setNedarimUnits(current => ({ ...current, [approval.transaction]: event.target.value }))} />
        </label>
        {chooseAnother && <fieldset className="space-y-2">
          <legend>שיוך לתלמיד אחר</legend>
          <input aria-label="חיפוש תלמיד אחר" placeholder="שם או תעודת זהות" className={inputClass}
            value={query} onChange={event => { setQuery(event.target.value); setStudentId(""); }} />
          <select className={inputClass} aria-label="תלמיד אחר לשיוך" required value={studentId} onChange={event => setStudentId(event.target.value)}>
            <option value="">בחר תלמיד</option>
            {matches.filter(student => student.id !== approval.studentId).map(student =>
              <option key={student.id} value={student.id}>{student.fullName} · {student.id}</option>)}
          </select>
        </fieldset>}
        {error && <p role="alert" className="text-red-300">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={buttonClass} disabled={chooseAnother && !studentId}>
            {chooseAnother ? "שייך לתלמיד שנבחר ועדכן מכסה" : "אשר לתלמיד זה ועדכן מכסה"}
          </button>
          <button type="button" className={buttonClass} onClick={() => { setChooseAnother(!chooseAnother); setError(""); }}>
            {chooseAnother ? "חזרה לתלמיד המשויך" : "שייך לתלמיד אחר"}
          </button>
        </div>
      </form>
    </ScanModal>}
  </SectionCard>;
}
