import { getOriginalFileBuffer, getKnownFileName } from "@/lib/server/drive";
import { copyToTarget, unavailableCopyTarget } from "@/lib/server/drives";
import { getStoredConfig } from "@/lib/server/settings";
import { logActivity } from "@/lib/server/activity";
import { writeDiagnosticLog } from "@/lib/server/diagnostic-log";

import { audioAccessDeniedMessage, canOpenAudioFile } from "@/lib/server/audio-access";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  let fileId = "";
  let fileName = "";
  let studentId = "";
  try {
    const body = (await req.json()) as {
      fileId?: string;
      fileName?: string;
      studentId?: string;
    };
    fileId = String(body.fileId ?? "");
    fileName = String(body.fileName ?? "");
    studentId = String(body.studentId ?? "");
  } catch {
    return Response.json({ success: false, message: "בקשה לא תקינה" }, { status: 400 });
  }

  if (!fileId) {
    return Response.json({ success: false, message: "חסר מזהה קובץ" }, { status: 400 });
  }

  const name = getKnownFileName(fileId) || fileName || "document.docx";

  try {
    const cfg = await getStoredConfig();
    if (!await canOpenAudioFile(studentId, fileId, cfg)) {
      return Response.json({ success: false, mode: "server", message: audioAccessDeniedMessage }, { status: 403 });
    }
    const unavailable = unavailableCopyTarget(cfg);
    if (unavailable) return Response.json(unavailable);

    const buffer = await getOriginalFileBuffer(fileId);
    const outcome = copyToTarget(buffer, name, cfg);

    await logActivity({
      type: "copy",
      studentId,
      fileName: name,
      success: outcome.success,
      detail:
        outcome.mode === "download"
          ? "הורדה בדפדפן"
          : outcome.path ?? outcome.message,
    });

    return Response.json(outcome);
  } catch (err) {
    writeDiagnosticLog({
      level: "error",
      event: "drive.original-copy.failed",
      details: { error: err },
    });
    await logActivity({
      type: "copy",
      studentId,
      fileName: name,
      success: false,
      detail: "העתקת קובץ המקור נכשלה; הפרטים הטכניים נשמרו ביומן האבחון.",
    });
    return Response.json({
      success: false,
      mode: "server",
      message: "לא ניתן להעתיק את הקובץ. פרטי התקלה נשמרו ביומן האבחון שבהגדרות.",
    }, { status: 502 });
  }
}
