import { audioAccessDeniedMessage } from "@/lib/server/audio-access";
import { getStoredConfig, isAudioAccessAllowed } from "@/lib/server/settings";
import {
  matchStudentFolder,
  scrapeFolder,
  toKioskFile,
} from "@/lib/server/drive";
import { searchLocalFolder } from "@/lib/server/drives";
import { logActivity } from "@/lib/server/activity";
import type { SearchResponse } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  let studentId = "";
  let fresh = false;
  try {
    const body = (await req.json()) as { studentId?: string; fresh?: boolean };
    fresh = body.fresh === true;
    studentId = String(body.studentId ?? "").replace(/\D/g, "");
  } catch {
    /* handled below */
  }

  if (studentId.length < 5 || studentId.length > 12) {
    return Response.json(
      { found: false, error: "BAD_ID", message: "מספר תעודת זהות לא תקין" } satisfies SearchResponse,
      { status: 400 },
    );
  }

  const cfg = await getStoredConfig();
  if (!isAudioAccessAllowed(studentId, cfg)) {
    return Response.json({ found: false, message: audioAccessDeniedMessage } satisfies SearchResponse, { status: 403 });
  }

  // Voice/document folder lookup is ID-based. Handwriting uses its own ID-to-name tab.
  // Do not query the obsolete registration sheet or local registration CSV on each login.
  const studentName: string | undefined = undefined;

  // מצב מקומי: חיפוש בלעדי בתיקייה שנבחרה בהגדרות, ללא גישה ל-Google Drive.
  if (cfg.localSearchEnabled) {
    if (!cfg.localSearchPath) {
      return Response.json({
        found: false,
        error: "LOCAL_FOLDER_NOT_CONFIGURED",
        message: "מצב חיפוש מקומי מופעל, אך עדיין לא נבחרה תיקייה בהגדרות הניהול.",
      } satisfies SearchResponse, { status: 400 });
    }
    try {
      const local = await searchLocalFolder(studentId, cfg, studentName);
      if (local) {
        await logActivity({
          type: "search",
          studentId,
          detail: `נמצאה תיקייה בתיקייה המקומית · ${local.files.length} קבצים`,
        });
        return Response.json({
          found: true,
          folder: { id: local.folderName, name: local.folderName },
          files: local.files,
          source: "local",
        } satisfies SearchResponse);
      }
      await logActivity({ type: "miss", studentId, success: false, detail: "לא נמצאה תיקייה במיקום המקומי שנבחר" });
      return Response.json({
        found: false,
        error: "FOLDER_NOT_FOUND",
        message: `לא נמצאה תיקיית תלמיד עבור "${studentId}" בתיקייה המקומית שנבחרה.`,
      } satisfies SearchResponse);
    } catch (err) {
      console.error("[search] selected local folder failed:", err);
      return Response.json({
        found: false,
        error: "LOCAL_FOLDER_ERROR",
        message: "לא ניתן לקרוא את התיקייה המקומית שנבחרה. בדוק שהיא קיימת ושיש לתוכנה הרשאת גישה.",
      } satisfies SearchResponse, { status: 500 });
    }
  }

  // 1. חיפוש ב-Google Drive: קודם ת.ז., ואז השם שנשמר בקובץ המקומי.
  const root = await scrapeFolder(cfg.rootFolderId, { fresh });
  const match = matchStudentFolder(root.folders, studentId, studentName);

  if (match) {
    const sub = await scrapeFolder(match.id, { fresh });
    if (!sub.ok) {
      return Response.json({
        found: false, error: "DRIVE_UNREACHABLE",
        message: sub.authError || "לא ניתן לטעון את הקבצים מתיקיית הדרייב.",
      } satisfies SearchResponse, { status: 502 });
    }
    const files = sub.files.map(toKioskFile);
    await logActivity({
      type: "search",
      studentId,
      detail: `נמצאה תיקייה בדרייב · ${files.filter((f) => f.isWordDoc).length} מסמכי וורד`,
    });
    return Response.json({
      found: true,
      folder: { id: match.id, name: match.name },
      files,
      source: "drive",
    } satisfies SearchResponse);
  }

  // 2. גיבוי: כוננים מקומיים / דיסק און קי
  try {
    const local = await searchLocalFolder(studentId, cfg, studentName);
    if (local) {
      await logActivity({
        type: "search",
        studentId,
        detail: "נמצאה תיקייה בכונן מקומי",
      });
      return Response.json({
        found: true,
        folder: { id: local.folderName, name: local.folderName },
        files: local.files,
        source: "local",
      } satisfies SearchResponse);
    }
  } catch (err) {
    console.warn("[search] local fallback failed:", err);
  }

  if (!root.ok) {
    await logActivity({
      type: "miss",
      studentId,
      success: false,
      detail: root.authError || "גוגל דרייב לא זמין / תיקייה פרטית",
    });
    return Response.json({
      found: false,
      error: "DRIVE_UNREACHABLE",
      message:
        root.authError ||
        "תיקיית הדרייב פרטית או שאינה זמינה כרגע. יש לחבר חשבון Google מורשה באזור הניהול.",
    } satisfies SearchResponse);
  }

  await logActivity({
    type: "miss",
    studentId,
    success: false,
    detail: "לא נמצאה תיקייה",
  });
  return Response.json({
    found: false,
    error: "FOLDER_NOT_FOUND",
    message: `לא נמצאה תיקייה עבור תעודת זהות "${studentId}"${studentName ? ` (${studentName})` : ""}. ודא שהתיקייה קיימת בדרייב או בכונן המקומי.`,
  } satisfies SearchResponse);
}
