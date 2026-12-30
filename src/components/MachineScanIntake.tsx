"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ArrowLeft, Loader2, ScanLine } from "lucide-react";
import type { TranscriptionDriveFile } from "@/lib/types";

type IntakeState = { id: string; files: TranscriptionDriveFile[]; pageCount: number; notices: string[]; pending: number; machineName?: string };

class MachineScanError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function machineScan(action: "start" | "poll" | "finish" | "cancel", id = "", options?: {
  proofread: boolean; pageLimit: number; byteLimit: number;
}): Promise<IntakeState> {
  const response = await fetch("/api/transcription/machine-scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, id, ...options }),
    keepalive: action === "cancel",
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new MachineScanError(result.error || "קליטת הדפים מהמכונה נכשלה.", response.status);
  return result;
}

function MachinePreview({ studentId, file }: { studentId: string; file: TranscriptionDriveFile }) {
  const preview = useRef<HTMLCanvasElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const show = async () => {
      const canvas = preview.current;
      if (!canvas) return;
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("/pdf.worker.mjs", window.location.origin).toString();
      if (cancelled) return;
      const url = "/api/transcription/scan-file?" + new URLSearchParams({ studentId, fileId: file.id });
      const task = pdfjs.getDocument({ url, isEvalSupported: false });
      try {
        const pdf = await task.promise;
        if (cancelled) return;
        const page = await pdf.getPage(1);
        if (cancelled) return;
        const viewport = page.getViewport({ scale: Math.min(.8, 420 / page.getViewport({ scale: 1 }).width) });
        const context = canvas.getContext("2d");
        if (!context) throw new Error();
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvasContext: context, viewport }).promise;
      } finally {
        await task.destroy();
      }
    };
    void show().catch(() => { if (!cancelled) setUnavailable(true); });
    return () => { cancelled = true; };
  }, [studentId, file.id]);
  return unavailable ? <p className="text-sm text-slate-300">התצוגה המקדימה לא נטענה.</p>
    : <canvas ref={preview} aria-label="תצוגה מקדימה של העמוד הראשון" role="img" className="mx-auto max-h-52 max-w-full rounded bg-white" />;
}

export function MachineScanIntake({ studentId, proofread, pageLimit, byteLimit, autoStart = false, onLocked, onFinish, onClose }: {
  studentId: string;
  proofread: boolean;
  pageLimit: number;
  byteLimit: number;
  autoStart?: boolean;
  onLocked: (locked: boolean) => void;
  onFinish: (files: TranscriptionDriveFile[]) => void;
  onClose: () => void;
}) {
  const session = useRef("");
  const mounted = useRef(false);
  const waiting = useRef(false);
  const [intake, setIntake] = useState<IntakeState>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const file = intake?.files.find(item => item.id === selectedId) ?? intake?.files.at(-1);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (session.current) void machineScan("cancel", session.current).catch(() => {});
      onLocked(false);
    };
  }, [onLocked]);

  const id = intake?.id;
  useEffect(() => {
    if (!id) return;
    let active = true;
    let timer: number;
    const refresh = async () => {
      if (!waiting.current) {
        try {
          const next = await machineScan("poll", id);
          if (active && session.current === id) { setIntake(current => ({ ...next, machineName: current?.machineName })); setError(""); }
        } catch (failure) {
          if (active && session.current === id) {
            setError((failure as Error).message);
            if (failure instanceof MachineScanError && [401, 403, 410].includes(failure.status)) {
              session.current = "";
              void machineScan("cancel", id).catch(() => {});
              setIntake(undefined);
              setConfirmCancel(false);
              onLocked(false);
            }
          }
        }
      }
      if (active) timer = window.setTimeout(refresh, 1000);
    };
    timer = window.setTimeout(refresh, 1000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [id, onLocked]);

  async function run(action: "start" | "finish" | "cancel") {
    if (waiting.current) return;
    waiting.current = true;
    setWorking(true);
    setError("");
    if (action === "start") onLocked(true);
    try {
      const result = await machineScan(action, session.current, { proofread, pageLimit, byteLimit });
      if (!mounted.current) {
        if (action === "start") void machineScan("cancel", result.id).catch(() => {});
        return;
      }
      if (action === "start") { session.current = result.id; setIntake(result); return; }
      session.current = "";
      onLocked(false);
      if (action === "finish") onFinish(result.files);
      else onClose();
    } catch (failure) {
      if (action === "start") onLocked(false);
      if (mounted.current) setError((failure as Error).message);
    } finally {
      waiting.current = false;
      if (mounted.current) setWorking(false);
    }
  }

  const startAutomatically = useEffectEvent(() => { void run("start"); });
  useEffect(() => {
    if (!autoStart) return;
    const timer = window.setTimeout(() => startAutomatically(), 0);
    return () => window.clearTimeout(timer);
  }, [autoStart]);

  return (
    <div className="space-y-3 text-sm text-white">
      <p>{intake ? `הקליטה פתוחה עבור ${intake.machineName || "המכונה הפעילה"}. במכונה בחר „סריקה לכתבי דעת” ולחץ Start.`
        : "פתח קליטה בעמדה, ואז בחר במכונה את היעד של כתבי דעת ולחץ Start."}</p>
      {intake && <>
        <p role="status" className="font-bold">{intake.pageCount} דפים נקלטו{intake.pending ? " · ממתין לסיום העברת קובץ" : ""}</p>
        {intake.files.length > 1 && <select aria-label="קובץ לתצוגה מקדימה" value={file?.id} onChange={event => setSelectedId(event.target.value)}
          className="w-full rounded border border-white/15 bg-slate-800 p-2">
          {intake.files.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>}
        {file && <MachinePreview key={file.id} studentId={studentId} file={file} />}
        {intake.notices.map(notice => <p key={notice} role="status" className="text-amber-200">{notice}</p>)}
      </>}
      {error && <p role="alert" className="text-rose-200">{error}</p>}
      {confirmCancel && <p className="text-amber-200">לבטל את הקליטה ולמחוק את הדפים שנקלטו בפעולה זו?</p>}
      <div className="flex flex-wrap gap-2">
        {!intake && <button type="button" disabled={working} onClick={() => void run("start")} className="btn btn-gold min-h-11 px-4 py-2 text-sm">{working ? <Loader2 className="size-4 animate-spin" /> : <ScanLine className="size-4" />} התחל קליטה</button>}
        {intake && !confirmCancel && <>
          <button type="button" disabled={working || !intake.pageCount || Boolean(intake.pending)} onClick={() => void run("finish")}
            className="btn btn-gold min-h-11 px-4 py-2 text-sm">סיום ומעבר למיון <ArrowLeft className="size-4" /></button>
          <button type="button" disabled={working} onClick={() => setConfirmCancel(true)} className="btn btn-navy min-h-11 px-4 py-2 text-sm">ביטול קליטה</button>
        </>}
        {confirmCancel && <>
          <button type="button" disabled={working} onClick={() => void run("cancel")} className="btn btn-navy min-h-11 px-4 py-2 text-sm">בטל ומחק דפים</button>
          <button type="button" disabled={working} onClick={() => setConfirmCancel(false)} className="btn btn-gold min-h-11 px-4 py-2 text-sm">חזרה לקליטה</button>
        </>}
      </div>
    </div>
  );
}
