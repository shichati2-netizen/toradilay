"use client";

import { useEffect, useState } from "react";
import { managementHeaders } from "@/lib/client/api";
import { inputClass } from "./ui";

const actions = {
  sent: "שליחה לתמלול",
  "hi-sichosi-sent": "שליחה להיא שיחתי",
  received: "קליטת תוצאת תמלול",
  purchase: "רישום רכישת קרדיטים",
  quota: "עדכון מכסה אישית",
  settings: "עדכון הגדרות מכסה",
  reset: "איפוס שימוש",
  "scan-overage-declaration": "הצהרה על רכישת יחידות",
  "scan-overage-review": "בדיקת הצהרת תשלום",
  "provider-charge": "חיוב עבודה מספק התמלול",
  "provider-action": "פעולה בדוח התמלול",
};

type Journal = {
  month: string;
  months: { key: string; label: string }[];
  summary: { sent: number; received: number; creditPurchases: number; credits: number; quotaChanges: number; unitsAdded: number; resets: number; providerJobs?: number; providerCredits?: number };
  total: number;
  entries: {
    id: string; at: string; transcriptAt?: string; kind: keyof typeof actions; studentId: string; studentName?: string; detail: string;
    credits: number | null; units: number | null;
  }[];
};

const pageSize = 50;
const number = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 3 });
const date = new Intl.DateTimeFormat("he-IL", {
  calendar: "hebrew", timeZone: "Asia/Jerusalem", day: "numeric", month: "long", year: "numeric",
  hour: "2-digit", minute: "2-digit",
});
function formatDate(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "—" : date.format(parsed);
}
const button = "rounded-lg border border-white/15 px-3 py-2 text-sm font-bold hover:bg-white/10 disabled:opacity-40";

export function AccountsJournalTab({ pin, station }: { pin: string; station: boolean }) {
  const [result, setResult] = useState<Journal | null>(null);
  const [month, setMonth] = useState("");
  const [offset, setOffset] = useState(0);
  const [kind, setKind] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ view: "accounts-journal", month, offset: String(offset), kind, q: search });
    fetch(`/api/usage-quotas?${params}`, {
      headers: managementHeaders(pin, station), cache: "no-store", signal: controller.signal,
    }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "טעינת היומן נכשלה.");
      if (!controller.signal.aborted) setResult(data as Journal);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "טעינת היומן נכשלה.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [pin, station, month, offset, version, kind, search]);

  function startLoading() {
    setError("");
    setLoading(true);
  }

  const summary = result?.summary;
  const totals = summary ? [
    ["שליחות לתמלול", summary.sent],
    ["קובצי תמלול שהתקבלו", summary.received],
    ["רישומי רכישה ועדכון", summary.creditPurchases],
    ["שינוי בקרדיטים שנרכשו", summary.credits],
    ["יחידות שנוספו למכסות", summary.unitsAdded],
    ["שינויי מכסות", summary.quotaChanges],
    ["איפוסי שימוש", summary.resets],
    ...(summary.providerJobs ? [
      ["עבודות שחויבו אצל הספק", summary.providerJobs],
      ["קרדיטים שחויבו אצל הספק", summary.providerCredits ?? 0],
    ] as const : []),
  ] as const : [];

  return (
    <section className="space-y-4" aria-busy={loading}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-black">יומן פעולות</h3>
          <p className="text-sm text-slate-400">פעולות שנרשמו מאז הפעלת היומן. נתוני חיוב ויתרת קרדיטים מופיעים בדוח המכסות.</p>
        </div>
        <div className="flex items-end gap-2">
          {result && (
            <label className="grid gap-1 text-sm">
              חודש עברי
              <select className={inputClass} value={month || result.month} disabled={loading} onChange={(event) => {
                startLoading();
                setMonth(event.target.value);
                setOffset(0);
              }}>
                {result.months.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          )}
          <button className={button} type="button" disabled={loading} onClick={() => {
            startLoading();
            setOffset(0);
            setVersion((current) => current + 1);
          }}>רענן</button>
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        const value = query.trim();
        if (value === search && offset === 0) return;
        startLoading();
        setSearch(value);
        setOffset(0);
      }}>
        <label className="grid gap-1 text-sm">
          סוג פעולה
          <select className={inputClass} value={kind} onChange={(event) => {
            startLoading();
            setKind(event.target.value);
            setOffset(0);
          }}>
            <option value="">כל הפעולות</option>
            {Object.entries(actions).filter(([key]) => !key.startsWith("scan-overage-")).map(([value, label]) =>
              <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="grid grow gap-1 text-sm">
          חיפוש ביומן
          <input className={inputClass} type="search" value={query} maxLength={120}
            placeholder="שם תלמיד, תעודת זהות או פירוט פעולה" onChange={(event) => setQuery(event.target.value)} />
        </label>
        <button className={button} type="submit">חפש</button>
        {(kind || query || search) && <button className={button} type="button" onClick={() => {
          if (kind || search) {
            startLoading();
            setOffset(0);
          }
          setKind("");
          setQuery("");
          setSearch("");
        }}>נקה חיפוש וסינון</button>}
      </form>

      {loading && <p role="status" className="text-sm">טוען את יומן הפעולות…</p>}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {result && !loading && !error && <>
        <dl className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
          {totals.map(([label, total]) => (
            <div key={label} className="rounded-xl border border-white/15 px-3 py-2">
              <dt className="text-xs text-slate-400">{label}</dt>
              <dd className="mt-1 text-lg font-black tabular-nums">{number.format(total)}</dd>
            </div>
          ))}
        </dl>
        {!result.entries.length ? <p className="text-sm">{kind || search ? "לא נמצאו פעולות התואמות לחיפוש ולסינון." : "אין פעולות מתועדות בחודש זה."}</p> : (
          <div className="overflow-x-auto rounded-xl border border-white/15">
            <table className="w-full min-w-[40rem] text-right text-sm">
              <thead className="bg-white/10">
                <tr>{["מועד", "פעולה", "שם תלמיד", "תעודת זהות", "פירוט", "קרדיטים", "יחידות"].map((label) => (
                  <th className="whitespace-nowrap px-3 py-2" key={label} scope="col">{label}</th>
                ))}</tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {result.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="whitespace-nowrap px-3 py-2">
                      {formatDate(entry.at)}
                      {entry.transcriptAt && <div className="text-xs text-slate-400">תומלל ב־{formatDate(entry.transcriptAt)}</div>}
                    </td>
                    <td className="px-3 py-2 font-bold">{actions[entry.kind] || entry.kind}</td>
                    <td className="px-3 py-2">{entry.studentName || "—"}</td>
                    <td className="px-3 py-2 tabular-nums">{entry.studentId || "—"}</td>
                    <td className="px-3 py-2">{entry.detail}</td>
                    <td className="px-3 py-2 tabular-nums">{entry.credits === null ? "—" : number.format(entry.credits)}</td>
                    <td className="px-3 py-2 tabular-nums">{entry.units === null ? "—" : number.format(entry.units)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {result.total > pageSize && (
          <div className="flex items-center justify-between gap-2 text-sm">
            <button type="button" className={button} disabled={offset === 0} onClick={() => {
              startLoading();
              setOffset(offset - pageSize);
            }}>הקודם</button>
            <span>{offset + 1}–{offset + result.entries.length} מתוך {result.total}</span>
            <button type="button" className={button} disabled={offset + pageSize >= result.total} onClick={() => {
              startLoading();
              setOffset(offset + pageSize);
            }}>הבא</button>
          </div>
        )}
      </>}
    </section>
  );
}
