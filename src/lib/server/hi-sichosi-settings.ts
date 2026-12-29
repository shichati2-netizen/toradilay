import type { KioskConfig } from "@/lib/types";
import { quotaScript } from "./usage-quotas";

export function routesToHiSichosi(config: Pick<KioskConfig, "hiSichosiModelEnabled" | "hiSichosiOnly">, authorized: boolean) {
  return config.hiSichosiOnly || (config.hiSichosiModelEnabled && authorized);
}

export async function syncHiSichosiMailSettings(enabled: boolean, email: string, showReplyNotes: boolean) {
  if (enabled && !email) throw new Error("יש לשמור קודם את כתובת המייל של היא שיחתי בהגדרות התמלול.");
  const result = await quotaScript<{ hiSichosiReady?: boolean; hiSichosiReplyNotes?: boolean }>("hi-sichosi-config", { enabled, email, showReplyNotes });
  if (result?.hiSichosiReady !== true || (showReplyNotes && result.hiSichosiReplyNotes !== true)) throw new Error("יש לעדכן את פריסת Apps Script להפעלת מסלול היא שיחתי.");
}
