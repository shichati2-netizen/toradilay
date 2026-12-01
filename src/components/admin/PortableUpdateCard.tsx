"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { FxButton } from "../FxButton";
import type { PortableUpdateStatus } from "../ScannerHardwareDialog";
import { SectionCard } from "./ui";

export function PortableUpdateCard({ pin }: { pin: string }) {
  const [version, setVersion] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [downloadPercent, setDownloadPercent] = useState<number>();
  const [error, setError] = useState("");

  useEffect(() => {
    const bridge = window.toradeliaDesktop;
    let active = true;
    void bridge?.getPortableVersion?.().then((installed) => { if (active) setVersion(installed); }).catch(() => {});
    const unsubscribe = bridge?.onPortableUpdateStatus?.(({ phase, version, percent }: PortableUpdateStatus) => {
      setDownloadPercent(phase === "downloading" ? percent : undefined);
      setStatus({
        checking: "בודק אם קיימת גרסה חדשה…",
        downloading: `מוריד גרסה ${version}…`,
        preparing: `מחלץ את קובצי גרסה ${version} ומכין להפעלה מחדש…`,
      }[phase]);
    });
    return () => { active = false; unsubscribe?.(); };
  }, []);

  const install = async () => {
    setBusy(true);
    setError("");
    setDownloadPercent(undefined);
    setStatus("בודק אם קיימת גרסה חדשה…");
    let restarting = false;
    try {
      const response = await window.toradeliaDesktop?.installPortableUpdate?.(pin);
      if (!response?.ok) throw new Error(response?.error || "העדכון לא הושלם.");
      restarting = Boolean(response.version);
      setStatus(restarting ? `גרסה ${response.version} מוכנה. התוכנה נפתחת מחדש…` : "הגרסה המותקנת מעודכנת.");
    } catch (reason) {
      setStatus("");
      setDownloadPercent(undefined);
      setError(reason instanceof Error ? reason.message : "העדכון לא הושלם.");
    } finally {
      if (!restarting) setBusy(false);
    }
  };

  if (!version) return null;

  return (
    <SectionCard title="עדכון גרסה" icon={<RefreshCw className="h-4 w-4 text-gold-400" />}
      hint="כשיש גרסה חדשה, התוכנה מעדכנת את עצמה באותה תיקייה ונפתחת מחדש.">
      <div className="flex flex-wrap items-center gap-3">
        <FxButton variant="navy" disabled={busy} onClick={() => void install()} className="h-10 px-4 text-sm">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          בדוק ועדכן
        </FxButton>
        <span className="text-sm text-slate-300">גרסה מותקנת <bdi>{version}</bdi></span>
      </div>
      {status && <p role="status" className="mt-2 text-sm text-slate-300">{status}</p>}
      {downloadPercent !== undefined && (
        <div className="mt-2 flex items-center gap-3">
          <progress aria-label="התקדמות הורדת העדכון" value={downloadPercent} max={100} className="h-2 min-w-0 flex-1 accent-sky-400" />
          <bdi className="text-sm tabular-nums text-slate-200">{downloadPercent}%</bdi>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-rose-200">{error}</p>}
    </SectionCard>
  );
}
