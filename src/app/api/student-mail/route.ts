import { readFile } from "node:fs/promises";
import path from "node:path";
import { GET as getHandwritingOriginal } from "@/app/api/transcription/handwriting-file/route";
import { getOriginalFileBuffer, matchStudentFolder, scrapeFolder, toKioskFile } from "@/lib/server/drive";
import { searchLocalFolder } from "@/lib/server/drives";
import { getFeedbackStudent } from "@/lib/server/feedback-session";
import { getStoredConfig, isAudioAccessAllowed } from "@/lib/server/settings";
import { quotaScript } from "@/lib/server/usage-quotas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const maxBytes = 18 * 1024 * 1024;
const fileIdPattern = /^(?:[A-Za-z0-9_-]{5,120}|local:[a-f0-9]{18})$/;
const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailPattern = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const error = (message: string, status: number) => Response.json({ error: message }, { status });

function originalMime(name: string) {
  if (/\.pdf$/i.test(name)) return "application/pdf";
  if (/\.doc$/i.test(name)) return "application/msword";
  if (/\.docx$/i.test(name)) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  return null;
}

async function audioDocuments(studentId: string) {
  const config = await getStoredConfig();
  if (!isAudioAccessAllowed(studentId, config)) return [];
  if (!config.localSearchEnabled) {
    const root = await scrapeFolder(config.rootFolderId, { fresh: true });
    const folder = root.ok && matchStudentFolder(root.folders, studentId);
    if (folder) {
      const contents = await scrapeFolder(folder.id, { fresh: true });
      if (!contents.ok) throw new Error("לא ניתן לאמת את תיקיית המסמכים בדרייב.");
      return contents.files.map(toKioskFile);
    }
  }
  return (await searchLocalFolder(studentId, config))?.files ?? [];
}

async function getHandwritingAttachment(req: Request, studentId: string, id: string) {
  const url = new URL("/api/transcription/handwriting-file", req.url);
  url.search = new URLSearchParams({ studentId, fileId: id, download: "1", originalOnly: "1" }).toString();
  const result = await getHandwritingOriginal(new Request(url));
  const encoded = result.headers.get("Content-Disposition")?.match(/filename\*=UTF-8''(.+)$/i)?.[1];
  if (!result.ok || !encoded) throw new Error("אחד הקבצים אינו קובץ מקור מורשה בחשבון.");
  const name = decodeURIComponent(encoded);
  const mime = originalMime(name);
  if (!mime) throw new Error("לא ניתן לצרף את סוג הקובץ שנבחר.");
  return { name, mime, bytes: Buffer.from(await result.arrayBuffer()) };
}

type MailStatus = { mailReady: boolean; blocked: boolean; email?: string };
export async function GET(req: Request) {
  const student = getFeedbackStudent(req);
  if (!student) return error("יש להיכנס מחדש לחשבון הרשום.", 401);
  const requestId = new URL(req.url).searchParams.get("requestId");
  if (requestId !== null && !requestIdPattern.test(requestId)) return error("מזהה השליחה אינו תקין.", 400);
  try {
    const result = await quotaScript<MailStatus>("student-files-mail-status", { studentId: student.studentId, requestId });
    if (result?.mailReady !== true) return error("שירות השליחה למייל טרם הוגדר בעמדה.", 503);
    return Response.json(result);
  } catch (reason) {
    return error(reason instanceof Error ? reason.message : "בדיקת השליחה נכשלה.", 503);
  }
}

export async function PUT(req: Request) {
  const student = getFeedbackStudent(req);
  if (!student) return error("יש להיכנס מחדש לחשבון הרשום.", 401);
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (email.length > 254 || !emailPattern.test(email)) return error("כתובת המייל אינה תקינה.", 400);
  try {
    const result = await quotaScript<MailStatus>("student-files-mail-save", { studentId: student.studentId, email });
    if (result?.mailReady !== true || result.email !== email) return error("לא ניתן לשמור את כתובת המייל בעמדה.", 503);
    return Response.json({ email: result.email });
  } catch (reason) {
    return error(reason instanceof Error ? reason.message : "שמירת הכתובת נכשלה.", 503);
  }
}

export async function POST(req: Request) {
  const student = getFeedbackStudent(req);
  if (!student) return error("יש להיכנס מחדש לחשבון הרשום.", 401);
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  if (email.length > 254 || !emailPattern.test(email)) return error("כתובת המייל אינה תקינה.", 400);
  if (body?.source !== "audio" && body?.source !== "handwriting") return error("תיקיית המסמכים אינה תקינה.", 400);
  if (!Array.isArray(body?.fileIds) || !body.fileIds.length || body.fileIds.length > 30 ||
    body.fileIds.some((id: unknown) => typeof id !== "string" || !fileIdPattern.test(id))) {
    return error("יש לבחור עד 30 קובצי מקור.", 400);
  }
  const requestId = body.requestId;
  if (requestId != null && (typeof requestId !== "string" || !requestIdPattern.test(requestId))) {
    return error("מזהה השליחה אינו תקין.", 400);
  }
  const ids = [...new Set<string>(body.fileIds)];
  try {
    const status = await quotaScript<MailStatus>("student-files-mail-status", { studentId: student.studentId });
    if (status?.mailReady !== true) return error("שירות השליחה למייל טרם הוגדר בעמדה.", 503);
    if (status.blocked) return error("כבר נרשמה שליחה היום. ניתן לשלוח שוב אחרי חצות.", 409);
    if (status.email && status.email !== email) return error("כתובת המייל השתנתה. פתח מחדש את השליחה לאישור הכתובת.", 409);
    const files = body.source === "audio" ? await audioDocuments(student.studentId) : [];
    let size = 0;
    const attachments = [];
    for (const id of ids) {
      const file = files.find(item => item.id === id);
      const mime = file && originalMime(file.name);
      const original = body.source === "handwriting" ? await getHandwritingAttachment(req, student.studentId, id)
        : file && mime && !file.mimeType.startsWith("application/vnd.google-apps.")
          ? { name: file.name, mime, bytes: await getOriginalFileBuffer(file.id, mime) } : null;
      if (!original) return error("אחד הקבצים אינו קובץ מקור מורשה בחשבון.", 403);
      size += original.bytes.length;
      if (size > maxBytes) return error("הגודל הכולל של הקבצים חורג מ־18 מגה־בייט.", 413);
      attachments.push({ name: original.name, mime: original.mime, base64: original.bytes.toString("base64") });
    }
    const logo = await readFile(path.join(process.cwd(), "public", "kitvei-daat-original.png"));
    const result = await quotaScript<{ sent?: boolean }>("student-files-mail-send", {
      studentId: student.studentId, name: student.name, email, requestId, files: attachments, logo: logo.toString("base64"),
    });
    return result?.sent === true ? Response.json({ sent: true }) : error("שליחת הקבצים נכשלה.", 503);
  } catch (reason) {
    return error(reason instanceof Error ? reason.message : "שליחת הקבצים נכשלה.", 503);
  }
}
