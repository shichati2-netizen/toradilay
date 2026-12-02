import { checkAdmin } from "@/lib/server/guard";
import { quotaScript } from "@/lib/server/usage-quotas";
import type { QuotaSettings, StudentQuota } from "@/lib/usage-quotas";

export const dynamic = "force-dynamic";

const setupError = "יש לחבר את Apps Script בלשונית התמלול ולעדכן את פריסת הסקריפט לשימוש במכסות.";
type AdminData = { settings?: QuotaSettings; reportId?: string | null };

async function adminRequest(req: Request, action: string, payload: Record<string, unknown> = {}) {
  const admin = await checkAdmin(req.headers.get("x-admin-pin"));
  if (!admin.ok) return Response.json({ error: admin.error }, { status: admin.status });
  try {
    const result = await quotaScript<AdminData>(action, payload);
    return result ? Response.json(result) : Response.json({ error: setupError }, { status: 503 });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "הפעולה נכשלה." }, { status: 502 });
  }
}

export function GET(req: Request) {
  return adminRequest(req, "quota-config");
}

export async function PUT(req: Request) {
  const settings: unknown = await req.json().catch(() => null);
  if (!settings || typeof settings !== "object") return Response.json({ error: "הגדרות חסרות." }, { status: 400 });
  return adminRequest(req, "quota-save", { settings });
}

export async function POST(req: Request) {
  if (req.headers.has("x-admin-pin")) return adminRequest(req, "quota-sync");
  const body = await req.json().catch(() => null) as { studentId?: unknown } | null;
  if (typeof body?.studentId !== "string" || !/^\d{9}$/.test(body.studentId)) {
    return Response.json({ error: "תעודת הזהות אינה תקינה." }, { status: 400 });
  }
  try {
    const result = await quotaScript<StudentQuota>("quota-student", { studentId: body.studentId });
    return Response.json(result ?? { enabled: false });
  } catch {
    return Response.json({ error: "לא היה ניתן לעדכן יתרות מהדוח. נסה שוב." }, { status: 503 });
  }
}
