import { checkAdmin } from "@/lib/server/guard";
import { addStudentToHandwritingMapping, parseHandwritingMappingName } from "@/lib/server/sheets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const check = await checkAdmin(req.headers.get("x-admin-pin"));
  if (!check.ok) return Response.json({ success: false, error: check.error }, { status: check.status });

  const body = await req.json().catch(() => null) as { idNumber?: unknown; fullName?: unknown } | null;
  const studentId = typeof body?.idNumber === "string" ? body.idNumber.trim() : "";
  const fullName = parseHandwritingMappingName(body?.fullName);
  if (!/^\d{9}$/.test(studentId) || !fullName) {
    return Response.json(
      { success: false, error: "יש להזין תעודת זהות בת 9 ספרות ושם פרטי ומשפחה." },
      { status: 400 },
    );
  }

  try {
    const result = await addStudentToHandwritingMapping(studentId, fullName);
    if (!result.ok) return Response.json({ success: false, error: result.error }, { status: result.status });
    return Response.json({ success: true, alreadyExists: result.alreadyExists });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "שגיאת חיבור";
    return Response.json(
      { success: false, error: "שמירת התלמיד בגיליון נכשלה. " + detail },
      { status: 502 },
    );
  }
}
