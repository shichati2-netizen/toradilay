"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { scanPreviewBounds } from "@/lib/client/scan-preview-edge";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CheckCircle2, Loader2, Maximize2, Minus, Plus, RotateCcw, RotateCw, X } from "lucide-react";
import type { ScanPageSelection, TranscriptionDriveFile } from "@/lib/types";
import { ScanModal } from "./ScanModal";

type ScanPage = ScanPageSelection & {
  key: string;
  fileName: string;
  previewUrl: string;
  width: number;
  height: number;
};

function ScanPageImage({ page, label, enlarged = false, zoom = 100 }: { page: ScanPage; label: string; enlarged?: boolean; zoom?: number }) {
  const rotation = page.rotation ?? 0;
  const cropHeight = page.crop ? page.height * (page.crop.end - page.crop.start) : page.height;
  const sideways = rotation % 180 !== 0;
  const aspectRatio = sideways ? cropHeight / page.width : page.width / cropHeight;
  const displayWidth = enlarged
    ? `min(${zoom}cqw, ${zoom * aspectRatio}cqh)`
    : `min(100%, ${26 * aspectRatio}dvh)`;

  return (
    <div className="relative m-auto shrink-0 overflow-hidden [container-type:inline-size]" style={{ aspectRatio, width: displayWidth }}>
      <div className="absolute left-1/2 top-1/2 overflow-hidden" style={{
        aspectRatio: page.width / cropHeight,
        width: sideways ? `${100 / aspectRatio}cqw` : "100cqw",
        transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
      }}>
        <img src={page.previewUrl} alt={label} className="block h-auto w-full" style={{
          transform: page.crop?.start ? `translateY(-${page.crop.start * 100}%)` : undefined,
        }} />
      </div>
    </div>
  );
}

export function ScannerPageReview({
  studentId,
  files,
  onClose,
  onSubmit,
  onScanMore,
  practicePreviews,
  scanBlocked = false,
  scanEnabled = true,
  skipNaming = false,
  submitting,
  submitError,
  hidden,
  mode = "new",
  existingDocuments = [],
  onSubmitProofread,
}: {
  studentId: string;
  files: TranscriptionDriveFile[];
  onClose: () => void;
  onScanMore: () => void;
  practicePreviews?: Record<string, string>;
  scanBlocked?: boolean;
  scanEnabled?: boolean;
  skipNaming?: boolean;
  onSubmit: (documentName: string, pages: ScanPageSelection[]) => void;
  onSubmitProofread?: (targetFileId: string, pages: ScanPageSelection[]) => void;
  submitting: boolean;
  submitError: string | null;
  hidden: boolean;
  mode?: "new" | "proofread";
  existingDocuments?: Array<{ title: string; activeFile: TranscriptionDriveFile }>;
}) {
  const [zoom, setZoom] = useState(100);
  const changeZoom = useCallback((delta: number) => setZoom((current) => Math.max(100, Math.min(300, current + delta))), []);
  const zoomViewport = useRef<HTMLDivElement>(null);
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [capturedPageCount, setCapturedPageCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [documentName, setDocumentName] = useState("");
  const [naming, setNaming] = useState(false);
  const showNaming = naming && !skipNaming;
  const loadedPages = useRef(new Map<string, ScanPage[]>());
  const [targetFileId, setTargetFileId] = useState("");
  const previewIndex = pages.findIndex((page) => page.key === previewKey);
  const previewPage = pages[previewIndex];

  useEffect(() => {
    const viewport = zoomViewport.current;
    if (!previewPage || !viewport) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.deltaY) return;
      event.preventDefault();
      changeZoom(event.deltaY < 0 ? 25 : -25);
    };
    viewport.addEventListener("wheel", handleWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", handleWheel);
  }, [changeZoom, hidden, previewPage]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      const result: ScanPage[] = [];
      const newFiles = new Map<string, ScanPage[]>();
      try {
        const pdfjs = practicePreviews ? null : await import("pdfjs-dist/legacy/build/pdf.mjs");
        if (pdfjs) pdfjs.GlobalWorkerOptions.workerSrc = new URL("/pdf.worker.mjs", window.location.origin).toString();
        for (const file of files) {
          if (cancelled) return;
          const cached = loadedPages.current.get(file.id);
          if (cached) {
            result.push(...cached);
            continue;
          }
          const firstPage = result.length;
          const url = practicePreviews ? practicePreviews[file.id] :
            "/api/transcription/scan-file?studentId=" + encodeURIComponent(studentId) + "&fileId=" + encodeURIComponent(file.id);
          if (!url) throw new Error("עמוד הדוגמה אינו זמין.");
          const isPdf = file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
          if (!isPdf) {
            const image = new Image();
            image.src = url;
            await image.decode();
            if (cancelled) return;
            const bounds = scanPreviewBounds(image);
            const crop = bounds.start || bounds.end < 1 ? bounds : undefined;
            result.push({
              key: file.id + ":1", fileId: file.id, fileName: file.name, pageNumber: 1, previewUrl: url,
              width: image.naturalWidth, height: image.naturalHeight, crop,
            });
            newFiles.set(file.id, result.slice(firstPage));
            continue;
          }
          if (!pdfjs) throw new Error("מסמך הדוגמה אינו נתמך.");
          const response = await fetch(url, { cache: "no-store" });
          if (!response.ok) throw new Error("לא ניתן לטעון את קובץ הסריקה " + file.name + ".");
          const bytes = new Uint8Array(await response.arrayBuffer());
          const pdf = await pdfjs.getDocument({ data: bytes, useSystemFonts: true, isEvalSupported: false }).promise;
          try {
            if (result.length + pdf.numPages > 200) throw new Error("הסריקה מכילה יותר מ-200 עמודים. יש לפצל אותה למספר שליחות.");
            for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
              const page = await pdf.getPage(pageNumber);
              const viewport = page.getViewport({ scale: Math.min(1.25, 900 / page.getViewport({ scale: 1 }).width) });
              const canvas = document.createElement("canvas");
              const context = canvas.getContext("2d");
              if (!context) throw new Error("לא ניתן ליצור תצוגה מקדימה לעמוד.");
              canvas.width = Math.ceil(viewport.width);
              canvas.height = Math.ceil(viewport.height);
              await page.render({ canvasContext: context, viewport }).promise;
              const previewUrl = canvas.toDataURL("image/jpeg", 0.82);
              result.push({
                key: file.id + ":" + pageNumber, fileId: file.id, fileName: file.name, pageNumber, previewUrl,
                width: canvas.width, height: canvas.height,
              });
              page.cleanup();
            }
          } finally {
            await pdf.destroy();
          }
          newFiles.set(file.id, result.slice(firstPage));
        }
        if (!cancelled) {
          const addedPages = [...newFiles.values()].flat();
          newFiles.forEach((pages, fileId) => loadedPages.current.set(fileId, pages));
          setCapturedPageCount(result.length);
          setPages((current) => [...current, ...addedPages]);
        }
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : "טעינת עמודי הסריקה נכשלה.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [files, studentId, practicePreviews]);

  const rotatePage = (key: string, degrees: -90 | 90) => {
    setPages((current) => current.map((page) => page.key === key
      ? { ...page, rotation: ((page.rotation ?? 0) + degrees + 360) % 360 }
      : page));
  };

  const openPreview = (key: string) => {
    setZoom(100);
    setPreviewKey(key);
    zoomViewport.current?.scrollTo(0, 0);
  };

  const move = (index: number, delta: -1 | 1) => {
    setPages((current) => {
      const target = index + delta;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const submitNewScan = (name: string) => {
    onSubmit(name, pages.map(({ fileId, pageNumber, rotation, crop }) => ({ fileId, pageNumber, rotation, crop })));
  };

  if (hidden) return null;

  const submitErrorMessage = submitError && (
    <p role="alert" className="max-h-36 select-text overflow-auto break-words rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200" dir="auto">
      {submitError}
    </p>
  );

  return createPortal(
    <div className="fixed inset-0 z-[100] bg-slate-950 pb-[min(4cm,25dvh)]">
      <section dir="rtl" inert={showNaming} role="dialog" aria-modal="true" aria-labelledby="scan-review-heading" className="flex h-full w-full flex-col overflow-hidden bg-slate-900">
        <header className="flex shrink-0 items-center justify-between border-b border-white/10 p-4">
          <div>
            <h2 id="scan-review-heading" className="text-xl font-black text-white">בדיקת עמודי הסריקה</h2>
            <p className="mt-1 text-sm text-slate-400">{practicePreviews && "תרגול בלבד · "}{mode === "proofread" ? "בדוק את עמודי הסריקה ובחר את המסמך הקיים שאליו תשויך ההגהה" : "כל עמוד מוצג בנפרד. אפשר להסיר עמודים ולשנות את הסדר לפני השליחה"}</p>
          </div>
          <button type="button" onClick={onClose} disabled={submitting} aria-label="סגירה" className="rounded-xl p-2 text-slate-300 hover:bg-white/10 disabled:opacity-40"><X className="h-5 w-5" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {loading ? (
            <div className="flex items-center justify-center gap-3 py-16 text-slate-300"><Loader2 className="h-6 w-6 animate-spin" /> מפענח את קובצי הסריקה לעמודים נפרדים…</div>
          ) : error ? (
            <p role="alert" className="rounded-xl bg-rose-500/10 p-4 text-center text-rose-200">{error}</p>
          ) : (
            <>
              {pages.length === 0 ? (
                <p className="py-8 text-center text-slate-300">לא נותרו עמודים בסריקה.</p>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,_14rem),1fr))] items-start gap-4">
                  {pages.map((page, index) => (
                    <article key={page.key} className="w-full max-w-[17rem] overflow-hidden rounded-2xl border border-white/10 bg-slate-950/70">
                  <div className="flex items-center justify-between gap-2 p-3">
                    <span className="text-sm font-bold text-white">עמוד {index + 1}</span>
                    <span className="max-w-[65%] truncate text-xs text-slate-400" title={page.fileName}>{page.fileName} · מקור {page.pageNumber}</span>
                  </div>
                  <button type="button" onClick={() => openPreview(page.key)} aria-label={"פתח עמוד " + (index + 1) + " בגדול"} aria-haspopup="dialog"
                    className="relative block w-full overflow-hidden bg-slate-950">
                    <ScanPageImage page={page} label={"תצוגת עמוד " + (index + 1)} />
                    <span className="absolute bottom-2 left-2 rounded-lg bg-slate-900/80 p-2 text-white"><Maximize2 className="h-4 w-4" /></span>
                  </button>
                  <div className="flex items-center justify-between gap-2 p-3">
                    <div className="flex gap-2">
                      <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="הזז למעלה" className="rounded-lg bg-white/10 p-2 text-white disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" onClick={() => move(index, 1)} disabled={index === pages.length - 1} aria-label="הזז למטה" className="rounded-lg bg-white/10 p-2 text-white disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" title="סובב 90 מעלות ימינה" aria-label="סובב עמוד ימינה" onClick={() => rotatePage(page.key, 90)} className="rounded-lg bg-white/10 p-2 text-white"><RotateCw className="h-4 w-4" /></button>
                      <button type="button" onClick={() => setPages((current) => current.filter((item) => item.key !== page.key))} className="flex items-center gap-1 rounded-lg bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25"><X className="h-4 w-4" /> הסר</button>
                    </div>
                  </div>
                </article>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
        <footer className="flex shrink-0 flex-col gap-1.5 border-t border-white/10 px-4 py-2">
          {!showNaming && submitErrorMessage}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <button type="button" onClick={onScanMore} disabled={!scanEnabled || submitting || loading || capturedPageCount >= 200}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-white/15 px-3 text-sm font-bold text-white hover:bg-white/10 disabled:opacity-40">
              <Plus className="h-4 w-4" /> סרוק דפים נוספים
            </button>
            <span className="text-sm text-slate-300">{pages.length} עמודים בבחירה</span>
            {mode === "proofread" && (
              <select aria-label="המסמך שאליו תשויך ההגהה" value={targetFileId} onChange={(event) => setTargetFileId(event.target.value)}
                className="h-9 min-w-40 flex-1 rounded-lg border border-white/15 bg-slate-950 px-3 text-sm text-white outline-none focus:border-amber-400">
                <option value="">בחר מסמך לשיוך ההגהה…</option>
                {existingDocuments.map(({ activeFile, title }) => <option key={activeFile.id} value={activeFile.id}>{title}</option>)}
              </select>
            )}
            {mode === "proofread" ? (
              <button type="button" onClick={() => onSubmitProofread?.(targetFileId, pages.map(({ fileId, pageNumber, rotation, crop }) => ({ fileId, pageNumber, rotation, crop })))}
                disabled={!scanEnabled || submitting || loading || !!error || pages.length === 0 || !targetFileId || existingDocuments.length === 0}
                className="ms-auto flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-amber-400 px-4 text-sm font-black text-slate-950 hover:bg-amber-300 disabled:opacity-40">
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {scanBlocked ? "חשבונך נחסם" : "שלח להגהה"}
              </button>
            ) : (
              <button type="button" onClick={() => { if (skipNaming) submitNewScan(""); else setNaming(true); }}
                disabled={!scanEnabled || submitting || loading || !!error || pages.length === 0}
                className="ms-auto flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-400 px-4 text-sm font-black text-slate-950 hover:bg-emerald-300 disabled:opacity-40">
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {scanBlocked ? "חשבונך נחסם" : "שלח"}
              </button>
            )}
          </div>
          {mode === "proofread" && existingDocuments.length === 0 && (
            <p className="text-xs text-rose-200">לא נמצאו מסמכים קיימים בתיקיית התלמיד</p>
          )}
          {!scanEnabled && !scanBlocked && <p role="status" className="text-xs text-amber-200">פעולת הסריקה הזאת מושבתת בעמדה.</p>}
        </footer>
      </section>
      {previewPage && (
        <ScanModal title={`עמוד ${previewIndex + 1} מתוך ${pages.length}`} announceTitle fullScreen onClose={() => setPreviewKey(null)} actions={
          <>
            <div dir="ltr" role="group" aria-label="סיבוב עמוד" className="flex items-center gap-1 rounded-lg bg-white/10 p-1">
              <button type="button" className="rounded p-1.5 hover:bg-white/15" aria-label="סובב עמוד שמאלה" title="סובב עמוד שמאלה" onClick={() => rotatePage(previewPage.key, -90)}><RotateCcw className="h-4 w-4" /></button>
              <button type="button" className="rounded p-1.5 hover:bg-white/15" aria-label="סובב עמוד ימינה" title="סובב עמוד ימינה" onClick={() => rotatePage(previewPage.key, 90)}><RotateCw className="h-4 w-4" /></button>
            </div>
            <div dir="ltr" role="group" aria-label="גודל התצוגה" className="flex items-center gap-1 rounded-lg bg-white/10 p-1">
              <button type="button" className="rounded p-1.5 hover:bg-white/15 disabled:opacity-30" aria-label="הקטן" disabled={zoom <= 100} onClick={() => changeZoom(-25)}><Minus className="h-4 w-4" /></button>
              <button type="button" className="rounded p-1.5 hover:bg-white/15" aria-label="אפס לתצוגה הרגילה" onClick={() => setZoom(100)}><RotateCcw className="h-4 w-4" /></button>
              <button type="button" className="rounded p-1.5 hover:bg-white/15 disabled:opacity-30" aria-label="הגדל" disabled={zoom >= 300} onClick={() => changeZoom(25)}><Plus className="h-4 w-4" /></button>
            </div>
          </>
        }>
          <div className="mt-3 grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
            <button type="button" aria-label="לעמוד הקודם" title="לעמוד הקודם" disabled={previewIndex === 0}
              onClick={() => openPreview(pages[previewIndex - 1].key)}
              className="rounded-xl bg-white/10 p-2 hover:bg-white/20 disabled:opacity-30 sm:p-3"><ArrowRight className="h-6 w-6" /></button>
            <div ref={zoomViewport} className="flex h-full min-h-0 overflow-auto [container-type:size]">
              <ScanPageImage key={previewPage.key} page={previewPage} enlarged zoom={zoom} label={"תצוגה מוגדלת של עמוד " + (previewIndex + 1)} />
            </div>
            <button type="button" aria-label="לעמוד הבא" title="לעמוד הבא" disabled={previewIndex === pages.length - 1}
              onClick={() => openPreview(pages[previewIndex + 1].key)}
              className="rounded-xl bg-white/10 p-2 hover:bg-white/20 disabled:opacity-30 sm:p-3"><ArrowLeft className="h-6 w-6" /></button>
          </div>
        </ScanModal>
      )}
      {showNaming && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-950/80 p-4">
          <form dir="rtl" role="dialog" aria-modal="true" aria-labelledby="scan-name-heading" onSubmit={(event) => {
            event.preventDefault();
            if (scanEnabled && !submitting && documentName.trim().length >= 2) {
              submitNewScan(documentName.trim());
            }
          }} className="w-full max-w-md space-y-4 rounded-2xl border border-white/15 bg-slate-900 p-5 shadow-2xl">
            <h2 id="scan-name-heading" className="text-lg font-black text-white">בחירת שם המסמך{practicePreviews && " · תרגול"}</h2>
            {submitErrorMessage}
            <input autoFocus aria-label="שם המסמך" value={documentName} onChange={(event) => setDocumentName(event.target.value)} maxLength={100} disabled={submitting} className="h-12 w-full rounded-xl border border-white/15 bg-slate-950 px-4 text-white" />
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setNaming(false)} disabled={submitting} className="rounded-xl border border-white/15 px-4 py-2 text-sm font-bold text-white">חזרה למיון</button>
              <button type="submit" disabled={!scanEnabled || submitting || documentName.trim().length < 2} className="flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2 text-sm font-black text-slate-950 disabled:opacity-40">
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />} {scanBlocked ? "חשבונך נחסם" : "שלח לתמלול"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>,
    document.body,
  );
}
