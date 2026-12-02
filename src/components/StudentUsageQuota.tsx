"use client";

import { useEffect, useState } from "react";
import { QUOTA_LABELS, type QuotaKind, type StudentQuota } from "@/lib/usage-quotas";
import { FxButton } from "./FxButton";
import { ScanModal } from "./ScanModal";

const kinds = ["scan", "proof"] as const;
type Notice = { kind: QuotaKind; percent: number; storageKey: string; thresholds: number[] };

export function useStudentUsageQuota(studentId: string, submitting: boolean) {
  const [quota, setQuota] = useState<StudentQuota | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);

  useEffect(() => {
    if (submitting) return;
    const controller = new AbortController();
    fetch("/api/usage-quotas", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId }), signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error("Usage quota unavailable");
      const current = await response.json() as StudentQuota;
      if (controller.signal.aborted) return;
      setUnavailable(false);
      setQuota(current);
      if (!current.enabled || !("month" in current)) return;
      const reached = kinds.flatMap((kind) => {
        const { alerts, percent } = current[kind];
        const storageKey = ["kitvei-daat-usage-alerts", current.month, studentId, kind].join(":");
        let seen: number[] = [];
        try {
          const saved: unknown = JSON.parse(localStorage.getItem(storageKey) || "[]");
          if (Array.isArray(saved)) seen = saved;
        } catch { /* retry notice when storage is unavailable */ }
        const thresholds = alerts.filter((threshold) => threshold <= percent && !seen.includes(threshold));
        return thresholds.length ? [{ kind, percent, storageKey, thresholds: [...seen, ...thresholds] }] : [];
      });
      setNotices(reached);
    }).catch(() => {
      if (!controller.signal.aborted) setUnavailable(true);
    });
    return () => controller.abort();
  }, [studentId, submitting]);

  function dismiss() {
    for (const notice of notices) {
      try { localStorage.setItem(notice.storageKey, JSON.stringify(notice.thresholds)); } catch { /* kiosk storage may be unavailable */ }
    }
    setNotices([]);
  }

  return { quota, unavailable, notices, dismiss };
}

export function StudentUsageQuota({ usage }: { usage: ReturnType<typeof useStudentUsageQuota> }) {
  const { quota, unavailable, notices, dismiss } = usage;
  if (unavailable) return <span role="status" className="text-xs text-amber-200">יתרות המכסה לא עודכנו</span>;
  if (!quota?.enabled) return null;
  if ("pendingAssociation" in quota) return <span className="text-xs text-amber-200">ממתין לשיוך שם בדוח השימוש</span>;
  return (
    <>
      <div className="flex flex-wrap gap-2" aria-label="יתרת מכסות עמודים">
        {kinds.map((kind) => (
          <span key={kind} className={"rounded-lg border px-2 py-1 text-xs " +
            (quota[kind].remaining === 0 ? "border-red-400/50 text-red-200" : "border-sky-400/25 text-sky-100")}>
            {QUOTA_LABELS[kind]} · {quota[kind].remaining.toLocaleString("he-IL")} עמודים נותרו
          </span>
        ))}
      </div>
      {notices.length > 0 && (
        <ScanModal title="תזכורת מכסה" onClose={dismiss}>
          <div className="space-y-3">
            {notices.map(({ kind, percent }) => (
              <p key={kind} className="text-slate-100">להזכירך! מימשת עד היום {percent}% ממכסת {QUOTA_LABELS[kind]}.</p>
            ))}
            <FxButton variant="navy" onClick={dismiss}>הבנתי</FxButton>
          </div>
        </ScanModal>
      )}
    </>
  );
}
