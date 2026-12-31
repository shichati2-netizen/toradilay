"use client";

import { useEffect, useRef, useState } from "react";
import { type QuotaSettings, type QuotaUsageBasis } from "@/lib/usage-quotas";
import { managementHeaders } from "@/lib/client/api";
import { Mail } from "lucide-react";
import { NedarimCreditSettings } from "./NedarimCreditSettings";
import { QuotaStudentEditor } from "./QuotaStudentEditor";
import { useBackgroundSettingsSave } from "./settings-save";

const inputClass = "w-full rounded-lg border border-slate-600 bg-slate-900 px-3 py-2 text-slate-100";
const buttonClass = "rounded-lg border border-sky-400/30 bg-sky-900 px-4 py-2 font-bold text-sky-100 active:scale-[0.97] disabled:opacity-40";

export function QuotaTab({ pin, station = false, section = "quotas" }: {
  pin: string; station?: boolean; section?: "quotas" | "payments" | "reports";
}) {
  const runSave = useBackgroundSettingsSave();
  const [savedBasis, setSavedBasis] = useState<QuotaUsageBasis>("characters");
  const [settings, setSettings] = useState<QuotaSettings | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [reportFormUrl, setReportFormUrl] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [settingsUrl, setSettingsUrl] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<string[] | null>(null);
  const [recipientText, setRecipientText] = useState("");
  const [monthlyRecipients, setMonthlyRecipients] = useState<string[] | null>(null);
  const [monthlyRecipientText, setMonthlyRecipientText] = useState("");
  const [thresholds, setThresholds] = useState("");
  const [newId, setNewId] = useState("");
  const quotaActions = useRef(new Set<string>());
  const [pending, setPending] = useState<string[]>([]);
  function beginAction(key: string) {
    if (quotaActions.current.has(key)) return false;
    quotaActions.current.add(key);
    setPending(current => [...current, key]);
    return true;
  }
  function endAction(key: string) {
    quotaActions.current.delete(key);
    setPending(current => current.filter(action => action !== key));
  }
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetPin, setResetPin] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/usage-quotas", { headers: managementHeaders(pin, station), signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok || !data.settings) throw new Error(data.error || "נתוני המכסות אינם זמינים.");
        if (controller.signal.aborted) return;
        setSettings(data.settings);
        setSavedBasis(data.settings.usageBasis ?? "characters");
        setReportId(data.reportId ?? null);
        setSettingsUrl(data.settingsUrl ?? null);
        const url = data.monthlyReportPreviewUrl;
        setPreviewUrl(typeof url === "string" &&
          /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec\?action=monthly-report-preview$/.test(url) ? url : null);
        const form = data.monthlyReportFormUrl;
        setReportFormUrl(typeof form === "string" &&
          /^https:\/\/docs\.google\.com\/forms\/d\/e\/[\w-]+\/viewform$/.test(form) ? form : null);
        if (Array.isArray(data.recipients)) {
          setRecipients(data.recipients);
          setRecipientText(data.recipients.join("\n"));
        }
        if (Array.isArray(data.monthlyReportRecipients)) {
          setMonthlyRecipients(data.monthlyReportRecipients);
          setMonthlyRecipientText(data.monthlyReportRecipients.join("\n"));
        }
        setThresholds((data.settings.alerts ?? []).join(", "));
      })
      .catch((err) => { if (!controller.signal.aborted) setError(err.message); });
    return () => controller.abort();
  }, [pin, station]);

  async function update(method: "PUT" | "POST") {
    if (!settings || station || !beginAction(method)) return;
    setError("");
    setFeedback("");
    try {
      const title = method === "PUT" ? "המכסות נשמרו." : "דוחות השימוש עודכנו.";
      const result = await runSave(title, async () => {
        const response = await fetch("/api/usage-quotas", {
          method,
          headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
          body: method === "PUT" ? JSON.stringify({
            ...settings, alerts: thresholds.split(/[,\s]+/).filter(Boolean).map(Number),
          }) : undefined,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "הפעולה נכשלה.");
        return data;
      }, (data) => data.resetRequired ? "להפעלת דוח השימוש מול המקור החדש, יש לאשר איפוס."
        : data.purchaseSyncPending ? "הרכישה נשמרה בשיטס. הדוח יתעדכן בסנכרון הבא." : undefined);
      if (result.settings) {
        setSettings(current => current === settings ? result.settings : current);
        setSavedBasis(result.settings.usageBasis ?? "characters");
      }
      setReportId(result.reportId ?? null);
      setSettingsUrl(result.settingsUrl ?? null);
      setFeedback(result.resetRequired ? "המקור החדש נשמר. כדי להפעיל ממנו את דוח השימוש יש לאשר איפוס."
        : result.purchaseSyncPending ? "הרכישה נשמרה בשיטס. הדוח יתעדכן בסנכרון הבא." : title);
    } catch (err) {
      setError(err instanceof Error ? err.message : "הפעולה נכשלה.");
    } finally {
      endAction(method);
    }
  }

  async function saveRecipients(monthly = false) {
    const saved = monthly ? monthlyRecipients : recipients;
    const draft = monthly ? monthlyRecipientText : recipientText;
    const key = monthly ? "monthly-recipients" : "recipients";
    const message = monthly ? "נמעני הדוח החודשי נשמרו בשיטס." : "נמעני ההתראות נשמרו בשיטס.";
    if (!saved || !beginAction(key)) return;
    setError("");
    setFeedback("");
    try {
      const result = await runSave(message, async () => {
        const response = await fetch("/api/usage-quotas", {
          method: "PATCH",
          headers: { ...managementHeaders(pin, station), "Content-Type": "application/json" },
          body: JSON.stringify({ recipients: draft, expectedRecipients: saved, recipientType: monthly ? "monthly-report" : "quota-alerts" }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "שמירת הנמענים נכשלה.");
        const values = monthly ? data.monthlyReportRecipients : data.recipients;
        if (!Array.isArray(values)) throw new Error("יש לעדכן את פריסת Apps Script לשמירת נמענים מהתוכנה.");
        return values as string[];
      });
      if (monthly) {
        setMonthlyRecipients(result);
        setMonthlyRecipientText(current => current === draft ? result.join("\n") : current);
      } else {
        setRecipients(result);
        setRecipientText(current => current === draft ? result.join("\n") : current);
      }
      setFeedback(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "שמירת הנמענים נכשלה.");
    } finally {
      endAction(key);
    }
  }

  const basis = settings?.usageBasis ?? "characters";
  const unit = "ביחידות";
  async function resetCredits() {
    if (station || settings?.resetEpoch === undefined || !/^\d{4,12}$/.test(resetPin) || !beginAction("reset")) return;
    setError("");
    setFeedback("");
    try {
      const result = await runSave("נקודת האיפוס של היחידות נשמרה", async () => {
        const response = await fetch("/api/usage-quotas", {
          method: "PATCH",
          headers: { ...managementHeaders(resetPin), "Content-Type": "application/json" },
          body: JSON.stringify({ action: "reset-credits", confirm: "RESET_CREDITS", expectedEpoch: settings.resetEpoch }),
        });
        const result = await response.json();
        if (!response.ok || typeof result.resetEpoch !== "string") throw new Error(result.error || "איפוס השימוש נכשל.");
        return result as { synced: boolean; resetEpoch: string };
      }, ({ synced }) => synced ? undefined : "הדוחות יתעדכנו בסנכרון הבא.");
      setSettings(current => current && ({ ...current, resetEpoch: result.resetEpoch }));
      setConfirmReset(false);
      setFeedback(result.synced ? "השימוש אופס בדוחות השוטפים." : "האיפוס נשמר. הדוחות יתעדכנו בסנכרון הבא.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "איפוס השימוש נכשל.");
    } finally {
      setResetPin("");
      endAction("reset");
    }
  }

  if (station) {
    return (
      <section className="space-y-5 text-sm text-slate-200">
        <h3 className="text-xl font-bold text-white">מכסות אישיות</h3>
        {error && <p role="alert" className="text-red-300">{error}</p>}
        {!settings && !error && <p role="status">טוען נתוני מכסות…</p>}
        {settings?.enabled && <QuotaStudentEditor pin={pin} monthLabel={settings.monthLabel} basis={basis} station />}
        {settings && !settings.enabled && <p>מעקב המכסות כבוי. יש לפנות למנהל המלא להפעלתו.</p>}
      </section>
    );
  }

  return (
    <section className="space-y-5 text-sm text-slate-200">
      <h3 className="text-lg font-bold text-white">{section === "payments" ? "נדרים פלוס והצהרות רכישה" : section === "reports" ? "דוח חודשי" : "מכסות שימוש"}</h3>
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {feedback && <p role="status" className="text-emerald-300">{feedback}</p>}
      {!settings && !error && <p role="status">טוען הגדרות מכסה…</p>}
      {settings && (
        <>
          {section === "payments" && <div className="space-y-4 rounded-xl border border-white/15 p-4">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={settings.requireScanOverageDeclaration === true}
              disabled={settings.requireScanOverageDeclaration === undefined}
              onChange={(event) => setSettings({ ...settings, requireScanOverageDeclaration: event.target.checked })} />
            <span>דרוש הצהרה על רכישת יחידות בכניסה לחשבון לאחר מיצוי המכסה
              <small className="block">הצהרות יופיעו בלשונית התראות ויישלחו לכתובות המייל שהוגדרו להתראות מכסה.</small>
              {settings.requireScanOverageDeclaration === undefined && <small className="block">להפעלת האפשרות יש לעדכן את פריסת Apps Script.</small>}
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={settings.verifyOverageNedarim === true}
              disabled={!settings.requireScanOverageDeclaration || settings.verifyOverageNedarim === undefined}
              onChange={(event) => setSettings({ ...settings, verifyOverageNedarim: event.target.checked })} />
            <span>בדיקת הצהרות אוטומטית
              <small className="block">אמת תשלום בנדרים פלוס בעת אישור ההצהרה, והוסף למכסה האישית את היחידות ששולמו.</small>
            </span>
          </label>
            <NedarimCreditSettings pin={pin} />
          </div>}
          {section === "reports" && <>
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/15 p-4">
              {reportFormUrl && <a className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-green-800 bg-[#167347] px-4 py-2 font-bold !text-white hover:bg-[#115e3a]"
                href={reportFormUrl} target="_blank" rel="noreferrer"><Mail className="h-4 w-4" aria-hidden="true" /> פתיחת טופס הדוח</a>}
              {previewUrl && <a className={buttonClass} href={previewUrl} target="_blank" rel="noreferrer">תצוגה מקדימה</a>}
              {reportId && <a className="text-sky-300 underline" href={"https://docs.google.com/spreadsheets/d/" + reportId + "/edit"} target="_blank" rel="noreferrer">דוח לשיתוף</a>}
              <button type="button" className={buttonClass} aria-busy={pending.includes("POST")} disabled={!settings.enabled || basis !== savedBasis}
                onClick={() => void update("POST")}>סנכרן דוחות עכשיו</button>
            </div>
          <fieldset className="space-y-2 rounded-xl border border-slate-700 p-4">
            <legend className="px-1 font-bold">נמעני התראות מכסה והצהרות תשלום</legend>
            {recipients !== null && (
              <>
                <label className="block" htmlFor="quota-recipients">כתובות מייל, אחת בכל שורה או מופרדות בפסיקים</label>
                <textarea id="quota-recipients" rows={3} dir="ltr" className={inputClass} maxLength={15000}
                  value={recipientText} onChange={(event) => setRecipientText(event.target.value)} />
                <button type="button" className={buttonClass} onClick={() => void saveRecipients()}
                  aria-busy={pending.includes("recipients")} disabled={recipientText === recipients.join("\n")}>שמור נמענים</button>
              </>
            )}
            {settingsUrl && <a className="mr-3 text-sky-300 underline" href={settingsUrl} target="_blank" rel="noreferrer">פתח את רשימת הנמענים בשיטס</a>}
          </fieldset>
          {monthlyRecipients !== null && <fieldset className="space-y-2 rounded-xl border border-slate-700 p-4">
            <legend className="px-1 font-bold">נמעני הדוח החודשי</legend>
            <label className="block" htmlFor="monthly-report-recipients">כתובות מייל, אחת בכל שורה או מופרדות בפסיקים</label>
            <textarea id="monthly-report-recipients" rows={3} dir="ltr" className={inputClass} maxLength={15000}
              value={monthlyRecipientText} onChange={event => setMonthlyRecipientText(event.target.value)} />
            <button type="button" className={buttonClass} onClick={() => void saveRecipients(true)}
              aria-busy={pending.includes("monthly-recipients")} disabled={monthlyRecipientText === monthlyRecipients.join("\n")}>שמור נמעני דוח</button>
          </fieldset>}
          </>}
          {section === "quotas" && <>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={settings.enabled}
              onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} />
            הפעל מעקב מכסה והתראות
          </label>
          <label className="block">
            קישור לדוח השימוש ב־Google Sheets או ב־Excel ב־Drive
            <input dir="ltr" className={inputClass} value={settings.sourceId}
              onChange={(event) => setSettings({ ...settings, sourceId: event.target.value })} />
          </label>
          <label className="block">סוג דוח המקור
            <select className={inputClass} value={basis} disabled={settings.usageBasis === undefined}
              onChange={(event) => setSettings({ ...settings, usageBasis: event.target.value as QuotaUsageBasis })}>
              <option value="characters">דוח לפי מספר תווים</option>
              <option value="credits">דוח ספק לפי קרדיטים</option>
            </select>
          </label>
          <p>יחידה אחת היא 1,000 תווים. בדוח הספק 1.5 קרדיטים שווים ליחידה אחת.</p>
          <p>המכסה מתחדשת בא׳ בחודש העברי.</p>
          <div className="grid grid-cols-2 gap-3">
            <label>ברירת מחדל חודשית לתלמיד {unit}
              <input className={inputClass} type="number" min={0} max={10000000} step={0.001} value={settings.personalUnits}
                onChange={(event) => setSettings({ ...settings, personalUnits: Number(event.target.value) })} />
            </label>
            <label>מכסה חודשית למוסד {unit} (רשות)
              <input className={inputClass} type="number" min={0} max={10000000} step={0.001} value={settings.institutionUnits}
                onChange={(event) => setSettings({ ...settings, institutionUnits: Number(event.target.value) })} />
            </label>
          </div>
          {basis === "credits" && (settings.monthlyCreditPurchase === undefined ? (
            <p className="text-amber-200">להזנת קרדיטים שנרכשו לחודש, יש לעדכן את פריסת Apps Script.</p>
          ) : (
            <label className="block space-y-1">
              <span className="font-bold">קרדיטים שנרכשו לחודש {settings.monthLabel}</span>
              <input dir="ltr" className={inputClass} type="number" min={0} max={10000000} step={0.001}
                value={settings.monthlyCreditPurchase ?? ""}
                onChange={(event) => setSettings({ ...settings, monthlyCreditPurchase: event.target.value === "" ? null : event.target.valueAsNumber })} />
              <span className="block text-xs text-slate-300">הזן את הכמות בקרדיטים ולחץ ״שמור מכסות״. הכמות תשמש כמכסה הכללית בדוח לחודש הזה.</span>
            </label>
          ))}
          <label className="block">ספי התראה באחוזים, מופרדים בפסיקים
            <input dir="ltr" className={inputClass} value={thresholds} onChange={(event) => setThresholds(event.target.value)} />
          </label>
          <fieldset className="space-y-3">
            <legend className="mb-2 font-bold">שיוך שמות מדוח השימוש</legend>
            <div className="flex gap-2">
              <input dir="ltr" aria-label="תעודת זהות להחרגה" placeholder="תעודת זהות" inputMode="numeric" className={inputClass}
                value={newId} onChange={(event) => setNewId(event.target.value.replace(/\D/g, "").slice(0, 9))} />
              <button type="button" className={buttonClass} disabled={!/^\d{9}$/.test(newId) || Boolean(settings.overrides[newId])}
                onClick={() => {
                  setSettings({ ...settings, overrides: { ...settings.overrides, [newId]: { units: null, sourceName: "" } } });
                  setNewId("");
                }}>הוסף</button>
            </div>
            {Object.entries(settings.overrides).filter(([, override]) => override.sourceName || override.units === null).map(([id, override]) => (
              <div key={id} className="space-y-2 rounded-xl border border-slate-700 p-3">
                <div className="flex items-center justify-between">
                  <span dir="ltr">{id}</span>
                  <button type="button" className="text-red-300" onClick={() => {
                    const overrides = { ...settings.overrides };
                    delete overrides[id];
                    setSettings({ ...settings, overrides });
                  }}>הסר שיוך</button>
                </div>
                <label className="block">שם כפי שמופיע בדוח, אם שונה מהשם במיפוי
                  <input className={inputClass} value={override.sourceName} onChange={(event) => setSettings({
                    ...settings, overrides: { ...settings.overrides, [id]: { ...override, sourceName: event.target.value } },
                  })} />
                </label>
              </div>
            ))}
          </fieldset>
          {settings.enabled && savedBasis === "credits" && basis === savedBasis && (
            <section className="space-y-3 rounded-xl border border-red-400/30 p-4">
              <h4 className="font-bold text-white">איפוס השימוש ביחידות</h4>
              <p>הדוחות השוטפים יתחילו לספור מחדש מנקודת האיפוס. היסטוריית השימוש והמכסות המוגדרות נשמרות.</p>
              {settings.resetEpoch === undefined ? <p>יש לעדכן את פריסת Apps Script כדי להפעיל איפוס.</p> : confirmReset ? (
                <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void resetCredits(); }}>
                  <label>סיסמת הניהול המלא
                    <input className={inputClass} type="password" autoComplete="off" inputMode="numeric" maxLength={12}
                      value={resetPin} onChange={(event) => setResetPin(event.target.value.replace(/\D/g, ""))} required />
                  </label>
                  <button type="submit" className={buttonClass} aria-busy={pending.includes("reset")} disabled={resetPin.length < 4}>אשר איפוס שימוש</button>
                  <button type="button" className={buttonClass} onClick={() => { setConfirmReset(false); setResetPin(""); }}>ביטול</button>
                </form>
              ) : <button type="button" className={buttonClass} onClick={() => setConfirmReset(true)}>
                אפס את נתוני השימוש ביחידות
              </button>}
            </section>
          )}
          {settings.enabled && basis === savedBasis && <QuotaStudentEditor key={basis} pin={pin} monthLabel={settings.monthLabel} basis={basis} />}
          </>}
          {section !== "reports" && <button type="button" className={buttonClass} aria-busy={pending.includes("PUT")}
            onClick={() => void update("PUT")}>{section === "payments" ? "שמירת הגדרות הצהרה" : "שמור מכסות"}</button>}
        </>
      )}
    </section>
  );
}
