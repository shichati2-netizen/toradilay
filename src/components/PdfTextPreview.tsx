"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { FileWarning } from "lucide-react";
import { countDocumentCharacters } from "@/lib/document-character-count";

const PAGE_WIDTH = 360;
type PdfPreview = { html: string; characterCount?: number };
const previewCache = new Map<string, PdfPreview>();

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Downloads a PDF as bytes and extracts its text with PDF.js in the browser.
 * It deliberately never opens a PDF URL in an iframe/window or invokes the
 * browser's native PDF viewer.
 */
async function loadPdfPreview(
  url: string,
  signal: AbortSignal,
  countAllPages: boolean,
  showFirstPage: (html: string) => void,
): Promise<PdfPreview> {
  if (typeof window === "undefined") {
    throw new Error("חילוץ PDF זמין רק בחלון התוכנה.");
  }

  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) {
    throw new Error("לא ניתן לטעון את קובץ ה-PDF (" + response.status + ").");
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 8) {
    throw new Error("קובץ ה-PDF ריק או פגום.");
  }

  const header = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (!header.includes("%PDF-")) {
    throw new Error("השרת לא החזיר קובץ PDF תקין.");
  }

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("/pdf.worker.mjs", window.location.origin).toString();

  const loadingTask = pdfjs.getDocument({
    data: bytes,
    useSystemFonts: true,
    isEvalSupported: false,
    cMapUrl: new URL("/pdfjs/cmaps/", window.location.origin).toString(),
    cMapPacked: true,
    standardFontDataUrl: new URL("/pdfjs/standard_fonts/", window.location.origin).toString(),
  });

  const pdf = await loadingTask.promise;
  const pages: string[] = [];
  let characterCount = 0;
  try {
    const pageLimit = countAllPages ? pdf.numPages : Math.min(1, pdf.numPages);
    for (let pageNumber = 1; pageNumber <= pageLimit; pageNumber++) {
      signal.throwIfAborted();
      const page = await pdf.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        if (countAllPages) {
          for (const item of content.items) {
            if ("str" in item) characterCount += countDocumentCharacters(item.str);
          }
        }
        if (pageNumber > 1) continue;
        type PositionedText = { x: number; y: number; width: number; height: number; text: string; fontName: string; fontFamily: string };
        const styles = (content.styles || {}) as Record<string, { fontFamily?: string }>;
        const positioned: PositionedText[] = [];
        for (const item of content.items) {
          if (!("str" in item) || typeof item.str !== "string" || !item.str.trim()) continue;
          const transform = "transform" in item && Array.isArray(item.transform) ? item.transform : [];
          const fontName = "fontName" in item && typeof item.fontName === "string" ? item.fontName : "";
          const fontFamily = styles[fontName]?.fontFamily || "";
          const transformHeight = Math.hypot(Number(transform[2]) || 0, Number(transform[3]) || 0);
          const itemHeight = "height" in item && typeof item.height === "number" ? item.height : 0;
          positioned.push({
            x: Number(transform[4]) || 0,
            y: Number(transform[5]) || 0,
            width: "width" in item && typeof item.width === "number" ? item.width : 0,
            height: Math.max(itemHeight, transformHeight, 1),
            text: item.str.replace(/\s+/g, " ").trim(),
            fontName,
            fontFamily,
          });
        }
        if (positioned.length) {
          const pageText = positioned.map((item) => item.text).join(" ");
          const hebrewChars = (pageText.match(/[\u0590-\u05ff]/g) || []).length;
          const latinChars = (pageText.match(/[A-Za-z]/g) || []).length;
          const pageIsRtl = hebrewChars >= latinChars;
          const pageWidth = page.getViewport({ scale: 1 }).width;
          const sortedByY = [...positioned].sort((a, b) => b.y - a.y);
          const lineGroups: Array<{ y: number; height: number; items: PositionedText[] }> = [];
          for (const item of sortedByY) {
            const tolerance = Math.max(1.5, Math.min(4, item.height * 0.32));
            let group = lineGroups.find((line) => Math.abs(line.y - item.y) <= tolerance);
            if (!group) { group = { y: item.y, height: item.height, items: [] }; lineGroups.push(group); }
            group.items.push(item);
            group.height = Math.max(group.height, item.height);
            group.y = (group.y * (group.items.length - 1) + item.y) / group.items.length;
          }
          lineGroups.sort((a, b) => b.y - a.y);
          const heights = lineGroups.map((line) => line.height).filter((height) => height > 0).sort((a, b) => a - b);
          const medianHeight = heights.length ? heights[Math.floor(heights.length / 2)] : 12;
          const blocks: string[] = [];
          let paragraph = "";
          let previousY: number | null = null;
          let previousHeight = medianHeight;
          const flushParagraph = () => {
            if (paragraph.trim()) blocks.push('<p class="pdf-line">' + paragraph.trim() + "</p>");
            paragraph = "";
          };
          for (const line of lineGroups) {
            const ordered = [...line.items].sort((a, b) => pageIsRtl ? b.x - a.x : a.x - b.x);
            let lineHtml = "";
            let linePlainText = "";
            let minX = Number.POSITIVE_INFINITY;
            let maxX = Number.NEGATIVE_INFINITY;
            for (let index = 0; index < ordered.length; index++) {
              const item = ordered[index];
              minX = Math.min(minX, item.x);
              maxX = Math.max(maxX, item.x + item.width);
              if (index > 0) {
                const previous = ordered[index - 1];
                const gap = pageIsRtl ? previous.x - (item.x + item.width) : item.x - (previous.x + previous.width);
                const threshold = Math.max(1.25, Math.min(4.5, Math.max(item.height, previous.height) * 0.22));
                if (gap > threshold && !/\s$/.test(linePlainText)) { lineHtml += " "; linePlainText += " "; }
              }
              const escaped = escapeHtml(item.text);
              const isBold = /bold|semibold|demi|heavy|black/i.test(item.fontName + " " + item.fontFamily);
              lineHtml += isBold ? "<strong>" + escaped + "</strong>" : escaped;
              linePlainText += item.text;
            }
            const cleanLine = linePlainText.replace(/\s+/g, " ").trim();
            if (!cleanLine) continue;
            const verticalGap = previousY === null ? 0 : previousY - line.y;
            const startsNewParagraph = paragraph.length > 0 && verticalGap > Math.max(previousHeight, line.height, medianHeight) * 1.55;
            const isHeading = line.height >= medianHeight * 1.35 && cleanLine.length <= 140;
            if (startsNewParagraph || isHeading) flushParagraph();
            if (isHeading) {
              const center = (minX + maxX) / 2;
              const centered = Math.abs(center - pageWidth / 2) <= pageWidth * 0.12;
              blocks.push('<h3 class="pdf-heading"' + (centered ? ' style="text-align:center"' : "") + ">" + lineHtml.trim() + "</h3>");
            } else {
              paragraph += (paragraph ? " " : "") + lineHtml.trim();
            }
            previousY = line.y;
            previousHeight = line.height;
          }
          flushParagraph();
          pages.push('<section class="pdf-text-page" dir="' + (pageIsRtl ? "rtl" : "ltr") + '">' +
            (blocks.join("") || "<p>לא נמצא טקסט קריא בעמוד זה.</p>") + "</section>");
        } else {
          pages.push('<section class="pdf-text-page" dir="auto"><p>לא נמצא טקסט קריא בעמוד זה.</p></section>');
        }
      } finally {
        page.cleanup();
      }
      showFirstPage(pages[0]);
    }
  } finally {
    await pdf.destroy();
  }

  return {
    html: pages[0] || "<p>לא נמצא טקסט קריא בקובץ PDF. ייתכן שמדובר בסריקה כתמונה.</p>",
    characterCount: characterCount || undefined,
  };
}

export function PdfTextPreview({
  src,
  className = "h-72 w-full",
  title = "תצוגה מקדימה של PDF",
  onCharacterCount,
}: {
  src: string;
  className?: string;
  title?: string;
  onCharacterCount?: (count: number) => void;
}) {
  const countAllPages = Boolean(onCharacterCount);
  const cacheKey = countAllPages ? src + "#character-count" : src;
  const reportCount = useEffectEvent((count: number | undefined) => {
    if (count !== undefined) onCharacterCount?.(count);
  });
  const boxRef = useRef<HTMLDivElement>(null);
  const [html, setHtml] = useState<string | null>(previewCache.get(cacheKey)?.html ?? null);
  const [error, setError] = useState<string | null>(null);
  const [scale, setScale] = useState(0.5);

  useEffect(() => {
    const element = boxRef.current;
    if (!element) return;
    const update = () => setScale(element.clientWidth / PAGE_WIDTH);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const cached = previewCache.get(cacheKey);
    if (cached) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronously hydrate the view from the in-memory cache.
      setHtml(cached.html);
      reportCount(cached.characterCount);
      return;
    }
    const controller = new AbortController();
    setHtml(null);
    setError(null);

    void loadPdfPreview(src, controller.signal, countAllPages, (firstPage) => {
      if (!controller.signal.aborted) setHtml(firstPage);
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        previewCache.set(cacheKey, result);
        setHtml(result.html);
        reportCount(result.characterCount);
      })
      .catch((reason) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "חילוץ הטקסט מה-PDF נכשל.");
        }
      });

    return () => {
      controller.abort();
    };
  }, [cacheKey, countAllPages, src]);

  return (
    <div
      ref={boxRef}
      role="img"
      aria-label={title}
      className={"paper pointer-events-none relative overflow-hidden rounded-xl " + className}
    >
      {html ? (
        <>
          <div
            className="docx-content-page absolute right-0 top-0 origin-top-right"
            style={{
              width: PAGE_WIDTH,
              minHeight: 500,
              padding: "24px 26px",
              fontSize: 16,
              transform: `scale(${scale})`,
            }}
            dangerouslySetInnerHTML={{ __html: html }}
          />
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#fffdf8] via-[#fffdf8]/85 to-transparent" />
        </>
      ) : error ? (
        <div className="flex h-full flex-col items-center justify-center gap-2 bg-slate-100 px-4 text-center text-slate-500">
          <FileWarning className="h-8 w-8" />
          <span className="text-xs font-semibold">{error}</span>
        </div>
      ) : (
        <div className="flex h-full flex-col gap-2.5 bg-white p-4" aria-label="מחלץ טקסט מה-PDF">
          <div className="h-3 w-2/5 self-center animate-pulse rounded-full bg-slate-200" />
          {[100, 92, 96, 88, 94, 70, 90, 84].map((width, index) => (
            <div
              key={index}
              className="h-2 animate-pulse rounded-full bg-slate-200"
              style={{ width: width + "%", animationDelay: index * 90 + "ms" }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
