"use client";

import { useEffect, useState } from "react";
import { QUOTA_LABELS, type QuotaLimits, type QuotaSettings } from "@/lib/usage-quotas";

const kinds = ["scan", "proof"] as const;
const inputClass = "w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-slate-100";
const buttonClass = "rounded-lg border border-sky-400/30 bg-sky-900 px-4 py-2 font-bold text-sky-100 disabled:opacity-40";

export function QuotaTab({ pin }: { pin: string }) {
  const [settings, setSettings] = useState<QuotaSettings | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [thresholds, setThresholds] = useState({ scan: "", proof: "" });
  const [newId, setNewId] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  async function request(method: string, body?: QuotaSettings) {
    const response = await fetch("/api/usage-quotas", {
      method,
      headers: { "x-admin-pin": pin, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json() as { settings?: QuotaSettings; reportId?: string | null; error?: string };
    if (!response.ok) throw new Error(result.error || "הפעולה נכשלה.");
    return result;
  }

  useEffect(() => {
    let active = true;
    fetch("/api/usage-quotas", { headers: { "x-admin-pin": pin } })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (active) {
          setSettings(data.settings);
          setReportId(data.reportId ?? null);
          setThresholds({ scan: data.settings.alerts.scan.join(", "), proof: data.settings.alerts.proof.join(", ") });
        }
      })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [pin]);

  async function update(method: "PUT" | "POST") {
    if (!settings) return;
    setError("");
    setFeedback("");
    setBusy(true);
    try {
      const parse = (entry: string) => entry.split(/[,\s]+/).filter(Boolean).map((part) => Number(part));
      const data = await request(method, method === "PUT" ? {
        ...settings,
        alerts: { scan: parse(thresholds.scan), proof: parse(thresholds.proof) },
      } : undefined);
      if (data.settings) setSettings(data.settings);
      setReportId(data.reportId ?? null);
      setFeedback(method === "PUT" ? "המכסות נשמרו." : "שני דוחות השימוש עודכנו.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "הפעולה נכשלה.");
    } finally {
      setBusy(false);
    }
  }

  function limitFields(value: QuotaLimits, change: (limits: QuotaLimits) => void) {
    return (
      <div className="grid grid-cols-2 gap-3">
        {kinds.map((kind) => (
          <label key={kind}>
            {QUOTA_LABELS[kind]} · עמודים
            <input className={inputClass} type="number" min={0} max={10000000} step={1} value={value[kind]}
              onChange={(event) => change({ ...value, [kind]: Number(event.target.value) })} />
          </label>
        ))}
      </div>
    );
  }

  return (
    <section className="space-y-5 text-sm text-slate-200">
      <h3 className="text-xl font-bold text-white">מכסה והגבלות</h3>
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {feedback && <p role="status" className="text-emerald-300">{feedback}</p>}
      {!settings && !error && <p role="status">טוען הגדרות מכסה…</p>}
      {settings && (
        <>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.enabled}
              onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} />
            הפעל מעקב מכסה וחסימת שליחה בחריגה
          </label>
          <label className="block">
            קישור או מזהה של קובץ האקסל ב־Drive
            <input dir="ltr" className={inputClass} value={settings.sourceId}
              onChange={(event) => setSettings({ ...settings, sourceId: event.target.value })} />
          </label>
          <fieldset className="space-y-2"><legend className="font-bold">מכסה חודשית למוסד · לדוח</legend>
            {limitFields(settings.institution, (institution) => setSettings({ ...settings, institution }))}
          </fieldset>
          <fieldset className="space-y-2"><legend className="font-bold">מכסה חודשית לתלמיד · ברירת מחדל</legend>
            {limitFields(settings.personal, (personal) => setSettings({ ...settings, personal }))}
          </fieldset>
          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="mb-2 font-bold">ספי התראה באחוזים, מופרדים בפסיקים</legend>
            {kinds.map((kind) => <label key={kind}>{QUOTA_LABELS[kind]}
              <input dir="ltr" className={inputClass} value={thresholds[kind]}
                onChange={(event) => setThresholds({ ...thresholds, [kind]: event.target.value })} />
            </label>)}
          </fieldset>
          <fieldset className="space-y-3">
            <legend className="mb-2 font-bold">מכסות חריגות לפי תעודת זהות</legend>
            <div className="flex gap-2">
              <input dir="ltr" aria-label="תעודת זהות להחרגה" placeholder="תעודת זהות" inputMode="numeric" className={inputClass}
                value={newId} onChange={(event) => setNewId(event.target.value.replace(/\D/g, "").slice(0, 9))} />
              <button type="button" className={buttonClass} disabled={!/^\d{9}$/.test(newId) || Boolean(settings.overrides[newId])}
                onClick={() => {
                  setSettings({ ...settings, overrides: { ...settings.overrides, [newId]: { ...settings.personal, sourceName: "" } } });
                  setNewId("");
                }}>הוסף</button>
            </div>
            {Object.entries(settings.overrides).map(([id, limits]) => (
              <div key={id} className="space-y-2 rounded-xl border border-slate-700 p-3">
                <div className="flex items-center justify-between">
                  <span dir="ltr">{id}</span>
                  <button type="button" className="text-red-300" onClick={() => {
                    const overrides = { ...settings.overrides };
                    delete overrides[id];
                    setSettings({ ...settings, overrides });
                  }}>הסר החרגה</button>
                </div>
                {limitFields(limits, (override) => setSettings({
                  ...settings, overrides: { ...settings.overrides, [id]: { ...override, sourceName: limits.sourceName } },
                }))}
                <label className="block">שם כפי שמופיע בדוח, אם שונה מהשם במיפוי
                  <input className={inputClass} value={limits.sourceName} onChange={(event) => setSettings({
                    ...settings, overrides: { ...settings.overrides, [id]: { ...limits, sourceName: event.target.value } },
                  })} />
                </label>
              </div>
            ))}
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={buttonClass} disabled={busy} onClick={() => void update("PUT")}>שמור מכסות</button>
            <button type="button" className={buttonClass} disabled={busy || !settings.enabled} onClick={() => void update("POST")}>סנכרן דוחות עכשיו</button>
            {reportId && <a className="text-sky-300 underline" href={"https://docs.google.com/spreadsheets/d/" + reportId + "/edit"}
              target="_blank" rel="noreferrer">פתח דוח נפרד לשיתוף</a>}
          </div>
        </>
      )}
    </section>
  );
}
