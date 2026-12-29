import { getFeedbackStudent, setFeedbackSession } from "@/lib/server/feedback-session";
import { checkManagementRequest } from "@/lib/server/guard";
import { listRegisteredStudents } from "@/lib/server/sheets";
import { getStoredConfig } from "@/lib/server/settings";
import { quotaScript } from "@/lib/server/usage-quotas";

export const dynamic = "force-dynamic";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const error = (message: string, status: number) => Response.json({ error: message }, { status });
const hasManagementHeader = (req: Request) => req.headers.has("x-admin-pin") || req.headers.has("x-station-pin");

async function callFeedback(action: string, data: Record<string, unknown> = {}) {
  try {
    const result = await quotaScript<Record<string, unknown>>(action, data);
    if (result?.feedbackReady === true) return Response.json(result);
    return error("יש לעדכן את פריסת הסקריפט כדי להפעיל פניות.", 503);
  } catch (reason) {
    return error(reason instanceof Error ? reason.message : "שירות הפניות אינו זמין כרגע.", 503);
  }
}

export async function GET(req: Request) {
  if (hasManagementHeader(req)) {
    const access = await checkManagementRequest(req);
    if (!access.ok) return error(access.error, access.status);
    const query = new URL(req.url).searchParams;
    if (query.get("view") === "recipients") {
      try { return Response.json({ students: await listRegisteredStudents() }); }
      catch { return error("טעינת רשימת התלמידים נכשלה.", 503); }
    }
    if (query.get("view") === "count") return callFeedback("feedback-count");
    const page = Number(query.get("page") ?? 0);
    if (!Number.isSafeInteger(page) || page < 0) return error("מספר העמוד אינו תקין.", 400);
    const view = query.get("view");
    return callFeedback("feedback-list", { page, query: (query.get("q") || "").slice(0, 120), trash: view === "trash", readState: view === "read" || view === "unread" ? view : undefined });
  }
  const student = getFeedbackStudent(req);
  if (!student) return Response.json({ available: false, replies: [] });
  const config = await getStoredConfig();
  const onlyProviderNotes = new URL(req.url).searchParams.get("provider-notes") === "1";
  if (onlyProviderNotes && !config.hiSichosiReplyNotes) return Response.json({ available: true, replies: [] });
  return callFeedback("feedback-replies", { studentId: student.studentId, onlyNotices: !config.studentFeedbackEnabled, onlyProviderNotes });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body) return error("פרטי הפנייה אינם תקינים.", 400);
  if (hasManagementHeader(req) && body.operation !== undefined) {
    const access = await checkManagementRequest(req);
    if (!access.ok) return error(access.error, access.status);
    if (!["read", "unread", "trash", "restore"].includes(body.operation) ||
      !Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > 30 ||
      body.ids.some((id: unknown) => typeof id !== "string" || !uuid.test(id))) {
      return error("פעולת הפניות אינה תקינה.", 400);
    }
    return callFeedback("feedback-admin-bulk", { ids: [...new Set(body.ids)], operation: body.operation });
  }
  if (typeof body.id !== "string" || !uuid.test(body.id)) return error("פרטי הפנייה אינם תקינים.", 400);
  if (hasManagementHeader(req)) {
    const access = await checkManagementRequest(req);
    if (!access.ok) return error(access.error, access.status);
    if (body.notice === true) {
      const subject = typeof body.subject === "string" ? body.subject.trim() : "";
      const message = typeof body.message === "string" ? body.message.trim() : "";
      if (!subject || subject.length > 120 || !message || message.length > 2000 ||
        (body.all !== true && (typeof body.studentId !== "string" || !/^\d{9}$/.test(body.studentId)))) {
        return error("יש לבחור נמען ולהזין נושא ותוכן.", 400);
      }
      return callFeedback("feedback-send-notice", { id: body.id, subject, message, all: body.all === true, studentId: body.studentId });
    }
    if (body.acknowledgeAdmin === true) return callFeedback("feedback-admin-seen", { id: body.id });
    const reply = typeof body.reply === "string" ? body.reply.trim() : "";
    if (!reply || reply.length > 2000) return error("יש להזין מענה באורך של עד 2,000 תווים.", 400);
    return callFeedback("feedback-answer", { id: body.id, reply });
  }
  const student = getFeedbackStudent(req);
  if (!student) return error("יש להיכנס מחדש עם תעודת הזהות.", 403);
  const feedbackEnabled = (await getStoredConfig()).studentFeedbackEnabled;
  if (body.acknowledge === true) return callFeedback("feedback-seen", { id: body.id, studentId: student.studentId, onlyNotices: !feedbackEnabled });
  if (!feedbackEnabled) return error("שליחת פניות מושבתת בעמדה.", 403);
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!subject || subject.length > 120 || !message || message.length > 2000) {
    return error("יש להזין נושא ותוכן לפנייה.", 400);
  }
  return callFeedback("feedback-submit", { id: body.id, studentId: student.studentId, name: student.name, subject, message });
}

export function DELETE(req: Request) {
  const response = new Response(null, { status: 204 });
  setFeedbackSession(req, response, null);
  return response;
}
