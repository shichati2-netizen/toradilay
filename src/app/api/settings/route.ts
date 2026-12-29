import { normalizeConfig } from "@/lib/defaults";
import { syncHiSichosiMailSettings } from "@/lib/server/hi-sichosi-settings";
import { clearDriveCaches } from "@/lib/server/drive";
import { publishStationSettings } from "@/lib/server/stations";
import { selectChanged, sharedKioskKeys } from "@/lib/stations";
import { getPublicConfig, getStoredConfig, saveConfig } from "@/lib/server/settings";
import { checkAdmin } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = await getPublicConfig();
  return Response.json({ config });
}

export async function PUT(req: Request) {
  try {
    const body = (await req.json()) as {
      pin?: string;
      config?: unknown;
      newPin?: string;
      newStationPin?: string;
      sheetsWebhookUrl?: string;
    };
    const check = await checkAdmin(body.pin);
    if (!check.ok) {
      return Response.json({ error: check.error }, { status: check.status });
    }
    const previous = await getPublicConfig();
    const requested = normalizeConfig(body.config);
    if (requested.hiSichosiModelEnabled !== previous.hiSichosiModelEnabled ||
        requested.hiSichosiReplyNotes !== previous.hiSichosiReplyNotes) {
      if (requested.hiSichosiModelEnabled || previous.hiSichosiModelEnabled) {
        const stored = await getStoredConfig();
        await syncHiSichosiMailSettings(requested.hiSichosiModelEnabled, stored.transcriptionHiSichosiEmail, requested.hiSichosiReplyNotes);
      }
    }
    const config = await saveConfig(requested, {
      newPin: body.newPin,
      newStationPin: body.newStationPin,
      sheetsWebhookUrl: body.sheetsWebhookUrl,
    });
    clearDriveCaches();
    let syncWarning: string | undefined;
    try {
      await publishStationSettings({ kiosk: selectChanged(previous, config, sharedKioskKeys) });
    } catch {
      syncWarning = "ההגדרות נשמרו בעמדה. ההפצה נכשלה, וניתן לנסות שוב בלשונית ניהול עמדות.";
    }
    return Response.json({ ok: true, config, syncWarning });
  } catch (err) {
    console.error("[settings] save failed:", err);
    return Response.json({ error: err instanceof Error ? err.message : "שמירת ההגדרות נכשלה" }, { status: 500 });
  }
}
