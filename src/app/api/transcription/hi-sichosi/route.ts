import { getFeedbackStudent } from "@/lib/server/feedback-session";
import { getStoredConfig, isHandwritingAccessAllowed } from "@/lib/server/settings";
import { getStudentMappingForLogin } from "@/lib/server/sheets";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const student = getFeedbackStudent(req);
  if (!student) return Response.json({ allowed: false }, { status: 401 });
  try {
    const config = await getStoredConfig();
    if (!config.hiSichosiModelEnabled || !config.scannerNewEnabled || !isHandwritingAccessAllowed(student.studentId, config)) {
      return Response.json({ allowed: false }, { status: 403 });
    }
    const mapping = await getStudentMappingForLogin(student.studentId, true);
    if (!mapping?.hiSichosiAllowed || mapping.blocked) return Response.json({ allowed: false }, { status: 403 });
    return Response.json({ allowed: true, idleSeconds: config.autoLogoutSeconds });
  } catch {
    return Response.json({ allowed: false }, { status: 503 });
  }
}
