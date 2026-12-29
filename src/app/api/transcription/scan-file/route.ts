import { getStoredConfig, isHandwritingAccessAllowed } from "@/lib/server/settings";
import { getHandwritingNameForStudent } from "@/lib/server/sheets";
import { getOriginalFileBuffer, normalizeFolderName, scrapeFolder } from "@/lib/server/drive";

import { getFeedbackStudent } from "@/lib/server/feedback-session";
import { isLocalScanPage, readLocalScanPage } from "@/lib/server/local-scans";

function scanFileResponse(name: string, mimeType: string, buffer: Buffer) {
  const safeName = name.replace(/[\\/:*?"<>|\r\n]/g, "_");
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": mimeType || "application/octet-stream",
      "Content-Length": String(buffer.length),
      "Content-Disposition": "inline; filename*=UTF-8''" + encodeURIComponent(safeName),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function cleanId(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(0, 12);
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const studentId = cleanId(url.searchParams.get("studentId"));
    const fileId = String(url.searchParams.get("fileId") || "").trim();
    if (!/^\d{9}$/.test(studentId) || !/^[A-Za-z0-9_-]{5,120}$/.test(fileId)) {
      return Response.json({ error: "פרטי קובץ הסריקה אינם תקינים." }, { status: 400 });
    }
    const config = await getStoredConfig();
    if (!isHandwritingAccessAllowed(studentId, config)) {
      return Response.json({ error: "אין הרשאה לצפות בסריקות בחשבון זה." }, { status: 403 });
    }
    if (isLocalScanPage(fileId)) {
      if (fileId.endsWith("-pdf") && getFeedbackStudent(req)?.studentId !== studentId) {
        return Response.json({ error: "יש להיכנס מחדש לחשבון הסריקה." }, { status: 401 });
      }
      const page = await readLocalScanPage(studentId, fileId);
      return page
        ? scanFileResponse(page.file.name, page.file.mimeType, page.buffer)
        : Response.json({ error: "עמוד הסריקה המקומי אינו זמין." }, { status: 404 });
    }
    if (config.localHandwritingSearchEnabled || !/^[A-Za-z0-9_-]{10,120}$/.test(config.transcriptionHandwritingRootFolderId || "")) {
      return Response.json({ error: "מקור סריקות Drive אינו מוגדר." }, { status: 503 });
    }
    const fullName = String(await getHandwritingNameForStudent(studentId) || "").replace(/\s+/g, " ").trim();
    if (!fullName) return Response.json({ error: "לא נמצא שיוך שם לתלמיד." }, { status: 404 });

    const root = await scrapeFolder(config.transcriptionHandwritingRootFolderId, { fresh: true });
    if (!root.ok) throw new Error(root.authError || "לא ניתן לקרוא את תיקיית הסריקות.");
    const studentFolder = root.folders.find((item) => normalizeFolderName(item.name) === normalizeFolderName(fullName));
    if (!studentFolder) return Response.json({ error: "תיקיית התלמיד לא נמצאה." }, { status: 404 });
    const studentContents = await scrapeFolder(studentFolder.id, { fresh: true });
    if (!studentContents.ok) throw new Error(studentContents.authError || "לא ניתן לקרוא את תיקיית התלמיד.");
    const sortingFolder = studentContents.folders.find((item) => normalizeFolderName(item.name) === normalizeFolderName("מיון"));
    if (!sortingFolder) return Response.json({ error: "תיקיית המיון עדיין לא קיימת." }, { status: 404 });
    const sortingContents = await scrapeFolder(sortingFolder.id, { fresh: true });
    if (!sortingContents.ok) throw new Error(sortingContents.authError || "לא ניתן לקרוא את תיקיית המיון.");
    const file = sortingContents.files.find((item) => item.id === fileId);
    if (!file || !(/^(application\/pdf|image\/(png|jpeg))$/.test(file.mimeType) || /\.(pdf|png|jpe?g)$/i.test(file.name))) {
      return Response.json({ error: "קובץ הסריקה אינו נמצא בתיקיית המיון או שסוגו אינו נתמך." }, { status: 404 });
    }
    const buffer = await getOriginalFileBuffer(file.id, file.mimeType);
    return scanFileResponse(file.name, file.mimeType, buffer);
  } catch (error) {
    const message = error instanceof Error ? error.message : "לא ניתן לפתוח את קובץ הסריקה.";
    console.error("[transcription/scan-file] failed:", message);
    return Response.json({ error: message.slice(0, 300) }, { status: 502 });
  }
}
