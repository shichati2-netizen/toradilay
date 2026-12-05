import { handwritingDownloadName } from "@/lib/handwriting-documents";
import { getStoredConfig, isHandwritingAccessAllowed } from "@/lib/server/settings";
import { getHandwritingNameForStudent } from "@/lib/server/sheets";
import { getOriginalFileBuffer, getFileBuffer, normalizeFolderName, scrapeFolder } from "@/lib/server/drive";
import { getLocalHandwritingFile } from "@/lib/server/drives";
import { copyToTarget, unavailableCopyTarget } from "@/lib/server/drives";
import { logActivity } from "@/lib/server/activity";
import { writeDiagnosticLog } from "@/lib/server/diagnostic-log";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = await req.json() as { studentId?: string; fileId?: string; fileName?: string };
    const studentId = String(body.studentId || "").replace(/\D/g, "");
    const fileId = String(body.fileId || "").trim();
    if (!/^\d{9}$/.test(studentId) || !(/^[A-Za-z0-9_-]{5,120}$/.test(fileId) || /^local:[a-f0-9]{18}$/.test(fileId))) {
      return Response.json({ success: false, mode: "server", message: "פרטי הקובץ אינם תקינים." }, { status: 400 });
    }
    const cfg = await getStoredConfig();
    if (!isHandwritingAccessAllowed(studentId, cfg)) {
      return Response.json({ success: false, mode: "server", message: "הגישה לתמלול כתב יד מוגבלת לחשבונות מורשים בלבד." }, { status: 403 });
    }
    const unavailable = unavailableCopyTarget(cfg);
    if (unavailable) return Response.json(unavailable);
    const fullName = await getHandwritingNameForStudent(studentId);
    if (!fullName) {
      return Response.json(
        { success: false, mode: "server", message: 'לא נמצא שיוך לתעודת הזהות בלשונית "מיפוי תמלול כתב יד".' },
        { status: 404 },
      );
    }
    if (cfg.localHandwritingSearchEnabled) {
      const local = getLocalHandwritingFile(fileId, cfg.localHandwritingSearchPath, fullName);
      if (!local) return Response.json({ success: false, mode: "server", message: "הקובץ אינו נמצא בתיקיית כתב היד של התלמיד." }, { status: 404 });
      const buffer = await getFileBuffer(fileId);
      const result = copyToTarget(buffer, handwritingDownloadName({ name: local.name, mimeType: "" }), cfg, true);
      await logActivity({ type: "copy", studentId, fileName: local.name, success: result.success, detail: result.path || result.message });
      return Response.json(result);
    }
    const root = await scrapeFolder(cfg.transcriptionHandwritingRootFolderId, { fresh: true });
    if (!root.ok) throw new Error(root.authError || "אין גישה לתיקיית כתב היד.");
    const folder = root.folders.find(x => normalizeFolderName(x.name) === normalizeFolderName(fullName));
    if (!folder) return Response.json({ success: false, mode: "server", message: "תיקיית כתב היד לא נמצאה." }, { status: 404 });
    const contents = await scrapeFolder(folder.id, { fresh: true });
    if (!contents.ok) throw new Error(contents.authError || "אין גישה לקבצים.");
    const file = contents.files.find(x => x.id === fileId);
    if (!file || !(/\.(pdf|docx?)$/i.test(file.name) || file.mimeType === "application/pdf" || file.mimeType === "application/msword" || file.mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" || file.mimeType === "application/vnd.google-apps.document")) {
      return Response.json({ success: false, mode: "server", message: "הקובץ אינו נמצא בתיקיית התלמיד." }, { status: 404 });
    }
    const buffer = await getOriginalFileBuffer(file.id, file.mimeType);
    const result = copyToTarget(buffer, handwritingDownloadName(file), cfg, true);
    await logActivity({ type: "copy", studentId, fileName: file.name, success: result.success, detail: result.path || result.message });
    return Response.json(result);
  } catch (error) {
    writeDiagnosticLog({
      level: "error",
      event: "handwriting.original-copy.failed",
      details: { error },
    });
    return Response.json({
      success: false,
      mode: "server",
      message: "לא ניתן להעתיק את קובץ המקור. פרטי התקלה נשמרו ביומן האבחון שבהגדרות.",
    }, { status: 502 });
  }
}
