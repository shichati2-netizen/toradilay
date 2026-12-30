"use client";

import { useEffect, useState } from "react";
import { RefreshCw, ScanLine } from "lucide-react";
import type { ScannerMachineProfile } from "@/lib/types";
import type { ScannerDevice } from "../ScannerHardwareDialog";
import { SectionCard } from "./ui";

export function ScannerTab({
  selectedIds, displayNames, newScanEnabled, fastMode, onFastModeChange,
  onChange, onDisplayNamesChange, onNewScanChange, machineEnabled, machineProfiles, activeMachineId, onMachineEnabled, onMachineProfiles,
}: {
  selectedIds: string[];
  displayNames: Record<string, string>;
  newScanEnabled: boolean;
  fastMode: boolean;
  onFastModeChange: (enabled: boolean) => void;
  machineEnabled: boolean;
  machineProfiles: ScannerMachineProfile[];
  activeMachineId: string;
  onMachineEnabled: (enabled: boolean) => void;
  onMachineProfiles: (profiles: ScannerMachineProfile[], activeId: string) => void;
  onNewScanChange: (enabled: boolean) => void;
  onChange: (ids: string[]) => void;
  onDisplayNamesChange: (names: Record<string, string>) => void;
}) {
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<{ revision: number; devices: ScannerDevice[]; error?: string }>();
  const loading = result?.revision !== refresh;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await window.toradeliaDesktop?.listScanners();
        if (!response?.ok) throw new Error(response?.error || "איתור סורקים זמין באפליקציית Windows.");
        if (active) setResult({ revision: refresh, devices: response.devices });
      } catch (error) {
        if (active) setResult({ revision: refresh, devices: [], error: error instanceof Error ? error.message : "איתור הסורקים נכשל." });
      }
    }
    void load();
    return () => { active = false; };
  }, [refresh]);

  const [editMachineId, setEditMachineId] = useState(activeMachineId);
  const selectedMachine = machineProfiles.find(profile => profile.id === editMachineId) ?? machineProfiles[0];
  const sameInbox = selectedMachine && selectedMachine.inbox.trim() && machineProfiles.some(profile =>
    profile.id !== selectedMachine.id && profile.inbox.trim().replaceAll("/", "\\").toLowerCase() ===
      selectedMachine.inbox.trim().replaceAll("/", "\\").toLowerCase());
  const machineInputClass = "mt-1 w-full rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2";
  function updateMachine(patch: Partial<Omit<ScannerMachineProfile, "id">>) {
    if (!selectedMachine) return;
    onMachineProfiles(machineProfiles.map(profile => profile.id === selectedMachine.id ? { ...profile, ...patch } : profile), activeMachineId);
  }

  const devices = result?.devices ?? [];
  const scannerRows = devices.map((device) => ({ ...device, detected: true }));
  if (!loading && !result?.error) {
    for (const [index, id] of selectedIds.entries()) {
      if (!devices.some((device) => device.id === id)) {
        scannerRows.push({ id, name: `סורק ${index + 1} (לא זמין)`, detected: false });
      }
    }
  }

  return (
    <SectionCard title="בחירת סורקים לעמדה" icon={<ScanLine className="h-4 w-4 text-gold-400" />}
      hint="סמן את הסורקים שיוצגו בחלון הסריקה ותן להם שמות לפי הצורך. הסורק הראשי נבחר מראש כשהוא זמין. כשאין סורקים מוגדרים, העמדה משתמשת בסורק הראשון ש-Windows מזהה.">
      <div className="space-y-3">
        <fieldset className="space-y-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-white">
          <legend className="px-1">פעולות סריקה</legend>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={newScanEnabled} onChange={(event) => onNewScanChange(event.target.checked)} className="accent-amber-400" />
            אפשר סריקה חדשה
          </label>
          <p className="text-xs text-slate-400">אפשרות מושבתת נשארת גלויה בתפריט הסריקה של התלמיד.</p>
        </fieldset>
        <label className="block space-y-1 rounded-lg border border-white/10 px-3 py-2 text-sm text-white">
          <span className="flex items-center gap-2">
            <input type="checkbox" checked={fastMode} onChange={(event) => onFastModeChange(event.target.checked)} className="accent-amber-400" />
            סריקה מהירה — תמונות קלות יותר
          </span>
          <span className="block text-xs text-slate-400">
            מקטין תמונות גדולות כדי לקצר את העיבוד והטעינה למסך. מומלץ להשאיר כבוי כשנדרשת חדות מרבית.
          </span>
        </label>
        <fieldset className="space-y-2 rounded-lg border border-white/10 px-3 py-2 text-sm text-white">
          <legend className="px-1">סריקה מכפתור המכונה</legend>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={machineEnabled} onChange={event => onMachineEnabled(event.target.checked)} className="accent-amber-400" />
            אפשר קליטת PDF מהמכונה
          </label>
          {machineEnabled && <div className="space-y-3">
            <label className="block">מכונה פעילה בעמדה
              <select className={machineInputClass} value={activeMachineId} onChange={event => {
                setEditMachineId(event.target.value);
                onMachineProfiles(machineProfiles, event.target.value);
              }}>
                {!machineProfiles.length && <option value="">טרם הוגדרה מכונה</option>}
                {machineProfiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name || "מכונה ללא שם"}</option>)}
              </select>
            </label>
            {selectedMachine && <>
              <label className="block">מכונה לעריכה
                <select className={machineInputClass} value={selectedMachine.id} onChange={event => setEditMachineId(event.target.value)}>
                  {machineProfiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name || "מכונה ללא שם"}</option>)}
                </select>
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                <label>שם מכונה
                  <input className={machineInputClass} value={selectedMachine.name} maxLength={100} onChange={event => updateMachine({ name: event.target.value })} />
                </label>
                <label>כתובת IP של המכונה (לזיהוי)
                  <input className={machineInputClass} dir="ltr" value={selectedMachine.ip} maxLength={80} onChange={event => updateMachine({ ip: event.target.value })} />
                </label>
              </div>
              <label className="block">תיקיית קליטה מקומית
                <input className={machineInputClass} dir="ltr" value={selectedMachine.inbox} maxLength={400}
                  onChange={event => updateMachine({ inbox: event.target.value })} />
              </label>
              {sameInbox && <p className="text-xs text-amber-200">המכונות חולקות תיקיית קליטה. בזמן קליטה שלח קבצים רק מהמכונה שנבחרה.</p>}
            </>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-navy px-3 py-2" disabled={machineProfiles.length >= 16} onClick={() => {
                const id = crypto.randomUUID();
                onMachineProfiles([...machineProfiles, { id, name: "מכונה חדשה", ip: "", inbox: "" }], activeMachineId || id);
                setEditMachineId(id);
              }}>הוסף מכונה</button>
              {selectedMachine && <button type="button" className="btn btn-ghost px-3 py-2" onClick={() => {
                const remaining = machineProfiles.filter(profile => profile.id !== selectedMachine.id);
                onMachineProfiles(remaining, activeMachineId === selectedMachine.id ? remaining[0]?.id ?? "" : activeMachineId);
                setEditMachineId(remaining[0]?.id ?? "");
              }}>מחק מכונה</button>}
            </div>
          </div>}
        </fieldset>
        <button type="button" disabled={loading} onClick={() => setRefresh((revision) => revision + 1)}
          className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm text-white disabled:opacity-50">
          <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> {loading ? "מאתר סורקים…" : "רענן סורקים"}
        </button>
        {result?.error && <p role="alert" className="text-sm text-rose-200">{result.error}</p>}
        {!loading && !result?.error && !devices.length && <p className="text-sm text-slate-300">Windows לא זיהה סורקים מחוברים.</p>}
        {scannerRows.map(({ id, name, detected }) => {
          const selected = selectedIds.includes(id);
          const deviceName = name || "סורק ללא שם";
          return (
            <div key={id} className="space-y-2 rounded-lg border border-white/10 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-sm text-white">
                  <input type="checkbox" checked={selected} onChange={(event) =>
                    onChange(event.target.checked ? [...selectedIds, id] : selectedIds.filter((selectedId) => selectedId !== id))}
                    className="accent-amber-400" />
                  {deviceName}
                </label>
                {selectedIds[0] === id ? <span className="text-xs text-amber-200">סורק ראשי</span> : selected && detected && (
                  <button type="button" onClick={() => onChange([id, ...selectedIds.filter((selectedId) => selectedId !== id)])}
                    className="rounded bg-white/10 px-2 py-1 text-xs text-white">קבע כראשי</button>
                )}
              </div>
              {selected && (
                <label className="block text-sm text-slate-300">
                  שם תצוגה בחלון הסריקה
                  <input type="text" maxLength={120} value={displayNames[id] ?? ""} placeholder={deviceName}
                    aria-label={`שם תצוגה עבור ${deviceName}`}
                    onChange={(event) => onDisplayNamesChange({ ...displayNames, [id]: event.target.value })}
                    className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-white placeholder:text-slate-500" />
                </label>
              )}
            </div>
          );
        })}
      </div>
    </SectionCard>
  );
}
