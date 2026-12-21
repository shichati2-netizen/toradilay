import { getPublicConfig, getTranscriptionSettings, saveTranscriptionSettings, saveConfig } from "./settings";
import { readLocalSettings, mergeLocalSettings } from "./local-store";
import { quotaScript } from "./usage-quotas";
import { clearDriveCaches } from "./drive";
import { selectShared, sharedKioskKeys, sharedTranscriptionKeys, type SharedSettings, type StationStatus, type StationsSummary } from "@/lib/stations";

export function getStationPublisherKey() {
  const key = readLocalSettings()?.stationPublisherKey;
  return typeof key === "string" ? key : "";
}

export function saveStationPublisherKey(key: string) {
  return mergeLocalSettings({}, { stationPublisherKey: key });
}

export function stationUpdateOnStartup() {
  return readLocalSettings()?.stationUpdateOnStartup === true;
}

export function setStationUpdateOnStartup(enabled: boolean) {
  return mergeLocalSettings({}, { stationUpdateOnStartup: enabled });
}

export async function currentSharedSettings(): Promise<SharedSettings> {
  const [kiosk, transcription] = await Promise.all([getPublicConfig(), getTranscriptionSettings()]);
  return {
    kiosk: selectShared(kiosk, sharedKioskKeys),
    transcription: selectShared(transcription, sharedTranscriptionKeys),
  };
}

export async function stationRequest<T>(action: string, payload: Record<string, unknown> = {}) {
  const response = await quotaScript<T>(action, payload);
  if (!response) throw new Error("יש לעדכן את פריסת Apps Script כדי להפעיל ניהול עמדות.");
  return response;
}

export async function publishStationSettings(settings: SharedSettings) {
  const key = getStationPublisherKey();
  if (!key || !Object.values(settings).some(section => Object.keys(section).length)) return null;
  return stationRequest<StationsSummary>("stations-publish", { key, settings });
}

export async function syncStation(status: Omit<StationStatus, "lastSeen">, apply: boolean) {
  const localRevision = Number(readLocalSettings()?.stationSettingsRevision) || 0;
  const central = await stationRequest<{ targetVersion: string; revision: number; settings: SharedSettings }>(
    "stations-heartbeat", { ...status, revision: localRevision },
  );
  let config;
  if (apply && central.revision !== localRevision && central.revision > 0) {
    if (central.settings.transcription) {
      const current = await getTranscriptionSettings();
      await saveTranscriptionSettings({ ...current, ...selectShared(central.settings.transcription, sharedTranscriptionKeys) });
    }
    if (central.settings.kiosk) {
      config = await saveConfig({ ...await getPublicConfig(), ...selectShared(central.settings.kiosk, sharedKioskKeys) });
      clearDriveCaches();
    }
    await mergeLocalSettings({}, { stationSettingsRevision: central.revision });
  }
  return { targetVersion: central.targetVersion, config };
}
