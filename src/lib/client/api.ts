import type { ScanPageSelection } from "@/lib/types";
import type {
  GoogleAuthStatus,
  KioskConfig,
  KioskFile,
  RegistrationStatus,
  RegisteredStudent,
  RemovableDrive,
  SearchResponse,
  TranscriptionDriveFile,
  SheetsMethod,
  StatsResponse,
} from "@/lib/types";

async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

export async function lookupStudentByName(firstName: string, lastName: string): Promise<{ found: boolean; studentId?: string; studentName?: string; ambiguous?: boolean; error?: string }> {
  try {
    const res = await fetch("/api/register/lookup-name", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ firstName, lastName }), cache: "no-store",
    });
    return await json(res);
  } catch {
    return { found: false, error: "שגיאת תקשורת בחיפוש השם." };
  }
}

export async function searchStudent(studentId: string, { fresh = false } = {}): Promise<SearchResponse> {
  const res = await fetch("/api/drive/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ studentId, fresh }),
  });
  try {
    return await json<SearchResponse>(res);
  } catch {
    return { found: false, message: "שגיאה בחיפוש. אנא נסה שוב." };
  }
}

export async function fetchPreview(
  fileId: string,
  mode: "thumb" | "full",
  studentId = "",
): Promise<{ html: string; fallback: boolean }> {
  const res = await fetch(
    `/api/drive/preview?fileId=${encodeURIComponent(fileId)}&mode=${mode}&studentId=${encodeURIComponent(studentId)}`,
  );
  const data = await json<{ html?: string; fallback?: boolean; error?: string }>(res);
  if (!res.ok || !data.html) throw new Error(data.error || "שגיאה בטעינת המסמך");
  return { html: data.html, fallback: Boolean(data.fallback) };
}

export async function copyHandwritingFile(file: TranscriptionDriveFile, studentId: string): Promise<CopyResult> {
  try {
    const res = await fetch("/api/transcription/handwriting-copy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileId: file.id, fileName: file.name, studentId }),
    });
    return await json<CopyResult>(res);
  } catch {
    return { success: false, mode: "server", message: "ההעתקה נכשלה. אנא נסה שוב." };
  }
}

export interface CopyResult {
  success: boolean;
  mode: "server" | "download";
  message: string;
  path?: string;
  reason?: "usb-unavailable";
}

export async function copyFile(
  file: KioskFile,
  studentId: string,
): Promise<CopyResult> {
  try {
    const res = await fetch("/api/copy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileId: file.id, fileName: file.name, studentId }),
    });
    const data = await json<CopyResult>(res);
    if (data.success && data.mode === "download") {
      triggerDownload(file, studentId);
      return { ...data, message: `הקובץ "${file.name}" הורד למחשב` };
    }
    return data;
  } catch {
    return { success: false, mode: "server", message: "ההעתקה נכשלה. אנא נסה שוב." };
  }
}

function triggerDownload(file: KioskFile, studentId: string) {
  const a = document.createElement("a");
  a.href = `/api/drive/download?fileId=${encodeURIComponent(file.id)}&name=${encodeURIComponent(file.name)}&studentId=${encodeURIComponent(studentId)}`;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function logClientActivity(entry: {
  type: "print" | "exit";
  studentId?: string;
  fileName?: string;
  success?: boolean;
  detail?: string;
}) {
  fetch("/api/activity", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(entry),
  }).catch(() => {});
}

export function managementHeaders(pin: string, station = false): Record<string, string> {
  return { [station ? "x-station-pin" : "x-admin-pin"]: pin };
}

export async function adminLogin(
  pin: string,
  station = false,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, station }),
    });
    return await json<{ ok: boolean; error?: string }>(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת" };
  }
}

export async function saveSettings(
  pin: string,
  config: KioskConfig,
  extra: { newPin?: string; newStationPin?: string; sheetsWebhookUrl?: string } = {},
): Promise<{ ok: boolean; config?: KioskConfig; error?: string; syncWarning?: string }> {
  try {
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, config, ...extra }),
    });
    return await json<{ ok: boolean; config?: KioskConfig; error?: string; syncWarning?: string }>(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת" };
  }
}

export async function fetchStats(pin: string, station = false): Promise<StatsResponse | null> {
  try {
    const res = await fetch("/api/stats", { headers: managementHeaders(pin, station), cache: "no-store" });
    if (!res.ok) return null;
    return await json<StatsResponse>(res);
  } catch {
    return null;
  }
}

export async function fetchRemovableDrives(): Promise<{
  drives: RemovableDrive[];
  isWindows: boolean;
}> {
  try {
    const res = await fetch("/api/removable-drives");
    return await json<{ drives: RemovableDrive[]; isWindows: boolean }>(res);
  } catch {
    return { drives: [], isWindows: false };
  }
}

/* ------------------------------ רישום תלמידים ------------------------------ */

export async function fetchRegistrationStatus(pin?: string): Promise<RegistrationStatus | null> {
  try {
    const res = await fetch("/api/register/status", {
      headers: pin ? { "x-admin-pin": pin } : undefined,
      cache: "no-store",
    });
    if (!res.ok) return null;
    return await json<RegistrationStatus>(res);
  } catch {
    return null;
  }
}

export async function checkRegistration(idNumber: string): Promise<{
  exists: boolean;
  studentName?: string;
  firstName?: string;
  lastName?: string;
  rowNumber?: number;
  source?: "sheets" | "local-csv";
  error?: string;
  code?: string;
}> {
  try {
    const res = await fetch("/api/register/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idNumber }),
    });
    return await json(res);
  } catch {
    return { exists: false, error: "שגיאת תקשורת" };
  }
}

export async function addStudentMappingApi(
  pin: string,
  idNumber: string,
  fullName: string,
  station = false,
): Promise<{ success: boolean; alreadyExists?: boolean; error?: string }> {
  const res = await fetch("/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...managementHeaders(pin, station) },
    body: JSON.stringify({ idNumber, fullName }),
  });
  return await json(res);
}

export async function fetchRegisteredStudents(pin: string, station: boolean, signal?: AbortSignal, includeHandwritingFolders = false) {
  const url = includeHandwritingFolders ? "/api/register?handwritingFolders=1" : "/api/register";
  const res = await fetch(url, { headers: managementHeaders(pin, station), signal, cache: "no-store" });
  return await json<{ students?: RegisteredStudent[]; error?: string }>(res);
}

export async function updateRegisteredStudent(pin: string, station: boolean, previous: RegisteredStudent, student: RegisteredStudent) {
  const res = await fetch("/api/register", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...managementHeaders(pin, station) },
    body: JSON.stringify({ previous, student }),
  });
  return await json<{ success: boolean; student?: RegisteredStudent; error?: string }>(res);
}

export async function deleteRegisteredStudentApi(pin: string, station: boolean, student: RegisteredStudent) {
  const res = await fetch("/api/register", {
    method: "DELETE",
    headers: { "Content-Type": "application/json", ...managementHeaders(pin, station) },
    body: JSON.stringify({ student, confirm: student.id }),
  });
  return await json<{ success: boolean; error?: string }>(res);
}

export async function testSheetsConnection(
  pin: string,
  spreadsheetId: string,
  webhookUrl: string,
): Promise<{
  ok: boolean;
  method?: SheetsMethod;
  ms?: number;
  title?: string;
  sheets?: string[];
  firstSheetTitle?: string;
  rowCount?: number;
  error?: string;
}> {
  try {
    const res = await fetch("/api/register/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, spreadsheetId, webhookUrl }),
    });
    return await json(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת" };
  }
}

export async function testDriveFolder(
  pin: string,
  rootFolderId: string,
): Promise<{
  ok: boolean;
  authMode?: "oauth" | "service-account" | "public";
  ms?: number;
  folderCount?: number;
  fileCount?: number;
  sample?: string[];
  error?: string;
}> {
  try {
    const res = await fetch("/api/drive/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, rootFolderId }),
    });
    return await json(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת" };
  }
}

export async function saveTranscriptionHandwritingDriveAccountApi(
  pin: string,
  payload: { json?: string; clear?: boolean },
): Promise<{ ok: boolean; settings?: import("@/lib/types").TranscriptionSettings; error?: string }> {
  try {
    const res = await fetch("/api/transcription/handwriting-drive-account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, ...payload }),
    });
    return await json(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת בשמירת חשבון הגישה לכתב היד." };
  }
}

export async function testTranscriptionHandwritingDriveAccessApi(
  pin: string,
  rootFolderId: string,
): Promise<{
  ok: boolean;
  authMode?: "oauth" | "service-account" | "public";
  accountEmail?: string;
  dedicatedAccount?: boolean;
  folderCount?: number;
  fileCount?: number;
  sample?: string[];
  ms?: number;
  error?: string;
}> {
  try {
    const res = await fetch("/api/transcription/handwriting-drive-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, rootFolderId }),
    });
    return await json(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת בבדיקת הגישה לתיקיית כתב היד." };
  }
}

/* ------------------------------ חשבון Google קבוע (OAuth) ------------------------------ */

export async function fetchGoogleAuthStatus(pin: string): Promise<GoogleAuthStatus | null> {
  try {
    const res = await fetch("/api/google/status", {
      headers: { "x-admin-pin": pin },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return await json<GoogleAuthStatus>(res);
  } catch {
    return null;
  }
}

export async function saveGoogleServiceAccountJsonApi(
  pin: string,
  payload: { json?: string; clear?: boolean },
): Promise<{ ok: boolean; status?: GoogleAuthStatus; error?: string }> {
  try {
    const res = await fetch("/api/google/service-account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, ...payload }),
    });
    return await json(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת" };
  }
}

export async function saveGoogleClientApi(
  pin: string,
  payload: {
    clear?: boolean;
    clientSecretJson?: string;
    clientId?: string;
    clientSecret?: string;
    clientType?: "web" | "installed";
    redirectUriOverride?: string;
  },
): Promise<{ ok: boolean; status?: GoogleAuthStatus; error?: string }> {
  try {
    const res = await fetch("/api/google/client", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, ...payload }),
    });
    return await json(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת" };
  }
}

export async function startGoogleLoginApi(
  pin: string,
  origin: string,
  client?: {
    clientId?: string;
    clientSecret?: string;
    clientType?: "web" | "installed";
    redirectUriOverride?: string;
  },
): Promise<{
  ok: boolean;
  authUrl?: string;
  redirectUri?: string;
  needsManualCallbackPaste?: boolean;
  error?: string;
}> {
  try {
    const res = await fetch("/api/google/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, origin, client }),
    });
    return await json(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת" };
  }
}

export async function completeGoogleLoginManualApi(
  pin: string,
  callbackUrlOrCode: string,
  origin: string,
): Promise<{ ok: boolean; status?: GoogleAuthStatus; error?: string }> {
  try {
    const res = await fetch("/api/google/callback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, callbackUrlOrCode, origin }),
    });
    return await json(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת" };
  }
}

export async function saveGoogleFirebaseTokenApi(
  pin: string,
  accessToken: string,
): Promise<{ ok: boolean; status?: GoogleAuthStatus; error?: string }> {
  try {
    const res = await fetch("/api/google/firebase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, accessToken }),
    });
    return await json(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת" };
  }
}

export async function disconnectGoogleAccountApi(
  pin: string,
): Promise<{ ok: boolean; status?: GoogleAuthStatus; error?: string }> {
  try {
    const res = await fetch("/api/google/account", {
      method: "DELETE",
      headers: { "x-admin-pin": pin },
    });
    return await json(res);
  } catch {
    return { ok: false, error: "שגיאת תקשורת" };
  }
}


export interface PersonalCodeLookupResult {
  found: boolean;
  matchedName?: string;
  personalCode?: string;
  error?: string;
  code?: string;
}

/**
 * מחפש לפי שם בלבד. תעודת זהות לא נשלחת לפונקציה או לשרת.
 */
export async function lookupPersonalCode(
  firstName: string,
  lastName: string,
): Promise<PersonalCodeLookupResult> {
  try {
    const res = await fetch("/api/personal-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ firstName, lastName }),
      cache: "no-store",
    });
    const data = await json<PersonalCodeLookupResult>(res);
    if (!res.ok && !data.error) return { found: false, error: "החיפוש נכשל. אנא נסה שוב." };
    return data;
  } catch {
    return { found: false, error: "שגיאת תקשורת בחיפוש הקוד האישי." };
  }
}


export interface TranscriptionAccess {
  enabled: boolean;
  allowed: boolean;
  mappedStudentName?: string;
  mappingChecked?: boolean;
  scanBlocked?: boolean;
  hiSichosiAllowed?: boolean;
  error?: string;
  audioAllowed?: boolean;
  phoneUploadEnabled?: boolean;
  handwritingConfigured?: boolean;
  handwritingAllowed?: boolean;
  handwritingRestricted?: boolean;
}
export interface TranscriptionBrowseResult {
  drives: Array<{ letter: string; name: string }>;
  folders: Array<{ name: string; relativePath: string }>;
  files: Array<{ token: string; name: string; size: number; modifiedAt: string }>;
  relativePath: string;
  error?: string;
}
export interface TranscriptionStatusItem {
  id: string;
  kind: "audio" | "handwriting";
  model: "model1" | "model2";
  createdAt: string;
  status: "pending" | "completed" | "failed";
  fileNames: string[];
  purpose?: "initial" | "proofread";
  targetFileId?: string;
  targetFileName?: string;
  failureReason?: string;
}
export async function fetchTranscriptionAccess(studentId: string): Promise<TranscriptionAccess> {
  try {
    const res = await fetch("/api/transcription/access", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId }), cache: "no-store",
    });
    return await json<TranscriptionAccess>(res);
  } catch { return { enabled: false, allowed: false }; }
}

export interface HandwritingFolderLookup {
  needsAssociation: boolean;
  studentName?: string;
  folderId?: string;
  files?: TranscriptionDriveFile[];
  folderMissing?: boolean;
  message?: string;
  error?: string;
  quotaExceeded?: boolean;
}
export async function fetchHandwritingFolderApi(studentId: string, { freshMapping = false } = {}): Promise<HandwritingFolderLookup> {
  try {
    const params = new URLSearchParams({ studentId });
    if (freshMapping) params.set("freshMapping", "1");
    const res = await fetch("/api/transcription/handwriting-folder?" + params, {
      cache: "no-store",
    });
    const data = await json<HandwritingFolderLookup>(res);
    if (data.quotaExceeded) return { needsAssociation: false, quotaExceeded: true };
    if (!res.ok) return { needsAssociation: false, error: data.error || "לא ניתן לטעון את תיקיית כתב היד." };
    return data;
  } catch {
    return { needsAssociation: false, error: "שגיאת תקשורת בטעינת תיקיית כתב היד." };
  }
}
export async function startScannerIntakeApi(studentId: string): Promise<{
  ok: boolean;
  requestId?: string;
  files?: TranscriptionDriveFile[];
  studentName?: string;
  error?: string;
}> {
  try {
    const res = await fetch("/api/transcription/scan-incoming", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId }),
      cache: "no-store",
    });
    const data = await json<{
      ok?: boolean;
      requestId?: string;
      files?: TranscriptionDriveFile[];
      studentName?: string;
      error?: string;
    }>(res);
    return {
      ok: res.ok && data.ok === true,
      requestId: data.requestId,
      files: data.files ?? [],
      studentName: data.studentName,
      error: data.error,
    };
  } catch {
    return { ok: false, error: "שגיאת תקשורת בעת פנייה לסורק." };
  }
}

export async function saveHandwritingAssociationApi(
  studentId: string,
  fullName: string,
): Promise<{
  ok: boolean;
  folderId?: string;
  files?: TranscriptionDriveFile[];
  folderMissing?: boolean;
  message?: string;
  error?: string;
  quotaExceeded?: boolean;
}> {
  try {
    const res = await fetch("/api/transcription/handwriting-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId, fullName }),
    });
    const data = await json<{
      ok?: boolean;
      folderId?: string;
      files?: TranscriptionDriveFile[];
      folderMissing?: boolean;
      message?: string;
      error?: string;
      quotaExceeded?: boolean;
    }>(res);
    return {
      ok: res.ok && data.ok === true,
      quotaExceeded: data.quotaExceeded,
      folderId: data.folderId,
      files: data.files ?? [],
      folderMissing: data.folderMissing,
      message: data.message,
      error: data.error,
    };
  } catch {
    return { ok: false, error: "שגיאת תקשורת בשמירת השיוך." };
  }
}

export async function fetchTranscriptionStatus(studentId: string): Promise<TranscriptionStatusItem[]> {
  try {
    const res = await fetch("/api/transcription/status?studentId=" + encodeURIComponent(studentId), { cache: "no-store" });
    if (!res.ok) return [];
    const data = await json<{ items?: TranscriptionStatusItem[] }>(res);
    return Array.isArray(data.items) ? data.items : [];
  } catch { return []; }
}
export async function browseTranscriptionFiles(
  studentId: string, kind: "audio" | "handwriting", drive?: string, relativePath = "",
): Promise<TranscriptionBrowseResult> {
  const params = new URLSearchParams({ studentId, kind });
  if (drive) params.set("drive", drive);
  if (relativePath) params.set("path", relativePath);
  const res = await fetch("/api/transcription/browse?" + params.toString(), { cache: "no-store" });
  const data = await json<TranscriptionBrowseResult>(res);
  if (!res.ok) throw new Error(data.error || "לא ניתן להציג את הקבצים בכונן.");
  return data;
}
export async function sendTranscriptionFiles(payload: {
  studentId: string; folderId: string; folderName: string; source?: "drive" | "local";
  kind: "audio" | "handwriting"; fileTokens: string[];
}): Promise<{ ok: boolean; requestId?: string; fileNames?: string[]; error?: string }> {
  try {
    const res = await fetch("/api/transcription/send", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    return await json(res);
  } catch { return { ok: false, error: "שגיאת תקשורת בעת שליחת הקבצים." }; }
}
export async function fetchTranscriptionSettingsApi(pin: string): Promise<{
  settings?: import("@/lib/types").TranscriptionSettings; error?: string;
}> {
  try {
    const res = await fetch("/api/transcription/settings", { headers: { "x-admin-pin": pin }, cache: "no-store" });
    return await json(res);
  } catch { return { error: "שגיאת תקשורת בטעינת הגדרות התמלול." }; }
}
export async function saveTranscriptionSettingsApi(
  pin: string, settings: import("@/lib/types").TranscriptionSettingsInput,
): Promise<{ ok: boolean; settings?: import("@/lib/types").TranscriptionSettings; error?: string }> {
  try {
    const res = await fetch("/api/transcription/settings", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, settings }),
    });
    return await json(res);
  } catch { return { ok: false, error: "שגיאת תקשורת בשמירת הגדרות התמלול." }; }
}

export async function testScanConnectionApi(pin: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/transcription/settings", {
      method: "POST",
      headers: { "x-admin-pin": pin },
      cache: "no-store",
    });
    return await json(res);
  } catch {
    return { ok: false, error: "לא ניתן להשלים את בדיקת החיבור." };
  }
}

export async function submitScannerFilesApi(
  studentId: string,
  pages: ScanPageSelection[],
  documentName: string,
  proofreadTargetFileId?: string,
): Promise<{ ok: boolean; requestId?: string; error?: string; scanOverageMonth?: string; fileCount?: number; purpose?: "initial" | "proofread"; targetFileName?: string; recipient?: string }> {
  try {
    const res = await fetch("/api/transcription/scan-submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId, pageSelections: pages, documentName, proofreadTargetFileId }),
      cache: "no-store",
    });
    const data = await json<{ ok?: boolean; requestId?: string; error?: string; scanOverageMonth?: string; fileCount?: number; purpose?: "initial" | "proofread"; targetFileName?: string; recipient?: string }>(res);
    return { ok: res.ok && data.ok === true, requestId: data.requestId, error: data.error, scanOverageMonth: data.scanOverageMonth, fileCount: data.fileCount, purpose: data.purpose, targetFileName: data.targetFileName, recipient: data.recipient };
  } catch {
    return { ok: false, error: "שגיאת תקשורת בעת שליחת הסריקה." };
  }
}

export interface DesktopScannerPage {
  name: string;
  mimeType: "image/jpeg" | "image/png";
  base64: string;
}

export async function stageScannedPagesApi(
  studentId: string,
  pages: DesktopScannerPage[],
  requestId: string,
): Promise<{ ok: boolean; requestId?: string; files?: TranscriptionDriveFile[]; studentName?: string; error?: string }> {
  try {
    const res = await fetch("/api/transcription/scan-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ studentId, pages, requestId, storage: "local" }),
      cache: "no-store",
    });
    const data = await json<{ ok?: boolean; requestId?: string; files?: TranscriptionDriveFile[]; studentName?: string; error?: string }>(res);
    return { ok: res.ok && data.ok === true, requestId: data.requestId, files: data.files ?? [], studentName: data.studentName, error: data.error };
  } catch {
    return { ok: false, error: "לא ניתן לשמור את עמודי הסריקה בתיקיית המיון בעמדה." };
  }
}

export async function discardStagedScanApi(studentId: string, files: TranscriptionDriveFile[]): Promise<void> {
  await fetch("/api/transcription/scan-upload", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ studentId, fileIds: files.map((file) => file.id) }),
    keepalive: true,
  }).catch(() => {});
}
