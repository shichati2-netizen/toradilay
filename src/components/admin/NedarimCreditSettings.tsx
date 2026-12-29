"use client";

import { useEffect, useState } from "react";
import { managementHeaders } from "@/lib/client/api";
import { useBackgroundSettingsSave } from "./settings-save";
import { SectionCard } from "./ui";

type Mode = "ידני" | "אוטומטי";
const button = "btn btn-navy px-4 py-2 text-sm";

export function NedarimCreditSettings({ pin }: { pin: string }) {
  const runSave = useBackgroundSettingsSave();
  const [mode, setMode] = useState<Mode | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/usage-quotas?view=nedarim-mode", {
      headers: managementHeaders(pin, false), cache: "no-store", signal: controller.signal,
    }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "טעינת מצב זיכוי נדרים נכשלה.");
      if (!controller.signal.aborted) setMode(data.nedarimMode ?? null);
    }).catch(error => {
      if (!controller.signal.aborted) setError(error.message);
    });
    return () => controller.abort();
  }, [pin]);

  async function save(next: Mode) {
    if (!mode || next === mode || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await runSave("מצב זיכוי נדרים נשמר", async () => {
        const response = await fetch("/api/usage-quotas", {
          method: "PATCH", headers: { ...managementHeaders(pin, false), "Content-Type": "application/json" },
          body: JSON.stringify({ action: "set-nedarim-mode", mode: next, expectedMode: mode, confirm: true }),
        });
        const data = await response.json();
        if (!response.ok || data.nedarimMode !== next) throw new Error(data.error || "עדכון מצב הזיכוי נכשל.");
      });
      setMode(next);
      setConfirm(false);
      setNotice(next === "אוטומטי" ? "זיכוי אוטומטי הופעל לתשלומים חדשים." : "תשלומים חדשים ימתינו לאישור.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "עדכון מצב הזיכוי נכשל.");
    } finally {
      setBusy(false);
    }
  }

  if (!mode && !error) return null;
  return <SectionCard title="זיכוי תשלומי נדרים פלוס">
    {mode && <div className="flex flex-wrap items-center gap-3">
      <p>מצב נוכחי: {mode === "ידני" ? "אישור ידני" : "זיכוי אוטומטי"}</p>
      {mode === "ידני" && !confirm && <button type="button" className={button} onClick={() => setConfirm(true)}>הפעל זיכוי אוטומטי</button>}
      {mode === "אוטומטי" && <button type="button" className={button} aria-busy={busy} onClick={() => void save("ידני")}>חזור לאישור ידני</button>}
    </div>}
    {confirm && <div className="mt-3 space-y-2">
      <p>תשלומים תקינים חדשים ועסקאות תקינות שטרם שויכו לתלמיד יזוכו אוטומטית לאחר הקליטה או השיוך. תשלומים שכבר ממתינים ימשיכו להמתין לאישור.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-gold px-4 py-2 text-sm" aria-busy={busy} onClick={() => void save("אוטומטי")}>אשר הפעלה</button>
        <button type="button" className={button} onClick={() => setConfirm(false)}>ביטול</button>
      </div>
    </div>}
    {busy && <p role="status" className="mt-2">העדכון מתבצע ברקע…</p>}
    {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-2">{notice}</p>}
  </SectionCard>;
}
