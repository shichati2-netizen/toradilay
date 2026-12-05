import { getStoredConfig, isAudioAccessAllowed, isHandwritingAccessAllowed } from "@/lib/server/settings";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json() as { studentId?: string };
    const studentId = String(body.studentId || "").replace(/\D/g, "").slice(0, 12);
    const valid = /^\d{9}$/.test(studentId);
    const config = await getStoredConfig();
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
