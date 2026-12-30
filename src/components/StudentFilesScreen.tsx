"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, CheckCircle2, Clock, Download, FileText, Folder, FolderOpen, Loader2,
  LogOut, Mic, PenLine, Timer, Usb, Database, Printer, RefreshCw, Compass, MessageSquare, Mail, Ellipsis
} from "lucide-react";
import type { KioskFile, KioskFolder, TranscriptionDriveFile } from "@/lib/types";
import type { StudentQuota } from "@/lib/usage-quotas";
import { groupHandwritingDocuments, isHandwritingPdf } from "@/lib/handwriting-documents";
import { useFx } from "@/lib/client/fx";
import { FileCard } from "./FileCard";
import { FxButton } from "./FxButton";
import { ScanModal } from "./ScanModal";
import { AnchoredChoices } from "./AnchoredChoices";
import { PdfTextPreview } from "./PdfTextPreview";
import { ScannerPageReview } from "./ScannerPageReview";
import { StudentUsageQuota } from "./StudentUsageQuota";

const studentToolClass = "inline-flex min-h-10 max-w-full items-center gap-2 rounded-full border border-[#c8ac82] bg-[#fff9ef] px-4 py-2 text-sm font-semibold leading-snug text-[#543722] hover:bg-[#f3e3c7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8d6122]";
const defaultMailSuffix = "@gmail.com";
const mailCheckTimes = [15_000, 180_000, 360_000, 540_000];
const choiceClass = "aspect-square w-full flex-col gap-3 px-2 text-sm leading-tight";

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
  audioAccessAllowed,
  handwritingAccessAllowed,
  handwritingLoading,
  handwritingError,
  pendingTranscriptions,
  onTranscription,
  phoneUploadEnabled,
  onOpenHandwriting,
  onScanNew,
  onMachineIntake,
  scanPracticeMenu = false,
  onPracticeScan,
  onPracticeMenuClose,
  onScanProofread,
  scanBlocked,
  initialQuota,
  showQuota,
  pauseQuotaDialogs,
  onTour,
  onFeedback,
  newScanEnabled,
  hiSichosi,
  proofreadScanEnabled,
  scannerFiles,
  scannerMode,
  onCloseScanner,
  onScanMore,
  onSubmitScan,
  onSubmitProofread,
  scanSubmitError,
  submittingScan,
  scanSendingInBackground,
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
  onPrintWritingInstructions,
  onRefresh,
  refreshing,
  printingWritingInstructions,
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
  audioAccessAllowed: boolean;
  handwritingAccessAllowed: boolean;
  handwritingLoading: boolean;
  handwritingError: string | null;
  pendingTranscriptions: number;
  onTranscription: () => void;
  phoneUploadEnabled: boolean;
  onOpenHandwriting: () => void;
  onScanNew: () => void;
  onMachineIntake?: () => void;
  scanPracticeMenu?: boolean;
  onPracticeScan?: () => void;
  onPracticeMenuClose?: () => void;
  onScanProofread: () => void;
  scanBlocked: boolean;
  initialQuota: StudentQuota | null;
  showQuota: boolean;
  pauseQuotaDialogs: boolean;
  onTour?: () => void;
  onFeedback?: () => void;
  newScanEnabled: boolean;
  hiSichosi: boolean;
  proofreadScanEnabled: boolean;
  scannerFiles: TranscriptionDriveFile[] | null;
  scannerMode: "new" | "proofread";
  onCloseScanner: () => void;
  onScanMore: () => void;
  onSubmitScan: (documentName: string, pages: { fileId: string; pageNumber: number }[]) => void;
  onSubmitProofread: (targetFileId: string, pages: { fileId: string; pageNumber: number }[]) => void;
  scanSubmitError: string | null;
  submittingScan: boolean;
  scanSendingInBackground: boolean;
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
  onPrintWritingInstructions: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  printingWritingInstructions: boolean;
  onCopy: (f: KioskFile) => void;
  onCopyAll: () => void;
  onPrintHandwriting: (file: TranscriptionDriveFile, displayName?: string, includeInstructions?: boolean) => void;
  onCopyHandwriting: (file: TranscriptionDriveFile) => void;
  handwritingPrintingId: string | null;
  handwritingCopyingId: string | null;
  handwritingCopiedIds: Set<string>;
}) {
  const [moreOptionsAnchor, setMoreOptionsAnchor] = useState<HTMLButtonElement | null>(null);
  const closeMoreOptions = useCallback(() => setMoreOptionsAnchor(null), []);
  const [mailMode, setMailMode] = useState(false);
  const [mailSelected, setMailSelected] = useState<string[]>([]);
  const [mailAddress, setMailAddress] = useState("");
  const [mailDialog, setMailDialog] = useState<"availability" | "send" | "update" | null>(null);
  const [mailBlocked, setMailBlocked] = useState(false);
  const [savedMailAddress, setSavedMailAddress] = useState("");
  const [mailBusy, setMailBusy] = useState(false);
  const mailDelivery = useRef<AbortController | null>(null);
  useEffect(() => () => mailDelivery.current?.abort(), [studentId]);
  const [mailError, setMailError] = useState("");
  const [mailStatus, setMailStatus] = useState("");
  const [proofreadPrint, setProofreadPrint] = useState<TranscriptionDriveFile | null>(null);
  const [previewCounts, setPreviewCounts] = useState<Record<string, number>>({});
  const [reportedCounts, setReportedCounts] = useState<Record<string, { count: number; source: "activity" | "hi-sichosi" }>>({});

  useEffect(() => {
    if (!studentId || !handwritingFiles.length) return;
    const controller = new AbortController();
    void fetch("/api/transcription/handwriting-folder?reportedCounts=1&studentId=" + encodeURIComponent(studentId), {
      cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) return;
      const result = await response.json() as { counts?: Array<{ id: string; count: number; source: "activity" | "hi-sichosi" }> };
      if (!controller.signal.aborted) setReportedCounts(Object.fromEntries((result.counts ?? []).map(item => [item.id, item])));
    }).catch(() => { /* The document remains available while its count is unavailable. */ });
    return () => controller.abort();
  }, [studentId, handwritingFiles]);
  const [quotaRefreshRevision, setQuotaRefreshRevision] = useState(0);
  const [timeLeft, setTimeLeft] = useState(autoLogoutSeconds);
  const [actionMenu, setActionMenu] = useState<
    { kind: "scan"; anchor: HTMLButtonElement } |
    { kind: "print"; anchor: HTMLButtonElement; documentId: string } | null
  >(null);
  const closeActionMenu = useCallback(() => {
    setActionMenu((current) => current === actionMenu ? null : current);
  }, [actionMenu]);
  const canShowFolderPicker = audioAccessAllowed && handwritingAccessAllowed;
  const initialFolder = canShowFolderPicker ? "folders" : audioAccessAllowed ? "audio" : "handwriting";
  const [selectedFolder, setActiveFolder] = useState<"folders" | "audio" | "handwriting">(initialFolder);
  const activeFolder = scanPracticeMenu ? "handwriting" : selectedFolder;
  const scanAnchor = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!scanPracticeMenu) return;
    const frame = requestAnimationFrame(() => {
      if (scanAnchor.current) setActionMenu({ kind: "scan", anchor: scanAnchor.current });
    });
    return () => cancelAnimationFrame(frame);
  }, [scanPracticeMenu]);
  const closeScanMenu = useCallback(() => {
    closeActionMenu();
    if (scanPracticeMenu) onPracticeMenuClose?.();
  }, [closeActionMenu, onPracticeMenuClose, scanPracticeMenu]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the selected subfolder when the student/access changes.
    setActiveFolder(initialFolder);
  }, [studentId, initialFolder]);
  const deadline = useRef(0);
  const busyRef = useRef(busy);
  const backRef = useRef(onBack);

  useEffect(() => {
    busyRef.current = busy || mailBusy;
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

  const handwritingDocuments = useMemo(
    () => groupHandwritingDocuments(handwritingFiles, { includeProofreadVersions: !hiSichosi }),
    [handwritingFiles, hiSichosi],
  );
  const documentFiles = files.filter((file) =>
    file.isWordDoc || file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name),
  );
  const mailFiles = (activeFolder === "audio" ? documentFiles : handwritingDocuments.map(item => item.activeFile))
    .filter(file => /\.(docx?|pdf)$/i.test(file.name) && !file.mimeType.startsWith("application/vnd.google-apps."));
  const eligibleMailIds = mailSelected.filter(id => mailFiles.some(file => file.id === id));

  async function openMail(updateAddress = false) {
    closeMoreOptions();
    setMailBusy(true);
    setMailStatus(updateAddress ? "טוען את כתובת המייל…" : "בודק אם ניתן לשלוח קבצים היום…");
    try {
      const response = await fetch("/api/student-mail", { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "שירות השליחה אינו זמין.");
      const savedEmail = typeof data.email === "string" ? data.email : "";
      setSavedMailAddress(savedEmail);
      setMailAddress(savedEmail || defaultMailSuffix);
      setMailError("");
      if (updateAddress) {
        setMailStatus("");
        setMailDialog("update");
        return;
      }
      setMailBlocked(data.blocked === true);
      setMailStatus("");
      setMailDialog("availability");
    } catch (reason) {
      setMailStatus(reason instanceof Error ? reason.message : "שירות השליחה אינו זמין.");
    } finally {
      setMailBusy(false);
    }
  }

  function selectMailFiles() {
    if (activeFolder === "folders") setActiveFolder(handwritingAccessAllowed ? "handwriting" : "audio");
    setMailMode(true);
    setMailSelected([]);
    setMailDialog(null);
    setMailStatus("בחר את קובצי המקור שברצונך לשלוח.");
  }

  async function saveMailAddress() {
    setMailBusy(true);
    setMailError("");
    try {
      const response = await fetch("/api/student-mail", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: mailAddress }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.email !== "string") throw new Error(result.error || "שמירת הכתובת נכשלה.");
      setSavedMailAddress(result.email);
      setMailAddress(result.email);
      setMailDialog(null);
      setMailStatus("כתובת המייל עודכנה.");
    } catch (reason) {
      setMailError(reason instanceof Error ? reason.message : "שמירת הכתובת נכשלה.");
    } finally {
      setMailBusy(false);
    }
  }

  function scheduleMailDeliveryChecks(requestId: string) {
    mailDelivery.current?.abort();
    const controller = new AbortController();
    mailDelivery.current = controller;
    const timers = mailCheckTimes.map(delay => window.setTimeout(() => {
      void fetch("/api/student-mail?" + new URLSearchParams({ requestId }), {
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
      }).catch(() => {});
    }, delay));
    controller.signal.addEventListener("abort", () => timers.forEach(timer => window.clearTimeout(timer)), { once: true });
  }

  async function sendMail() {
    const requestId = crypto.randomUUID();
    setMailBusy(true);
    setMailError("");
    try {
      const response = await fetch("/api/student-mail", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: activeFolder, fileIds: eligibleMailIds, email: mailAddress, requestId }),
      });
      const result = await response.json();
      if (!response.ok || !result.sent) throw new Error(result.error || "השליחה נכשלה.");
      scheduleMailDeliveryChecks(requestId);
      setMailMode(false);
      setMailDialog(null);
      setSavedMailAddress(mailAddress.trim());
      setMailSelected([]);
      setMailStatus("הקבצים נשלחו למייל. אפשר לשלוח שוב אחרי חצות.");
    } catch (reason) {
      setMailError(reason instanceof Error ? reason.message : "השליחה נכשלה.");
    } finally {
      setMailBusy(false);
    }
  }

  const isPdfFile = (file: KioskFile) =>
    file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
  const audioPdfUrl = (fileId: string, inline = false) =>
    "/api/drive/download?fileId=" + encodeURIComponent(fileId) + "&studentId=" + encodeURIComponent(studentId) + (inline ? "&inline=1" : "");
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
      <ScannerPageReview
        studentId={studentId}
        files={scannerFiles}
        mode={scannerMode}
        existingDocuments={handwritingDocuments.filter((document) => !document.ambiguous)}
        onClose={onCloseScanner}
        onScanMore={onScanMore}
        scanBlocked={scanBlocked}
        scanEnabled={scannerMode === "proofread" ? proofreadScanEnabled : newScanEnabled}
        skipNaming={hiSichosi}
        onSubmit={onSubmitScan}
        onSubmitProofread={onSubmitProofread}
        submitError={scanBlocked ? "חשבונך נחסם. לשחרור אנא פנה לאחראי." : scanSubmitError}
        submitting={submittingScan}
        hidden={scanSendingInBackground}
      />
    )}
    {!hiSichosi && proofreadPrint && (
      <ScanModal title="האם להדפיס גם את קובץ ההוראות?" onClose={() => setProofreadPrint(null)}>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <FxButton variant="emerald" className="min-h-12" onClick={() => { setProofreadPrint(null); onPrintHandwriting(proofreadPrint, undefined, true); }}>הדפס גם</FxButton>
          <FxButton variant="navy" className="min-h-12" onClick={() => { setProofreadPrint(null); onPrintHandwriting(proofreadPrint); }}>אין צורך</FxButton>
        </div>
      </ScanModal>
    )}
    <div data-tour-workspace className="mx-auto flex w-full max-w-7xl flex-1 select-none flex-col gap-5 p-5">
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
                  : "מסמכי Word וקובצי PDF של כתב היד · " + handwritingDocuments.length + " מסמכים"}
              {source === "local" && <span className="flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-bold text-amber-200"><Database className="h-3 w-3" /> מכונן מקומי</span>}
            </p>
            {showQuota && <StudentUsageQuota studentId={studentId} submitting={submittingScan} refreshRevision={quotaRefreshRevision}
              initialQuota={initialQuota} pauseDialogs={pauseQuotaDialogs} />}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canShowFolderPicker && !mailMode && activeFolder !== "folders" && (
            <FxButton data-tour-target="folders" variant="ghost" onClick={() => setActiveFolder("folders")} className="h-11 px-4 text-sm">
              <ArrowLeft className="h-4 w-4" /><span>חזרה לתיקיות</span>
            </FxButton>
          )}
          {activeFolder === "audio" && phoneUploadEnabled && (
            <FxButton data-tour-target="phone" variant="emerald" onClick={onTranscription} className="h-12 px-4 text-sm">
              <Mic className="h-4 w-4" /><span>העלה לתמלול טלפוני</span>
            </FxButton>
          )}
          <FxButton data-tour-target="refresh" variant="ghost" onClick={() => {
            if (refreshing) return;
            onRefresh();
            setQuotaRefreshRevision((revision) => revision + 1);
          }} disabled={busy} aria-busy={refreshing} className="h-12 px-4 text-sm">
            <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
            <span>{refreshing ? "מרענן מסמכים…" : "רענן מסמכים"}</span>
          </FxButton>
          <FxButton data-tour-target="instructions" variant="gold" onClick={onPrintWritingInstructions} disabled={busy} className="h-12 px-4 text-sm">
            {printingWritingInstructions ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
            <span>הדפס הוראות כתיבה</span>
          </FxButton>
          {activeFolder === "handwriting" && (
            <FxButton ref={scanAnchor} data-tour-target="scan" variant="emerald" onClick={(event) => {
              const anchor = event.currentTarget;
              setActionMenu((current) => current?.anchor === anchor ? null : { kind: "scan", anchor });
            }} className="h-12 px-4 text-sm" disabled={!scanPracticeMenu && (scanBlocked || submittingScan)} aria-haspopup="dialog" aria-expanded={actionMenu?.kind === "scan"}>
              {scanBlocked && !scanPracticeMenu ? (
                <span className="flex flex-col items-center leading-tight">
                  <span>חשבונך נחסם</span>
                  <span className="text-xs">לשחרור אנא פנה לאחראי</span>
                </span>
              ) : <><PenLine className="h-4 w-4" /><span>סרוק קבצים</span></>}
            </FxButton>
          )}
          {activeFolder === "handwriting" && onMachineIntake && !scanPracticeMenu && newScanEnabled && (
            <FxButton variant="navy" onClick={() => { closeActionMenu(); onMachineIntake(); }}
              disabled={submittingScan} className="h-12 px-4 text-sm">
              <Printer className="h-4 w-4" /><span>קליטה מהמכונה</span>
            </FxButton>
          )}
          {activeFolder === "handwriting" && (!scanBlocked || scanPracticeMenu) && actionMenu?.kind === "scan" && (
            <AnchoredChoices anchor={actionMenu.anchor} label="אפשרויות סריקה" onClose={closeScanMenu} single={hiSichosi}>
              <FxButton variant="navy" disabled={!newScanEnabled && !scanPracticeMenu} onClick={() => {
                closeActionMenu();
                if (scanPracticeMenu) onPracticeScan?.();
                else onScanNew();
              }} className={choiceClass + (scanPracticeMenu ? " ring-2 ring-amber-400" : "")}>
                <FileText className="h-6 w-6 text-emerald-300" /><span>סריקה חדשה</span>
                {scanPracticeMenu ? <span className="text-xs">לחץ כאן לתרגול</span> : !newScanEnabled && <span className="text-xs">מושבתת בעמדה</span>}
              </FxButton>
              {!hiSichosi && <FxButton variant="navy" disabled={scanPracticeMenu || !proofreadScanEnabled} onClick={() => {
                if (scanPracticeMenu) return;
                closeActionMenu();
                onScanProofread();
              }} className={choiceClass}>
                <PenLine className="h-6 w-6 text-amber-300" /><span>סריקת הגהה</span>
                {!scanPracticeMenu && !proofreadScanEnabled && <span className="text-xs">מושבתת בעמדה</span>}
              </FxButton>}
            </AnchoredChoices>
          )}
          {scanSendingInBackground && <span role="status" className="text-sm text-slate-300">שולח את הכתבים לתמלול…</span>}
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
          <FxButton data-tour-target="exit" variant="ghost" onClick={onBack} className="h-12 px-5 text-sm"><LogOut className="h-4 w-4" /><span>סיום ויציאה</span></FxButton>
        </div>
      </div>

      <div className="-mt-2 flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm text-[#6e5032]">{mailStatus}</p>
        <button type="button" className={studentToolClass} data-tour-target="more-options"
          aria-haspopup="dialog" aria-expanded={Boolean(moreOptionsAnchor)}
          onClick={event => setMoreOptionsAnchor(moreOptionsAnchor ? null : event.currentTarget)}>
          <Ellipsis className="size-4" aria-hidden="true" /> אפשרויות נוספות
        </button>
        {moreOptionsAnchor && <AnchoredChoices list anchor={moreOptionsAnchor} label="אפשרויות נוספות" onClose={closeMoreOptions}>
          {onTour && <button type="button" data-tour-target="tour" onClick={() => { closeMoreOptions(); onTour(); }} className={studentToolClass}>
            <Compass className="size-4" aria-hidden="true" /> סייר
          </button>}
          {onFeedback && <button type="button" data-tour-target="feedback" onClick={() => { closeMoreOptions(); onFeedback(); }} className={studentToolClass}>
            <MessageSquare className="size-4" aria-hidden="true" /> שליחת פנייה
          </button>}
          <button type="button" disabled={mailBusy} onClick={() => void openMail()} className={studentToolClass}>
            <Mail className="size-4" aria-hidden="true" /> שליחת הקבצים למייל
          </button>
          <button type="button" disabled={mailBusy} onClick={() => void openMail(true)} className={studentToolClass}>
            <Mail className="size-4" aria-hidden="true" /> עדכון מייל
          </button>
        </AnchoredChoices>}
      </div>

      {mailDialog === "availability" && <ScanModal title="שליחת הקבצים למייל" onClose={() => setMailDialog(null)}>
        <p className="my-4">{mailBlocked ? "כבר נרשמה שליחה היום. ניתן לשלוח שוב אחרי חצות." : "אפשר לשלוח קבצים למייל פעם אחת ביום."}</p>
        <button type="button" className={studentToolClass} onClick={mailBlocked ? () => setMailDialog(null) : selectMailFiles}>
          {mailBlocked ? "הבנתי" : "המשך לבחירת קבצים"}
        </button>
      </ScanModal>}
      {(mailDialog === "send" || mailDialog === "update") && <ScanModal title={mailDialog === "update" ? "עדכון מייל" : "שליחת קבצים למייל"}
        onClose={() => { if (!mailBusy) setMailDialog(null); }}>
        <form className="mt-4 space-y-3" onSubmit={event => {
          event.preventDefault();
          if (!mailBusy) void (mailDialog === "update" ? saveMailAddress() : sendMail());
        }}>
          <label className="block">כתובת מייל
            <input type="text" inputMode="email" autoComplete="email" name="email" dir="ltr" value={mailAddress}
              pattern={String.raw`[^\s@]+@[^\s@]+\.[^\s@]+`} maxLength={254} required disabled={mailBusy}
              onFocus={event => { if (event.currentTarget.value === defaultMailSuffix) event.currentTarget.setSelectionRange(0, 0); }}
              readOnly={mailDialog === "send" && Boolean(savedMailAddress)}
              className="mt-2 block w-full rounded-lg border border-[#baa17a] bg-[#fff9ee] p-2 text-[#46331c]"
              onChange={event => setMailAddress(event.target.value)} />
          </label>
          {mailDialog === "send" && !savedMailAddress && <p className="text-sm">הכתובת תישמר לשליחות הבאות.</p>}
          {mailError && <p role="alert" className="text-[#9b3026]">{mailError}</p>}
          <button type="submit" disabled={mailBusy || (mailDialog === "send" && !eligibleMailIds.length)} className={studentToolClass}>
            {mailDialog === "update" ? mailBusy ? "שומר…" : "שמירת כתובת" : mailBusy ? "שולח…" : "שליחת הקבצים למייל"}
          </button>
        </form>
      </ScanModal>}

      {mailMode ? <section aria-label="בחירת קבצים למייל" className="panel space-y-3 rounded-2xl p-4">
        {canShowFolderPicker && <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={activeFolder === "audio"} className={studentToolClass} disabled={mailBusy}
            onClick={() => { setActiveFolder("audio"); setMailSelected([]); }}>תמלול קולי</button>
          <button type="button" aria-pressed={activeFolder === "handwriting"} className={studentToolClass} disabled={mailBusy}
            onClick={() => { openHandwriting(); setMailSelected([]); }}>תמלול כתבי יד</button>
        </div>}
        {mailFiles.length ? <ul className="divide-y divide-[#c8ac82]/50">
          {mailFiles.map(file => <li key={file.id} className="py-2">
            <label className="flex items-center gap-3">
              <input type="checkbox" disabled={mailBusy} checked={eligibleMailIds.includes(file.id)}
                onChange={event => setMailSelected(current => event.target.checked ? [...current, file.id] : current.filter(id => id !== file.id))} />
              <span className="break-all">{file.name}</span>
            </label>
          </li>)}
        </ul> : <p>{activeFolder === "handwriting" && handwritingLoading ? "טוען מסמכים…" : "אין קובצי מקור מתאימים בתיקייה."}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={studentToolClass} disabled={!mailFiles.length || mailBusy}
            onClick={() => setMailSelected(eligibleMailIds.length === mailFiles.length ? [] : mailFiles.map(file => file.id))}>
            {eligibleMailIds.length === mailFiles.length && mailFiles.length ? "בטל בחירה" : "בחר הכל"}
          </button>
          <button type="button" className={studentToolClass} disabled={!eligibleMailIds.length || mailBusy}
            onClick={() => { setMailError(""); setMailAddress(savedMailAddress || defaultMailSuffix); setMailDialog("send"); }}>שליחת הקבצים למייל ({eligibleMailIds.length})</button>
          <button type="button" className={studentToolClass} disabled={mailBusy}
            onClick={() => { setMailMode(false); setMailStatus(""); }}>חזרה למסמכים</button>
        </div>
      </section> : activeFolder === "folders" ? (
        <div className="grid grid-cols-1 gap-5 pb-4 sm:grid-cols-2">
          <button type="button" data-tour-target="audio" onClick={() => setActiveFolder("audio")} className="panel group flex min-h-48 items-center gap-5 rounded-3xl p-6 text-right transition hover:-translate-y-1 hover:border-sky-300/40 hover:bg-sky-300/[0.06]">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-sky-300/20 bg-sky-400/10 text-sky-300"><Folder className="h-10 w-10 transition group-hover:scale-110" /></div>
            <div className="min-w-0 flex-1">
              <h3 className="text-xl font-black text-white">תמלול קולי</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">המסמכים שהתקבלו עבור החשבון מתהליך התמלול הקולי</p>
              <p className="mt-3 text-xs font-bold text-sky-200">{documentFiles.length} קבצים</p>
            </div>
            <ArrowLeft className="h-5 w-5 shrink-0 text-slate-500 transition group-hover:-translate-x-1 group-hover:text-sky-200" />
          </button>

          {handwritingAccessAllowed && <button type="button" data-tour-target="handwriting" onClick={openHandwriting} className="panel group flex min-h-48 items-center gap-5 rounded-3xl p-6 text-right transition hover:-translate-y-1 hover:border-rose-300/40 hover:bg-rose-300/[0.06]">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-rose-300/20 bg-rose-400/10 text-rose-300"><Folder className="h-10 w-10 transition group-hover:scale-110" /></div>
            <div className="min-w-0 flex-1">
              <h3 className="text-xl font-black text-white">תמלול כתבי יד</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">מסמכי Word וקובצי PDF של התלמיד</p>
              <p className="mt-3 text-xs font-bold text-rose-200">{handwritingLoading ? "טוען..." : handwritingDocuments.length + " מסמכים"}</p>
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
              <FileCard key={file.id} studentId={studentId} file={file} index={index} driveLabel={targetDriveLetter}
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
          ) : handwritingDocuments.length ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {handwritingDocuments.map((group) => {
                const file = group.activeFile;
                const isPdf = isHandwritingPdf(file);
                const ext = (file.name.match(/\.([^.]+)$/)?.[1] || (isPdf ? "pdf" : "docx")).toUpperCase();
                const title = group.title;
                const revision = encodeURIComponent(file.modifiedTime || file.size || "");
                const previewUrl =
                  "/api/transcription/handwriting-preview?studentId=" + encodeURIComponent(studentId) + "&fileId=" + encodeURIComponent(file.id) + "&revision=" + revision;
                const reported = reportedCounts[file.id];
                const count = reported?.count ?? previewCounts[previewUrl];
                const recordPreviewCount = (value: number) => {
                  if (!Number.isSafeInteger(value) || value < 0) return;
                  setPreviewCounts(current => current[previewUrl] === value ? current : { ...current, [previewUrl]: value });
                };
                const printMenu = actionMenu?.kind === "print" && actionMenu.documentId === group.key ? actionMenu : null;
                const { regularFile, proofreadPdf, downloadWordFile } = group;
                return (
                  <article key={group.key} className="panel flex h-full select-none flex-col rounded-3xl p-4">
                    <div className="mb-3 flex items-start gap-3">
                      <div className={"flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border " + (isPdf ? "border-rose-300/20 bg-rose-400/10 text-rose-300" : "border-sky-300/20 bg-sky-400/10 text-sky-300")}>
                        <FileText className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="line-clamp-2 text-[15px] font-bold leading-snug text-white" title={title}>{title}</h3>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-slate-400">
                          <span className={"rounded px-1.5 py-px font-mono text-[10px] " + (isPdf ? "bg-rose-400/15 text-rose-200" : "bg-sky-400/15 text-sky-200")}>{ext}</span>
                          {group.proofreadPdf ? <span className="text-emerald-200">{group.proofreadNumber ? "הגהה " + group.proofreadNumber : "הגהה"}</span> : group.activeVersion === "initial" ? <span>תמלול ראשוני</span> : null}
                          {file.size ? <span>{formatSize(file.size)}</span> : null}
                          {count !== undefined && <span title={reported ? (reported.source === "hi-sichosi" ? "לפי מייל התמלול" : "לפי דוח הפעולות") : "ספירה מהקובץ, כולל רווחים"}>
                            · {count.toLocaleString("he-IL")} תווים{!reported && " כולל רווחים"}
                          </span>}
                          {file.modifiedTime ? <span>· עודכן {new Date(file.modifiedTime).toLocaleDateString("he-IL")}</span> : null}
                        </div>
                      </div>
                    </div>
                    <div className="relative mb-3.5 h-64 w-full overflow-hidden rounded-xl bg-white ring-1 ring-white/10" aria-label={"תצוגה מקדימה של " + title}>
                      {isPdf ? (
                        <PdfTextPreview src={handwritingUrl(file.id) + "&revision=" + revision} className="h-full w-full"
                          title={"תצוגת טקסט: " + title} onCharacterCount={recordPreviewCount} />
                      ) : (
                        <iframe title={"תצוגה מקדימה: " + title} src={previewUrl} scrolling="no" className="h-full w-full border-0 bg-white"
                          onLoad={(event) => {
                            const value = event.currentTarget.contentDocument?.querySelector('meta[name="document-character-count"]')?.getAttribute("content");
                            if (value && /^\d+$/.test(value)) recordPreviewCount(Number(value));
                          }} />
                      )}
                      <div className="absolute left-2 top-2 z-10 flex flex-col gap-1.5">
                        {downloadWordFile && handwritingCopiedIds.has(downloadWordFile.id) && <span className="flex items-center gap-1 rounded-lg border border-emerald-300/50 bg-emerald-500/90 px-2 py-0.5 text-[11px] font-bold text-white shadow-lg"><CheckCircle2 className="h-3.5 w-3.5" /> הועתק</span>}
                      </div>
                    </div>
                    <div className="mt-auto grid grid-cols-2 gap-2.5">
                      <FxButton data-tour-target="print" variant="navy" disabled={handwritingPrintingId !== null || (!regularFile && !proofreadPdf)}
                        aria-haspopup="dialog" aria-expanded={Boolean(printMenu)}
                        onClick={(event) => {
                          const anchor = event.currentTarget;
                          setActionMenu((current) => current?.anchor === anchor ? null : { kind: "print", anchor, documentId: group.key });
                        }} className="h-12 w-full px-2 text-[13px] leading-tight">
                        {handwritingPrintingId === regularFile?.id || handwritingPrintingId === proofreadPdf?.id
                          ? <Loader2 className="keep-anim h-4 w-4 shrink-0 animate-spin" /> : <Printer className="h-4 w-4 shrink-0" />}
                        <span>הדפסה</span>
                      </FxButton>
                      <FxButton data-tour-target="usb" variant={downloadWordFile && handwritingCopiedIds.has(downloadWordFile.id) ? "done" : "emerald"} disabled={!downloadWordFile || handwritingCopyingId === downloadWordFile.id} onClick={() => downloadWordFile && onCopyHandwriting(downloadWordFile)} className="h-12 px-2 text-[13px] leading-tight" title={"הורד לאונקי (כונן " + targetDriveLetter + ":)"}>
                        {downloadWordFile && handwritingCopyingId === downloadWordFile.id ? <Loader2 className="keep-anim h-4 w-4 shrink-0 animate-spin" /> : <Usb className="h-4 w-4 shrink-0" />}
                        <span>{downloadWordFile && handwritingCopiedIds.has(downloadWordFile.id) ? "הועתק" : "הורדה לאונקי"}</span>
                      </FxButton>
                      {printMenu && (
                        <AnchoredChoices anchor={printMenu.anchor} label="אפשרויות הדפסה" onClose={closeActionMenu} single={hiSichosi}>
                          <FxButton variant="navy" disabled={!regularFile || handwritingPrintingId !== null}
                            onClick={() => { if (regularFile) { closeActionMenu(); onPrintHandwriting(regularFile, title); } }} className={choiceClass}>
                            <Printer className="h-6 w-6 text-emerald-300" /><span>הדפסה רגילה</span>
                          </FxButton>
                          {!hiSichosi && <FxButton variant="navy" disabled={!proofreadPdf || handwritingPrintingId !== null}
                            onClick={() => { if (proofreadPdf) { closeActionMenu(); setProofreadPrint(proofreadPdf); } }} className={choiceClass}>
                            <PenLine className="h-6 w-6 text-amber-300" /><span>גרסת הגהה</span>
                          </FxButton>}
                        </AnchoredChoices>
                      )}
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
