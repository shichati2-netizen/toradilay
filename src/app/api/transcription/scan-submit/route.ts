import crypto from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { handwritingDocumentTitle } from "@/lib/handwriting-documents";
import { appendScanFormPage } from "@/lib/server/scan-form";
import { getStoredConfig, isHandwritingAccessAllowed } from "@/lib/server/settings";
import { getHandwritingNameForStudent } from "@/lib/server/sheets";
import { getOriginalFileBuffer, normalizeFolderName, scrapeFolder } from "@/lib/server/drive";
import { addTranscriptionRequest, updateTranscriptionRequestStatus } from "@/lib/server/transcription-store";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const DEFAULT_SCAN_RECIPIENT = "ocr+scan-4fhv8z3utwcadc87@ktavyad.com";
const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(req: Request) {
  let requestId = "";
  try {
    const body = await req.json() as {
      studentId?: string;
      fileIds?: string[];
      pageSelections?: Array<{ fileId: string; pageNumber: number }>;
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
            !Number.isInteger(page.pageNumber) || page.pageNumber < 1)) {
        return Response.json({ ok: false, error: "רשימת עמודי הסריקה אינה תקינה." }, { status: 400 });
      }
      const selectedPageKeys = pageSelections.map((page) => page.fileId + ":" + page.pageNumber);
      if (new Set(selectedPageKeys).size !== selectedPageKeys.length) {
        return Response.json({ ok: false, error: "אותו עמוד נבחר יותר מפעם אחת. יש להסיר את הכפילות לפני השליחה." }, { status: 400 });
      }
    }

    const config = await getStoredConfig();
    const recipient = config.transcriptionHandwritingModelOneEmail || DEFAULT_SCAN_RECIPIENT;
    if (!isHandwritingAccessAllowed(studentId, config)) return Response.json({ ok: false, error: "אין הרשאה לשליחת סריקה בחשבון זה." }, { status: 403 });
    if (config.localHandwritingSearchEnabled) return Response.json({ ok: false, error: "שליחת סריקה זמינה כרגע רק כאשר תיקיית כתב היד נמצאת ב-Google Drive." }, { status: 409 });
    if (!config.transcriptionAppsScriptUrl || !config.transcriptionAppsScriptToken) return Response.json({ ok: false, error: "יש להגדיר חיבור Apps Script בהגדרות." }, { status: 503 });

    const fullName = String(await getHandwritingNameForStudent(studentId) || "").replace(/\s+/g, " ").trim();
    if (!fullName) return Response.json({ ok: false, error: "לא נמצא שיוך שם לתלמיד." }, { status: 409 });
    const root = await scrapeFolder(config.transcriptionHandwritingRootFolderId, { fresh: true });
    if (!root.ok) throw new Error(root.authError || "לא ניתן לקרוא את תיקיית כתב היד.");
    const studentFolder = root.folders.find((item) => normalizeFolderName(item.name) === normalizeFolderName(fullName));
    if (!studentFolder) return Response.json({ ok: false, error: "תיקיית התלמיד לא נמצאה." }, { status: 404 });
    const studentContents = await scrapeFolder(studentFolder.id, { fresh: true });
    if (!studentContents.ok) throw new Error(studentContents.authError || "לא ניתן לקרוא את תיקיית התלמיד.");
    const proofreadTarget = isProofread
      ? studentContents.files.find((item) => item.id === proofreadTargetFileId)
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
    const documentName = isProofread ? handwritingDocumentTitle(proofreadTarget?.name || "מסמך להגהה") : requestedDocumentName;
    const sortingFolder = studentContents.folders.find((item) => normalizeFolderName(item.name) === normalizeFolderName("מיון"));
    if (!sortingFolder) return Response.json({ ok: false, error: "תיקיית המיון לא נמצאה." }, { status: 404 });
    const sorting = await scrapeFolder(sortingFolder.id, { fresh: true });
    if (!sorting.ok) throw new Error(sorting.authError || "לא ניתן לקרוא את תיקיית המיון.");

    const chosen = fileIds.map((id) => {
      const file = sorting.files.find((item) => item.id === id);
      if (!file) throw new Error("קובץ שנבחר אינו נמצא עוד בתיקיית המיון. קלוט את הסריקה מחדש.");
      const isPdf = file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
      const isImage = /^(image\/png|image\/jpeg)$/.test(file.mimeType) || /\.(png|jpe?g)$/i.test(file.name);
      if (!isPdf && !isImage) {
        throw new Error("סוג הקובץ אינו נתמך. ניתן לשלוח PDF, PNG או JPEG.");
      }
      return file;
    });

    const mergedPdf = await PDFDocument.create();
    if (!isProofread) await appendScanFormPage(mergedPdf, { studentName: fullName, studentId, documentName });
    let totalBytes = 0;
    const sourcePdfs = new Map<string, PDFDocument>();
    for (const file of chosen) {
      const buffer = await getOriginalFileBuffer(file.id, file.mimeType);
      totalBytes += buffer.length;
      if (!buffer.length || totalBytes > MAX_BYTES) {
        throw new Error("הגודל הכולל של הסריקה חורג מ-20MB.");
      }
      const isPdf = file.mimeType === "application/pdf" || /\.pdf$/i.test(file.name);
      try {
        if (isPdf) {
          sourcePdfs.set(file.id, await PDFDocument.load(buffer, { updateMetadata: false }));
        } else {
          const imagePdf = await PDFDocument.create();
          const image = /\.png$/i.test(file.name) || file.mimeType === "image/png"
            ? await imagePdf.embedPng(buffer)
            : await imagePdf.embedJpg(buffer);
          const page = imagePdf.addPage([image.width, image.height]);
          page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
          sourcePdfs.set(file.id, imagePdf);
        }
      } catch {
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
        mergedPdf.addPage(page);
      }
    } else {
      for (const file of chosen) {
        const sourcePdf = sourcePdfs.get(file.id)!;
        const pages = await mergedPdf.copyPages(sourcePdf, sourcePdf.getPageIndices());
        pages.forEach((page) => mergedPdf.addPage(page));
      }
    }
    if (mergedPdf.getPageCount() === 0) throw new Error("קובצי הסריקה לא מכילים עמודים.");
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

    requestId = crypto.randomUUID();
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

    const response = await fetch(config.transcriptionAppsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "send",
        token: config.transcriptionAppsScriptToken,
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
    const text = await response.text();
    let result: { ok?: boolean; error?: string; requestId?: string };
    try { result = JSON.parse(text) as typeof result; }
    catch { throw new Error("Apps Script החזיר תשובה לא תקינה. יש לבדוק את פרסום הסקריפט."); }
    if (!response.ok || result.ok !== true) throw new Error(result.error || "שליחת הסריקה נכשלה.");
    if (result.requestId && result.requestId !== requestId) throw new Error("מזהה הבקשה שחזר אינו תואם.");
    return Response.json({ ok: true, requestId, status: "pending", documentName, purpose: isProofread ? "proofread" : "initial", targetFileName: isProofread ? documentName : undefined, fileCount: attachments.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "שליחת הסריקה נכשלה.";
    if (requestId) updateTranscriptionRequestStatus(requestId, "failed", { failureReason: message });
    console.error("[transcription/scan-submit] failed:", message);
    return Response.json({ ok: false, error: message.slice(0, 500), requestId: requestId || undefined }, { status: 502 });
  }
}
