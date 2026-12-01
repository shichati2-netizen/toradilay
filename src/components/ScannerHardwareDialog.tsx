"use client";

import { useEffect, useState } from "react";
import { Loader2, ScanLine, X, RefreshCw } from "lucide-react";
import type { DesktopScannerPage } from "@/lib/client/api";

type ScannerDevice = { id: string; name: string };
type ScannerBridge = {
  listScanners: () => Promise<{ ok: boolean; devices: ScannerDevice[]; error?: string }>;
  scanWithScanner: (payload: { deviceId: string; duplex: boolean; scale: number }) => Promise<{ ok: boolean; files: DesktopScannerPage[]; pageCount?: number; error?: string }>;
};
declare global {
  interface Window { toradeliaDesktop?: ScannerBridge }
}

export function ScannerHardwareDialog({
  title = "סריקה חדשה",
  onClose,
  onScanned,
  onBusyChange,
}: {
  title?: string;
  onClose: () => void;
  onScanned: (pages: DesktopScannerPage[], requestId: string) => Promise<void>;
  onBusyChange: (busy: boolean) => void;
}) {
  const [devices, setDevices] = useState<ScannerDevice[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [duplex, setDuplex] = useState(false);
  const [scale, setScale] = useState(100);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [batch, setBatch] = useState<{ pages: DesktopScannerPage[]; requestId: string } | null>(null);
  const [error, setError] = useState("");

  const loadDevices = async () => {
    setLoadingDevices(true);
    setError("");
    try {
      if (!window.toradeliaDesktop?.listScanners) {
        setError("חיבור הסורק זמין רק בתוכנת Windows המותקנת, ולא בדפדפן.");
        return;
      }
      const result = await window.toradeliaDesktop.listScanners();
      if (!result.ok) throw new Error(result.error || "איתור הסורקים נכשל.");
      setDevices(result.devices || []);
      setDeviceId((current) => current && result.devices.some((item) => item.id === current) ? current : result.devices[0]?.id || "");
      if (!result.devices?.length) setError("לא נמצא סורק WIA. בדוק שהסורק מחובר ושהתקן Windows שלו מותקן.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "לא ניתן לאתר סורקים.");
    } finally {
      setLoadingDevices(false);
    }
  };

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      try {
        if (!window.toradeliaDesktop?.listScanners) {
          if (active) setError("חיבור הסורק זמין רק בתוכנת Windows המותקנת, ולא בדפדפן.");
          return;
        }
        const result = await window.toradeliaDesktop.listScanners();
        if (!active) return;
        if (!result.ok) throw new Error(result.error || "איתור הסורקים נכשל.");
        setDevices(result.devices || []);
        setDeviceId(result.devices[0]?.id || "");
        if (!result.devices?.length) setError("לא נמצא סורק WIA. בדוק שהסורק מחובר ושהתקן Windows שלו מותקן.");
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "לא ניתן לאתר סורקים.");
      } finally {
        if (active) setLoadingDevices(false);
      }
    });
    return () => { active = false; };
  }, []);

  const startScan = async () => {
    if (!deviceId || scanning) return;
    setScanning(true);
    onBusyChange(true);
    setError("");
    try {
      let currentBatch = batch;
      if (!currentBatch) {
        const result = await window.toradeliaDesktop?.scanWithScanner({ deviceId, duplex, scale });
        if (!result?.ok || !result.files?.length) throw new Error(result?.error || "הסריקה לא החזירה עמודים.");
        currentBatch = { pages: result.files, requestId: crypto.randomUUID() };
        setBatch(currentBatch);
      }
      await onScanned(currentBatch.pages, currentBatch.requestId);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "הסריקה נכשלה.");
    } finally {
      setScanning(false);
      onBusyChange(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md">
      <section dir="rtl" className="w-full max-w-xl overflow-hidden rounded-3xl border border-white/15 bg-slate-900 shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 p-5">
          <div><h2 className="text-xl font-black text-white">{title}</h2><p className="mt-1 text-sm text-slate-400">הגדר את הסורק לפני תחילת העבודה</p></div>
          <button type="button" onClick={onClose} disabled={scanning} aria-label="סגירה" className="rounded-xl p-2 text-slate-300 hover:bg-white/10 disabled:opacity-40"><X className="h-5 w-5" /></button>
        </header>
        <div className="space-y-5 p-5">
          <label className="block text-sm font-bold text-white">סורק מחובר
            <div className="mt-2 flex gap-2">
              <select value={deviceId} onChange={(event) => setDeviceId(event.target.value)} disabled={loadingDevices || scanning || batch !== null} className="h-12 min-w-0 flex-1 rounded-xl border border-white/15 bg-slate-950 px-3 text-white">
                <option value="">בחר סורק…</option>
                {devices.map((device) => <option key={device.id} value={device.id}>{device.name || "סורק ללא שם"}</option>)}
              </select>
              <button type="button" onClick={() => void loadDevices()} disabled={loadingDevices || scanning || batch !== null} className="rounded-xl border border-white/15 px-3 text-white disabled:opacity-40" title="רענון רשימת סורקים"><RefreshCw className={loadingDevices ? "h-4 w-4 animate-spin" : "h-4 w-4"} /></button>
            </div>
          </label>
          <label className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] p-4 text-sm font-bold text-white">
            <span>סריקה דו־צדדית</span>
            <input type="checkbox" checked={duplex} onChange={(event) => setDuplex(event.target.checked)} disabled={scanning || batch !== null} className="h-5 w-5 accent-amber-400" />
          </label>
          <label className="block text-sm font-bold text-white">קנה מידה: {scale === 100 ? "100% — גודל מלא" : scale + "%"}
            <input type="range" min={50} max={200} step={5} value={scale} onChange={(event) => setScale(Number(event.target.value))} disabled={scanning || batch !== null} className="mt-3 w-full accent-amber-400" />
            <div className="mt-1 flex justify-between text-xs font-normal text-slate-500"><span>50%</span><span>100%</span><span>200%</span></div>
          </label>
          {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</p>}
          <p className="text-xs leading-5 text-slate-500">הסריקה מתבצעת דרך מנהל ההתקן של Windows (WIA). אפשרויות דו־צדדי וקנה מידה תלויות בתמיכת הסורק ומנהל ההתקן.</p>
        </div>
        <footer className="flex justify-end gap-3 border-t border-white/10 p-5">
          <button type="button" onClick={onClose} disabled={scanning} className="rounded-xl border border-white/15 px-5 py-3 text-sm font-bold text-white disabled:opacity-40">ביטול</button>
          <button type="button" onClick={() => void startScan()} disabled={!deviceId || loadingDevices || scanning} className="flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-black text-slate-950 disabled:opacity-40">
            {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
            {scanning ? (batch ? "שומר בעמדה…" : "סורק…") : batch ? "נסה לשמור שוב" : "התחל סריקה"}
          </button>
        </footer>
      </section>
    </div>
  );
}
