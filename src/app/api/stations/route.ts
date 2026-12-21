import { timingSafeEqual } from "node:crypto";
import { checkAdmin } from "@/lib/server/guard";
import { currentSharedSettings, getStationPublisherKey, saveStationPublisherKey, setStationUpdateOnStartup, stationRequest, stationUpdateOnStartup, syncStation } from "@/lib/server/stations";
import type { StationStatus, StationsSummary } from "@/lib/stations";

export const dynamic = "force-dynamic";
const versionPattern = /^\d{1,5}\.\d{1,5}\.\d{1,5}-\d{1,5}$/;
const errorResult = (error: unknown) => Response.json({ error: error instanceof Error ? error.message : "ניהול העמדות אינו זמין." }, { status: 502 });

export async function GET(req: Request) {
  const check = await checkAdmin(req.headers.get("x-admin-pin"));
  if (!check.ok) return Response.json({ error: check.error }, { status: check.status });
  try {
    const result = await stationRequest<StationsSummary>("stations-status");
    return Response.json({ ...result, canPublish: Boolean(getStationPublisherKey()), updateOnStartup: stationUpdateOnStartup() });
  } catch (error) {
    return errorResult(error);
  }
}

export async function PUT(req: Request) {
  const check = await checkAdmin(req.headers.get("x-admin-pin"));
  if (!check.ok) return Response.json({ error: check.error }, { status: check.status });
  const body = await req.json().catch(() => null);
  try {
    if (body?.action === "startup" && typeof body.enabled === "boolean") {
      await setStationUpdateOnStartup(body.enabled);
      return Response.json({ ok: true });
    }
    if (body?.action === "connect" && typeof body.key === "string" && /^[\x21-\x7e]{32,128}$/.test(body.key)) {
      await stationRequest("stations-verify", { key: body.key });
      await saveStationPublisherKey(body.key);
      return Response.json({ ok: true });
    }
    const key = getStationPublisherKey();
    if (!key) return Response.json({ error: "יש לחבר את העמדה לניהול המרכזי." }, { status: 403 });
    if (body?.action === "publish-settings") {
      await stationRequest("stations-publish", { key, settings: await currentSharedSettings() });
      return Response.json({ ok: true });
    }
    if (body?.action === "publish-version" && typeof body.version === "string" && versionPattern.test(body.version)) {
      await stationRequest("stations-publish", { key, targetVersion: body.version });
      return Response.json({ ok: true });
    }
    return Response.json({ error: "פעולת הניהול אינה תקינה." }, { status: 400 });
  } catch (error) {
    return errorResult(error);
  }
}

export async function POST(req: Request) {
  const secret = Buffer.from(process.env.KITVEI_STATION_BRIDGE || "");
  const supplied = Buffer.from(req.headers.get("x-kitvei-station-bridge") || "");
  if (!secret.length || supplied.length !== secret.length || !timingSafeEqual(secret, supplied)) {
    return new Response(null, { status: 403 });
  }
  const body = await req.json().catch(() => null) as (Omit<StationStatus, "lastSeen"> & { apply?: boolean }) | null;
  if (!body || !versionPattern.test(body.version) || !/^[a-f0-9-]{36}$/.test(body.id) ||
      typeof body.name !== "string" || !["available", "busy", "updating", "failed"].includes(body.state)) {
    return Response.json({ error: "דיווח העמדה אינו תקין." }, { status: 400 });
  }
  try {
    return Response.json(await syncStation(body, body.apply === true));
  } catch (error) {
    return errorResult(error);
  }
}
