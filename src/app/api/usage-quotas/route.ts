import { checkAdmin, checkManagementRequest } from "@/lib/server/guard";
import { quotaScript } from "@/lib/server/usage-quotas";
import { getStudentMappingForLogin } from "@/lib/server/sheets";
import type { QuotaSettings, StudentQuota } from "@/lib/usage-quotas";

export const dynamic = "force-dynamic";

const setupError = "יש לחבר את Apps Script בלשונית התמלול ולעדכן את פריסת הסקריפט לשימוש במכסות.";
type AdminData = { settings?: QuotaSettings; reportId?: string | null; settingsUrl?: string; recipients?: string[]; monthlyReportRecipients?: string[] };

async function adminRequest(req: Request, action: string, payload: Record<string, unknown> = {}) {
  const station = req.headers.has("x-station-pin");
  const stationAllowed = ["quota-config", "quota-search", "quota-set-student", "quota-alerts", "quota-link-student", "quota-accounts-journal", "quota-payment-alerts", "quota-review-payment", "quota-read-alert"].includes(action);
  if (station && !stationAllowed) {
    return Response.json({ error: "פעולה זו זמינה בניהול המלא בלבד." }, { status: 403 });
  }
  const admin = await (stationAllowed ? checkManagementRequest(req) : checkAdmin(req.headers.get("x-admin-pin")));
  if (!admin.ok) return Response.json({ error: admin.error }, { status: admin.status });
  try {
    const result = await quotaScript<AdminData>(action, payload);
    if (station && result && action === "quota-config") {
      const settings = result.settings;
      if (!settings) return Response.json({ error: "נתוני המכסה אינם זמינים." }, { status: 503 });
      const { enabled, usageBasis, monthLabel } = settings;
      return Response.json({ settings: { enabled, usageBasis, monthLabel } });
    }
    if ((action === "quota-accounts-journal" && (!result || !("entries" in result))) ||
        (action === "quota-alerts" && (!result || !("overages" in result))) ||
        (["quota-link-student", "quota-reset-credits"].includes(action) && (!result || !("synced" in result)))) {
      return Response.json({ error: setupError }, { status: 503 });
    }
    return result ? Response.json(result) : Response.json({ error: setupError }, { status: 503 });
  } catch (error) {
    return Response.json({ error: station && action === "quota-config" ? "נתוני המכסה אינם זמינים." : error instanceof Error ? error.message : "הפעולה נכשלה." }, { status: 502 });
  }
}

export function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  if (params.get("view") === "accounts-journal") {
    const month = params.get("month") || "";
    const offset = Number(params.get("offset") ?? 0);
    const kind = params.get("kind") || "";
    const query = (params.get("q") || "").trim();
    if ((kind && !/^[a-z-]{1,50}$/.test(kind)) || query.length > 120 ||
        (month && !/^5\d{3}-(0[1-9]|1[0-3])$/.test(month)) ||
        !Number.isSafeInteger(offset) || offset < 0) {
      return Response.json({ error: "פרטי תקופת היומן אינם תקינים." }, { status: 400 });
    }
    return adminRequest(req, "quota-accounts-journal", { month, offset, kind, query });
  }
  if (params.get("view") === "nedarim-mode") return adminRequest(req, "quota-nedarim-mode");
  if (params.get("view") === "payment-alerts") {
    return adminRequest(req, "quota-payment-alerts", {
      countOnly: params.get("count") === "1",
      includeNedarim: !req.headers.has("x-station-pin"),
    });
  }
  return adminRequest(req, params.get("view") === "alerts" ? "quota-alerts" : "quota-config");
}

export async function PUT(req: Request) {
  const settings: unknown = await req.json().catch(() => null);
  if (!settings || typeof settings !== "object") return Response.json({ error: "הגדרות חסרות." }, { status: 400 });
  return adminRequest(req, "quota-save", { settings });
}

export async function PATCH(req: Request) {
  const body = await req.json().catch(() => null);
  if (body?.action === "read-alert") {
    if (typeof body.alertId !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.alertId)) {
      return Response.json({ error: "מזהה ההתראה אינו תקין." }, { status: 400 });
    }
    return adminRequest(req, "quota-read-alert", {
      alertId: body.alertId, handled: body.handled === true, unread: body.unread === true, includeNedarim: !req.headers.has("x-station-pin"),
    });
  }
  if (body?.action === "set-nedarim-mode") {
    const modes = ["ידני", "אוטומטי"];
    if (body.confirm !== true || !modes.includes(body.mode) || !modes.includes(body.expectedMode)) {
      return Response.json({ error: "מצב הזיכוי אינו תקין." }, { status: 400 });
    }
    return adminRequest(req, "quota-set-nedarim-mode", {
      mode: body.mode, expectedMode: body.expectedMode, confirm: true,
    });
  }
  if (body?.action === "assign-nedarim") {
    if (body.confirm !== true || !["ידני", "אוטומטי"].includes(body.expectedMode) ||
        typeof body.sourceRevision !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(body.sourceRevision) ||
        typeof body.transaction !== "string" || !/^[1-9]\d{0,19}$/.test(body.transaction) ||
        typeof body.studentId !== "string" || !/^\d{9}$/.test(body.studentId) ||
        !Number.isSafeInteger(body.expectedCents) || body.expectedCents < 1) {
      return Response.json({ error: "פרטי שיוך העסקה אינם תקינים." }, { status: 400 });
    }
    return adminRequest(req, "quota-assign-nedarim", {
      transaction: body.transaction, studentId: body.studentId, expectedCents: body.expectedCents,
      expectedMode: body.expectedMode, sourceRevision: body.sourceRevision, confirm: true,
    });
  }
  if (body?.action === "approve-nedarim") {
    if (body.confirm !== true || typeof body.transaction !== "string" || !/^[1-9]\d{0,19}$/.test(body.transaction) ||
        typeof body.studentId !== "string" || !/^\d{9}$/.test(body.studentId) ||
        (body.targetStudentId !== undefined && (typeof body.targetStudentId !== "string" || !/^\d{9}$/.test(body.targetStudentId))) ||
        !Number.isSafeInteger(body.expectedCents) || body.expectedCents < 1 ||
        !Number.isSafeInteger(body.units) || body.units < 1 || body.units > 10_000_000) {
      return Response.json({ error: "פרטי אישור התשלום אינם תקינים." }, { status: 400 });
    }
    return adminRequest(req, "quota-approve-nedarim", {
      transaction: body.transaction, studentId: body.studentId, expectedCents: body.expectedCents,
      units: body.units, targetStudentId: body.targetStudentId, confirm: true,
    });
  }
  if (body?.action === "review-payment") {
    if (typeof body.id !== "string" || !/^5\d{3}-(0[1-9]|1[0-3]):\d{9}$/.test(body.id) ||
        typeof body.block !== "boolean") {
      return Response.json({ error: "פרטי בדיקת ההצהרה אינם תקינים." }, { status: 400 });
    }
    return adminRequest(req, "quota-review-payment", { id: body.id, block: body.block });
  }
  if (body?.action === "link-student") {
    if (typeof body.studentId !== "string" || !/^\d{9}$/.test(body.studentId) ||
        typeof body.sourceName !== "string" || !body.sourceName.trim() || body.sourceName.length > 200 ||
        typeof body.month !== "string" || !/^5\d{3}-\d{2}$/.test(body.month)) {
      return Response.json({ error: "פרטי השיוך אינם תקינים." }, { status: 400 });
    }
    return adminRequest(req, "quota-link-student", { studentId: body.studentId, sourceName: body.sourceName, month: body.month });
  }
  if (body?.action === "reset-credits") {
    if (body.confirm !== "RESET_CREDITS" || typeof body.expectedEpoch !== "string") {
      return Response.json({ error: "יש לאשר את איפוס השימוש." }, { status: 400 });
    }
    return adminRequest(req, "quota-reset-credits", { expectedEpoch: body.expectedEpoch });
  }
  if (typeof body?.recipients === "string" && Array.isArray(body.expectedRecipients)) {
    return adminRequest(req, "quota-save-recipients", {
      recipients: body.recipients, expectedRecipients: body.expectedRecipients,
      recipientType: body.recipientType === "monthly-report" ? "monthly-report" : "quota-alerts",
    });
  }
  if (typeof body?.query === "string") {
    return adminRequest(req, "quota-search", { query: body.query });
  }
  if (!body || typeof body.studentId !== "string" || (typeof body.units !== "number" && body.units !== null) ||
      (body.expectedPersonalLimit !== undefined && typeof body.expectedPersonalLimit !== "boolean") ||
      typeof body.expectedLimit !== "number" || typeof body.month !== "string") {
    return Response.json({ error: "פרטי עדכון המכסה חסרים." }, { status: 400 });
  }
  return adminRequest(req, "quota-set-student", {
    studentId: body.studentId, units: body.units, expectedLimit: body.expectedLimit,
    expectedPersonalLimit: body.expectedPersonalLimit, month: body.month, usageBasis: body.usageBasis,
  });
}

export async function POST(req: Request) {
  if (req.headers.has("x-admin-pin") || req.headers.has("x-station-pin")) return adminRequest(req, "quota-sync");
  const body = await req.json().catch(() => null) as { studentId?: unknown; scanCheck?: boolean; checkDeclarationBlock?: boolean; confirmOverageMonth?: unknown } | null;
  if (typeof body?.studentId !== "string" || !/^\d{9}$/.test(body.studentId)) {
    return Response.json({ error: "תעודת הזהות אינה תקינה." }, { status: 400 });
  }
  try {
    const confirmation = body.confirmOverageMonth;
    if (confirmation !== undefined) {
      if (typeof confirmation !== "string" || !/^5\d{3}-(0[1-9]|1[0-3])$/.test(confirmation)) {
        return Response.json({ error: "פרטי האישור אינם תקינים." }, { status: 400 });
      }
      const mapping = await getStudentMappingForLogin(body.studentId, true);
      if (!mapping?.fullName || mapping.blocked) {
        return Response.json({ error: "אין הרשאה לאשר את הצהרת הרכישה. אנא פנה לאחראי." }, { status: 403 });
      }
      const result = await quotaScript<{ overageDeclarationAccepted?: boolean; overagePaymentNotFound?: boolean }>("quota-student", {
        studentId: body.studentId, confirmOverageMonth: confirmation,
      });
      if (result?.overagePaymentNotFound === true) {
        return Response.json({ paymentNotFound: true,
          error: "לא נמצא תשלום מאומת בנדרים פלוס. באפשרותך לנסות שוב או לפנות לאחראי." }, { status: 409 });
      }
      return result?.overageDeclarationAccepted === true
        ? Response.json({ accepted: true })
        : Response.json({ error: "לא ניתן לאשר כרגע. נסה לבדוק את יתרת המכסה שוב." }, { status: 409 });
    }
    const result = await quotaScript<StudentQuota>("quota-student", { studentId: body.studentId, scanCheck: body.scanCheck === true,
      checkDeclarationBlock: body.checkDeclarationBlock === true });
    return Response.json(result ?? { enabled: false });
  } catch {
    return Response.json({ error: "לא היה ניתן לעדכן יתרות מהדוח. נסה שוב." }, { status: 503 });
  }
}
