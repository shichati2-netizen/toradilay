"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  BarChart3,
  Bell,
  BookOpen,
  Check,
  Cloud,
  Delete,
  FileSpreadsheet,
  HardDrive,
  Loader2,
  Lock,
  Mic,
  Settings2,
  ScanLine,
  Sparkles,
  Terminal,
  X,
} from "lucide-react";
import type { GoogleAuthStatus, KioskConfig } from "@/lib/types";
import {
  adminLogin,
  fetchGoogleAuthStatus,
  fetchRegistrationStatus,
  managementHeaders,
  saveSettings,
} from "@/lib/client/api";
import { AccountsJournalTab } from "./AccountsJournalTab";
import { RegistrationTab } from "./RegistrationTab";
import { useFx } from "@/lib/client/fx";
import { playSound } from "@/lib/client/sound";
import { FxButton } from "../FxButton";
import { DriveTab, HandwritingFolderSettings } from "./DriveTab";
import { EffectsTab } from "./EffectsTab";
import { FeedbackTab } from "./FeedbackTab";
import { GeneralTab } from "./GeneralTab";
import { NedarimCreditSettings } from "./NedarimCreditSettings";
import { PortableUpdateFeedback, PortableUpdateNotice, usePortableUpdate } from "./PortableUpdateCard";
import { GoogleTab } from "./GoogleTab";
import { ScannerTab } from "./ScannerTab";
import { StationAlertsTab } from "./StationAlertsTab";
import { QuotaTab } from "./QuotaTab";
import { SetupTab } from "./SetupTab";
import { StationsTab } from "./StationsTab";
import { StatsTab } from "./StatsTab";
import { TranscriptionTab } from "./TranscriptionTab";
import { UiCopyTab } from "./UiCopyTab";
import { SettingsSaveContext, type BackgroundSettingsSave } from "./settings-save";
import type { ToastItem } from "../Toasts";

type TabId = "effects" | "drive" | "google" | "registration" | "transcription" | "handwriting" | "hi-sichosi" | "scanner" | "quotas" | "general" | "stats" | "setup" | "alerts" | "ui-copy" | "accounts-journal" | "stations" | "feedback";

const TABS: Array<{ id: TabId; label: string; icon: typeof Sparkles }> = [
  { id: "effects", label: "אפקטים ועיצוב", icon: Sparkles },
  { id: "drive", label: "כונן יעד ודיסק און קי", icon: HardDrive },
  { id: "google", label: "חשבון Google ודרייב", icon: Cloud },
  { id: "registration", label: "רשימת תלמידים", icon: FileSpreadsheet },
  { id: "transcription", label: "תמלול קולי", icon: Mic },
  { id: "handwriting", label: "כתב יד", icon: FileSpreadsheet },
  { id: "hi-sichosi", label: "היא שיחתי", icon: ScanLine },
  { id: "scanner", label: "סורקים", icon: ScanLine },
  { id: "quotas", label: "מכסות שימוש", icon: BarChart3 },
  { id: "accounts-journal", label: "יומן פעולות", icon: BookOpen },
  { id: "general", label: "כללי ומיתוג", icon: Settings2 },
  { id: "stats", label: "סטטיסטיקה ויומן", icon: BarChart3 },
  { id: "ui-copy", label: "נוסחי התוכנה", icon: FileSpreadsheet },
  { id: "stations", label: "ניהול עמדות", icon: HardDrive },
  { id: "alerts", label: "התראות", icon: Bell },
  { id: "feedback", label: "פניות", icon: BookOpen },
  { id: "setup", label: "עמדה ויציאה", icon: Terminal },
];

const TAB_GROUPS: Array<{ title: string; tabs: TabId[] }> = [
  { title: "תלמידים ושירות", tabs: ["registration", "feedback", "alerts"] },
  { title: "שימוש ודוחות", tabs: ["quotas", "accounts-journal", "stats"] },
  { title: "סריקה וקבצים", tabs: ["scanner", "handwriting", "hi-sichosi", "transcription", "drive"] },
  { title: "תצוגה והתנהגות", tabs: ["general", "effects", "ui-copy"] },
  { title: "חיבורים וניהול עמדות", tabs: ["google", "stations", "setup"] },
];
const STATION_TABS = new Set<TabId>(["registration", "feedback", "alerts", "quotas", "accounts-journal", "stats"]);

export function AdminPanel({
  open,
  station = false,
  config,
  onClose,
  onPreview,
  onSaved,
  onSaveNotification,
  onShutdown,
}: {
  open: boolean;
  station?: boolean;
  config: KioskConfig;
  onClose: () => void;
  /** תצוגה חיה של טיוטת ההגדרות (אפקטים), או null לחזרה להגדרות השמורות */
  onPreview: (c: KioskConfig | null) => void;
  onSaved: (c: KioskConfig) => void;
  onSaveNotification: (toast: Omit<ToastItem, "id">) => void;
  onShutdown: () => void;
}) {
  const { on } = useFx();
  const anim = on("pageTransitions");

  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const [alertCount, setAlertCount] = useState(0);
  const [feedbackCount, setFeedbackCount] = useState(0);
  const portableUpdate = usePortableUpdate(open && !station, station ? null : pin);

  const [tab, setTab] = useState<TabId>("general");
  const [draft, setDraft] = useState<KioskConfig>(config);
  const [newPin, setNewPin] = useState("");
  const [newStationPin, setNewStationPin] = useState("");
  // כתובת ה-Apps Script נשמרת בנפרד (לא נחשפת בהגדרות הציבוריות)
  const [webhookUrl, setWebhookUrl] = useState("");
  const [savedWebhookUrl, setSavedWebhookUrl] = useState("");
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [pendingSaves, setPendingSaves] = useState(0);
  const saving = pendingSaves > 0;
  const [savingSettings, setSavingSettings] = useState(false);
  const settingsSaveActive = useRef(false);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const runBackgroundSave: BackgroundSettingsSave = useCallback(async (successTitle, write, detail) => {
    setPendingSaves(count => count + 1);
    const job = saveQueue.current.then(write);
    saveQueue.current = job.then(() => undefined, () => undefined);
    try {
      const result = await job;
      if (successTitle) onSaveNotification({ type: "success", title: successTitle, message: detail?.(result) });
      return result;
    } catch (error) {
      onSaveNotification({
        type: "error",
        title: "השמירה נכשלה",
        message: error instanceof Error ? error.message : "הפעולה נכשלה.",
      });
      throw error;
    } finally {
      setPendingSaves(count => count - 1);
    }
  }, [onSaveNotification]);

  // איפוס בכל פתיחה
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setPinInput("");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setPinError(null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setPin(null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setTab(station ? "registration" : "general");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setDraft(config);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setNewPin("");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the PIN draft on open.
    setNewStationPin("");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setWebhookUrl("");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setSavedWebhookUrl("");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setGoogleEmail(null);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setSaved(false);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset admin dialog state on each open.
    setSaveError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !pin) return;
    const controller = new AbortController();
    let pending = false;
    async function refreshBadges() {
      if (!pin || pending) return;
      pending = true;
      const headers = managementHeaders(pin, station);
      const load = async (url: string, update: (data: Record<string, number>) => void) => {
        const response = await fetch(url, { headers, cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted) update(data);
      };
      try {
        await Promise.allSettled([
          load("/api/usage-quotas?view=payment-alerts&count=1", data => setAlertCount(data.alertCount ?? data.count ?? 0)),
          load("/api/feedback?view=count", data => setFeedbackCount(data.pendingCount ?? 0)),
        ]);
      } finally {
        pending = false;
      }
    }
    void refreshBadges();
    const timer = window.setInterval(() => void refreshBadges(), 30_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [open, pin, station]);

  // אחרי אימות: טעינת כתובת ה-Apps Script השמורה
  useEffect(() => {
    if (!pin || station) return;
    let cancelled = false;
    fetchRegistrationStatus(pin).then((s) => {
      if (cancelled || !s) return;
      const url = s.webhookUrl ?? "";
      setWebhookUrl(url);
      setSavedWebhookUrl(url);
      if (s.googleAccountEmail) setGoogleEmail(s.googleAccountEmail);
    });
    fetchGoogleAuthStatus(pin).then((g) => {
      if (cancelled || !g) return;
      setGoogleEmail(g.account?.email ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [pin, station]);

  // תצוגה חיה של הטיוטה
  useEffect(() => {
    if (open && pin && !station) onPreview(draft);
  }, [draft, open, pin, onPreview, station]);

  const update = useCallback(
    (patch: Partial<KioskConfig>) => setDraft((d) => ({ ...d, ...patch })),
    [],
  );

  const dirty = useMemo(
    () =>
      JSON.stringify(draft) !== JSON.stringify(config) ||
      newPin.length > 0 || newStationPin.length > 0 ||
      webhookUrl.trim() !== savedWebhookUrl,
    [draft, config, newPin, newStationPin, webhookUrl, savedWebhookUrl],
  );
  const pinInvalid = [newPin, newStationPin].some((value) => value.length > 0 && !/^\d{4,12}$/.test(value));
  const updateBlocked = dirty || saving;

  const close = useCallback(() => {
    onPreview(null);
    onClose();
  }, [onClose, onPreview]);

  const submitPin = useCallback(async () => {
    if (!pinInput || checking) return;
    setChecking(true);
    setPinError(null);
    const res = await adminLogin(pinInput, station);
    setChecking(false);
    if (res.ok) {
      playSound("found");
      setPin(pinInput);
    } else {
      playSound("error");
      setPinError(res.error ?? "קוד שגוי");
      setPinInput("");
    }
  }, [pinInput, checking, station]);

  const handleSave = async () => {
    if (!pin || pinInvalid || station || settingsSaveActive.current) return;
    settingsSaveActive.current = true;
    setSavingSettings(true);
    const submittedDraft = draft;
    setSaveError(null);
    setSaved(false);
    try {
      const nextConfig = await runBackgroundSave("הגדרות העמדה נשמרו", async () => {
        const result = await saveSettings(pin, draft, {
          newPin: newPin || undefined,
          newStationPin: newStationPin || undefined,
          sheetsWebhookUrl: webhookUrl.trim(),
        });
        if (!result.ok || !result.config) throw new Error(result.error ?? "השמירה נכשלה");
        if (result.syncWarning) setSaveError(result.syncWarning);
        return result.config;
      });
      playSound("success");
      if (newPin) setPin((current) => current === pin ? newPin : current);
      setNewPin(current => current === newPin ? "" : current);
      setNewStationPin(current => current === newStationPin ? "" : current);
      setSavedWebhookUrl(webhookUrl.trim());
      setDraft(current => current === submittedDraft ? nextConfig : current);
      setSaved(true);
      onSaved(nextConfig);
    } catch (error) {
      playSound("error");
      setSaveError(error instanceof Error ? error.message : "השמירה נכשלה");
    } finally {
      settingsSaveActive.current = false;
      setSavingSettings(false);
    }
  };

  // Esc לסגירה
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, close]);

  return (
    <SettingsSaveContext.Provider value={runBackgroundSave}>
    <AnimatePresence>
      {open && (
        <motion.div
          key="admin"
          className="fixed inset-0 z-[65] flex select-none items-center justify-center bg-navy-950/80 p-3 backdrop-blur-sm sm:p-5"
          initial={anim ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          exit={anim ? { opacity: 0 } : { opacity: 0, transition: { duration: 0 } }}
        >
          <motion.div
            className="panel-solid relative flex max-h-[94vh] w-full flex-col overflow-hidden shadow-2xl"
            style={{ maxWidth: pin ? "64rem" : "26rem", height: pin ? "min(780px, 94vh)" : "auto" }}
            initial={anim ? { opacity: 0, y: 40, scale: 0.95 } : false}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={anim ? { opacity: 0, y: 24, scale: 0.97 } : { opacity: 0, transition: { duration: 0 } }}
            transition={{ type: "spring", stiffness: 260, damping: 26 }}
          >
            {/* כותרת */}
            <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-gold-300 to-gold-600 text-navy-900">
                  <Lock className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-serif text-lg font-black text-white">{station ? "ניהול מנהל העמדה" : "ניהול העמדה"}</h3>
                  <p className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                    <span>{station ? "רשימת תלמידים, מכסות ונתוני שימוש" : pin ? "הגדרות, אפקטים וסטטיסטיקה" : "נדרש קוד מנהל"}</span>
                    {pin && googleEmail && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200" dir="ltr">
                        ● {googleEmail}
                      </span>
                    )}
                  </p>
                </div>
              </div>
              <FxButton variant="ghost" onClick={close} className="h-10 w-10 !rounded-xl" aria-label="סגירה">
                <X className="h-5 w-5" />
              </FxButton>
            </div>

            {!pin ? (
              <PinGate
                value={pinInput}
                onChange={setPinInput}
                error={pinError}
                checking={checking}
                onSubmit={submitPin}
              />
            ) : (
              <>
                {portableUpdate.availableVersion && !portableUpdate.busy && (
                  <PortableUpdateNotice update={portableUpdate} blocked={updateBlocked} />
                )}
                {tab !== "setup" && (portableUpdate.status || portableUpdate.error) && (
                  <div className="shrink-0 border-b border-white/10 px-5 pb-2">
                    <PortableUpdateFeedback update={portableUpdate} />
                  </div>
                )}
                <div className="flex min-h-0 flex-1 flex-col md:flex-row">
                  {/* תפריט צד */}
                  <nav aria-label="לשוניות הגדרות" className="flex min-h-0 shrink-0 gap-1.5 overflow-x-auto border-b border-white/10 p-2.5 md:w-56 md:flex-col md:overflow-x-hidden md:overflow-y-auto md:overscroll-y-contain md:border-b-0 md:border-l md:p-3">
                    {TAB_GROUPS.map(group => {
                      const tabs = group.tabs.flatMap(id => {
                        const tab = TABS.find(item => item.id === id);
                        return tab && (!station || STATION_TABS.has(id)) ? [tab] : [];
                      });
                      if (!tabs.length) return null;
                      return (
                        <div key={group.title} className="flex shrink-0 gap-1.5 border-e border-white/10 pe-1.5 md:flex-col md:border-e-0 md:border-b md:pb-2 md:pe-0">
                          <p className="hidden px-3 pt-1 text-xs font-bold text-slate-400 md:block">{group.title}</p>
                          {tabs.map(t => (
                          <button
                            key={t.id}
                            type="button"
                            aria-current={tab === t.id ? "page" : undefined}
                            onClick={() => {
                              playSound("click");
                              setTab(t.id);
                            }}
                            className={`flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl px-3.5 py-3 text-sm font-bold transition ${
                              tab === t.id
                                ? "bg-gradient-to-l from-gold-400/20 to-gold-400/5 text-gold-200 ring-1 ring-gold-400/40"
                                : "text-slate-300 hover:bg-white/[0.07]"
                            }`}
                          >
                            <t.icon className={`h-[18px] w-[18px] ${tab === t.id ? "text-gold-400" : "text-slate-400"}`} />
                            <span className="whitespace-nowrap md:whitespace-normal">{station && t.id === "stats" ? "נתוני שימוש" : t.label}</span>
                            {((t.id === "alerts" && alertCount > 0) || (t.id === "feedback" && feedbackCount > 0)) && (
                              <span aria-label={t.id === "alerts" ? `${alertCount} התראות שלא נקראו` : `${feedbackCount} פניות שלא נקראו`}
                                className="ms-auto grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-red-700 px-1.5 text-xs font-extrabold tabular-nums text-white"
                                dir="ltr">{t.id === "alerts" ? alertCount : feedbackCount}</span>
                            )}
                            {t.id === "google" && googleEmail && (
                              <span className="ms-auto h-2 w-2 rounded-full bg-emerald-400" title={`מחובר: ${googleEmail}`} />
                            )}
                          </button>
                          ))}
                        </div>
                      );
                    })}
                  </nav>

                  {/* תוכן */}
                  <div className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 sm:p-5">
                    {!station && tab === "effects" && (
                      <EffectsTab
                        effects={draft.effects}
                        onChange={(effects) => update({ effects })}
                        transparentStartupLogo={draft.transparentStartupLogo}
                        onTransparentStartupLogoChange={(transparentStartupLogo) => update({ transparentStartupLogo })}
                      />
                    )}
                    {!station && tab === "drive" && <DriveTab draft={draft} update={update} />}
                    {!station && tab === "google" && (
                      <GoogleTab
                        draft={draft}
                        update={update}
                        pin={pin}
                        onGoogleStatusChange={(g: GoogleAuthStatus | null) =>
                          setGoogleEmail(g?.account?.email ?? null)
                        }
                      />
                    )}
                    {tab === "registration" && pin && (
                      <RegistrationTab draft={draft} update={update} pin={pin} station={station} />
                    )}
                    {!station && tab === "handwriting" && <div className="mb-4"><HandwritingFolderSettings draft={draft} update={update} /></div>}
                    {!station && pin && (tab === "transcription" || tab === "handwriting" || tab === "hi-sichosi") && (
                      <TranscriptionTab pin={pin} section={tab === "transcription" ? "audio" : tab} draft={draft} updateKiosk={update} />
                    )}
                    {!station && tab === "scanner" && (
                      <ScannerTab
                        selectedIds={draft.scannerDeviceIds}
                        displayNames={draft.scannerDisplayNames}
                        newScanEnabled={draft.scannerNewEnabled}
                        fastMode={draft.scannerFastMode}
                        machineEnabled={draft.scannerMachineEnabled}
                        machineProfiles={draft.scannerMachineProfiles}
                        activeMachineId={draft.scannerMachineActiveId}
                        onMachineEnabled={(scannerMachineEnabled) => update({ scannerMachineEnabled })}
                        onMachineProfiles={(scannerMachineProfiles, scannerMachineActiveId) => update({ scannerMachineProfiles, scannerMachineActiveId })}
                        onFastModeChange={(scannerFastMode) => update({ scannerFastMode })}
                        onNewScanChange={(scannerNewEnabled) => update({ scannerNewEnabled })}
                        onChange={(scannerDeviceIds) => update({ scannerDeviceIds })}
                        onDisplayNamesChange={(scannerDisplayNames) => update({ scannerDisplayNames })}
                      />
                    )}
                    {tab === "feedback" && pin && <FeedbackTab pin={pin} station={station} onCount={setFeedbackCount} />}
                    {tab === "quotas" && pin && <QuotaTab pin={pin} station={station} />}
                    {tab === "accounts-journal" && pin && <AccountsJournalTab pin={pin} station={station} />}
                    {!station && tab === "general" && (
                      <>
                        <GeneralTab draft={draft} update={update} newPin={newPin} setNewPin={setNewPin} newStationPin={newStationPin} setNewStationPin={setNewStationPin} />
                        {pin && <div className="mt-4"><NedarimCreditSettings pin={pin} /></div>}
                      </>
                    )}
                    {tab === "stats" && <StatsTab pin={pin} usageOnly={station} />}
                    {tab === "alerts" && <StationAlertsTab pin={pin} station={station} onAlertCount={setAlertCount} />}
                    {!station && tab === "ui-copy" && pin && <UiCopyTab pin={pin} />}
                    {!station && tab === "stations" && pin && <StationsTab pin={pin} />}
                    {!station && tab === "setup" && <SetupTab update={portableUpdate} updateBlocked={updateBlocked} onShutdown={onShutdown} />}
                  </div>
                </div>

                {/* שורת שמירה */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-navy-950/50 px-5 py-3">
                  <div className="text-xs">
                    {saving ? (
                      <span role="status" className="text-slate-200">העדכונים מתבצעים ברקע. אפשר להמשיך לעבוד.</span>
                    ) : saveError ? (
                      <span className="font-bold text-red-300">{saveError}</span>
                    ) : dirty ? (
                      <span className="flex items-center gap-1.5 font-medium text-amber-300">
                        <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
                        יש שינויים שלא נשמרו
                      </span>
                    ) : (
                      <span className="text-slate-500">כל השינויים נשמרו</span>
                    )}
                  </div>
                  <div className="flex gap-2.5">
                    <FxButton variant="ghost" onClick={close} className="h-11 px-5 text-sm">
                      {!station && dirty && !saving ? "ביטול" : "סגירה"}
                    </FxButton>
                    {!station && (
                    <FxButton
                      variant="gold"
                      onClick={handleSave}
                      disabled={!dirty || pinInvalid}
                      aria-busy={savingSettings}
                      className="h-11 min-w-[9rem] px-6 text-sm"
                    >
                      {savingSettings ? (
                        <Loader2 className="keep-anim h-4 w-4 animate-spin" />
                      ) : saved ? (
                        <Check className="h-4 w-4" />
                      ) : null}
                      {savingSettings ? "השמירה ברקע" : saved && !dirty ? "נשמר!" : "שמירת שינויים"}
                    </FxButton>
                    )}
                  </div>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
    </SettingsSaveContext.Provider>
  );
}

function PinGate({
  value,
  onChange,
  error,
  checking,
  onSubmit,
}: {
  value: string;
  onChange: (v: string) => void;
  error: string | null;
  checking: boolean;
  onSubmit: () => void;
}) {
  const add = (d: string) => {
    if (value.length < 12) onChange(value + d);
  };

  return (
    <form
      className="flex flex-col items-center gap-4 p-6"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <input
        autoFocus
        type="password"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 12))}
        placeholder="• • • • • • • • •"
        aria-label="קוד מנהל"
        className={`h-14 w-full rounded-2xl border bg-navy-950/60 text-center font-mono text-2xl tracking-[0.5em] text-white placeholder-slate-600 outline-none transition focus:ring-2 ${
          error
            ? "shake border-red-400/70 focus:ring-red-400/30"
            : "border-white/15 focus:border-gold-400 focus:ring-gold-400/25"
        }`}
      />
      <div className="h-4 text-xs font-bold text-red-300" role="alert">
        {error}
      </div>

      <div className="grid w-full grid-cols-3 gap-2" dir="ltr">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
          <FxButton key={d} variant="key" sound="key" onMouseDown={(e) => e.preventDefault()} onClick={() => add(d)} className="h-12 font-mono text-xl">
            {d}
          </FxButton>
        ))}
        <FxButton variant="ghost" sound="clear" onMouseDown={(e) => e.preventDefault()} onClick={() => onChange("")} className="h-12 text-xs">
          איפוס
        </FxButton>
        <FxButton variant="key" sound="key" onMouseDown={(e) => e.preventDefault()} onClick={() => add("0")} className="h-12 font-mono text-xl">
          0
        </FxButton>
        <FxButton variant="ghost" sound="delete" onMouseDown={(e) => e.preventDefault()} onClick={() => onChange(value.slice(0, -1))} className="h-12">
          <Delete className="h-5 w-5" />
        </FxButton>
      </div>

      <FxButton type="submit" variant="gold" sound="none" disabled={!value || checking} className="h-12 w-full text-base">
        {checking ? <Loader2 className="keep-anim h-5 w-5 animate-spin" /> : null}
        כניסה
      </FxButton>
    </form>
  );
}
