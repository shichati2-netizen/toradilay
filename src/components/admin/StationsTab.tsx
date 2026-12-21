"use client";

import { useEffect, useState } from "react";
import { managementHeaders } from "@/lib/client/api";
import type { StationsSummary } from "@/lib/stations";
import { inputClass } from "./ui";

const button = "rounded-lg border border-white/15 px-3 py-2 text-sm font-bold hover:bg-white/10 disabled:opacity-40";
const format = new Intl.DateTimeFormat("he-IL", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Jerusalem" });
const labels = { available: "פנויה", busy: "בשימוש", updating: "מתעדכנת", failed: "עדכון נכשל, ממתינה לניסיון חוזר" };
const staleAfter = 3 * 60_000;

export function StationsTab({ pin }: { pin: string }) {
  const [summary, setSummary] = useState<StationsSummary>();
  const [latest, setLatest] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [change, setChange] = useState<{ action: "rename" | "delete"; id: string; currentName: string }>();
  const [name, setName] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [checkedAt, setCheckedAt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function load() {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch("/api/stations", {
          headers: managementHeaders(pin), cache: "no-store", signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "לא ניתן לטעון את מצב העמדות.");
        if (!controller.signal.aborted) {
          setCheckedAt(Date.now());
          setSummary(data);
          setError("");
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "לא ניתן לטעון את מצב העמדות.");
      } finally {
        pending = false;
      }
    }
    void load();
    const timer = window.setInterval(load, 30000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [pin, refresh]);

  async function perform(action: "connect" | "publish-settings" | "publish-version" | "startup", enabled?: boolean) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = action === "connect" ? { key } : action === "publish-version" ? { version: latest } : { enabled };
      const response = await fetch("/api/stations", {
        method: "PUT",
        headers: { ...managementHeaders(pin), "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "פעולת ניהול העמדות נכשלה.");
      if (action === "startup") {
        setNotice(enabled ? "בדיקת עדכונים בפתיחת העמדה הופעלה." : "בדיקת עדכונים מיידית בפתיחה כובתה.");
      } else if (action === "connect") {
        setKey("");
        setNotice("העמדה מורשית להפיץ הגדרות ועדכונים.");
      } else if (action === "publish-settings") {
        setNotice("ההגדרות המשותפות זמינות לעמדות.");
      } else {
        setNotice(`גרסה ${latest} אושרה להפצה. כל עמדה תעדכן כשתהיה פנויה.`);
      }
      setRefresh(value => value + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "פעולת ניהול העמדות נכשלה.");
    } finally {
      setBusy(false);
    }
  }

  async function saveStationChange() {
    if (!change || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const details = change.action === "rename" ? { name: name.trim() } : { confirmPin };
      const response = await fetch("/api/stations", {
        method: "PUT",
        headers: { ...managementHeaders(pin), "Content-Type": "application/json" },
        body: JSON.stringify({ action: change.action, id: change.id, ...details }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "עדכון העמדה נכשל.");
      setChange(undefined);
      setNotice(change.action === "rename" ? "שם העמדה עודכן לכל העמדות." : "העמדה הוסרה מהניהול המרכזי.");
      setRefresh(value => value + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "עדכון העמדה נכשל.");
    } finally {
      setConfirmPin("");
      setBusy(false);
    }
  }

  async function checkRelease() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const desktop = window.toradeliaDesktop;
      const version = await desktop?.checkPortableUpdate?.() || await desktop?.getPortableVersion?.() || null;
      setLatest(version);
      if (!version) setNotice("לא נמצאה גרסת Windows זמינה.");
    } catch {
      setNotice("לא ניתן לבדוק גרסאות כרגע.");
    } finally {
      setBusy(false);
    }
  }

  const stations = [...(summary?.stations ?? [])].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-black">ניהול עמדות</h3>
        <button type="button" className={button} onClick={() => setRefresh(value => value + 1)}>רענן מצב עמדות</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {summary && <>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={summary.updateOnStartup} disabled={busy}
            onChange={event => void perform("startup", event.target.checked)} />
          בדוק והתקן עדכון מאושר בפתיחת העמדה לפני הכניסה
        </label>
        {!summary.canPublish ? (
          <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void perform("connect"); }}>
            <label className="grid gap-1 text-sm">
              מפתח ניהול עמדות
              <input className={inputClass} type="password" autoComplete="off" value={key}
                onChange={event => setKey(event.target.value)} minLength={32} maxLength={128} required />
            </label>
            <button className={button} disabled={busy}>חבר עמדה לניהול מרכזי</button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={button} disabled={busy} onClick={() => void perform("publish-settings")}>הפץ הגדרות משותפות</button>
            <button type="button" className={button} disabled={busy} onClick={() => void checkRelease()}>בדוק גרסה להפצה</button>
            {latest && <button type="button" className={button} disabled={busy || latest === summary.targetVersion}
              onClick={() => void perform("publish-version")}>עדכן את כל העמדות לגרסה {latest}</button>}
          </div>
        )}
        <p className="text-sm">גרסה שאושרה להפצה: {summary.targetVersion || "טרם אושרה גרסה"}</p>
        {change && (
          <form className="space-y-2 rounded-xl border border-white/15 p-3"
            onSubmit={event => { event.preventDefault(); void saveStationChange(); }}>
            <p className="font-bold">{change.action === "rename" ? "שינוי שם לעמדה" : "מחיקת עמדה מהניהול המרכזי"} · {change.currentName}</p>
            {change.action === "rename" ? (
              <label className="grid gap-1 text-sm">
                שם העמדה
                <input className={inputClass} maxLength={80} value={name}
                  onChange={event => setName(event.target.value)} placeholder="השאר ריק לשימוש בשם המחשב" />
              </label>
            ) : (
              <label className="grid gap-1 text-sm">
                הזן שוב את קוד הניהול
                <input className={inputClass} type="password" inputMode="numeric" autoComplete="off"
                  required value={confirmPin} onChange={event => setConfirmPin(event.target.value)} />
              </label>
            )}
            <div className="flex gap-2">
              <button type="submit" className={button} disabled={busy}>{change.action === "rename" ? "שמור שם" : "אשר מחיקה"}</button>
              <button type="button" className={button} disabled={busy} onClick={() => {
                setChange(undefined);
                setConfirmPin("");
              }}>ביטול</button>
            </div>
          </form>
        )}
        {stations.length ? (
          <div className="overflow-x-auto rounded-xl border border-white/15">
            <table className="w-full min-w-[32rem] text-right text-sm">
              <thead className="bg-white/10">
                <tr>{["עמדה", "גרסה מותקנת", "מצב", "סנכרון הגדרות", "דיווח אחרון", ...(summary.canPublish ? ["פעולות"] : [])].map(title => (
                  <th key={title} scope="col" className="px-3 py-2">{title}</th>
                ))}</tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {stations.map(station => {
                  const lastSeen = new Date(station.lastSeen);
                  const stale = checkedAt - lastSeen.getTime() > staleAfter;
                  return <tr key={station.id}>
                    <td className="px-3 py-2 font-bold">{station.name || "עמדה"} <small dir="ltr">{station.id.slice(0, 6)}</small></td>
                    <td className="px-3 py-2 tabular-nums" dir="ltr">{station.version}</td>
                    <td className="px-3 py-2">{stale ? "אין דיווח עדכני" : labels[station.state]}</td>
                    <td className="px-3 py-2">{station.revision === summary.revision ? "מעודכן" : "ממתין לסנכרון"}</td>
                    <td className="whitespace-nowrap px-3 py-2">{format.format(lastSeen)}</td>
                    {summary.canPublish && <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={button} disabled={busy} onClick={() => {
                          setError("");
                          setNotice("");
                          setName(station.name);
                          setConfirmPin("");
                          setChange({ action: "rename", id: station.id, currentName: station.name || "עמדה" });
                        }}>שנה שם</button>
                        <button type="button" className={button} disabled={busy} onClick={() => {
                          setError("");
                          setNotice("");
                          setConfirmPin("");
                          setChange({ action: "delete", id: station.id, currentName: station.name || "עמדה" });
                        }}>מחק עמדה</button>
                      </div>
                    </td>}
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="text-sm">טרם התקבל דיווח מאחת העמדות.</p>}
      </>}
    </section>
  );
}
