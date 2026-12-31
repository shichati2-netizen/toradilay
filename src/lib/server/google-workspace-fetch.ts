import { writeDiagnosticLog } from "./diagnostic-log";

const GOOGLE_WORKSPACE_ORIGINS = new Set([
  "https://oauth2.googleapis.com",
  "https://sheets.googleapis.com",
  "https://www.googleapis.com",
  "https://drive.googleapis.com",
  "https://drive.google.com",
  "https://drive.usercontent.google.com",
  "https://docs.google.com",
  "https://script.google.com",
  "https://script.googleusercontent.com",
]);

const CONNECTION_ERRORS = {
  token: "לא ניתן לאמת את חשבון השירות מול Google.",
  oauth: "לא ניתן להתחבר לחשבון Google.",
  sheets: "לא ניתן להתחבר לגיליון Google Sheets.",
  drive: "לא ניתן להתחבר ל-Google Drive.",
  script: "לא ניתן להתחבר ל־Apps Script מהעמדה.",
} as const;

const workspaceRuntime = globalThis as typeof globalThis & {
  __kitveiGoogleWorkspaceFetch?: (url: string, options: RequestInit) => Promise<Response>;
};

export async function fetchGoogleWorkspace(url: string, options: RequestInit, stage: keyof typeof CONNECTION_ERRORS) {
  const origin = new URL(url).origin;
  const desktopFetch = GOOGLE_WORKSPACE_ORIGINS.has(origin) ? workspaceRuntime.__kitveiGoogleWorkspaceFetch : undefined;
  try {
    return await (desktopFetch ?? fetch)(url, options);
  } catch (error) {
    const cause = error instanceof Error ? error.cause as { code?: unknown } | undefined : undefined;
    const code = typeof cause?.code === "string" && /^[A-Z0-9_]+$/.test(cause.code)
      ? cause.code
      : (error instanceof Error ? error.message.match(/net::ERR_[A-Z0-9_]+/)?.[0] : undefined);
    writeDiagnosticLog({
      event: "google-workspace.connection-failed",
      details: { stage, origin, transport: desktopFetch ? process.env.KITVEI_TAURI_LAUNCHER_PID ? "tauri-desktop" : "electron" : "node", code },
    });
    const connectionError = new Error(CONNECTION_ERRORS[stage] + " בדוק את חיבור הרשת בעמדה." + (code ? " (" + code + ")" : ""));
    const reason = options.signal?.aborted ? options.signal.reason : error;
    if (reason instanceof Error && ["TimeoutError", "AbortError"].includes(reason.name)) {
      connectionError.name = reason.name;
    }
    throw connectionError;
  }
}
