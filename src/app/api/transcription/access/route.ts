import { routesToHiSichosi } from "@/lib/server/hi-sichosi-settings";
import { getFeedbackStudent, setFeedbackSession } from "@/lib/server/feedback-session";
import { getStudentMappingForLogin, parseHandwritingMappingName } from "@/lib/server/sheets";
import { getStoredConfig, isAudioAccessAllowed, isHandwritingAccessAllowed } from "@/lib/server/settings";

import { quotaScript } from "@/lib/server/usage-quotas";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json() as { studentId?: string };
    const studentId = String(body.studentId || "").replace(/\D/g, "").slice(0, 12);
    const valid = /^\d{9}$/.test(studentId);
    const config = await getStoredConfig();
    let mappedStudentName: string | undefined;
    let feedbackName: string | null = null;
    let mappingChecked = false;
    let scanBlocked = false;
    let hiSichosiAllowed = false;
    if (valid) {
      try {
        const mapping = await getStudentMappingForLogin(studentId, config.studentLoginRestricted || config.hiSichosiOnly);
        mappingChecked = true;
        scanBlocked = mapping?.blocked === true;
        hiSichosiAllowed = mapping?.hiSichosiAllowed === true;
        const name = parseHandwritingMappingName(mapping?.fullName);
        if ((config.studentLoginRestricted || config.hiSichosiOnly) && !name) {
          return Response.json({
            enabled: true,
            allowed: false,
            error: "תעודת הזהות אינה מורשית לכניסה. יש לפנות למנהל העמדה.",
          }, { status: 403 });
        }
        if (config.studentLoginRestricted && name) mappedStudentName = name;
        feedbackName = name;
      } catch {
        return Response.json({
          enabled: false,
          allowed: false,
          error: "לא ניתן לבדוק את הרשאת הכניסה מול Google Sheets. נסה שוב או פנה למנהל העמדה.",
        }, { status: 503 });
      }
    }
    const handwritingConfigured = config.localHandwritingSearchEnabled
      ? Boolean(config.localHandwritingSearchPath.trim())
      : /^[A-Za-z0-9_-]{10,120}$/.test(config.transcriptionHandwritingRootFolderId || "");
    const handwritingAllowed =
      valid &&
      handwritingConfigured &&
      isHandwritingAccessAllowed(studentId, config);
    const audioAllowed = valid && isAudioAccessAllowed(studentId, config);
    const response = Response.json({
      enabled: valid,
      allowed: valid,
      mappedStudentName,
      mappingChecked,
      scanBlocked,
      hiSichosiAllowed: handwritingAllowed && routesToHiSichosi(config, hiSichosiAllowed),
      audioAllowed,
      phoneUploadEnabled: audioAllowed && config.transcriptionPhoneUploadEnabled,
      handwritingConfigured,
      handwritingAllowed,
      handwritingRestricted: config.transcriptionHandwritingAccessRestricted,
    });
    setFeedbackSession(req, response, feedbackName && (audioAllowed || handwritingAllowed)
      ? { studentId, name: feedbackName } : null);
    return response;
  } catch {
    return Response.json({ enabled: false, allowed: false, handwritingAllowed: false }, { status: 400 });
  }
}

export async function PUT(req: Request) {
  const student = getFeedbackStudent(req);
  if (!student) return new Response(null, { status: 204 });
  try {
    await quotaScript("monthly-report-visit", { studentId: student.studentId });
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
