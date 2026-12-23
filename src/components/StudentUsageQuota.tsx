"use client";

import { useEffect, useRef, useState } from "react";
import { CHARACTERS_PER_UNIT, type StudentQuota } from "@/lib/usage-quotas";
import { FxButton } from "./FxButton";
import { UnitTopUp } from "./UnitTopUp";
import { ScanModal } from "./ScanModal";

const numbers = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 3 });
const wholeNumbers = new Intl.NumberFormat("he-IL", { maximumFractionDigits: 0 });
const units = (characters: number) => numbers.format(characters / CHARACTERS_PER_UNIT);
const percentLabel = (percent: number | null) => percent === null
  ? "—"
  : numbers.format(Math.floor(percent * 100) / 100) + "%";

export function StudentUsageQuota({ studentId, submitting, refreshRevision, onScanOverage, initialQuota, pauseDialogs }: {
  studentId: string;
  submitting: boolean;
  refreshRevision: number;
  onScanOverage?: (month: string) => void;
  initialQuota: StudentQuota | null;
  pauseDialogs: boolean;
}) {
  const [quota, setQuota] = useState<StudentQuota | null>(initialQuota);
  const preloaded = useRef(initialQuota);
  const [unavailable, setUnavailable] = useState(false);
  const [dismissedSummary, setDismissedSummary] = useState(false);
  const [showTopUp, setShowTopUp] = useState(false);
  const [details, setDetails] = useState(false);
  const shownOverage = useRef<string | null>(null);
  const [notice, setNotice] = useState<{ key: string; thresholds: number[] } | null>(null);

  useEffect(() => {
    if (submitting) return;
    const controller = new AbortController();
    const initial = preloaded.current;
    const load = initial ? Promise.resolve(initial) : fetch("/api/usage-quotas", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId }), signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error("Usage quota unavailable");
      return await response.json() as StudentQuota;
    });
    load.then(current => {
      if (controller.signal.aborted) return;
      preloaded.current = null;
      setUnavailable(false);
      setQuota(current);
      if (!current.enabled || !("balance" in current)) {
        setNotice(null);
        return;
      }
      if (current.scanOverageMonth && onScanOverage) {
        setNotice(null);
        setDismissedSummary(true);
        if (shownOverage.current !== current.scanOverageMonth) {
          shownOverage.current = current.scanOverageMonth;
          onScanOverage(current.scanOverageMonth);
        }
        return;
      }
      const { alerts, percent, reached } = current.balance;
      const key = ["kitvei-daat-character-alerts", current.usageBasis ?? "characters", current.month, studentId].join(":");
      let seen: number[] = [];
      try {
        const saved: unknown = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(saved)) seen = saved;
      } catch { /* The session summary still shows the current balance. */ }
      const thresholds = [...new Set([...alerts, 100])].filter((threshold) =>
        (threshold === 100 ? reached : percent !== null && percent >= threshold) && !seen.includes(threshold));
      setNotice(thresholds.length ? { key, thresholds: [...seen, ...thresholds] } : null);
    }).catch(() => {
      if (!controller.signal.aborted) setUnavailable(true);
    });
    return () => controller.abort();
  }, [studentId, submitting, refreshRevision, onScanOverage]);

  function dismiss() {
    setDismissedSummary(true);
    if (notice) {
      try { localStorage.setItem(notice.key, JSON.stringify(notice.thresholds)); } catch { /* The next login can show the alert again. */ }
    }
    setNotice(null);
  }

  if (unavailable) return <span role="status" className="text-xs text-amber-200">יתרת המכסה לא עודכנה</span>;
  if (!quota?.enabled) return null;
  if ("pendingAssociation" in quota) return <span className="text-xs text-amber-200">ממתין לשיוך שם בדוח השימוש</span>;
  const { used, limit, remaining, percent, reached } = quota.balance;
  const unit = "יחידות";
  const detailValue = (value: number) => units(value) + " יחידות · " + wholeNumbers.format(value) + " תווים";
  const label = percentLabel(percent);
  const summary = !dismissedSummary || Boolean(notice);
  const topUpButton = (
    <FxButton variant="gold" shimmer={false} className="mt-4 px-3 py-2 text-xs"
      onClick={() => setShowTopUp(true)}>הטענת יחידות נוספות</FxButton>
  );
  if (showTopUp && !pauseDialogs) return <UnitTopUp onClose={() => setShowTopUp(false)} />;
  const meterColor = reached ? "#f87171" : "#7dd3fc";
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setDetails(true)}
        className={"mt-2 inline-flex items-center gap-3 rounded-lg border px-3 py-1 text-sm font-bold " +
          (reached ? "border-red-400 bg-red-950 text-red-100 shadow-[0_0_14px_#ef444480]" : "border-sky-400/30 bg-slate-900 text-sky-100")}>
        <span>נוצלו {units(used)} מתוך {units(limit)} {unit}</span>
        <span className="inline-grid h-14 w-14 shrink-0 place-items-center rounded-full p-[3px]"
          style={{ background: `conic-gradient(${meterColor} ${reached ? 100 : percent ?? 0}%, var(--pearl-edge) 0)` }}>
          <span className="grid h-full w-full place-items-center rounded-full bg-slate-950 text-[11px] leading-none" dir="ltr">{label}</span>
        </span>
      </button>
      {summary && !pauseDialogs && (
        <ScanModal title={reached ? "הגעת למכסה החודשית" : "המכסה החודשית שלך"} onClose={dismiss}>
          <div className="mt-4 space-y-2">
            <p>נוצלו {units(used)} מתוך {units(limit)} {unit}</p>
            <p>נותרו {units(remaining)} {unit}</p>
            <p>אחוז ניצול <b dir="ltr">{label}</b></p>
            {reached && !quota.scanOverageMonth && <p role="alert" className="font-bold text-red-300">אפשר להמשיך לשלוח. מנהל המערכת יקבל התראה על החריגה אם הוגדרו נמענים.</p>}
            {topUpButton}
          </div>
        </ScanModal>
      )}
      {!summary && details && !pauseDialogs && (
        <ScanModal title="פירוט המכסה" onClose={() => setDetails(false)}>
          <dl className="mt-4 grid grid-cols-2 gap-2">
            <dt>מכסה חודשית</dt><dd>{detailValue(limit)}</dd>
            <dt>נוצלו</dt><dd>{detailValue(used)}</dd>
            <dt>נותרו</dt><dd>{detailValue(remaining)}</dd>
            {used > limit && <><dt className="text-red-300">חריגה</dt><dd className="text-red-300">{detailValue(used - limit)}</dd></>}
          </dl>
          <p className="mt-3 text-xs text-slate-300">יחידה אחת שווה 1,000 תווים.</p>
          {topUpButton}
        </ScanModal>
      )}
    </>
  );
}
