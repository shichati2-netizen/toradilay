"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft, ArrowUp, ArrowDown, CheckCircle2, Clock, Download, FileText, Folder, FolderOpen, Loader2,
  LogOut, Mic, PenLine, Timer, Usb, Database, Printer, X
} from "lucide-react";
import type { KioskFile, KioskFolder, TranscriptionDriveFile } from "@/lib/types";
import { useFx } from "@/lib/client/fx";
import { FileCard } from "./FileCard";
import { FxButton } from "./FxButton";
import { PdfTextPreview } from "./PdfTextPreview";

function CountdownRing({ timeLeft, total }: { timeLeft: number; total: number }) {
  const { on } = useFx();
  const R = 18;
  const C = 2 * Math.PI * R;
  const ratio = Math.max(0, Math.min(1, timeLeft / total));
  const urgent = timeLeft <= 10;

  return (
    <div className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.06] py-1.5 pe-4 ps-2">
      {on("countdownRing") ? (
        <div className="relative h-11 w-11">
          <svg viewBox="0 0 44 44" className="h-full w-full -rotate-90">
            <circle cx="22" cy="22" r={R} fill="none" strokeWidth="3.5" className="ring-track" />
            <circle cx="22" cy="22" r={R} fill="none" strokeWidth="3.5" className="ring-bar"
              style={{ strokeDasharray: C, strokeDashoffset: C * (1 - ratio), stroke: urgent ? "#f87171" : undefined }} />
          </svg>
          <span className={"absolute inset-0 flex items-center justify-center font-mono text-sm font-bold " + (urgent ? "text-red-300" : "text-white")}>{timeLeft}</span>
        </div>
      ) : <Timer className="ms-2 h-4 w-4 text-gold-400" />}
      <div className="text-xs leading-tight text-slate-300">
        <div className="font-bold text-white">איפוס אוטומטי</div>
        <div>בעוד <span className="font-mono font-bold">{timeLeft}</span> שניות</div>
      </div>
    </div>
  );
}

function formatSize(bytes?: number) {
  if (!bytes) return "";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

export function StudentFilesScreen({
  folder,
  studentId,
  studentName,
  files,
  source,
  handwritingFiles,
  handwritingAccessAllowed,
  handwritingLoading,
  handwritingError,
  pendingTranscriptions,
  onTranscription,
  onOpenHandwriting,
  onScanNew,
  onScanProofread,
  scannerFiles,
  onCloseScanner,
  onRemoveScanFile,
  onMoveScanFile,
  onSubmitScan,
  submittingScan,
  autoLogoutSeconds,
  targetPath,
  targetDriveLetter,
  busy,
  printingFileId,
  copyingFileId,
  copiedFileIds,
  printedFileIds,
  isCopyingAll,
  onBack,
  onPrint,
  onCopy,
  onCopyAll,
  onPrintHandwriting,
  onCopyHandwriting,
  handwritingPrintingId,
  handwritingCopyingId,
  handwritingCopiedIds,
}: {
  folder: KioskFolder;
  studentId: string;
  studentName: string;
  files: KioskFile[];
  source?: "drive" | "local";
  handwritingFiles: TranscriptionDriveFile[];
  handwritingAccessAllowed: boolean;
  handwritingLoading: boolean;
  handwritingError: string | null;
  pendingTranscriptions: number;
  onTranscription: () => void;
  onOpenHandwriting: () => void;
  onScanNew: () => void;
  onScanProofread: () => void;
  scannerFiles: TranscriptionDriveFile[] | null;
  onCloseScanner: () => void;
  onRemoveScanFile: (fileId: string) => void;
  onMoveScanFile: (fileId: string, direction: -1 | 1) => void;
  onSubmitScan: (documentName: string) => void;
  submittingScan: boolean;
  autoLogoutSeconds: number;
  targetPath: string;
  targetDriveLetter: string;
  busy: boolean;
  printingFileId: string | null;
  copyingFileId: string | null;
  copiedFileIds: Set<string>;
  printedFileIds: Set<string>;
  isCopyingAll: boolean;
  onBack: () => void;
  onPrint: (f: KioskFile) => void;
  onCopy: (f: KioskFile) => void;
  onCopyAll: () => void;
  onPrintHandwriting: (file: TranscriptionDriveFile) => void;
  onCopyHandwriting: (file: TranscriptionDriveFile) => void;
  handwritingPrintingId: string | null;
  handwritingCopyingId: string | null;
  handwritingCopiedIds: Set<string>;
}) {
  const [timeLeft, setTimeLeft] = useState(autoLogoutSeconds);
  const [scanMenuOpen, setScanMenuOpen] = useState(false);
  const [scanDocumentName, setScanDocumentName] = useState("");
  const [activeFolder, setActiveFolder] = useState<"folders" | "audio" | "handwriting">(handwritingAccessAllowed ? "folders" : "audio");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the selected subfolder when the student/access changes.
    setActiveFolder(handwritingAccessAllowed ? "folders" : "audio");
  }, [studentId, handwritingAccessAllowed]);
  const deadline = useRef(0);
  const busyRef = useRef(busy);
  const backRef = useRef(onBack);

  useEffect(() => {
    busyRef.current = busy;
    backRef.current = onBack;
  });

  useEffect(() => {
    const bump = () => { deadline.current = Date.now() + autoLogoutSeconds * 1000; };
    bump();
    const tick = window.setInterval(() => {
      if (busyRef.current) bump();
      const left = Math.ceil((deadline.current - Date.now()) / 1000);
      if (left <= 0) {
        window.clearInterval(tick);
        backRef.current();
        return;
      }
      setTimeLeft(left);
    }, 250);
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
    window.addEventListener("scroll", bump, { passive: true, capture: true });
    return () => {
      window.clearInterval(tick);
      events.forEach((ev) => window.removeEventListener(ev, bump));
      window.removeEventListener("scroll", bump, true);
    };
  }, [autoLogoutSeconds]);

  const documentFiles = files.filter((file) =>
    file.isWordDoc || file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name),
  );
  const isPdfFile = (file: KioskFile) =>
    file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
  const audioPdfUrl = (fileId: string, inline = false) =>
    "/api/drive/download?fileId=" + encodeURIComponent(fileId) + (inline ? "&inline=1" : "");
  const handwritingUrl = (fileId: string, download = false) =>
    "/api/transcription/handwriting-file?studentId=" + encodeURIComponent(studentId) +
    "&fileId=" + encodeURIComponent(fileId) + (download ? "&download=1" : "");

  const openHandwriting = () => {
    setActiveFolder("handwriting");
    onOpenHandwriting();
  };

  return (
    <>
    {scannerFiles && (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/90 p-3 backdrop-blur-md sm:p-6">
        <section dir="rtl" className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-white/15 bg-slate-900 shadow-2xl">
          <header className="flex items-center justify-between border-b border-white/10 p-4 sm:p-5">
            <div>
              <h2 className="text-xl font-black text-white">בדיקת עמודי הסריקה</h2>
              <p className="mt-1 text-sm text-slate-400">אפשר להסיר עמודים ולשנות את הסדר לפני המשך התהליך</p>
            </div>
            <button type="button" onClick={onCloseScanner} aria-label="סגירה" className="rounded-xl p-2 text-slate-300 hover:bg-white/10"><X className="h-5 w-5" /></button>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {scannerFiles.length === 0 ? (
              <p className="py-12 text-center text-slate-300">לא נותרו עמודים בבחירה.</p>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {scannerFiles.map((file, index) => {
                  const src = "/api/transcription/scan-file?studentId=" + encodeURIComponent(studentId) + "&fileId=" + encodeURIComponent(file.id);
                  const isPdf = file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
                  return (
                    <article key={file.id} className="overflow-hidden rounded-2xl border border-white/10 bg-slate-950/70">
                      <div className="flex items-center justify-between gap-2 p-3">
                        <span className="text-sm font-bold text-white">עמוד {index + 1}</span>
                        <span className="max-w-[65%] truncate text-xs text-slate-400" title={file.name}>{file.name}</span>
                      </div>
                      <div className="flex h-64 items-center justify-center bg-white">
                        {isPdf ? (
                          <iframe title={file.name} src={src + "#toolbar=0&navpanes=0"} className="h-full w-full" />
                        ) : (
                          <img src={src} alt={"תצוגת סריקה " + file.name} className="max-h-full max-w-full object-contain" />
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 p-3">
                        <div className="flex gap-2">
                          <button type="button" onClick={() => onMoveScanFile(file.id, -1)} disabled={index === 0} aria-label="הזז למעלה" className="rounded-lg bg-white/10 p-2 text-white disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                          <button type="button" onClick={() => onMoveScanFile(file.id, 1)} disabled={index === scannerFiles.length - 1} aria-label="הזז למטה" className="rounded-lg bg-white/10 p-2 text-white disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                        </div>
                        <button type="button" onClick={() => onRemoveScanFile(file.id)} className="flex items-center gap-1 rounded-lg bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25"><X className="h-4 w-4" /> הסר עמוד</button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
          <footer className="flex flex-col gap-3 border-t border-white/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-slate-300">{scannerFiles.length} עמודים בבחירה</span>
              <button type="button" onClick={onCloseScanner} disabled={submittingScan} className="rounded-xl border border-white/15 px-5 py-3 text-sm font-bold text-white hover:bg-white/10 disabled:opacity-40">סגירה</button>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-[220px] flex-1 text-sm font-bold text-white">
                שם המסמך
                <input value={scanDocumentName} onChange={(event) => setScanDocumentName(event.target.value)} maxLength={100} placeholder="לדוגמה: מסמך סריקה" className="mt-1.5 h-12 w-full rounded-xl border border-white/15 bg-slate-950 px-4 text-white outline-none focus:border-emerald-400" />
              </label>
              <button type="button" onClick={() => onSubmitScan(scanDocumentName.trim())} disabled={submittingScan || scannerFiles.length === 0 || scanDocumentName.trim().length < 2} className="flex h-12 items-center gap-2 rounded-xl bg-emerald-500 px-5 text-sm font-black text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40">
                {submittingScan ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                שלח לתמלול
              </button>
            </div>
            <p className="text-xs text-slate-400">העמודים יישלחו לפי הסדר המוצג לאחר בדיקתך</p>
          </footer>
        </section>
      </div>
    )}
    <div className="mx-auto flex w-full max-w-7xl flex-1 select-none flex-col gap-5 p-5">
      <div className="panel flex flex-wrap items-center justify-between gap-4 !rounded-2xl p-4">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-gold-300 to-gold-600 text-navy-900 shadow-lg shadow-gold-500/25">
            {activeFolder === "handwriting" ? <PenLine className="h-7 w-7" /> : activeFolder === "audio" ? <Mic className="h-7 w-7" /> : <FolderOpen className="h-7 w-7" />}
          </div>
          <div>
            <h2 className="flex flex-wrap items-baseline gap-x-2 text-2xl font-black text-white">
              <span className="text-lg font-bold text-slate-300">שלום,</span>
              <span className="text-gold-gradient">{studentName || folder.name}</span>
            </h2>
            <p className="mt-0.5 flex items-center gap-2 text-sm font-medium text-slate-400">
              {activeFolder === "folders"
                ? "בחר תיקיית תמלול כדי להציג את הקבצים שבתוכה"
                : activeFolder === "audio"
                  ? "קובצי התמלול הקולי של החשבון · " + documentFiles.length + " מסמכים"
                  : "מסמכי Word וקובצי PDF של כתב היד · " + handwritingFiles.length + " קבצים"}
              {source === "local" && <span className="flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-bold text-amber-200"><Database className="h-3 w-3" /> מכונן מקומי</span>}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {handwritingAccessAllowed && activeFolder !== "folders" && (
            <FxButton variant="ghost" onClick={() => setActiveFolder("folders")} className="h-11 px-4 text-sm">
              <ArrowLeft className="h-4 w-4" /><span>חזרה לתיקיות</span>
            </FxButton>
          )}
          <div className="relative">
            <FxButton
              variant="emerald"
              onClick={() => setScanMenuOpen((open) => !open)}
              className="h-12 px-4 text-sm"
              aria-expanded={scanMenuOpen}
              aria-haspopup="menu"
            >
              <PenLine className="h-4 w-4" /><span>סרוק קבצים</span>
            </FxButton>
            {scanMenuOpen && (
              <div role="menu" className="absolute end-0 top-full z-50 mt-2 min-w-48 overflow-hidden rounded-2xl border border-white/15 bg-slate-950 p-1.5 shadow-2xl">
                <button type="button" role="menuitem" onClick={() => { setScanMenuOpen(false); onScanNew(); }} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-right text-sm font-bold text-white transition hover:bg-white/10">
                  <FileText className="h-4 w-4 text-emerald-300" /><span>סריקה חדשה</span>
                </button>
                <button type="button" role="menuitem" onClick={() => { setScanMenuOpen(false); onScanProofread(); }} className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-right text-sm font-bold text-white transition hover:bg-white/10">
                  <PenLine className="h-4 w-4 text-amber-300" /><span>הגהה</span>
                </button>
              </div>
            )}
          </div>
          {activeFolder === "audio" && pendingTranscriptions > 0 && (
            <div className="flex h-10 items-center gap-2 rounded-xl border border-amber-300/20 bg-amber-300/[0.07] px-3 text-xs font-bold text-amber-100"><Clock className="h-4 w-4" /> {pendingTranscriptions} בתהליך תמלול</div>
          )}
          {activeFolder === "audio" && documentFiles.length > 1 && (
            <FxButton variant="emerald" onClick={onCopyAll} disabled={isCopyingAll} className="h-12 px-4 text-sm" title={"העתקת כל המסמכים אל " + targetPath}>
              {isCopyingAll ? <Loader2 className="keep-anim h-4 w-4 animate-spin" /> : <Usb className="h-4 w-4" />}
              <span>העתק הכל לדיסק און קי</span>
              <span className="hidden font-mono text-[11px] opacity-80 xl:inline" dir="ltr">({targetDriveLetter}:)</span>
            </FxButton>
          )}
          <CountdownRing timeLeft={timeLeft} total={autoLogoutSeconds} />
          <FxButton variant="ghost" onClick={onBack} className="h-12 px-5 text-sm"><LogOut className="h-4 w-4" /><span>סיום ויציאה</span></FxButton>
        </div>
      </div>

      {activeFolder === "folders" ? (
        <div className="grid grid-cols-1 gap-5 pb-4 sm:grid-cols-2">
          <button type="button" onClick={() => setActiveFolder("audio")} className="panel group flex min-h-48 items-center gap-5 rounded-3xl p-6 text-right transition hover:-translate-y-1 hover:border-sky-300/40 hover:bg-sky-300/[0.06]">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-sky-300/20 bg-sky-400/10 text-sky-300"><Folder className="h-10 w-10 transition group-hover:scale-110" /></div>
            <div className="min-w-0 flex-1">
              <h3 className="text-xl font-black text-white">תמלול קולי</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">המסמכים שהתקבלו עבור החשבון מתהליך התמלול הקולי</p>
              <p className="mt-3 text-xs font-bold text-sky-200">{documentFiles.length} קבצים</p>
            </div>
            <ArrowLeft className="h-5 w-5 shrink-0 text-slate-500 transition group-hover:-translate-x-1 group-hover:text-sky-200" />
          </button>

          {handwritingAccessAllowed && <button type="button" onClick={openHandwriting} className="panel group flex min-h-48 items-center gap-5 rounded-3xl p-6 text-right transition hover:-translate-y-1 hover:border-rose-300/40 hover:bg-rose-300/[0.06]">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-rose-300/20 bg-rose-400/10 text-rose-300"><Folder className="h-10 w-10 transition group-hover:scale-110" /></div>
            <div className="min-w-0 flex-1">
              <h3 className="text-xl font-black text-white">תמלול כתבי יד</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">מסמכי Word וקובצי PDF של התלמיד</p>
              <p className="mt-3 text-xs font-bold text-rose-200">{handwritingLoading ? "טוען..." : handwritingFiles.length + " קבצים"}</p>
            </div>
            {handwritingLoading ? <Loader2 className="h-5 w-5 animate-spin text-rose-200" /> : <ArrowLeft className="h-5 w-5 shrink-0 text-slate-500 transition group-hover:-translate-x-1 group-hover:text-rose-200" />}
          </button>}
        </div>
      ) : activeFolder === "audio" ? (
        documentFiles.length > 0 ? (
          <div className="grid grid-cols-1 gap-5 pb-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {documentFiles.map((file, index) => isPdfFile(file) ? (
              <article key={file.id} className="panel flex flex-col gap-3 rounded-3xl p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-300/20 bg-rose-400/10 text-rose-300"><FileText className="h-5 w-5" /></div>
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words text-sm font-bold text-white">{file.name}</h3>
                    <p className="mt-1 text-[11px] text-slate-400">PDF{file.size ? " · " + formatSize(file.size) : ""}</p>
                  </div>
                </div>
                <PdfTextPreview
                  src={audioPdfUrl(file.id, true)}
                  className="h-72 w-full"
                  title={"תצוגת טקסט: " + file.name}
                />
                <div className="flex justify-end">
                  <a href={audioPdfUrl(file.id, false) + "&name=" + encodeURIComponent(file.name)} className="flex h-10 items-center justify-center gap-2 rounded-xl bg-sky-400/15 px-3 text-sm font-bold text-sky-100 hover:bg-sky-400/25"><Download className="h-4 w-4" /> הורדת קובץ PDF</a>
                </div>
                <div className="grid grid-cols-[1fr_1.45fr] gap-2.5">
                  <FxButton
                    variant={printedFileIds.has(file.id) ? "doneBlue" : "navy"}
                    disabled={printingFileId === file.id}
                    onClick={() => onPrint(file)}
                    className="h-12 px-2 text-[13px] leading-tight"
                  >
                    {printingFileId === file.id ? <Loader2 className="keep-anim h-4 w-4 shrink-0 animate-spin" /> : <Printer className="h-4 w-4 shrink-0" />}
                    <span>{printingFileId === file.id ? "שולח..." : printedFileIds.has(file.id) ? "הדפס שוב" : "הדפסה"}</span>
                  </FxButton>
                  <FxButton
                    variant={copiedFileIds.has(file.id) ? "done" : "emerald"}
                    disabled={copyingFileId === file.id}
                    onClick={() => onCopy(file)}
                    className="h-12 px-2 text-[13px] leading-tight"
                    title={`העתק לדיסק און קי (כונן ${targetDriveLetter}:)`}
                  >
                    {copyingFileId === file.id ? <Loader2 className="keep-anim h-4 w-4 shrink-0 animate-spin" /> : <Usb className="h-4 w-4 shrink-0" />}
                    <span>{copyingFileId === file.id ? "מעתיק..." : copiedFileIds.has(file.id) ? "הועתק" : "העתק ל-USB"}</span>
                  </FxButton>
                </div>
              </article>
            ) : (
              <FileCard key={file.id} file={file} index={index} driveLabel={targetDriveLetter}
                isPrinting={printingFileId === file.id} isCopying={copyingFileId === file.id}
                isCopied={copiedFileIds.has(file.id)} isPrinted={printedFileIds.has(file.id)}
                onPrint={onPrint} onCopy={onCopy} />
            ))}
          </div>
        ) : (
          <div className="panel mx-auto my-auto w-full max-w-md p-10 text-center">
            <FileText className="mx-auto mb-4 h-10 w-10 text-slate-400" />
            <h3 className="mb-1 font-serif text-xl font-bold text-white">תיקיית התמלול הקולי ריקה</h3>
            <p className="text-sm text-slate-400">כאשר יתקבל תמלול קולי, המסמך יופיע כאן.</p>
          </div>
        )
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 pb-4">
          {handwritingLoading ? (
            <div className="panel flex min-h-48 items-center justify-center gap-3 text-sm text-slate-300"><Loader2 className="h-5 w-5 animate-spin" /> טוען את קובצי כתב היד...</div>
          ) : handwritingError ? (
            <div className="panel mx-auto my-auto w-full max-w-xl p-8 text-center"><PenLine className="mx-auto mb-3 h-9 w-9 text-rose-300" /><p className="text-sm leading-relaxed text-rose-100">{handwritingError}</p></div>
          ) : handwritingFiles.length ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {handwritingFiles.map((file) => {
                const isPdf = file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
                const ext = (file.name.match(/\.([^.]+)$/)?.[1] || (isPdf ? "pdf" : "docx")).toUpperCase();
                const title = file.name.replace(/\.[^.]+$/, "");
                const previewUrl =
                  "/api/transcription/handwriting-preview?studentId=" + encodeURIComponent(studentId) + "&fileId=" + encodeURIComponent(file.id);
                return (
                  <article key={file.id} className="panel flex h-full select-none flex-col rounded-3xl p-4">
                    <div className="mb-3 flex items-start gap-3">
                      <div className={"flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border " + (isPdf ? "border-rose-300/20 bg-rose-400/10 text-rose-300" : "border-sky-300/20 bg-sky-400/10 text-sky-300")}>
                        <FileText className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="line-clamp-2 text-[15px] font-bold leading-snug text-white" title={file.name}>{title}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-slate-400">
                          <span className={"rounded px-1.5 py-px font-mono text-[10px] " + (isPdf ? "bg-rose-400/15 text-rose-200" : "bg-sky-400/15 text-sky-200")}>{ext}</span>
                          {file.size ? <span>{formatSize(file.size)}</span> : null}
                          {file.modifiedTime ? <span>· עודכן {new Date(file.modifiedTime).toLocaleDateString("he-IL")}</span> : null}
                        </div>
                      </div>
                    </div>
                    <div className="relative mb-3.5 h-64 w-full overflow-hidden rounded-xl bg-white ring-1 ring-white/10" aria-label={"תצוגה מקדימה של " + title}>
                      {isPdf ? (
                        <PdfTextPreview
                          src={handwritingUrl(file.id)}
                          className="h-full w-full"
                          title={"תצוגת טקסט: " + file.name}
                        />
                      ) : (
                        <iframe title={"תצוגה מקדימה: " + file.name} src={previewUrl} scrolling="no" className="h-full w-full border-0 bg-white" />
                      )}
                      <div className="absolute left-2 top-2 z-10 flex flex-col gap-1.5">
                        {handwritingCopiedIds.has(file.id) && <span className="flex items-center gap-1 rounded-lg border border-emerald-300/50 bg-emerald-500/90 px-2 py-0.5 text-[11px] font-bold text-white shadow-lg"><CheckCircle2 className="h-3.5 w-3.5" /> הועתק</span>}
                      </div>
                    </div>
                    <div className="mt-auto grid grid-cols-[1fr_1.45fr] gap-2.5">
                      <FxButton variant="navy" disabled={handwritingPrintingId === file.id} onClick={() => onPrintHandwriting(file)} className="h-12 px-2 text-[13px] leading-tight">
                        {handwritingPrintingId === file.id ? <Loader2 className="keep-anim h-4 w-4 shrink-0 animate-spin" /> : <Printer className="h-4 w-4 shrink-0" />}
                        <span>{handwritingPrintingId === file.id ? "שולח..." : "הדפסה"}</span>
                      </FxButton>
                      <FxButton variant={handwritingCopiedIds.has(file.id) ? "done" : "emerald"} disabled={handwritingCopyingId === file.id} onClick={() => onCopyHandwriting(file)} className="h-12 px-2 text-[13px] leading-tight" title={"העתק לדיסק און קי (כונן " + targetDriveLetter + ":)"}>
                        {handwritingCopyingId === file.id ? <Loader2 className="keep-anim h-4 w-4 shrink-0 animate-spin" /> : <Usb className="h-4 w-4 shrink-0" />}
                        <span>{handwritingCopyingId === file.id ? "מעתיק..." : handwritingCopiedIds.has(file.id) ? "הועתק" : "העתק לדיסק און קי"}</span>
                      </FxButton>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="panel mx-auto my-auto w-full max-w-md p-10 text-center">
              <FileText className="mx-auto mb-4 h-10 w-10 text-slate-400" />
              <h3 className="mb-1 font-serif text-xl font-bold text-white">לא נמצאו מסמכי Word או PDF בכתב היד</h3>
              <p className="text-sm text-slate-400">כאשר יועלו מסמכי Word או PDF לתיקיית התלמיד ב-Google Drive, הם יופיעו כאן.</p>
            </div>
          )}
        </div>
      )}
    </div>
    </>
  );
}
