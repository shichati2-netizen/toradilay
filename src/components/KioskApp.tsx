"use client";

import type { ScanPageSelection } from "@/lib/types";

import type { CSSProperties } from "react";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, Loader2, RotateCcw } from "lucide-react";
import type { KioskConfig, KioskFile, KioskFolder, SearchResponse, TranscriptionDriveFile } from "@/lib/types";
import { FxProvider, effectClasses, fireConfetti } from "@/lib/client/fx";
import { playSound } from "@/lib/client/sound";
import { applyLiquidGlassRefraction } from "@/lib/client/liquid-glass";
import { printOriginalFileFromUrl } from "@/lib/client/print";
import {
  copyFile,
  copyHandwritingFile,
  logClientActivity,
  searchStudent,
  fetchTranscriptionStatus,
  fetchTranscriptionAccess,
  fetchHandwritingFolderApi,
  submitScannerFilesApi,
  stageScannedPagesApi,
  discardStagedScanApi,
  type DesktopScannerPage,
} from "@/lib/client/api";
import { Background } from "./Background";
import { ExitModal } from "./ExitModal";
import { FxButton } from "./FxButton";
import { Header } from "./Header";
import { IdEntryScreen } from "./IdEntryScreen";
import { PathLabel } from "./PathLabel";
import { HandwritingAssociationDialog } from "./HandwritingAssociationDialog";
import { RegistrationModal } from "./RegistrationModal";
import { StudentFilesScreen } from "./StudentFilesScreen";
import { StudentFeedbackForm, StudentFeedbackInbox, type FeedbackReply } from "./StudentTools";
import { StudentTour } from "./StationTour";
import { ScannerPageReview } from "./ScannerPageReview";
import { scanPracticePages } from "@/lib/client/scan-practice";
import type { StudentQuota } from "@/lib/usage-quotas";
import { ScanOverageDialog } from "./ScanOverageDialog";
import { ScanModal } from "./ScanModal";
import { ScannerHardwareDialog } from "./ScannerHardwareDialog";
import { TranscriptionDialog } from "./TranscriptionDialog";
import { TorahLogo } from "./TorahLogo";
import { Toasts, type ToastItem } from "./Toasts";
import { AdminPanel } from "./admin/AdminPanel";
import { PortableUpdateNotice } from "./admin/PortableUpdateCard";

function ScreenFrame({
  animated,
  children,
  id,
}: {
  animated: boolean;
  children: React.ReactNode;
  id: string;
}) {
  return (
    <motion.div
      key={id}
      className="flex min-h-0 flex-1 flex-col"
      initial={animated ? { opacity: 0, y: 26, scale: 0.985 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={animated ? { opacity: 0, y: -18, scale: 0.99 } : { opacity: 0, transition: { duration: 0 } }}
      transition={{ duration: 0.38, ease: [0.2, 0.7, 0.2, 1] }}
    >
      {children}
    </motion.div>
  );
}

const WRITING_INSTRUCTIONS_FILE = "הוראות כתיבה.pdf";
const PROOFREAD_INSTRUCTIONS_FILE = "הוראות להגהה.pdf";

function printProofreadInstructions() {
  return printOriginalFileFromUrl("/" + encodeURIComponent(PROOFREAD_INSTRUCTIONS_FILE), PROOFREAD_INSTRUCTIONS_FILE, "application/pdf");
}

export function KioskApp({ initialConfig, updateOnStartup, startupUpdateVersion }: {
  initialConfig: KioskConfig; updateOnStartup: boolean; startupUpdateVersion: string | null;
}) {
  const [config, setConfig] = useState<KioskConfig>(initialConfig);
  const [preview, setPreview] = useState<KioskConfig | null>(null);
  const active = preview ?? config;
  const effects = active.effects;
  const animated = effects.master && effects.pageTransitions;

  // Pause decorative work after a short period without user input.
  const [isIdle, setIsIdle] = useState(true);
  useEffect(() => {
    let idleTimer: number | null = null;

    const markActive = () => {
      setIsIdle(false);
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => setIsIdle(true), 8000);
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (idleTimer !== null) window.clearTimeout(idleTimer);
        idleTimer = null;
        setIsIdle(true);
      } else {
        markActive();
      }
    };

    const activityEvents = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
    for (const eventName of activityEvents) {
      window.addEventListener(eventName, markActive, { passive: true });
    }
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, markActive);
      }
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // Send uncaught browser errors to the local diagnostic log (without credentials or student IDs).
  useEffect(() => {
    const report = (event: string, details: Record<string, unknown>) => {
      try {
        void fetch("/api/diagnostics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event, details, page: window.location.pathname }),
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Error reporting must never interfere with kiosk operation.
      }
    };

    const onError = (event: ErrorEvent) => {
      report("window.error", {
        message: event.message,
        filename: event.filename ? event.filename.split("?")[0] : undefined,
        line: event.lineno,
        column: event.colno,
        error: event.error instanceof Error
          ? { name: event.error.name, message: event.error.message, stack: event.error.stack }
          : undefined,
      });
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      report("window.unhandledrejection", {
        reason: reason instanceof Error
          ? { name: reason.name, message: reason.message, stack: reason.stack }
          : String(reason).slice(0, 4000),
      });
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
    };
  }, []);

  // True optical refraction belongs on controls/navigation, not every content card.
  useEffect(() => {
    if (!effects.master || !effects.glass || effects.glassIntensity <= 0) return;
    const root = document.querySelector<HTMLElement>(".kiosk-root");
    if (!root) return;
    return applyLiquidGlassRefraction(root, effects.glassIntensity, effects.glassPrecision);
  }, [effects.master, effects.glass, effects.glassIntensity, effects.glassPrecision]);

  // מצב מסכים
  const [view, setView] = useState<"id-entry" | "student-files">("id-entry");
  const [folder, setFolder] = useState<KioskFolder | null>(null);
  const [files, setFiles] = useState<KioskFile[]>([]);
  const [source, setSource] = useState<"drive" | "local" | undefined>();
  const [studentId, setStudentId] = useState("");
  const [studentName, setStudentName] = useState("");
  const [refreshingDocuments, setRefreshingDocuments] = useState(false);
  const [pendingTranscriptions, setPendingTranscriptions] = useState(0);
  const [hiSichosi, setHiSichosi] = useState(false);
  const [scanBlocked, setScanBlocked] = useState(false);
  const [pendingDeclaration, setPendingDeclaration] = useState<{ studentId: string; month: string; studentName: string; blocked?: boolean } | null>(null);
  const [phoneUploadEnabled, setPhoneUploadEnabled] = useState(false);
  const [transcriptionKind, setTranscriptionKind] = useState<"audio" | null>(null);
  const [handwritingAssociationOpen, setHandwritingAssociationOpen] = useState(false);
  const [handwritingFiles, setHandwritingFiles] = useState<TranscriptionDriveFile[]>([]);
  const [scannerFiles, setScannerFiles] = useState<TranscriptionDriveFile[] | null>(null);
  const [scannerMode, setScannerMode] = useState<"new" | "proofread">("new");
  const [scannerDialogOpen, setScannerDialogOpen] = useState(false);
  const machineAvailable = config.scannerMachineEnabled && config.scannerMachineProfiles.some(
    profile => profile.id === config.scannerMachineActiveId && profile.inbox.trim() !== "",
  );
  const [practice, setPractice] = useState<"menu" | "hardware" | "review" | "more" | "complete" | null>(null);
  const [practicePages, setPracticePages] = useState<Array<TranscriptionDriveFile & { preview: string }>>([]);
  const practicePreviews = useMemo(() => Object.fromEntries(practicePages.map(page => [page.id, page.preview])), [practicePages]);
  const closePractice = useCallback(() => {
    setPractice(null);
    setPracticePages([]);
  }, []);
  const closePracticeMenu = useCallback(() => {
    setPractice(current => current === "menu" ? null : current);
  }, []);
  const moveToPracticeScanner = useCallback(() => setPractice("hardware"), []);
  const acceptPracticePages = useCallback(async (pages: DesktopScannerPage[], requestId: string) => {
    const batch = pages.map((page, index) => ({
      id: "practice:" + requestId + ":" + index, name: page.name, mimeType: page.mimeType,
      preview: "data:" + page.mimeType + ";base64," + page.base64,
    }));
    setPracticePages(current => [...current, ...batch]);
    setPractice("review");
  }, []);
  const [scannerBusy, setScannerBusy] = useState(false);
  const machineIntakeLocked = useRef(false);
  const lockMachineIntake = useCallback((locked: boolean) => {
    machineIntakeLocked.current = locked;
    setScannerBusy(locked);
  }, []);
  const finishMachineIntake = useCallback((files: TranscriptionDriveFile[]) => {
    setScannerFiles(current => [...(current ?? []), ...files]);
    setScannerDialogOpen(false);
  }, []);
  const [scanConfirmation, setScanConfirmation] = useState(false);
  const [scanSendingInBackground, setScanSendingInBackground] = useState(false);
  const scanSession = useRef(0);
  const activeScanSend = useRef<number | null>(null);
  const [scanSubmitError, setScanSubmitError] = useState<string | null>(null);
  const [submittingScan, setSubmittingScan] = useState(false);
  const [audioAccessAllowed, setAudioAccessAllowed] = useState(true);
  const [handwritingAccessAllowed, setHandwritingAccessAllowed] = useState(true);
  const [handwritingLoading, setHandwritingLoading] = useState(false);
  const [handwritingError, setHandwritingError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const loginPending = useRef(false);
  const feedbackLogout = useRef<Promise<Response> | null>(null);
  const [initialQuota, setInitialQuota] = useState<StudentQuota | null>(null);
  const [tour, setTour] = useState<"offer" | "start" | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackReplies, setFeedbackReplies] = useState<FeedbackReply[]>([]);
  const shownProviderNotices = useRef(new Set<string>());
  const [showFeedbackReplies, setShowFeedbackReplies] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // חלונות
  const [adminOpen, setAdminOpen] = useState(false);
  const [startupOffer, setStartupOffer] = useState(startupUpdateVersion);
  const [startupInstalling, setStartupInstalling] = useState(false);
  const startupUpdateInFlight = useRef(false);
  const [stationInstalling, setStationInstalling] = useState(false);
  const fleetInstalling = startupInstalling || stationInstalling;
  const [fleetProgress, setFleetProgress] = useState<number>();
  const [stationMode, setStationMode] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [isShuttingDown, setIsShuttingDown] = useState(false);
  const [isShutDown, setIsShutDown] = useState(false);

  // רישום תלמיד (Google Sheets)
  const [registerOpen, setRegisterOpen] = useState(false);
  const [registerInitialId, setRegisterInitialId] = useState("");

  // פעולות
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [printingWritingInstructions, setPrintingWritingInstructions] = useState(false);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [copiedIds, setCopiedIds] = useState<Set<string>>(new Set());
  const [printedIds, setPrintedIds] = useState<Set<string>>(new Set());
  const [isCopyingAll, setIsCopyingAll] = useState(false);
  const [handwritingPrintingId, setHandwritingPrintingId] = useState<string | null>(null);
  const [handwritingCopyingId, setHandwritingCopyingId] = useState<string | null>(null);
  const [handwritingCopiedIds, setHandwritingCopiedIds] = useState<Set<string>>(new Set());

  const celebrate = useCallback(() => {
    if (effects.master && effects.confetti) fireConfetti();
  }, [effects.master, effects.confetti]);

  const addToast = useCallback((t: Omit<ToastItem, "id">) => {
    const id = Math.random().toString(36).slice(2, 9);
    setToasts((prev) => [...prev.slice(-3), { ...t, id }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 4500);
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  /* ------------------------------ חיפוש ------------------------------ */

  const openStudentWorkspace = useCallback(
    async (id: string): Promise<boolean> => {
      if (loginPending.current) return false;
      loginPending.current = true;
      setIsLoading(true);
      setErrorMessage(null);

      try {
        await feedbackLogout.current?.catch(() => {});
        const access = await fetchTranscriptionAccess(id);
        if (!access.enabled || !access.allowed) {
          setErrorMessage(access.error || "לא ניתן לבדוק את הרשאות החשבון. אנא נסה שוב.");
          return false;
        }
        const canOpenAudio = access.audioAllowed === true;
        const canOpenHandwriting = access.handwritingAllowed === true;
        if (!canOpenAudio && !canOpenHandwriting) {
          setErrorMessage("אין לחשבון זה גישה לאזורי התמלול בעמדה.");
          return false;
        }
        const quotaRequest = fetch("/api/usage-quotas", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ studentId: id, checkDeclarationBlock: access.scanBlocked === true }), signal: AbortSignal.timeout(12_000),
        }).then(async response => response.ok ? await response.json() as StudentQuota : null).catch(() => null);
        if (access.scanBlocked || (canOpenHandwriting && !access.hiSichosiAllowed)) {
          const quota = await quotaRequest;
          if (!quota) {
            setErrorMessage("לא ניתן לבדוק את המכסה לפני הכניסה. אנא נסה שוב.");
            return false;
          }
          if ("declarationBlocked" in quota) {
            setPendingDeclaration({ studentId: id, month: "", studentName: access.mappedStudentName || "", blocked: true });
            return false;
          }
          if (!access.scanBlocked && quota.enabled && "balance" in quota && quota.scanOverageMonth) {
            setPendingDeclaration({ studentId: id, month: quota.scanOverageMonth,
              studentName: quota.studentName || access.mappedStudentName || "" });
            return false;
          }
        }

        const [audioResult, requests, handwritingResult, quota, feedback] = await Promise.all([
          canOpenAudio ? searchStudent(id) : null,
          canOpenAudio ? fetchTranscriptionStatus(id) : [],
          canOpenHandwriting ? fetchHandwritingFolderApi(id, { freshMapping: !access.mappingChecked }) : null,
          quotaRequest,
          fetch("/api/feedback", { cache: "no-store", signal: AbortSignal.timeout(9_000) })
            .then(async response => response.ok ? await response.json() as { replies: FeedbackReply[] } : null).catch(() => null),
        ]);

        const audioFolderExists = Boolean(audioResult?.found && audioResult?.folder);
        const audioFiles = audioFolderExists ? audioResult?.files ?? [] : [];
        const audioDocumentCount = audioFiles.filter((file) =>
          file.isWordDoc || file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name),
        ).length;
        const handwritingFiles = handwritingResult?.files ?? [];
        const handwritingHasFiles = handwritingFiles.length > 0;
        const handwritingWorkspaceExists = Boolean(
          handwritingResult?.folderId && (!canOpenAudio || !handwritingResult.folderId.startsWith("local:")),
        );
        const needsNameAssociation = canOpenHandwriting && handwritingResult?.needsAssociation === true;
        const handwritingQuotaExceeded = handwritingResult?.quotaExceeded === true;

        if (handwritingQuotaExceeded && !audioDocumentCount && !handwritingHasFiles && !access.mappedStudentName) {
          setHandwritingFiles([]);
          setHandwritingLoading(false);
          setHandwritingError(null);
          setErrorMessage(null);
          return false;
        }

        if (!audioDocumentCount && !handwritingHasFiles && !handwritingWorkspaceExists && !needsNameAssociation && !access.mappedStudentName) {
          setHandwritingFiles([]);
          setHandwritingLoading(false);
          if (handwritingResult?.error) {
            setErrorMessage("לא ניתן לבדוק את תיקיית כתב היד: " + handwritingResult.error);
          } else if (handwritingResult?.folderMissing) {
            setErrorMessage(handwritingResult.message || "תיקיית כתב היד עדיין לא נמצאה.");
          } else {
            setErrorMessage(audioResult?.message || "לא נמצאו מסמכים לתעודת זהות \"" + id + "\".");
          }
          return false;
        }

        const displayName = access.mappedStudentName || handwritingResult?.studentName || audioResult?.folder?.name || id;
        const folderForScreen = audioResult?.folder ?? { id: "student:" + id, name: displayName };
        setAudioAccessAllowed(canOpenAudio);
        setHandwritingAccessAllowed(canOpenHandwriting);
        setHiSichosi(access.hiSichosiAllowed === true);
        setScanBlocked(access.scanBlocked === true);
        setPhoneUploadEnabled(access.phoneUploadEnabled === true);
        setPendingTranscriptions(requests.filter((item) => item.status === "pending").length);
        setHandwritingFiles(handwritingFiles);
        setHandwritingError(
          handwritingQuotaExceeded ? null : handwritingResult?.error ||
          (needsNameAssociation ? (handwritingResult.message || "יש להזין שם מלא לשיוך תיקיית כתב היד.") : handwritingResult?.folderMissing
            ? handwritingResult.message || "תיקיית כתב היד עדיין לא נמצאה."
            : null),
        );
        setHandwritingLoading(false);
        setTranscriptionKind(null);
        setStudentId(id);
        setStudentName(displayName);
        setFolder(folderForScreen);
        setFiles(audioFiles);
        setSource(audioResult?.source);
        setCopiedIds(new Set());
        setPrintedIds(new Set());
        setInitialQuota(quota);
        const replies = feedback?.replies ?? [];
        shownProviderNotices.current = new Set(replies.filter(reply => reply.providerNotice).map(reply => reply.id));
        setFeedbackReplies(replies);
        setShowFeedbackReplies(Boolean(feedback?.replies?.length));
        if (config.studentTourEnabled) {
          try {
            if (!localStorage.getItem("kitvei-tour-seen:" + id)) setTour("offer");
          } catch { /* The tour remains available from the documents screen. */ }
        }
        setView("student-files");
        setHandwritingAssociationOpen(needsNameAssociation);
        if (access.mappingChecked) {
          void fetch("/api/transcription/access", { method: "PUT", keepalive: true }).catch(() => {});
        }

        playSound("found");
        return true;
      } catch (error) {
        setErrorMessage(
          error instanceof Error
            ? "שגיאה במהלך בדיקת תיקיות התמלול: " + error.message
            : "שגיאה במהלך בדיקת תיקיות התמלול. אנא נסה שוב.",
        );
        return false;
      } finally {
        loginPending.current = false;
        setIsLoading(false);
      }
    },
    [config.studentTourEnabled],
  );

  /* ------------------------------ כניסה לפי תעודת זהות ------------------------------ */

  const handleSearch = useCallback(
    async (id: string): Promise<boolean> => {
      if (pendingDeclaration) return false;
      setErrorMessage(null);
      return await openStudentWorkspace(id);
    },
    [openStudentWorkspace, pendingDeclaration],
  );

  useEffect(() => {
    if (view !== "student-files" || !hiSichosi || !config.hiSichosiReplyNotes || adminOpen ||
        showFeedbackReplies || feedbackOpen || tour || practice || handwritingAssociationOpen ||
        scannerDialogOpen || scannerFiles || scanConfirmation || submittingScan) return;
    const controller = new AbortController();
    let checking = false;
    const check = async () => {
      if (checking) return;
      checking = true;
      try {
        const response = await fetch("/api/feedback?provider-notes=1", {
          cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (!response.ok) return;
        const result = await response.json() as { replies?: FeedbackReply[] };
        const unread = result.replies?.filter(reply => reply.providerNotice && !shownProviderNotices.current.has(reply.id));
        if (controller.signal.aborted || !unread?.length) return;
        unread.forEach(reply => shownProviderNotices.current.add(reply.id));
        setFeedbackReplies(current => [...current, ...unread]);
        setShowFeedbackReplies(true);
      } catch {
        // Unread notices remain available at the next check or login.
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(() => void check(), 60000);
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [view, studentId, hiSichosi, config.hiSichosiReplyNotes, adminOpen, showFeedbackReplies, feedbackOpen, tour,
    practice, handwritingAssociationOpen, scannerDialogOpen, scannerFiles, scanConfirmation, submittingScan]);

  // Poll Gmail/Apps Script while this student has outstanding transcription requests.
  useEffect(() => {
    if (
      view !== "student-files" ||
      !studentId ||
      pendingTranscriptions <= 0
    ) return;

    let cancelled = false;
    let checking = false;
    const poll = async () => {
      if (cancelled || checking) return;
      checking = true;
      try {
        const requests = await fetchTranscriptionStatus(studentId);
        if (!cancelled) {
          setPendingTranscriptions(requests.filter((item) => item.status === "pending").length);
        }
      } catch {
        // Keep the current pending badge during temporary network failures.
      } finally {
        checking = false;
      }
    };

    const timer = window.setInterval(() => { void poll(); }, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [view, studentId, pendingTranscriptions]);


  const handleTranscription = useCallback(() => {
    setTranscriptionKind("audio");
  }, []);

  const checkScanAccess = useCallback(async (quiet = false, forProofread = false) => {
    const session = scanSession.current;
    const access = await fetchTranscriptionAccess(studentId);
    if (session !== scanSession.current) return false;
    if (!access.allowed || !access.handwritingAllowed) {
      if (!quiet) addToast({ type: "error", title: "לא ניתן להתחיל סריקה", message: access.error || "לא ניתן לאמת הרשאת סריקה." });
      return false;
    }
    setHiSichosi(access.hiSichosiAllowed === true);
    setScanBlocked(access.scanBlocked === true);
    return !access.scanBlocked && !(forProofread && access.hiSichosiAllowed === true);
  }, [studentId, addToast]);

  const previousAdminOpen = useRef(false);
  useEffect(() => {
    if (previousAdminOpen.current && !adminOpen && view === "student-files") void checkScanAccess(true);
    previousAdminOpen.current = adminOpen;
  }, [adminOpen, view, checkScanAccess]);

  const handleStartScannerIntake = useCallback(async () => {
    if (!config.scannerNewEnabled || scanBlocked || !(await checkScanAccess())) return;
    setScannerMode("new");
    setHandwritingError(null);
    setScannerDialogOpen(true);
  }, [config.scannerNewEnabled, scanBlocked, checkScanAccess]);

  const handleScannedPages = useCallback(async (pages: DesktopScannerPage[], requestId: string) => {
    if (pages.length + (scannerFiles ?? []).reduce((sum, file) => sum + (file.pageCount ?? 1), 0) > 200) {
      throw new Error("ניתן להוסיף עד 200 עמודים לסריקה אחת.");
    }
    const session = scanSession.current;
    const result = await stageScannedPagesApi(studentId, pages, requestId);
    if (!result.ok || !result.files?.length) {
      if (scanSession.current === session && result.error === "חשבונך נחסם. לשחרור אנא פנה לאחראי.") {
        setScanBlocked(true);
        setScannerDialogOpen(false);
        setScannerBusy(false);
      }
      throw new Error(result.error || "לא ניתן לשמור את עמודי הסריקה בתיקיית המיון.");
    }
    const stagedFiles = result.files;
    setScannerFiles((current) => [...(current ?? []), ...stagedFiles]);
    setScannerDialogOpen(false);
    addToast({
      type: "success",
      title: "הסריקה נשמרה בתיקיית המיון",
      message: result.files.length + " עמודים נשמרו בעמדה ומוכנים לבדיקה ולסידור.",
    });
  }, [addToast, scannerFiles, studentId]);

  const sendScan = useCallback(async (documentName: string, pages: ScanPageSelection[], targetFileId?: string) => {
    if (scanBlocked) return;
    if (targetFileId ? !config.scannerProofreadEnabled : !config.scannerNewEnabled) return;
    if (!scannerFiles?.length || !pages.length || activeScanSend.current === scanSession.current) return;
    const session = scanSession.current;
    activeScanSend.current = session;
    setScanSubmitError(null);
    setSubmittingScan(true);
    try {
      const result = await submitScannerFilesApi(studentId, pages, documentName, targetFileId);
      if (!result.ok) {
        if (scanSession.current === session && result.error === "חשבונך נחסם. לשחרור אנא פנה לאחראי.") setScanBlocked(true);
        const message = result.error || "לא ניתן לשלוח את הסריקה.";
        throw new Error(result.requestId ? message + " (מזהה בקשה: " + result.requestId + ")" : message);
      }
      void discardStagedScanApi(studentId, scannerFiles);
      if (scanSession.current === session) {
        setScannerFiles(null);
        setScanConfirmation(true);
      }
    } catch (error) {
      if (scanSession.current === session) {
        setScanSubmitError(error instanceof Error ? error.message : "לא ניתן לשלוח את הסריקה.");
      } else {
        void discardStagedScanApi(studentId, scannerFiles);
      }
    } finally {
      if (activeScanSend.current === session) activeScanSend.current = null;
      if (scanSession.current === session) {
        setScanSendingInBackground(false);
        setSubmittingScan(false);
      }
    }
  }, [config.scannerNewEnabled, config.scannerProofreadEnabled, scannerFiles, studentId, scanBlocked]);

  const handleSubmitProofread = useCallback((targetFileId: string, pages: ScanPageSelection[]) => {
    if (targetFileId) void sendScan("", pages, targetFileId);
  }, [sendScan]);

  const handleCloseScanner = useCallback(() => {
    if (!submittingScan) {
      if (scannerFiles) void discardStagedScanApi(studentId, scannerFiles);
      setScannerFiles(null);
      setScannerMode("new");
      setScanSubmitError(null);
    }
  }, [scannerFiles, studentId, submittingScan]);

  const handleProofreadScan = useCallback(async () => {
    if (!config.scannerProofreadEnabled || scanBlocked || hiSichosi || !(await checkScanAccess(false, true))) return;
    setHandwritingLoading(true);
    setHandwritingError(null);
    try {
      const folderResult = await fetchHandwritingFolderApi(studentId);
      if (folderResult.quotaExceeded) {
        addToast({ type: "error", title: "חריגה ממכסת Google", message: "לא ניתן לטעון כעת את מסמכי התלמיד. נסה שוב מאוחר יותר." });
        return;
      }
      if (folderResult.needsAssociation) {
        setHandwritingAssociationOpen(true);
        return;
      }
      if (folderResult.error || folderResult.folderMissing || !folderResult.files?.length) {
        const message = folderResult.error || folderResult.message || "לא נמצאו מסמכים קיימים בתיקיית התלמיד.";
        setHandwritingError(message);
        addToast({ type: "error", title: "לא ניתן להתחיל הגהה", message });
        return;
      }
      setHandwritingFiles(folderResult.files);
      setScannerMode("proofread");
      setScannerDialogOpen(true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "הכנת ההגהה נכשלה.";
      setHandwritingError(message);
      addToast({ type: "error", title: "הכנת ההגהה נכשלה", message });
    } finally {
      setHandwritingLoading(false);
    }
  }, [addToast, config.scannerProofreadEnabled, studentId, scanBlocked, hiSichosi, checkScanAccess]);

  const handleRefreshDocuments = useCallback(async () => {
    if (refreshingDocuments) return;
    const session = scanSession.current;
    setRefreshingDocuments(true);
    try {
      const [audio, handwriting, requests] = await Promise.all([
        audioAccessAllowed ? searchStudent(studentId, { fresh: true }).catch((): SearchResponse => ({
          found: false, error: "NETWORK", message: "לא ניתן לבדוק את תיקיית התמלול הקולי.",
        })) : null,
        handwritingAccessAllowed ? fetchHandwritingFolderApi(studentId, { freshMapping: true }) : null,
        audioAccessAllowed ? fetchTranscriptionStatus(studentId) : [],
      ]);
      if (session !== scanSession.current) return;

      if (audio?.found && audio.folder) {
        setFolder(audio.folder);
        setFiles(audio.files ?? []);
        setSource(audio.source);
      } else if (audio?.error === "FOLDER_NOT_FOUND") {
        setFolder({ id: "student:" + studentId, name: studentName });
        setFiles([]);
        setSource(undefined);
      }
      setPendingTranscriptions(requests.filter((item) => item.status === "pending").length);

      if (handwriting) {
        if (handwriting.needsAssociation) setHandwritingAssociationOpen(true);
        if (!handwriting.error && !handwriting.quotaExceeded) {
          setHandwritingFiles(handwriting.files ?? []);
          if (handwriting.studentName) setStudentName(handwriting.studentName);
        }
        if (!handwriting.quotaExceeded) {
          setHandwritingError(handwriting.error || (handwriting.folderMissing
            ? handwriting.message || "תיקיית כתב היד של התלמיד עדיין לא נמצאה."
            : null));
        }
      }

      const error = audio && !audio.found && audio.error !== "FOLDER_NOT_FOUND"
        ? audio.message || "לא ניתן לבדוק את תיקיית התמלול הקולי."
        : handwriting?.error;
      if (error) addToast({ type: "error", title: "רענון המסמכים לא הושלם", message: error });
    } finally {
      if (session === scanSession.current) setRefreshingDocuments(false);
    }
  }, [addToast, audioAccessAllowed, handwritingAccessAllowed, refreshingDocuments, studentId, studentName]);

  const handleOpenHandwriting = useCallback(async () => {
    setHandwritingLoading(true);
    setHandwritingError(null);
    try {
      const result = await fetchHandwritingFolderApi(studentId);
      if (result.quotaExceeded) {
        // Detailed quota event is available only in Settings diagnostics.
        return;
      }
      if (result.needsAssociation) {
        setHandwritingAssociationOpen(true);
        return;
      }
      if (result.error) {
        setHandwritingError(result.error);
        return;
      }
      if (result.folderMissing) {
        setHandwritingFiles([]);
        setHandwritingError(result.message || "תיקיית כתב היד של התלמיד עדיין לא נמצאה.");
        return;
      }
      setHandwritingFiles(result.files ?? []);
    } catch {
      setHandwritingError("לא ניתן לטעון את תיקיית כתב היד.");
    } finally {
      setHandwritingLoading(false);
    }
  }, [studentId]);

  const handleHandwritingAssociationSaved = useCallback((result: {
    studentName?: string;
    files?: TranscriptionDriveFile[];
    folderMissing?: boolean;
    message?: string;
  }) => {
    if (result.studentName) setStudentName(result.studentName);
    setHandwritingFiles(result.files ?? []);
    setHandwritingError(result.folderMissing ? (result.message || "תיקיית כתב היד עדיין לא נמצאה.") : null);
  }, []);

  const handleBack = useCallback(() => {
    if (machineIntakeLocked.current) return;
    const wasSending = activeScanSend.current === scanSession.current;
    scanSession.current++;
    setPendingDeclaration(null);
    setRefreshingDocuments(false);
    setSubmittingScan(false);
    setScanSubmitError(null);
    setScanSendingInBackground(false);
    setView("id-entry");
    setTour(null);
    closePractice();
    setFeedbackOpen(false);
    setShowFeedbackReplies(false);
    setFeedbackReplies([]);
    shownProviderNotices.current.clear();
    setInitialQuota(null);
    feedbackLogout.current = fetch("/api/feedback", { method: "DELETE", signal: AbortSignal.timeout(3000) }).catch(() => new Response(null));
    setFolder(null);
    setFiles([]);
    setPendingTranscriptions(0);
    setTranscriptionKind(null);
    setHandwritingAssociationOpen(false);
    setHandwritingFiles([]);
    if (scannerFiles && !wasSending) void discardStagedScanApi(studentId, scannerFiles);
    setScannerFiles(null);
    setScannerMode("new");
    setScannerDialogOpen(false);
    setScanConfirmation(false);
    setHandwritingError(null);
    setHandwritingLoading(false);
    setErrorMessage(null);
  }, [closePractice, scannerFiles, studentId]);

  /* ------------------------------ הדפסה ------------------------------ */

  const handlePrint = useCallback(
    async (file: KioskFile) => {
      setPrintingId(file.id);
      try {
        const originalUrl =
          "/api/drive/download?fileId=" + encodeURIComponent(file.id) +
          "&name=" + encodeURIComponent(file.name) + "&studentId=" + encodeURIComponent(studentId);
        // Print original Drive bytes, never transformed preview HTML.
        await printOriginalFileFromUrl(originalUrl, file.name, file.mimeType);


        setPrintedIds((prev) => new Set(prev).add(file.id));
        logClientActivity({ type: "print", studentId, fileName: file.name });
        playSound("success");
        celebrate();
        addToast({
          type: "success",
          title: "ההדפסה נשלחה למדפסת",
          message: `המסמך "${file.name}" נשלח להדפסה`,
          actionType: "print",
        });
      } catch (err) {
        logClientActivity({
          type: "print",
          studentId,
          fileName: file.name,
          success: false,
          detail: "הדפסה נכשלה; פרטים טכניים ביומן האבחון.",
        });
        playSound("error");
        addToast({
          type: "error",
          title: "ההדפסה לא הושלמה",
          message: "לא ניתן להדפיס את קובץ המקור. פרטי התקלה נשמרו ביומן האבחון שבהגדרות.",
          actionType: "print",
        });
      } finally {
        setPrintingId(null);
      }
    },
    [addToast, celebrate, studentId],
  );

  const handlePrintWritingInstructions = useCallback(async () => {
    setPrintingWritingInstructions(true);
    const fileName = WRITING_INSTRUCTIONS_FILE;
    try {
      await printOriginalFileFromUrl("/" + encodeURIComponent(fileName), fileName, "application/pdf");
      logClientActivity({ type: "print", studentId, fileName });
      addToast({ type: "success", title: "ההדפסה נשלחה למדפסת", message: fileName, actionType: "print" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "לא ניתן להדפיס את הוראות הכתיבה.";
      logClientActivity({ type: "print", studentId, fileName, success: false, detail: message });
      addToast({ type: "error", title: "הדפסת הוראות הכתיבה נכשלה", message, actionType: "print" });
    } finally {
      setPrintingWritingInstructions(false);
    }
  }, [addToast, studentId]);

  const handlePrintHandwriting = useCallback(async (file: TranscriptionDriveFile, displayName = file.name, includeInstructions = false) => {
    setHandwritingPrintingId(file.id);
    try {
      const originalUrl =
        "/api/transcription/handwriting-file?studentId=" + encodeURIComponent(studentId) +
        "&fileId=" + encodeURIComponent(file.id) + "&download=1";
      // Print the original handwriting file, not extracted text or preview HTML.
      await printOriginalFileFromUrl(originalUrl, file.name, file.mimeType);
      if (includeInstructions) await printProofreadInstructions();
      addToast({ type: "success", title: "ההדפסה נשלחה למדפסת", message: displayName, actionType: "print" });
    } catch {
      logClientActivity({
        type: "print",
        studentId,
        fileName: file.name,
        success: false,
        detail: "הדפסת כתב היד נכשלה; פרטים טכניים ביומן האבחון.",
      });
      addToast({
        type: "error",
        title: "ההדפסה לא הושלמה",
        message: "לא ניתן להדפיס את קובץ המקור. פרטי התקלה נשמרו ביומן האבחון שבהגדרות.",
        actionType: "print",
      });
    } finally {
      setHandwritingPrintingId(null);
    }
  }, [addToast, studentId]);

  const handleCopyHandwriting = useCallback(async (file: TranscriptionDriveFile) => {
    setHandwritingCopyingId(file.id);
    try {
      const result = await copyHandwritingFile(file, studentId);
      if (!result.success) {
        addToast({
          type: result.reason === "usb-unavailable" ? "info" : "error",
          title: result.reason === "usb-unavailable" ? "אין אונקי מחובר" : "ההעתקה לא הושלמה",
          message: result.reason === "usb-unavailable" ? "חבר אונקי ונסה שוב." : result.message,
          actionType: "copy",
        });
        return;
      }
      setHandwritingCopiedIds(prev => new Set(prev).add(file.id));
      addToast({ type: "success", title: "הקובץ הועתק בהצלחה", message: result.message, actionType: "copy" });
    } catch {
      addToast({
        type: "error",
        title: "ההעתקה לא הושלמה",
        message: "לא ניתן להעתיק את קובץ המקור. פרטי התקלה נשמרו ביומן האבחון שבהגדרות.",
        actionType: "copy",
      });
    } finally { setHandwritingCopyingId(null); }
  }, [addToast, studentId]);

  /* ------------------------------ העתקה ------------------------------ */

  const handleCopy = useCallback(
    async (file: KioskFile) => {
      setCopyingId(file.id);
      try {
        const res = await copyFile(file, studentId);
        if (res.success) {
          setCopiedIds((prev) => new Set(prev).add(file.id));
          playSound("success");
          celebrate();
          addToast({ type: "success", title: "הקובץ הועתק בהצלחה", message: res.message, actionType: "copy" });
        } else if (res.reason === "usb-unavailable") {
          addToast({ type: "info", title: "אין אונקי מחובר", message: "חבר אונקי ונסה שוב.", actionType: "copy" });
        } else {
          playSound("error");
          addToast({ type: "error", title: "שגיאה בהעתקה", message: res.message, actionType: "copy" });
        }
      } finally {
        setCopyingId(null);
      }
    },
    [addToast, celebrate, studentId],
  );

  const handleCopyAll = useCallback(async () => {
    const documentFiles = files.filter((f) => f.isWordDoc || f.mimeType === "application/pdf" || /\.pdf$/i.test(f.name));
    if (documentFiles.length === 0) return;
    setIsCopyingAll(true);
    let ok = 0;
    let lastMessage = "";
    for (const file of documentFiles) {
      const res = await copyFile(file, studentId);
      lastMessage = res.message;
      if (res.reason === "usb-unavailable") {
        setIsCopyingAll(false);
        addToast({ type: "info", title: "אין אונקי מחובר", message: "חבר אונקי ונסה שוב.", actionType: "copy" });
        return;
      }
      if (res.success) {
        ok++;
        setCopiedIds((prev) => new Set(prev).add(file.id));
        if (res.mode === "download") await new Promise((r) => setTimeout(r, 450));
      }
    }
    setIsCopyingAll(false);
    if (ok > 0) {
      playSound("success");
      celebrate();
    } else {
      playSound("error");
    }
    addToast({
      type: ok > 0 ? "success" : "error",
      title: "העתקה מרוכזת",
      message: ok > 0 ? `${ok} מתוך ${documentFiles.length} קבצים הועתקו בהצלחה` : lastMessage,
      actionType: "copy",
    });
  }, [addToast, celebrate, files, studentId]);

  /* ------------------------------ רישום ------------------------------ */

  const openRegistration = useCallback((prefillId = "") => {
    setRegisterInitialId(prefillId);
    setRegisterOpen(true);
  }, []);

  const closeRegistration = useCallback(() => {
    setRegisterOpen(false);
    setRegisterInitialId("");
    window.dispatchEvent(new Event("kiosk:refocus"));
  }, []);

  /* ------------------------------ יציאה ------------------------------ */

  const handleConfirmExit = useCallback(() => {
    setIsShuttingDown(true);
    logClientActivity({ type: "exit" });
    window.setTimeout(() => {
      setExitOpen(false);
      setIsShuttingDown(false);
      setAdminOpen(false);
      setIsShutDown(true);
      try {
        window.close();
      } catch {
        /* ignore */
      }
    }, 900);
  }, []);

  const restart = () => {
    window.location.reload();
  };

  /* ------------------------------ ניהול ------------------------------ */

  const handleSaved = useCallback((c: KioskConfig) => {
    setConfig(c);
    setPreview(null);
  }, []);

  const openManagement = useCallback((station: boolean) => {
    if (adminOpen || fleetInstalling || practice || loginPending.current) return;
    setStationMode(station);
    setAdminOpen(true);
  }, [adminOpen, fleetInstalling, practice]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const station = e.key === "F1";
      if (station || e.key === "F8" || (e.ctrlKey && e.altKey && e.key.toLowerCase() === "a")) {
        e.preventDefault();
        openManagement(station);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [openManagement]);

  // נעילת מסך מלא
  const lock = active.kioskLockFullscreen;
  useEffect(() => {
    if (!lock) return;
    const noMenu = (e: Event) => e.preventDefault();
    const goFull = () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
    };
    document.addEventListener("contextmenu", noMenu);
    document.addEventListener("pointerdown", goFull, { once: true });
    return () => {
      document.removeEventListener("contextmenu", noMenu);
      document.removeEventListener("pointerdown", goFull);
    };
  }, [lock]);

  /* ------------------------------ תצוגה ------------------------------ */

  const targetPath = `${active.targetDriveLetter}:\\${active.targetFolderName}`;
  const glassRadius = 5 + (effects.glassShape / 100) * 19;
  const gel = effects.glassGel / 100;
  const busy =
    printingWritingInstructions || printingId !== null || copyingId !== null || isCopyingAll || adminOpen || transcriptionKind !== null || handwritingAssociationOpen || handwritingLoading || scannerBusy || submittingScan;

  const canSyncStation = view === "id-entry" && isIdle && !busy && !isLoading && !registerOpen &&
    !startupOffer && !fleetInstalling &&
    !exitOpen && !isShuttingDown && !isShutDown && !scannerDialogOpen && !scannerFiles &&
    !scanSendingInBackground && !handwritingPrintingId && !handwritingCopyingId;
  const canSyncStationRef = useRef(false);
  useEffect(() => {
    canSyncStationRef.current = canSyncStation;
  }, [canSyncStation]);

  useEffect(() => {
    const desktop = window.toradeliaDesktop;
    if (!desktop?.syncStation) return;
    const unsubscribe = desktop.onPortableUpdateStatus?.(({ phase, percent }) => {
      if ((phase !== "downloading" && phase !== "preparing") ||
          typeof percent !== "number" || !Number.isFinite(percent)) return;
      // Both phases report 0–100 independently. Show their progress on one scale.
      const phaseProgress = Math.max(0, Math.min(100, percent));
      const downloadShare = 65;
      const combinedProgress = phase === "downloading"
        ? phaseProgress * downloadShare / 100
        : downloadShare + phaseProgress * (100 - downloadShare) / 100;
      setFleetProgress((previous) => Math.max(previous ?? 0, combinedProgress));
    });
    let active = true;
    let timer: number | undefined;
    const heartbeat = async (startup = false) => {
      try {
        const result = await desktop.syncStation?.(startup || canSyncStationRef.current, startup);
        if (!active) return;
        if (result?.config) setConfig(result.config);
        if (result?.updateReady && (startup || canSyncStationRef.current) && activeScanSend.current === null) {
          setFleetProgress(undefined);
          setStationInstalling(true);
          if (await desktop.installStationUpdate?.()) return;
        }
        if (active) setStationInstalling(false);
      } catch {
        if (active) setStationInstalling(false);
      }
      if (active) timer = window.setTimeout(heartbeat, 60000);
    };
    const schedule = (available: string | null) => {
      if (!active) return;
      if (available) setStartupOffer(available);
      const checkStationOnStartup = updateOnStartup && !startupUpdateVersion && !available;
      timer = window.setTimeout(() => void heartbeat(checkStationOnStartup), checkStationOnStartup ? 0 : 10000);
    };
    if ("checkStartupUpdate" in desktop && typeof desktop.checkStartupUpdate === "function") {
      const checkStartup = desktop.checkStartupUpdate;
      void Promise.resolve().then(() => checkStartup()).then((version: unknown) => {
        schedule(typeof version === "string" && /^\d{1,5}\.\d{1,5}\.\d{1,5}-\d{1,5}$/.test(version) ? version : null);
      }, () => schedule(null));
    } else {
      schedule(null);
    }
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
      unsubscribe?.();
    };
  }, [updateOnStartup, startupUpdateVersion]);

  const installStartupUpdate = async () => {
    if (startupUpdateInFlight.current) return;
    startupUpdateInFlight.current = true;
    setStartupOffer(null);
    setFleetProgress(undefined);
    setStartupInstalling(true);
    try {
      if (await window.toradeliaDesktop?.installStartupUpdate?.()) return;
    } catch {
      // Leave the installed version running so the user can retry from settings.
    }
    startupUpdateInFlight.current = false;
    setStartupInstalling(false);
    addToast({ type: "error", title: "העדכון לא הושלם", message: "אפשר לנסות שוב בהגדרות או בפתיחה הבאה." });
  };

  return (
    <FxProvider effects={effects}>
      {startupOffer && (
        <PortableUpdateNotice
          update={{ availableVersion: startupOffer, install: installStartupUpdate, dismiss: () => setStartupOffer(null) }}
          blocked={fleetInstalling}
        />
      )}
      {fleetInstalling && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-black/80 p-8 text-center text-white" role="status">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-slate-950 p-6">
            <h2 className="text-xl font-bold">התוכנה מבצעת עידכון גירסא</h2>
            <p>העידכון לוקח בדרך כלל 2–3 דקות.</p>
            <progress className="w-full" aria-label="התקדמות עדכון תוכנה" max={100} value={fleetProgress} />
            {fleetProgress !== undefined && <p dir="ltr">{Math.floor(fleetProgress)}%</p>}
            <p className="font-semibold">נא לא לכבות את העמדה ולא לסגור את התוכנה עד לסיום.</p>
          </div>
        </div>
      )}
      <div
        inert={fleetInstalling}
        className={`kiosk-root ${isIdle ? "is-idle" : ""} ${effectClasses(effects)} ${effects.glass && effects.glassIntensity > 0 ? "liquid-glass-motion" : ""} relative flex h-dvh flex-col overflow-hidden text-slate-100`}
        style={{
          "--kiosk-background-color": active.backgroundColor,
          "--liquid-glass-intensity": effects.glassIntensity / 100,
          "--liquid-glass-opacity": 1 - effects.glassTransparency / 100,
          "--liquid-glass-radius": `${glassRadius}px`,
          "--liquid-glass-radius-a": `${glassRadius * (1 + 0.15 * gel)}px ${glassRadius * (1 - 0.1 * gel)}px ${glassRadius * (1 + 0.05 * gel)}px ${glassRadius * (1 - 0.05 * gel)}px`,
          "--liquid-glass-radius-b": `${glassRadius * (1 - 0.1 * gel)}px ${glassRadius * (1 + 0.12 * gel)}px ${glassRadius * (1 - 0.08 * gel)}px ${glassRadius * (1 + 0.1 * gel)}px`,
          "--liquid-glass-radius-c": `${glassRadius * (1 + 0.05 * gel)}px ${glassRadius * (1 - 0.03 * gel)}px ${glassRadius * (1 + 0.08 * gel)}px ${glassRadius * (1 - 0.06 * gel)}px`,
          "--liquid-glass-radius-d": `${glassRadius * (1 - 0.01 * gel)}px ${glassRadius * (1 + 0.02 * gel)}px ${glassRadius}px ${glassRadius * (1 - 0.02 * gel)}px`,
          "--liquid-gel-duration": `${350 + effects.glassGel * 2.1}ms`,
          "--liquid-gel-x1": (1 + 0.045 * gel).toFixed(3),
          "--liquid-gel-y1": (1 - 0.06 * gel).toFixed(3),
          "--liquid-gel-rx1": `${-4 * gel}deg`,
          "--liquid-gel-ry1": `${3 * gel}deg`,
          "--liquid-gel-x2": (1 - 0.035 * gel).toFixed(3),
          "--liquid-gel-y2": (1 + 0.045 * gel).toFixed(3),
          "--liquid-gel-rx2": `${3 * gel}deg`,
          "--liquid-gel-ry2": `${-2.5 * gel}deg`,
          "--liquid-gel-x3": (1 + 0.02 * gel).toFixed(3),
          "--liquid-gel-y3": (1 - 0.015 * gel).toFixed(3),
          "--liquid-gel-rx3": `${-1.5 * gel}deg`,
          "--liquid-gel-ry3": `${1.2 * gel}deg`,
          "--liquid-gel-x4": (1 - 0.005 * gel).toFixed(3),
          "--liquid-gel-y4": (1 + 0.008 * gel).toFixed(3),
          "--liquid-gel-rx4": `${0.4 * gel}deg`,
          "--liquid-gel-ry4": `${-0.3 * gel}deg`,
          "--liquid-gel-sat1": (1 + 0.22 * gel).toFixed(2),
          "--liquid-gel-sat2": (1 + 0.12 * gel).toFixed(2),
          "--liquid-gel-sat3": (1 + 0.06 * gel).toFixed(2),
          "--liquid-gel-sat4": (1 + 0.02 * gel).toFixed(2),
          "--liquid-gel-glint-start": (0.12 + 0.68 * gel).toFixed(2),
          "--liquid-gel-glint-mid": (0.04 + 0.32 * gel).toFixed(2),
        } as CSSProperties}
      >
        {scannerDialogOpen && !scanBlocked && (scannerMode === "proofread" ? config.scannerProofreadEnabled : config.scannerNewEnabled) && (
          <ScannerHardwareDialog
            title={scannerFiles ? "סריקת דפים נוספים" : scannerMode === "proofread" ? "סריקת הגהה" : "סריקה חדשה"}
            onClose={() => setScannerDialogOpen(false)}
            preferredDeviceIds={config.scannerDeviceIds}
            displayNames={config.scannerDisplayNames}
            fastMode={config.scannerFastMode}
            machine={machineAvailable && studentId ? {
              studentId, proofread: scannerMode === "proofread",
              pageLimit: 200 - (scannerFiles ?? []).reduce((sum, file) => sum + (file.pageCount ?? 1), 0),
              byteLimit: 20 * 1024 * 1024 - (scannerFiles ?? []).reduce((sum, file) => sum + (file.size ?? 0), 0),
              onLocked: lockMachineIntake, onFinish: finishMachineIntake,
            } : undefined}
            onScanned={handleScannedPages}
            onBusyChange={setScannerBusy}
          />
        )}

        {(practice === "review" || practice === "more") && (
          <ScannerPageReview studentId="" files={practicePages} practicePreviews={practicePreviews} skipNaming={hiSichosi}
            onClose={closePractice} onScanMore={() => setPractice("more")}
            onSubmit={() => setPractice("complete")} submitting={false} submitError={null}
            hidden={practice === "more"} />
        )}
        {(practice === "hardware" || practice === "more") && (
          <ScannerHardwareDialog title={practice === "more" ? "סריקת דפים נוספים" : "סריקה חדשה"}
            preferredDeviceIds={[]} displayNames={{}} fastMode={false} practiceScan={scanPracticePages}
            onClose={() => practice === "more" ? setPractice("review") : closePractice()}
            onScanned={acceptPracticePages} onBusyChange={() => {}} />
        )}
        {practice === "complete" && (
          <ScanModal title="תרגול השליחה הושלם" announceTitle
            icon={<CheckCircle2 className="h-8 w-8 shrink-0 text-emerald-400" aria-hidden="true" />} onClose={closePractice}>
            <p className="py-4">סיימת את תהליך שליחת הכתבים לתרגול. שום מסמך לא נשלח.</p>
            <FxButton variant="gold" onClick={closePractice}>חזרה למסמכים</FxButton>
          </ScanModal>
        )}

        {view !== "id-entry" && <Background idle={isIdle} />}

        {/* אזור לחיצה סודי זעיר לפתיחת הניהול; אפשר גם לפתוח עם F8 */}
        <button
          type="button"
          onClick={() => openManagement(false)}
          aria-label="ניהול"
          title=""
          className="fixed left-0 top-0 z-[55] h-[3px] w-[3px] cursor-default opacity-0"
        />

        <Header config={active} onOpenRegistration={active.showPersonalCodeLookup ? openRegistration : undefined} />

        {isLoading && view === "id-entry" && (
          <div className="fixed inset-0 z-[70] grid place-items-center bg-black/65 p-6" role="status">
            <div className="rounded-2xl bg-slate-950 p-8 text-center text-white">
              <Loader2 className="mx-auto mb-4 h-12 w-12 animate-spin" aria-hidden="true" />
              <h2 className="text-xl font-bold">מתחבר למערכת…</h2>
              <p className="mt-2">טוען את המסמכים ואת פרטי החשבון</p>
            </div>
          </div>
        )}
        <main inert={Boolean(pendingDeclaration) || (isLoading && view === "id-entry")} className="relative z-10 flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden">
          <AnimatePresence mode="wait" initial={false}>
            {view === "id-entry" ? (
              <ScreenFrame key="entry" id="entry" animated={animated}>
                {!pendingDeclaration && (
                  <IdEntryScreen
                    config={active}
                    onSearch={handleSearch}
                    isLoading={isLoading}
                    errorMessage={errorMessage}
                    onClearError={() => setErrorMessage(null)}
                    keyboardEnabled={!isLoading && !fleetInstalling && !adminOpen && !exitOpen && !registerOpen && !handwritingAssociationOpen && !isShutDown}
                  />
                )}
              </ScreenFrame>
            ) : (
              folder && (
                <ScreenFrame key="files" id="files" animated={animated}>
                  <StudentFilesScreen
                    key={studentId}
                    folder={folder}
                    studentId={studentId}
                    studentName={studentName}
                    files={files}
                    source={source}
                    handwritingFiles={handwritingFiles}
                    audioAccessAllowed={audioAccessAllowed}
                    handwritingAccessAllowed={handwritingAccessAllowed}
                    handwritingLoading={handwritingLoading}
                    handwritingError={handwritingError}
                    pendingTranscriptions={pendingTranscriptions}
                    onTranscription={handleTranscription}
                    phoneUploadEnabled={phoneUploadEnabled}
                    onOpenHandwriting={handleOpenHandwriting}
                    onScanNew={handleStartScannerIntake}
                    scanPracticeMenu={practice === "menu"}
                    onPracticeScan={moveToPracticeScanner}
                    onPracticeMenuClose={closePracticeMenu}
                    onScanProofread={handleProofreadScan}
                    scanBlocked={scanBlocked}
                    initialQuota={initialQuota}
                    showQuota={!config.hiSichosiOnly}
                    pauseQuotaDialogs={Boolean(tour || practice || feedbackOpen || showFeedbackReplies || handwritingAssociationOpen)}
                    onTour={config.studentTourEnabled ? () => setTour("start") : undefined}
                    onFeedback={config.studentFeedbackEnabled ? () => setFeedbackOpen(true) : undefined}
                    newScanEnabled={!scanBlocked && config.scannerNewEnabled}
                    hiSichosi={hiSichosi}
                    proofreadScanEnabled={!hiSichosi && !scanBlocked && config.scannerProofreadEnabled}
                    scannerFiles={scannerFiles}
                    scannerMode={scannerMode}
                    onCloseScanner={handleCloseScanner}
                    onScanMore={async () => { if (!scanBlocked && await checkScanAccess(false, scannerMode === "proofread")) setScannerDialogOpen(true); }}
                    onSubmitScan={sendScan}
                    onSubmitProofread={handleSubmitProofread}
                    scanSubmitError={scanSubmitError}
                    submittingScan={submittingScan}
                    scanSendingInBackground={scanSendingInBackground}
                    autoLogoutSeconds={active.autoLogoutSeconds}
                    targetPath={targetPath}
                    targetDriveLetter={active.targetDriveLetter}
                    busy={busy}
                    printingFileId={printingId}
                    copyingFileId={copyingId}
                    copiedFileIds={copiedIds}
                    printedFileIds={printedIds}
                    isCopyingAll={isCopyingAll}
                    onBack={handleBack}
                    onPrint={handlePrint}
                    onRefresh={handleRefreshDocuments}
                    refreshing={refreshingDocuments}
                    onPrintWritingInstructions={handlePrintWritingInstructions}
                    printingWritingInstructions={printingWritingInstructions}
                    onCopy={handleCopy}
                    onCopyAll={handleCopyAll}
                    onPrintHandwriting={handlePrintHandwriting}
                    onCopyHandwriting={handleCopyHandwriting}
                    handwritingPrintingId={handwritingPrintingId}
                    handwritingCopyingId={handwritingCopyingId}
                    handwritingCopiedIds={handwritingCopiedIds}
                  />
                </ScreenFrame>
              )
            )}
          </AnimatePresence>
        </main>

        <footer className="relative z-20 flex shrink-0 items-center justify-between border-t border-white/10 bg-navy-950/60 px-6 py-2 text-xs text-slate-400 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-2">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/70" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
              </span>
              <span className="font-semibold text-slate-200">{active.kioskTitle}</span>
            </span>
          </div>
          <PathLabel
            drive={active.targetDriveLetter}
            folder={active.targetFolderName}
            className="font-mono text-slate-300"
          />
        </footer>


        <AdminPanel
          key={stationMode ? "station" : "admin"}
          open={adminOpen}
          station={stationMode}
          config={config}
          onClose={() => setAdminOpen(false)}
          onPreview={setPreview}
          onSaved={handleSaved}
          onSaveNotification={addToast}
          onShutdown={() => {
            setPreview(null);
            setAdminOpen(false);
            setExitOpen(true);
          }}
        />

        <RegistrationModal
          open={registerOpen}
          initialId={registerInitialId}
          onClose={closeRegistration}
        />

        {folder && transcriptionKind === "audio" && (
          <TranscriptionDialog
            open={true}
            kind={transcriptionKind}
            studentId={studentId}
            folder={folder}
            source={source}
            onClose={() => setTranscriptionKind(null)}
            onSubmitted={() => {
              void fetchTranscriptionStatus(studentId).then((items) => {
                setPendingTranscriptions(items.filter((item) => item.status === "pending").length);
              });
            }}
          />
        )}


        <HandwritingAssociationDialog
          open={handwritingAssociationOpen}
          studentId={studentId}
          onClose={() => setHandwritingAssociationOpen(false)}
          onSaved={handleHandwritingAssociationSaved}
        />

        {(scanConfirmation || (submittingScan && !scanSendingInBackground)) && (
          <ScanModal
            title={scanConfirmation ? "הכתבים נשלחו לתמלול בהצלחה!" : "שולח לתמלול"}
            announceTitle
            compact
            icon={scanConfirmation
              ? <CheckCircle2 className="h-8 w-8 shrink-0 text-emerald-400" aria-hidden="true" />
              : <Loader2 className="h-7 w-7 shrink-0 animate-spin text-sky-300" aria-hidden="true" />}
            onClose={() => scanConfirmation ? setScanConfirmation(false) : setScanSendingInBackground(true)}
          >
            {!scanConfirmation && (
              <button type="button" onClick={(event) => { event.stopPropagation(); setScanSendingInBackground(true); }}
                className="mx-auto mt-4 block rounded-lg bg-white/10 px-3 py-2 text-sm text-slate-100">
                המשך בזמן השליחה
              </button>
            )}
          </ScanModal>
        )}

        {view === "student-files" && !handwritingAssociationOpen && !adminOpen && (
          showFeedbackReplies ? (
            <StudentFeedbackInbox replies={feedbackReplies} onClose={() => setShowFeedbackReplies(false)}
              onRead={async id => {
                const session = scanSession.current;
                const acknowledge = async () => {
                  const response = await fetch("/api/feedback", {
                    method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
                    signal: AbortSignal.timeout(12_000),
                    body: JSON.stringify({ id, acknowledge: true }),
                  });
                  if (!response.ok) throw new Error("אישור הקריאה לא נשמר");
                };
                try {
                  await acknowledge();
                } catch {
                  if (session !== scanSession.current) return;
                  await acknowledge();
                }
                if (session === scanSession.current) setFeedbackReplies(current => current.filter(reply => reply.id !== id));
              }} />
          ) : tour ? (
            <StudentTour key={tour} introduction={tour === "offer"} handwriting={handwritingAccessAllowed} onScan={() => {
                if (scannerFiles || scannerDialogOpen || submittingScan) return;
                try { localStorage.setItem("kitvei-tour-seen:" + studentId, "1"); } catch {}
                setTour(null);
                setPractice("menu");
              }} onClose={() => {
                try { localStorage.setItem("kitvei-tour-seen:" + studentId, "1"); } catch {}
                setTour(null);
              }} />
          ) : feedbackOpen ? <StudentFeedbackForm onClose={() => setFeedbackOpen(false)} /> : null
        )}

        {pendingDeclaration && (
          <ScanOverageDialog
            key={pendingDeclaration.studentId + ":" + pendingDeclaration.month}
            studentId={pendingDeclaration.studentId}
            month={pendingDeclaration.month}
            studentName={pendingDeclaration.studentName}
            blocked={pendingDeclaration.blocked}
            onExit={handleBack}
            onAccepted={() => {
              setPendingDeclaration(null);
              void openStudentWorkspace(pendingDeclaration.studentId);
            }}
          />
        )}

        <Toasts toasts={toasts} onDismiss={removeToast} />

        <ExitModal
          open={exitOpen}
          isShuttingDown={isShuttingDown}
          onCancel={() => setExitOpen(false)}
          onConfirm={handleConfirmExit}
        />

        {isShutDown && (
          <div className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-6 bg-navy-950 text-center">
            <TorahLogo size="lg" />
            <div>
              <h2 className="font-serif text-4xl font-black text-gold-gradient">העמדה כובתה</h2>
              <p className="mt-2 text-slate-400">ניתן לסגור את החלון. להפעלה מחדש לחץ על הכפתור.</p>
            </div>
            <FxButton variant="gold" onClick={restart} className="h-14 px-8 text-lg">
              <RotateCcw className="h-5 w-5" />
              הפעלה מחדש
            </FxButton>
          </div>
        )}
      </div>
    </FxProvider>
  );
}
