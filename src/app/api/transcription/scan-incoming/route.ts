import { fetchGoogleWorkspace } from "@/lib/server/google-workspace-fetch";
import crypto from "node:crypto";
import { getStoredConfig, isHandwritingAccessAllowed } from "@/lib/server/settings";
import { getHandwritingNameForStudent } from "@/lib/server/sheets";
import { normalizeFolderName, scrapeFolder } from "@/lib/server/drive";

export const dynamic = "force-dynamic";

function cleanStudentId(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "").slice(0, 12);
}

function usableStudentName(value: unknown): string | null {
  const name = String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const parts = name.split(" ").filter((part) => part.length >= 2);
  return parts.length >= 2 && /[\p{L}]{2}/u.test(name) ? name : null;
}

export async function POST(req: Request) {
  try {
    const body = await req.json() as { studentId?: string };
    const studentId = cleanStudentId(body.studentId);
    if (!/^\d{9}$/.test(studentId)) {
      return Response.json({ ok: false, error: "מספר תעודת הזהות אינו תקין." }, { status: 400 });
    }

    const config = await getStoredConfig();
    if (!isHandwritingAccessAllowed(studentId, config)) {
      return Response.json({ ok: false, error: "הגישה לתמלול כתב יד מוגבלת לחשבונות מורשים בלבד." }, { status: 403 });
    }
    if (config.localHandwritingSearchEnabled) {
      return Response.json({ ok: false, error: "קליטת סריקה ישירה אינה זמינה כאשר חיפוש כתב היד מוגדר לתיקייה מקומית." }, { status: 409 });
    }
    if (!config.transcriptionAppsScriptUrl || !config.transcriptionAppsScriptToken) {
      return Response.json({ ok: false, error: "חיבור Apps Script לקליטת סריקות עדיין לא הוגדר בהגדרות." }, { status: 503 });
    }
    if (!/^[A-Za-z0-9_-]{10,120}$/.test(config.transcriptionHandwritingRootFolderId || "")) {
      return Response.json({ ok: false, error: "תיקיית האב של תמלולי כתב היד לא הוגדרה." }, { status: 503 });
    }

    const fullName = usableStudentName(await getHandwritingNameForStudent(studentId));
    if (!fullName) {
      return Response.json({ ok: false, error: 'לא נמצא שיוך שם לתלמיד. יש להשלים תחילה את שיוך השם בתיקיית כתב היד.' }, { status: 409 });
    }

    const root = await scrapeFolder(config.transcriptionHandwritingRootFolderId, { fresh: true });
    if (!root.ok) {
      return Response.json({ ok: false, error: root.authError || "לא ניתן לקרוא את תיקיית האב ב-Drive." }, { status: 502 });
    }
    const expected = normalizeFolderName(fullName);
    const studentFolder = root.folders.find((item) => normalizeFolderName(item.name) === expected);
    if (!studentFolder) {
      return Response.json({ ok: false, error: 'לא נמצאה תיקיית Drive בשם "' + fullName + '".' }, { status: 404 });
    }

    const requestId = crypto.randomUUID();
    const upstream = await fetchGoogleWorkspace(config.transcriptionAppsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "scan-incoming",
        token: config.transcriptionAppsScriptToken,
        requestId,
        folderId: studentFolder.id,
      }),
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(45_000),
    }, "script");

    const result = await upstream.json().catch(() => null) as {
      ok?: boolean;
      error?: string;
      message?: string;
      files?: Array<{ id: string; name: string; mimeType: string; size: number }>;
      folderId?: string;
      duplicate?: boolean;
    } | null;
    if (!upstream.ok || !result?.ok) {
      return Response.json({ ok: false, error: result?.error || "Apps Script לא הצליח לקלוט את הסריקה." }, { status: 502 });
    }
    if (!result.files?.length) {
      return Response.json({ ok: false, error: result.message || "לא נמצאה סריקה חדשה מהסורק." }, { status: 404 });
    }

    return Response.json({
      ok: true,
      requestId,
      duplicate: result.duplicate === true,
      files: result.files,
      folderId: result.folderId,
      studentName: fullName,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "קליטת הסריקה נכשלה.";
    console.error("[transcription/scan-incoming] failed:", message);
    return Response.json({ ok: false, error: message.slice(0, 400) }, { status: 502 });
  }
}
