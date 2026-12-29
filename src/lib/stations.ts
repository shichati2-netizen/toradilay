import type { KioskConfig, TranscriptionSettings } from "./types";

export const sharedKioskKeys = [
  "rootFolderId", "rootFolderName",
  "targetFolderName",
  "fallbackDriveCount", "autoDetectRemovableDrive", "limitToDEOnly", "studentLoginRestricted",
  "spreadsheetId", "personalCodeSpreadsheetId", "studentTourEnabled", "studentFeedbackEnabled", "hiSichosiModelEnabled", "hiSichosiOnly", "hiSichosiReplyNotes",
] as const satisfies (keyof KioskConfig)[];

export const sharedTranscriptionKeys = [
  "enabled", "phoneUploadEnabled", "audioFolderHidden", "audioAccessRestricted",
  "audioAllowedStudentIds", "handwritingAccessRestricted", "handwritingAllowedStudentIds", "allowedStudentIds",
  "audioModelOneEmail", "audioModelTwoEmail", "handwritingModelOneEmail", "handwritingModelTwoEmail", "hiSichosiEmail",
  "audioModelOneReplyEmail", "audioModelTwoReplyEmail", "handwritingModelOneReplyEmail",
  "handwritingModelTwoReplyEmail", "handwritingRootFolderId",
] as const satisfies (keyof TranscriptionSettings)[];

export type SharedSettings = {
  kiosk?: Partial<Pick<KioskConfig, (typeof sharedKioskKeys)[number]>>;
  transcription?: Partial<Pick<TranscriptionSettings, (typeof sharedTranscriptionKeys)[number]>>;
};

export type StationStatus = {
  id: string;
  name: string;
  version: string;
  state: "available" | "busy" | "updating" | "failed";
  revision: number;
  lastSeen: string;
};
export type StationsSummary = { targetVersion: string; revision: number; stations: StationStatus[]; canPublish: boolean; updateOnStartup: boolean };

export function selectShared<T extends object, K extends keyof T>(settings: T, keys: readonly K[]): Partial<Pick<T, K>> {
  const result: Partial<Pick<T, K>> = {};
  for (const key of keys) {
    if (Object.hasOwn(settings, key)) result[key] = settings[key];
  }
  return result;
}

export function selectChanged<T extends object, K extends keyof T>(previous: T, next: T, keys: readonly K[]) {
  return selectShared(next, keys.filter(key => JSON.stringify(previous[key]) !== JSON.stringify(next[key])));
}
