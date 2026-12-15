import { getStudentMappingForLogin, parseHandwritingMappingName } from "@/lib/server/sheets";
import { getStoredConfig, isAudioAccessAllowed, isHandwritingAccessAllowed } from "@/lib/server/settings";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json() as { studentId?: string };
    const studentId = String(body.studentId || "").replace(/\D/g, "").slice(0, 12);
    const valid = /^\d{9}$/.test(studentId);
    const config = await getStoredConfig();
    let mappedStudentName: string | undefined;
    let mappingChecked = false;
    if (valid) {
      try {
        const mapping = await getStudentMappingForLogin(studentId, config.studentLoginRestricted);
        mappingChecked = true;
        const name = parseHandwritingMappingName(mapping?.fullName);
        if (mapping?.blocked || (config.studentLoginRestricted && !name)) {
          return Response.json({
            enabled: true,
            allowed: false,
            error: mapping?.blocked ? "הגישה לעמדה חסומה. יש לפנות למנהל העמדה." : "תעודת הזהות אינה מורשית לכניסה. יש לפנות למנהל העמדה.",
          }, { status: 403 });
        }
        if (config.studentLoginRestricted && name) mappedStudentName = name;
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
    return Response.json({
      enabled: valid,
      allowed: valid,
      mappedStudentName,
      mappingChecked,
      audioAllowed,
      phoneUploadEnabled: audioAllowed && config.transcriptionPhoneUploadEnabled,
      handwritingConfigured,
      handwritingAllowed,
      handwritingRestricted: config.transcriptionHandwritingAccessRestricted,
    });
  } catch {
    return Response.json({ enabled: false, allowed: false, handwritingAllowed: false }, { status: 400 });
  }
}
