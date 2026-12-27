import { quotaScript } from "./usage-quotas";

export async function syncHiSichosiMailSettings(enabled: boolean, email: string) {
  if (enabled && !email) throw new Error("יש לשמור קודם את כתובת המייל של היא שיחתי בהגדרות התמלול.");
  const result = await quotaScript<{ hiSichosiReady?: boolean }>("hi-sichosi-config", { enabled, email });
  if (result?.hiSichosiReady !== true) throw new Error("יש לעדכן את פריסת Apps Script להפעלת מסלול היא שיחתי.");
}
