"use client";

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Check, Layers, Loader2, PanelTop, Printer, ScanLine, X } from "lucide-react";
import { MachineScanIntake } from "./MachineScanIntake";
import type { KioskConfig, TranscriptionDriveFile } from "@/lib/types";
import type { DesktopScannerPage } from "@/lib/client/api";

const MIN_SCAN_SCALE = 50;
const DEFAULT_SCAN_SCALE = 100;
const MAX_SCAN_SCALE = 200;
const SCALE_MARKS = [MIN_SCAN_SCALE, DEFAULT_SCAN_SCALE, MAX_SCAN_SCALE];
const SCAN_SCALE_STEP = 5;
const TRACK_MIDPOINT = 20;
const TRACK_END = TRACK_MIDPOINT * 2;

function scalePosition(scale: number) {
  if (scale <= DEFAULT_SCAN_SCALE) {
    return TRACK_MIDPOINT * (scale - MIN_SCAN_SCALE) / (DEFAULT_SCAN_SCALE - MIN_SCAN_SCALE);
  }
  return TRACK_MIDPOINT + TRACK_MIDPOINT * (scale - DEFAULT_SCAN_SCALE) / (MAX_SCAN_SCALE - DEFAULT_SCAN_SCALE);
}

function scaleAtPosition(position: number) {
  const scale = position <= TRACK_MIDPOINT
    ? MIN_SCAN_SCALE + (DEFAULT_SCAN_SCALE - MIN_SCAN_SCALE) * position / TRACK_MIDPOINT
    : DEFAULT_SCAN_SCALE + (MAX_SCAN_SCALE - DEFAULT_SCAN_SCALE) * (position - TRACK_MIDPOINT) / TRACK_MIDPOINT;
  return Math.round(scale / SCAN_SCALE_STEP) * SCAN_SCALE_STEP;
}

type ScanSource = "feeder" | "flatbed";

export type ScannerDevice = { id: string; name: string };
export type PortableUpdateStatus = {
  phase: "checking" | "downloading" | "preparing";
  version?: string;
  percent?: number;
};

type DesktopBridge = {
  getPortableVersion?: () => Promise<string>;
  checkPortableUpdate?: () => Promise<string | null>;
  installPortableUpdate?: (pin: string) => Promise<{ ok: boolean; version?: string; error?: string }>;
  installStartupUpdate?: () => Promise<boolean>;
  syncStation?: (idle: boolean, startup?: boolean) => Promise<{ config?: KioskConfig; updateReady: boolean } | null>;
  installStationUpdate?: () => Promise<boolean>;
  onPortableUpdateStatus?: (listener: (status: PortableUpdateStatus) => void) => () => void;
  listScanners: () => Promise<{ ok: boolean; devices: ScannerDevice[]; error?: string }>;
  scanWithScanner: (payload: { deviceId: string; source: ScanSource; duplex: boolean; scale: number; compatibilityMode?: boolean; fastMode?: boolean }) => Promise<{ ok: boolean; files: DesktopScannerPage[]; pageCount?: number; code?: "no-paper"; error?: string }>;
};
declare global {
  interface Window { toradeliaDesktop?: DesktopBridge }
}

export function ScannerHardwareDialog({
  title = "סריקה חדשה",
  preferredDeviceIds,
  displayNames,
  fastMode,
  practiceScan,
  machine,
  directMachine = false,
  onClose,
  onScanned,
  onBusyChange,
}: {
  title?: string;
  preferredDeviceIds: string[];
  displayNames: Record<string, string>;
  fastMode: boolean;
  practiceScan?: (duplex: boolean) => Promise<DesktopScannerPage[]>;
  directMachine?: boolean;
  machine?: { studentId: string; proofread: boolean; pageLimit: number; byteLimit: number; onLocked: (locked: boolean) => void; onFinish: (files: TranscriptionDriveFile[]) => void };
  onClose: () => void;
  onScanned: (pages: DesktopScannerPage[], requestId: string) => Promise<void>;
  onBusyChange: (busy: boolean) => void;
}) {
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [detectedDevices, setDetectedDevices] = useState<ScannerDevice[]>([]);
  const [source, setSource] = useState<ScanSource | "machine">(directMachine && machine ? "machine" : "feeder");
  const [machineLocked, setMachineLocked] = useState(false);
  const onMachineLocked = machine?.onLocked;
  const setMachineActivity = useCallback((locked: boolean) => {
    setMachineLocked(locked);
    onMachineLocked?.(locked);
  }, [onMachineLocked]);
  const [duplex, setDuplex] = useState(false);
  const [scale, setScale] = useState(DEFAULT_SCAN_SCALE);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [batch, setBatch] = useState<{ pages: DesktopScannerPage[]; requestId: string } | null>(null);
  const [error, setError] = useState("");
  const [noPaper, setNoPaper] = useState(false);
  const [showCompatibility, setShowCompatibility] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      try {
        if (practiceScan) {
          if (active) setDetectedDevices([{ id: "practice", name: "סורק לתרגול" }]);
          return;
        }
        if (!window.toradeliaDesktop?.listScanners) {
          if (active) setError("חיבור הסורק זמין רק בתוכנת Windows המותקנת, ולא בדפדפן.");
          return;
        }
        const result = await window.toradeliaDesktop.listScanners();
        if (!active) return;
        if (!result.ok) throw new Error(result.error || "איתור הסורקים נכשל.");
        setDetectedDevices(result.devices);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "לא ניתן לאתר סורקים.");
      } finally {
        if (active) setLoadingDevices(false);
      }
    });
    return () => { active = false; };
  }, [practiceScan]);

  const scannerChoices = preferredDeviceIds.map((id, index) => {
    const device = detectedDevices.find((device) => device.id === id);
    return {
      id,
      name: displayNames[id] || device?.name || `סורק ${index + 1}`,
      available: Boolean(device),
    };
  });
  const availableChoices = scannerChoices.filter((device) => device.available);
  const deviceId = preferredDeviceIds.length
    ? availableChoices.find(({ id }) => id === selectedDeviceId)?.id ?? availableChoices[0]?.id ?? ""
    : detectedDevices[0]?.id || "";
  const scannerError = error || (!loadingDevices && !deviceId
    ? "אין סורק זמין. בדוק את החיבור ואת בחירת הסורקים בהגדרות העמדה."
    : "");

  const startScan = async (compatibilityMode = false) => {
    if (source === "machine" || !deviceId || scanning) return;
    setScanning(true);
    onBusyChange(true);
    setError("");
    setNoPaper(false);
    setShowCompatibility(false);
    try {
      let currentBatch = batch;
      if (!currentBatch) {
        const scanDuplex = source === "feeder" && duplex;
        const result: Awaited<ReturnType<DesktopBridge["scanWithScanner"]>> | undefined = practiceScan
          ? { ok: true, files: await practiceScan(scanDuplex) }
          : await window.toradeliaDesktop?.scanWithScanner({ deviceId, source, duplex: scanDuplex, scale, compatibilityMode, fastMode });
        if (result?.code === "no-paper" || (result?.ok && !result.files.length)) {
          if (source === "flatbed") throw new Error("הסריקה מהמשטח לא החזירה עמוד.");
          setNoPaper(true);
          return;
        }
        if (!result?.ok || !result.files?.length) {
          setShowCompatibility(source === "feeder" && Boolean(result && !result.ok && !compatibilityMode));
          throw new Error(result?.error || "הסריקה לא החזירה עמודים.");
        }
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

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md">
      <section dir="rtl" className="max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-3xl border border-white/15 bg-slate-900 shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 p-5">
          <div><h2 className="text-xl font-black text-white">{title}</h2><p className="mt-1 text-sm text-slate-400">{practiceScan ? "תרגול עם דפי דוגמה · הסורק אינו מופעל" : "בחר את אפשרויות הסריקה"}</p></div>
          <button type="button" onClick={onClose} disabled={scanning || machineLocked} aria-label="סגירה" className="rounded-xl p-2 text-slate-300 hover:bg-white/10 disabled:opacity-40"><X className="h-5 w-5" /></button>
        </header>
        <div className="space-y-5 p-5">
          {source !== "machine" && scannerChoices.length > 1 && (
            <label className="block text-sm font-bold text-white">
              סורק
              <select value={deviceId} disabled={loadingDevices || scanning || batch !== null}
                onChange={(event) => {
                  setSelectedDeviceId(event.target.value);
                  setError("");
                  setNoPaper(false);
                  setShowCompatibility(false);
                }}
                className="mt-2 w-full rounded-xl border border-white/15 bg-slate-800 px-3 py-2 text-white disabled:opacity-50">
                {!deviceId && <option value="" disabled>{loadingDevices ? "מאתר סורקים…" : "אין סורק זמין"}</option>}
                {scannerChoices.map(({ id, name, available }) => (
                  <option key={id} value={id} disabled={!available}>{name}{!loadingDevices && !available ? " (לא זמין)" : ""}</option>
                ))}
              </select>
            </label>
          )}
          {source !== "machine" && scannerChoices.length === 1 && (
            <p className="text-sm text-slate-300">סורק <span className="font-bold text-white">{scannerChoices[0].name}</span></p>
          )}
          <fieldset disabled={scanning || machineLocked || batch !== null} className="space-y-2">
            <legend className="mb-2 text-sm font-bold text-white">מקור הסריקה</legend>
            <div className={machine ? "grid grid-cols-3 justify-items-center gap-2" : "grid grid-cols-2 justify-items-center gap-2"}>
              {([["feeder", "מזין מסמכים", Layers], ["flatbed", "משטח סריקה", PanelTop], ["machine", "כפתור המכונה", Printer]] as const)
                .filter(([value]) => value !== "machine" || machine).map(([value, label, Icon]) => (
                <label key={value} className={`relative grid aspect-square w-full max-w-32 cursor-pointer content-center justify-items-center gap-2 rounded-xl border p-2 text-center text-xs font-bold transition focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber-500 sm:text-sm ${source === value ? "border-amber-600 bg-amber-100 text-amber-950 ring-1 ring-amber-600" : "border-white/15 bg-white/[0.04] text-white"}`}>
                  <input type="radio" name="scan-source" value={value} checked={source === value} onChange={() => {
                    setSource(value);
                    setShowCompatibility(false);
                    setNoPaper(false);
                    setError("");
                  }} className="sr-only" />
                  <Icon className="size-5" aria-hidden="true" />
                  {label}
                  {source === value && <Check className="absolute end-1.5 top-1.5 size-4" aria-hidden="true" />}
                </label>
              ))}
            </div>
          </fieldset>
          {source === "machine" && machine ? (
            <MachineScanIntake studentId={machine.studentId} proofread={machine.proofread}
              pageLimit={machine.pageLimit} byteLimit={machine.byteLimit} autoStart={directMachine}
              onLocked={setMachineActivity} onFinish={machine.onFinish} onClose={onClose} />
          ) : <>
          {source === "feeder" && <label className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] p-4 text-sm font-bold text-white">
            <span>סריקה דו־צדדית</span>
            <input type="checkbox" checked={duplex} onChange={(event) => {
              setDuplex(event.target.checked);
              setShowCompatibility(false);
              setError("");
            }} disabled={scanning || batch !== null} className="h-5 w-5 accent-amber-400" />
          </label>}
          <label className="scan-scale block text-sm font-bold text-white">
            קנה מידה: {scale === DEFAULT_SCAN_SCALE ? "100% — גודל מלא" : scale + "%"}
            <input type="range" min={0} max={TRACK_END} step={1} value={scalePosition(scale)}
              onChange={(event) => setScale(scaleAtPosition(Number(event.target.value)))}
              onKeyDown={(event) => {
                const increase = event.key === "ArrowLeft" || event.key === "ArrowUp";
                const decrease = event.key === "ArrowRight" || event.key === "ArrowDown";
                if (!increase && !decrease) return;
                event.preventDefault();
                setScale((value) => Math.min(MAX_SCAN_SCALE, Math.max(MIN_SCAN_SCALE, value + (increase ? SCAN_SCALE_STEP : -SCAN_SCALE_STEP))));
              }}
              disabled={scanning || batch !== null} aria-valuetext={scale + "%"}
              className="scan-scale-input mt-3 block w-full"
              style={{ "--scan-scale-fraction": scalePosition(scale) / TRACK_END } as CSSProperties} />
            <span aria-hidden="true" className="scan-scale-marks mt-1 block text-xs font-normal text-slate-500">
              {SCALE_MARKS.map((mark) => (
                <span key={mark} style={{ insetInlineStart: scalePosition(mark) / TRACK_END * 100 + "%" }}>{mark}%</span>
              ))}
            </span>
          </label>
          {noPaper && (
            <div role="status" className="rounded-xl border border-amber-300/30 bg-amber-300/10 p-3 text-sm text-amber-100">
              <p className="font-bold">אין דפים לסריקה במזין</p>
              <p className="mt-1">הכנס דפים ולחץ על ״התחל סריקה״.</p>
            </div>
          )}
          {scannerError && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-500/10 p-3 text-sm text-rose-200">{scannerError}</p>}
          {showCompatibility && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p>החזר את הדפים למזין לפי הסדר לפני הניסיון החוזר.</p>
              <button type="button" onClick={() => void startScan(true)} disabled={scanning || !deviceId}
                className="btn btn-navy px-3 py-2">נסה במצב תאימות</button>
            </div>
          )}
          </>}
        </div>
        {source !== "machine" && <footer className="flex justify-end gap-3 border-t border-white/10 p-5">
          <button type="button" onClick={onClose} disabled={scanning} className="rounded-xl border border-white/15 px-5 py-3 text-sm font-bold text-white disabled:opacity-40">ביטול</button>
          <button type="button" onClick={() => void startScan()} disabled={!deviceId || loadingDevices || scanning} className="flex items-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-black text-slate-950 disabled:opacity-40">
            {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}
            {scanning ? (batch ? "שומר בעמדה…" : "סורק…") : batch ? "נסה לשמור שוב" : "התחל סריקה"}
          </button>
        </footer>}
      </section>
    </div>,
    document.body,
  );
}
