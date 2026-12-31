"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { FxButton } from "../FxButton";
import type { PortableUpdateStatus } from "../ScannerHardwareDialog";
import { SectionCard } from "./ui";

export function usePortableUpdate(open: boolean, pin: string | null) {
  const [version, setVersion] = useState<string>();
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [phasePercent, setPhasePercent] = useState<number>();
  const [error, setError] = useState("");
  const installing = useRef(false);
  const checkGeneration = useRef(0);

  useEffect(() => {
    if (!open || !pin) return;
    const generation = ++checkGeneration.current;
    const bridge = window.toradeliaDesktop;
    void bridge?.checkPortableUpdate?.().then((available) => {
      if (checkGeneration.current === generation && !installing.current) setAvailableVersion(available);
    }).catch(() => {});
    return () => {
      checkGeneration.current++;
      setAvailableVersion(null);
    };
  }, [open, pin]);

  useEffect(() => {
    const bridge = window.toradeliaDesktop;
    let active = true;
    void bridge?.getPortableVersion?.().then((installed) => { if (active) setVersion(installed); }).catch(() => {});
    const unsubscribe = bridge?.onPortableUpdateStatus?.(({ phase, version, percent }: PortableUpdateStatus) => {
      setPhasePercent(percent);
      setStatus({
        checking: "בודק אם קיימת גרסה חדשה…",
        downloading: `מוריד גרסה ${version}…`,
        preparing: `מחלץ את קובצי גרסה ${version} ומכין להפעלה מחדש…`,
      }[phase]);
    });
    return () => { active = false; unsubscribe?.(); };
  }, []);

  const install = async () => {
    if (!pin || installing.current) return;
    installing.current = true;
    checkGeneration.current++;
    setAvailableVersion(null);
    setBusy(true);
    setError("");
    setPhasePercent(undefined);
    setStatus("בודק אם קיימת גרסה חדשה…");
    let restarting = false;
    try {
      const response = await window.toradeliaDesktop?.installPortableUpdate?.(pin);
      if (!response?.ok) throw new Error(response?.error || "העדכון לא הושלם.");
      restarting = Boolean(response.version);
      setPhasePercent(undefined);
      setStatus(restarting ? `גרסה ${response.version} מוכנה. התוכנה נפתחת מחדש…` : "הגרסה המותקנת מעודכנת.");
    } catch (reason) {
      setStatus("");
      setPhasePercent(undefined);
      setError(reason instanceof Error ? reason.message : "העדכון לא הושלם.");
    } finally {
      if (!restarting) {
        installing.current = false;
        setBusy(false);
      }
    }
  };

  return { version, availableVersion, busy, status, phasePercent, error, install, dismiss: () => setAvailableVersion(null) };
}

export type PortableUpdate = ReturnType<typeof usePortableUpdate>;

export function PortableUpdateCard({ update, blocked }: { update: PortableUpdate; blocked: boolean }) {
  const { version, busy, install } = update;
  if (!version) return null;

  return (
    <SectionCard title="עדכון גרסה" icon={<RefreshCw className="h-4 w-4 text-gold-400" />}
      hint="כשיש גרסה חדשה, התוכנה מעדכנת את עצמה באותה תיקייה ונפתחת מחדש.">
      <div className="flex flex-wrap items-center gap-3">
        <FxButton variant="navy" disabled={busy || blocked} onClick={() => void install()} className="h-10 px-4 text-sm">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          בדוק ועדכן
        </FxButton>
        <span className="text-sm text-slate-300">גרסה מותקנת <bdi>{version}</bdi></span>
      </div>
      {blocked && <p className="mt-2 text-sm text-slate-300">שמור את השינויים בהגדרות לפני העדכון.</p>}
      <PortableUpdateFeedback update={update} />
    </SectionCard>
  );
}

export function PortableUpdateFeedback({ update }: { update: PortableUpdate }) {
  const { status, phasePercent, error } = update;
  return (
    <>
      {status && <p role="status" className="mt-2 text-sm text-slate-300">{status}</p>}
      {phasePercent !== undefined && (
        <div className="mt-2 flex items-center gap-3">
          <progress aria-label="התקדמות השלב הנוכחי" value={phasePercent} max={100} className="h-2 min-w-0 flex-1 accent-sky-400" />
          <bdi className="text-sm tabular-nums text-slate-200">{phasePercent}%</bdi>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-rose-200">{error}</p>}
    </>
  );
}

export function PortableUpdateNotice({ update, blocked }: {
  update: Pick<PortableUpdate, "availableVersion" | "install" | "dismiss">;
  blocked: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);

  return (
    <dialog ref={dialog} dir="rtl" aria-labelledby="portable-update-title" aria-describedby="portable-update-description"
      className="panel-solid m-auto w-[calc(100%-2rem)] max-w-md p-5 text-white shadow-2xl backdrop:bg-slate-950/60"
      onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
      onCancel={(event) => { event.preventDefault(); update.dismiss(); }}>
      <h3 id="portable-update-title" className="flex items-center gap-2 text-lg font-bold">
        <Download className="h-5 w-5 text-gold-400" /> גרסה חדשה זמינה
      </h3>
      <p id="portable-update-description" className="mt-2 text-sm leading-relaxed text-slate-300">
        גרסה <bdi>{update.availableVersion}</bdi> זמינה. אחרי ההתקנה התוכנה תיפתח מחדש.
      </p>
      {blocked && <p className="mt-2 text-sm text-slate-300">יש שינויים שלא נשמרו. בחר ״מאוחר יותר״ ושמור אותם לפני העדכון.</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <FxButton variant="ghost" onClick={update.dismiss} className="min-h-11 px-4 text-sm">מאוחר יותר</FxButton>
        <FxButton variant="gold" disabled={blocked} onClick={() => void update.install()} className="min-h-11 px-4 text-sm">עדכן כעת</FxButton>
      </div>
    </dialog>
  );
}
