import { getFeedbackStudent, setFeedbackSession } from "@/lib/server/feedback-session";
import { checkManagementRequest } from "@/lib/server/guard";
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
    if (query.get("view") === "count") return callFeedback("feedback-count");
    const page = Number(query.get("page") ?? 0);
    if (!Number.isSafeInteger(page) || page < 0) return error("מספר העמוד אינו תקין.", 400);
    return callFeedback("feedback-list", { page });
  }
  const student = getFeedbackStudent(req);
  if (!student || !(await getStoredConfig()).studentFeedbackEnabled) return Response.json({ available: false, replies: [] });
  return callFeedback("feedback-replies", { studentId: student.studentId });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body.id !== "string" || !uuid.test(body.id)) return error("פרטי הפנייה אינם תקינים.", 400);
  if (hasManagementHeader(req)) {
    const access = await checkManagementRequest(req);
    if (!access.ok) return error(access.error, access.status);
    if (body.acknowledgeAdmin === true) return callFeedback("feedback-admin-seen", { id: body.id });
    const reply = typeof body.reply === "string" ? body.reply.trim() : "";
    if (!reply || reply.length > 2000) return error("יש להזין מענה באורך של עד 2,000 תווים.", 400);
    return callFeedback("feedback-answer", { id: body.id, reply });
  }
  const student = getFeedbackStudent(req);
  if (!student || !(await getStoredConfig()).studentFeedbackEnabled) return error("יש להיכנס מחדש עם תעודת הזהות.", 403);
  if (body.acknowledge === true) return callFeedback("feedback-seen", { id: body.id, studentId: student.studentId });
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
