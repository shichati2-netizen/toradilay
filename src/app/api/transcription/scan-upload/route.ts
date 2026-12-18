import { fetchGoogleWorkspace } from "@/lib/server/google-workspace-fetch";
import crypto from "node:crypto";
import { getStoredConfig, isHandwritingAccessAllowed } from "@/lib/server/settings";
import { getStudentMappingForLogin } from "@/lib/server/sheets";
import { normalizeFolderName, scrapeFolder } from "@/lib/server/drive";
import { discardLocalScanPages, scanBatchIdPattern, stageScanPages } from "@/lib/server/local-scans";
import type { TranscriptionDriveFile } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

type IncomingPage = { name?: string; mimeType?: string; base64?: string };

function cleanStudentId(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(0, 12);
}

export async function POST(req: Request) {
  try {
    const body = await req.json() as { studentId?: string; pages?: IncomingPage[]; requestId?: string; storage?: "local" };
    const studentId = cleanStudentId(body.studentId);
    // Keep a caller-supplied UUID stable across retries so Apps Script can resume
    // an interrupted multi-page upload without creating duplicate Drive files.
    const suppliedRequestId = String(body.requestId || "").trim().toLowerCase();
    if (suppliedRequestId && !scanBatchIdPattern.test(suppliedRequestId)) {
      return Response.json({ ok: false, error: "מזהה בקשת הסריקה אינו תקין." }, { status: 400 });
    }
    const pages = Array.isArray(body.pages) ? body.pages : [];
    if (!/^\d{9}$/.test(studentId)) {
      return Response.json({ ok: false, error: "מספר תעודת הזהות אינו תקין." }, { status: 400 });
    }
    if (!pages.length || pages.length > 200) {
      return Response.json({ ok: false, error: "יש לסרוק בין עמוד אחד ל-200 עמודים." }, { status: 400 });
    }

    let totalBytes = 0;
    const attachments = pages.map((page, index) => {
      const mimeType = String(page?.mimeType || "").toLowerCase();
      const base64 = String(page?.base64 || "");
      if (!["image/jpeg", "image/png"].includes(mimeType) || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
        throw new Error("עמוד " + (index + 1) + " אינו תמונת JPEG או PNG תקינה.");
      }
      const bytes = Buffer.from(base64, "base64");
      if (!bytes.length || bytes.length > 8 * 1024 * 1024) {
        throw new Error("עמוד " + (index + 1) + " ריק או גדול מ-8MB.");
      }
      totalBytes += bytes.length;
      if (totalBytes > 20 * 1024 * 1024) throw new Error("גודל הסריקה הכולל חורג מ-20MB.");
      return { filename: "סריקה-" + String(index + 1).padStart(3, "0") + (mimeType === "image/png" ? ".png" : ".jpg"), mimeType, base64 };
    });

    const config = await getStoredConfig();
    if (!isHandwritingAccessAllowed(studentId, config)) {
      return Response.json({ ok: false, error: "הגישה לתמלול כתב יד מוגבלת לחשבונות מורשים בלבד." }, { status: 403 });
    }
    const mapping = await getStudentMappingForLogin(studentId, body.storage !== "local" || config.studentLoginRestricted);
    if (mapping?.blocked) return Response.json({ ok: false, error: "חשבונך נחסם. לשחרור אנא פנה לאחראי." }, { status: 403 });
    const requestId = suppliedRequestId || crypto.randomUUID();
    if (body.storage === "local") {
      const files = await stageScanPages(studentId, requestId, attachments);
      return Response.json({ ok: true, requestId, files });
    }
    if (config.localHandwritingSearchEnabled) {
      return Response.json({ ok: false, error: "סריקה ישירה ל-Drive אינה זמינה כאשר חיפוש כתב היד מוגדר לתיקייה מקומית." }, { status: 409 });
    }
    if (!config.transcriptionAppsScriptUrl || !config.transcriptionAppsScriptToken) {
      return Response.json({ ok: false, error: "חיבור Apps Script להעלאת סריקות עדיין לא הוגדר." }, { status: 503 });
    }
    if (!/^[A-Za-z0-9_-]{10,120}$/.test(config.transcriptionHandwritingRootFolderId || "")) {
      return Response.json({ ok: false, error: "תיקיית האב של תמלולי כתב היד לא הוגדרה." }, { status: 503 });
    }

    const fullName = String(mapping?.fullName || "").replace(/\s+/g, " ").trim();
    if (fullName.split(" ").filter((part) => part.length >= 2).length < 2) {
      return Response.json({ ok: false, error: "לא נמצא שיוך שם מלא לתלמיד." }, { status: 409 });
    }
    const root = await scrapeFolder(config.transcriptionHandwritingRootFolderId, { fresh: true });
    if (!root.ok) throw new Error(root.authError || "לא ניתן לקרוא את תיקיית האב ב-Drive.");
    const studentFolder = root.folders.find((item) => normalizeFolderName(item.name) === normalizeFolderName(fullName));
    if (!studentFolder) return Response.json({ ok: false, error: "תיקיית התלמיד לא נמצאה ב-Drive." }, { status: 404 });

    const upstream = await fetchGoogleWorkspace(config.transcriptionAppsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "scan-upload",
        token: config.transcriptionAppsScriptToken,
        requestId,
        folderId: studentFolder.id,
        attachments,
      }),
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(75_000),
    }, "script");
    const result = await upstream.json().catch(() => null) as {
      ok?: boolean; error?: string; files?: TranscriptionDriveFile[]; folderId?: string;
    } | null;
    if (!upstream.ok || result?.ok !== true || !Array.isArray(result.files) || !result.files.length) {
      return Response.json({ ok: false, error: result?.error || "Apps Script לא הצליח לשמור את עמודי הסריקה." }, { status: 502 });
    }
    return Response.json({ ok: true, requestId, files: result.files, folderId: result.folderId, studentName: fullName });
  } catch (error) {
    const message = error instanceof Error ? error.message : "העלאת הסריקה נכשלה.";
    console.error("[transcription/scan-upload] failed:", message);
    return Response.json({ ok: false, error: message.slice(0, 450) }, { status: 502 });
  }
}

export async function DELETE(req: Request) {
  const body = await req.json().catch(() => null) as { studentId?: string; fileIds?: string[] } | null;
  const studentId = cleanStudentId(body?.studentId);
  const fileIds = body?.fileIds;
  if (!/^\d{9}$/.test(studentId) || !Array.isArray(fileIds) || fileIds.length > 200 || fileIds.some((id) => typeof id !== "string")) {
    return Response.json({ ok: false }, { status: 400 });
  }
  if (!isHandwritingAccessAllowed(studentId, await getStoredConfig())) {
    return Response.json({ ok: false }, { status: 403 });
  }
  await discardLocalScanPages(studentId, fileIds);
  return Response.json({ ok: true });
}
