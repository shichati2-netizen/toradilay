import { fetchGoogleWorkspace } from "./google-workspace-fetch";
import { getStoredConfig } from "./settings";

export async function quotaScript<T>(action: string, payload: Record<string, unknown> = {}) {
  const { transcriptionAppsScriptUrl: url, transcriptionAppsScriptToken: token } = await getStoredConfig();
  if (!url || !token) return null;
  const response = await fetchGoogleWorkspace(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, action, token, metric: "characters", creditsSupported: true }),
    cache: "no-store",
    signal: AbortSignal.timeout(45_000),
  }, "script");
  const result = await response.json().catch(() => null) as (T & { ok?: boolean; error?: string; action?: string; metric?: string }) | null;
  if (result?.action === action) return null;
  if (!response.ok || result?.ok !== true) {
    throw new Error(result?.error || "דוח המכסות אינו זמין כעת.");
  }
  if (result.metric !== "characters") throw new Error("יש לעדכן את פריסת Apps Script למכסות תווים.");
  return result;
}
