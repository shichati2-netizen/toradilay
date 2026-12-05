import { getOriginalFileBuffer, getKnownFileName } from "@/lib/server/drive";
import { writeDiagnosticLog } from "@/lib/server/diagnostic-log";

import { audioAccessDeniedMessage, canOpenAudioFile } from "@/lib/server/audio-access";
import { getStoredConfig } from "@/lib/server/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function mimeTypeForName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".doc")) return "application/msword";
  if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return "application/octet-stream";
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const fileId = searchParams.get("fileId") ?? "";
  const name = getKnownFileName(fileId) || searchParams.get("name") || "document";
  if (!fileId) {
    return Response.json({ error: "fileId is required" }, { status: 400 });
  }

  try {
    if (!await canOpenAudioFile(searchParams.get("studentId") || "", fileId, await getStoredConfig())) {
      return Response.json({ error: audioAccessDeniedMessage }, { status: 403 });
    }
    // Always return source bytes from Drive, not rendered preview HTML.
    const buffer = await getOriginalFileBuffer(fileId);
    const safe = name.replace(/[\\/:*?"<>|\r\n]/g, "_");
    const inline = searchParams.get("inline") === "1" && name.toLowerCase().endsWith(".pdf");
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": mimeTypeForName(name),
        "Content-Length": String(buffer.length),
        "Content-Disposition": (inline ? "inline" : "attachment") + "; filename*=UTF-8''" + encodeURIComponent(safe),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    writeDiagnosticLog({
      level: "error",
      event: "drive.original-download.route-failed",
      details: { error: err },
    });
    return Response.json(
      { error: "לא ניתן להוריד את קובץ המקור. פרטי התקלה נשמרו ביומן האבחון שבהגדרות." },
      { status: 502 },
    );
  }
}
