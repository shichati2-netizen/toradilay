import type { ScanPageSelection } from "@/lib/types";
import crypto from "node:crypto";
import { degrees, PDFDocument } from "pdf-lib";
import { groupHandwritingDocuments, handwritingDocumentTitle } from "@/lib/handwriting-documents";
import { embedScannerImage, scannerImagePageSize } from "@/lib/server/scan-image";
import { appendScanFormPage } from "@/lib/server/scan-form";
import { getStoredConfig, isHandwritingAccessAllowed } from "@/lib/server/settings";
import { getHandwritingNameForStudent } from "@/lib/server/sheets";
import { getOriginalFileBuffer, normalizeFolderName, scrapeFolder } from "@/lib/server/drive";
import { isLocalScanPage, readLocalScanPage } from "@/lib/server/local-scans";
import { writeDiagnosticLog } from "@/lib/server/diagnostic-log";
import { addTranscriptionRequest, updateTranscriptionRequestStatus } from "@/lib/server/transcription-store";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const DEFAULT_SCAN_RECIPIENT = "ocr+scan-4fhv8z3utwcadc87@ktavyad.com";
const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(req: Request) {
  let requestId = "";
  let localScan = false;
  let phase = "prepare-pdf";
  let httpStatus: number | undefined;
  try {
    const body = await req.json() as {
      studentId?: string;
      fileIds?: string[];
      pageSelections?: ScanPageSelection[];
      documentName?: string;
      proofreadTargetFileId?: string;
    };
    const studentId = String(body.studentId || "").replace(/\D/g, "");
    const pageSelections = Array.isArray(body.pageSelections) ? body.pageSelections : null;
    const fileIds = pageSelections
      ? [...new Set(pageSelections.map((page) => page?.fileId))]
      : Array.isArray(body.fileIds) ? body.fileIds : [];
    const requestedDocumentName = String(body.documentName || "").replace(/[<>:"/\\|?*\x00-\x1F]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    const proofreadTargetFileId = String(body.proofreadTargetFileId || "").trim();
    const isProofread = proofreadTargetFileId.length > 0;
    if (!/^\d{9}$/.test(studentId)) return Response.json({ ok: false, error: "מספר תעודת הזהות אינו תקין." }, { status: 400 });
    if (isProofread && !/^[A-Za-z0-9_-]{5,120}$/.test(proofreadTargetFileId)) return Response.json({ ok: false, error: "בחירת המסמך להגהה אינה תקינה." }, { status: 400 });
    if (!isProofread && requestedDocumentName.length < 2) return Response.json({ ok: false, error: "יש להזין שם מסמך תקין." }, { status: 400 });
    const maxFiles = pageSelections ? 200 : 20;
    if (!fileIds.length || fileIds.length > maxFiles || fileIds.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{5,120}$/.test(id))) {
      return Response.json({ ok: false, error: "יש לבחור בין קובץ אחד ל-" + maxFiles + " קובצי סריקה." }, { status: 400 });
    }
    if (new Set(fileIds).size !== fileIds.length) return Response.json({ ok: false, error: "נבחר קובץ כפול." }, { status: 400 });

    if (pageSelections) {
      if (!pageSelections.length || pageSelections.length > 200 ||
          pageSelections.some((page) => !page || typeof page.fileId !== "string" ||
            !Number.isInteger(page.pageNumber) || page.pageNumber < 1 ||
            ![0, 90, 180, 270].includes(page.rotation ?? 0) ||
            (page.crop !== undefined && (!page.crop ||
              !Number.isFinite(page.crop.start) || !Number.isFinite(page.crop.end) ||
              page.crop.start < 0 || page.crop.end > 1 || page.crop.end - page.crop.start < 0.7)))) {
        return Response.json({ ok: false, error: "רשימת עמודי הסריקה אינה תקינה." }, { status: 400 });
      }
      const selectedPageKeys = pageSelections.map((page) => page.fileId + ":" + page.pageNumber);
      if (new Set(selectedPageKeys).size !== selectedPageKeys.length) {
        return Response.json({ ok: false, error: "אותו עמוד נבחר יותר מפעם אחת. יש להסיר את הכפילות לפני השליחה." }, { status: 400 });
      }
    }

    localScan = fileIds.every(isLocalScanPage);
    if (!localScan && fileIds.some(isLocalScanPage)) {
      return Response.json({ ok: false, error: "יש לבחור עמודים מאותו מקור סריקה." }, { status: 400 });
    }
    const config = await getStoredConfig();
    const recipient = config.transcriptionHandwritingModelOneEmail || DEFAULT_SCAN_RECIPIENT;
    if (!isHandwritingAccessAllowed(studentId, config)) return Response.json({ ok: false, error: "אין הרשאה לשליחת סריקה בחשבון זה." }, { status: 403 });
    if (isProofread ? !config.scannerProofreadEnabled : !config.scannerNewEnabled) {
      return Response.json({ ok: false, error: isProofread ? "סריקת הגהה מושבתת בעמדה." : "סריקה חדשה מושבתת בעמדה." }, { status: 403 });
    }
    if (config.localHandwritingSearchEnabled) return Response.json({ ok: false, error: "שליחת סריקה זמינה כרגע רק כאשר תיקיית כתב היד נמצאת ב-Google Drive." }, { status: 409 });
    if (!config.transcriptionAppsScriptUrl) return Response.json({ ok: false, error: "כתובת Web App של Apps Script לא נשמרה בעמדה. בדוק את הכתובת שמסתיימת ב־/exec בהגדרות התמלול." }, { status: 503 });
    if (!config.transcriptionAppsScriptToken) return Response.json({ ok: false, error: "מפתח החיבור המשותף של Apps Script לא נשמר בעמדה. הזן אותו בהגדרות התמלול." }, { status: 503 });
    if (!config.transcriptionHandwritingRootFolderId) return Response.json({ ok: false, error: "תיקיית האב של תמלולי כתב היד לא הוגדרה." }, { status: 503 });

    const fullName = String(await getHandwritingNameForStudent(studentId) || "").replace(/\s+/g, " ").trim();
    if (!fullName) return Response.json({ ok: false, error: "לא נמצא שיוך שם לתלמיד." }, { status: 409 });
    const root = await scrapeFolder(config.transcriptionHandwritingRootFolderId, { fresh: true });
    if (!root.ok) throw new Error(root.authError || "לא ניתן לקרוא את תיקיית כתב היד.");
    const studentFolder = root.folders.find((item) => normalizeFolderName(item.name) === normalizeFolderName(fullName));
    if (!studentFolder) return Response.json({ ok: false, error: "תיקיית התלמיד לא נמצאה." }, { status: 404 });
    const studentContents = isProofread || !localScan ? await scrapeFolder(studentFolder.id, { fresh: true }) : null;
    if (studentContents && !studentContents.ok) throw new Error(studentContents.authError || "לא ניתן לקרוא את תיקיית התלמיד.");
    const proofreadTarget = isProofread
      ? studentContents?.files.find((item) => item.id === proofreadTargetFileId)
      : null;
    if (isProofread && (!proofreadTarget || !(
      proofreadTarget.mimeType === "application/pdf" ||
      proofreadTarget.mimeType === "application/msword" ||
      proofreadTarget.mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
      proofreadTarget.mimeType === "application/vnd.google-apps.document" ||
      /\.(pdf|docx?)$/i.test(proofreadTarget.name)
    ))) {
      return Response.json({ ok: false, error: "המסמך שנבחר להגהה אינו נמצא בתיקיית התלמיד או שסוגו אינו נתמך." }, { status: 404 });
    }
    if (isProofread && studentContents && groupHandwritingDocuments(studentContents.files)
      .some((document) => document.ambiguous && document.activeFile.id === proofreadTargetFileId)) {
      return Response.json({ ok: false, error: "יש מסמכים בעלי שם זהה. יש לתת לעבודות שמות ייחודיים לפני שיוך סריקת הגהה." }, { status: 409 });
    }
    const documentName = isProofread ? handwritingDocumentTitle(proofreadTarget?.name || "מסמך להגהה") : requestedDocumentName;
    let driveFiles: NonNullable<typeof studentContents>["files"] = [];
    if (!localScan) {
      const sortingFolder = studentContents?.folders.find((item) => normalizeFolderName(item.name) === normalizeFolderName("מיון"));
      if (!sortingFolder) return Response.json({ ok: false, error: "תיקיית המיון לא נמצאה." }, { status: 404 });
      const sorting = await scrapeFolder(sortingFolder.id, { fresh: true });
      if (!sorting.ok) throw new Error(sorting.authError || "לא ניתן לקרוא את תיקיית המיון.");
      driveFiles = sorting.files;
    }

    const mergedPdf = await PDFDocument.create();
    if (!isProofread) await appendScanFormPage(mergedPdf, { studentName: fullName, studentId, documentName });
    let totalBytes = 0;
    const scannedImageIds = new Set<string>();
    const sourcePdfs = new Map<string, PDFDocument>();
    for (const fileId of fileIds) {
      const local = localScan ? await readLocalScanPage(studentId, fileId) : null;
      const file = localScan ? local?.file : driveFiles.find((item) => item.id === fileId);
      if (!file) throw new Error("עמוד שנבחר אינו זמין בתיקיית המיון.");
      const isPdf = file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
      const isImage = /^(image\/png|image\/jpeg)$/.test(file.mimeType) || /\.(png|jpe?g)$/i.test(file.name);
      if (!isPdf && !isImage) throw new Error("סוג הקובץ אינו נתמך. ניתן לשלוח PDF, PNG או JPEG.");
      const buffer = local?.buffer ?? await getOriginalFileBuffer(file.id, file.mimeType);
      totalBytes += buffer.length;
      if (!buffer.length || totalBytes > MAX_BYTES) {
        throw new Error("הגודל הכולל של הסריקה חורג מ-20MB.");
      }
      try {
        if (isPdf) {
          sourcePdfs.set(file.id, await PDFDocument.load(buffer, { updateMetadata: false }));
        } else {
          const imagePdf = await PDFDocument.create();
          const image = await embedScannerImage(imagePdf, buffer);
          const [width, height] = scannerImagePageSize(buffer, image.width, image.height);
          const page = imagePdf.addPage([width, height]);
          page.drawImage(image, { x: 0, y: 0, width, height });
          sourcePdfs.set(file.id, imagePdf);
          scannedImageIds.add(file.id);
        }
      } catch (error) {
        console.warn("[transcription/scan-submit] page decoding failed:", error instanceof Error ? error.message : String(error));
        throw new Error('לא ניתן לפתוח את קובץ הסריקה "' + file.name + '". יש לוודא שהקובץ אינו פגום או בפורמט PNG/JPEG תקין.');
      }
    }

    if (pageSelections) {
      for (const selection of pageSelections) {
        const sourcePdf = sourcePdfs.get(selection.fileId);
        if (!sourcePdf || selection.pageNumber > sourcePdf.getPageCount()) {
          throw new Error("עמוד שנבחר אינו קיים עוד בקובץ הסריקה.");
        }
        const [page] = await mergedPdf.copyPages(sourcePdf, [selection.pageNumber - 1]);
        if (selection.crop && scannedImageIds.has(selection.fileId)) {
          const { width, height } = page.getSize();
          const bottom = height * (1 - selection.crop.end);
          const visibleHeight = height * (selection.crop.end - selection.crop.start);
          if (bottom) page.translateContent(0, -bottom);
          page.setSize(width, visibleHeight);
          page.setCropBox(0, 0, width, visibleHeight);
        }
        if (selection.rotation) page.setRotation(degrees((page.getRotation().angle + selection.rotation) % 360));
        mergedPdf.addPage(page);
      }
    } else {
      for (const fileId of fileIds) {
        const sourcePdf = sourcePdfs.get(fileId)!;
        const pages = await mergedPdf.copyPages(sourcePdf, sourcePdf.getPageIndices());
        pages.forEach((page) => mergedPdf.addPage(page));
      }
    }
    const billablePageCount = mergedPdf.getPageCount() - (isProofread ? 0 : 1);
    if (billablePageCount < 1) throw new Error("קובצי הסריקה לא מכילים עמודים.");
    mergedPdf.setTitle(documentName);
    mergedPdf.setAuthor(fullName);
    mergedPdf.setSubject("סריקה לתמלול | " + studentId + " | " + documentName);
    const mergedBytes = await mergedPdf.save({ useObjectStreams: true });
    if (mergedBytes.length > MAX_BYTES) throw new Error("קובץ ה-PDF המאוחד חורג מ-20MB.");
    const attachments = [{
      filename: studentId + ".pdf",
      mimeType: "application/pdf",
      base64: Buffer.from(mergedBytes).toString("base64"),
    }];

    const submissionHash = localScan
      ? crypto.createHash("sha256").update(JSON.stringify([studentId, studentFolder.id, documentName, proofreadTargetFileId, pageSelections ?? fileIds])).digest("hex")
      : "";
    // Repeating the exact form after a timeout uses the same Apps Script request.
    requestId = submissionHash
      ? [submissionHash.slice(0, 8), submissionHash.slice(8, 12), submissionHash.slice(12, 16), submissionHash.slice(16, 20), submissionHash.slice(20, 32)].join("-")
      : crypto.randomUUID();
    phase = "record-request";
    addTranscriptionRequest({
      id: requestId,
      studentId,
      folderId: studentFolder.id,
      folderName: fullName,
      source: "drive",
      destinationPath: "",
      kind: "handwriting",
      model: "model1",
      recipient,
      createdAt: new Date().toISOString(),
      status: "pending",
      fileNames: attachments.map((item) => item.filename),
      purpose: isProofread ? "proofread" : "initial",
      targetFileId: isProofread ? proofreadTargetFileId : undefined,
      // Keep the same stable base name in the local request ledger and Apps Script.
      targetFileName: documentName,
    });

    phase = "apps-script-request";
    const response = await fetch(config.transcriptionAppsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "send",
        token: config.transcriptionAppsScriptToken,
        billablePageCount,
        requestId,
        studentId,
        kind: "handwriting",
        model: "model1",
        purpose: isProofread ? "proofread" : "initial",
        targetFileId: isProofread ? proofreadTargetFileId : undefined,
        // Persist the document's stable base name for both initial and proofread requests.
        targetFileName: documentName,
        recipient,
        replySenders: {
          audioModel1: config.transcriptionAudioModelOneReplyEmail,
          audioModel2: config.transcriptionAudioModelTwoReplyEmail,
          handwritingModel1: config.transcriptionHandwritingModelOneReplyEmail,
          handwritingModel2: config.transcriptionHandwritingModelTwoReplyEmail,
        },
        folderId: studentFolder.id,
        folderName: fullName,
        attachments,
      }),
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(150000),
    });
    phase = "apps-script-response";
    httpStatus = response.status;
    const text = await response.text();
    let result: { ok?: boolean; error?: string; requestId?: string; recipient?: string };
    try { result = JSON.parse(text) as typeof result; }
    catch { throw new Error("Apps Script החזיר תשובה לא תקינה. יש לבדוק את פרסום הסקריפט."); }
    if (!response.ok || result.ok !== true) throw new Error(result.error || "שליחת הסריקה נכשלה.");
    if (result.requestId && result.requestId !== requestId) throw new Error("מזהה הבקשה שחזר אינו תואם.");
    try {
      updateTranscriptionRequestStatus(requestId, "completed");
    } catch (error) {
      writeDiagnosticLog({ level: "warn", event: "scanner.submit.status-write-failed", details: { requestId, error } });
    }
    return Response.json({ ok: true, requestId, status: "pending", documentName, purpose: isProofread ? "proofread" : "initial", targetFileName: isProofread ? documentName : undefined, fileCount: attachments.length, recipient: result.recipient || recipient });
  } catch (error) {
    const message = error instanceof Error ? error.message : "שליחת הסריקה נכשלה.";
    writeDiagnosticLog({ event: "scanner.submit.failed", details: { phase, httpStatus, requestId: requestId || undefined, message } });
    if (requestId) {
      try {
        updateTranscriptionRequestStatus(requestId, "failed", { failureReason: message });
      } catch (statusError) {
        writeDiagnosticLog({ level: "warn", event: "scanner.submit.status-write-failed", details: { requestId, error: statusError } });
      }
    }
    return Response.json({ ok: false, error: message.slice(0, 500), requestId: requestId || undefined }, { status: 502 });
  }
}
