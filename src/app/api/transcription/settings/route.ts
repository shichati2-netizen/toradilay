import { syncHiSichosiMailSettings } from "@/lib/server/hi-sichosi-settings";
import { fetchGoogleWorkspace } from "@/lib/server/google-workspace-fetch";
import { publishStationSettings } from "@/lib/server/stations";
import { selectChanged, sharedTranscriptionKeys } from "@/lib/stations";
import { checkAdmin } from "@/lib/server/guard";
import { getStoredConfig, getTranscriptionSettings, saveTranscriptionSettings } from "@/lib/server/settings";
import type { TranscriptionSettingsInput } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const check = await checkAdmin(req.headers.get("x-admin-pin"));
  if (!check.ok) return Response.json({ error: check.error }, { status: check.status });
  return Response.json({ settings: await getTranscriptionSettings() });
}

export async function PUT(req: Request) {
  try {
    const body = await req.json() as { pin?: string; settings?: TranscriptionSettingsInput };
    const check = await checkAdmin(body.pin);
    if (!check.ok) return Response.json({ error: check.error }, { status: check.status });
    if (!body.settings || typeof body.settings !== "object") {
      return Response.json({ error: "הגדרות התמלול חסרות." }, { status: 400 });
    }
    const previous = await getTranscriptionSettings();
    const settings = await saveTranscriptionSettings(body.settings);
    const config = await getStoredConfig();
    const shared = selectChanged(previous, settings, sharedTranscriptionKeys);
    if (config.hiSichosiModelEnabled) {
      try {
        await syncHiSichosiMailSettings(true, settings.hiSichosiEmail, config.hiSichosiReplyNotes);
        settings.hiSichosiSynced = true;
        // Include the address on retries, even when it was already saved locally.
        shared.hiSichosiEmail = settings.hiSichosiEmail;
      } catch (error) {
        delete shared.hiSichosiEmail;
        const reason = error instanceof Error ? error.message : "שגיאה בלתי צפויה.";
        settings.saveWarning = [settings.saveWarning, "כתובת היא שיחתי לא סונכרנה עם השרת. " + reason]
          .filter(Boolean).join(" ");
      }
    }
    try {
      await publishStationSettings({ transcription: shared });
    } catch {
      settings.saveWarning = [settings.saveWarning, "הגדרות התמלול נשמרו בעמדה. אפשר לנסות להפיץ שוב מניהול עמדות."].filter(Boolean).join(" ");
    }
    return Response.json({ ok: true, settings });
  } catch (error) {
    console.error("[transcription/settings] save failed:", error);
    return Response.json({ error: "שמירת הגדרות התמלול נכשלה." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const check = await checkAdmin(req.headers.get("x-admin-pin"));
  if (!check.ok) return Response.json({ ok: false, error: check.error }, { status: check.status });
  const config = await getStoredConfig();
  if (!config.transcriptionAppsScriptUrl) return Response.json({ ok: false, error: "כתובת Web App לא נשמרה. הזן כתובת שמסתיימת ב־/exec ושמור." });
  if (!config.transcriptionAppsScriptToken) return Response.json({ ok: false, error: "מפתח החיבור לא נשמר. הזן את המפתח מפרויקט Apps Script ושמור." });

  try {
    const response = await fetchGoogleWorkspace(config.transcriptionAppsScriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "scan-check", token: config.transcriptionAppsScriptToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    }, "script");
    const result = await response.json().catch(() => null) as { ok?: boolean; code?: string; localScanSubmission?: boolean } | null;
    if (!response.ok || !result) return Response.json({ ok: false, error: "הכתובת לא החזירה תשובה של Apps Script. בדוק את כתובת הפריסה ואת הרשאת הגישה אליה." });
    if (result.code === "invalid-token") return Response.json({ ok: false, error: "Apps Script הגיב, אך מפתח החיבור לא תואם לערך ב־Script Properties." });
    if (!result.ok || !result.localScanSubmission) return Response.json({ ok: false, error: "הפריסה מגיבה, אך אינה תומכת בשליחה ממיון מקומי. יש לעדכן את הפריסה לגרסה האחרונה." });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({
      ok: false,
      error: error instanceof Error ? error.message : "לא ניתן להתחבר ל־Apps Script מהעמדה.",
    });
  }
}
