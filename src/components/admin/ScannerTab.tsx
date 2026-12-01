"use client";

import { useEffect, useState } from "react";
import { RefreshCw, ScanLine } from "lucide-react";
import type { ScannerDevice } from "../ScannerHardwareDialog";
import { SectionCard } from "./ui";

export function ScannerTab({ selectedIds, onChange }: {
  selectedIds: string[];
  onChange: (ids: string[]) => void;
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

  const devices = result?.devices ?? [];
  const disconnectedIds = selectedIds.filter((id) => !devices.some((device) => device.id === id));

  return (
    <SectionCard title="בחירת סורקים לעמדה" icon={<ScanLine className="h-4 w-4 text-gold-400" />}
      hint="סמן סורק אחד או יותר. העמדה תשתמש בסורק הראשי כשהוא זמין. כשאין בחירה, ייבחר הסורק הראשון ש-Windows מזהה.">
      <div className="space-y-3">
        <button type="button" disabled={loading} onClick={() => setRefresh((revision) => revision + 1)}
          className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm text-white disabled:opacity-50">
          <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} /> {loading ? "מאתר סורקים…" : "רענן סורקים"}
        </button>
        {result?.error && <p role="alert" className="text-sm text-rose-200">{result.error}</p>}
        {!loading && !result?.error && !devices.length && <p className="text-sm text-slate-300">Windows לא זיהה סורקים מחוברים.</p>}
        {devices.map(({ id, name }) => (
          <div key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 px-3 py-2">
            <label className="flex items-center gap-2 text-sm text-white">
              <input type="checkbox" checked={selectedIds.includes(id)} onChange={(event) =>
                onChange(event.target.checked ? [...selectedIds, id] : selectedIds.filter((selected) => selected !== id))}
                className="accent-amber-400" />
              {name || "סורק ללא שם"}
            </label>
            {selectedIds[0] === id ? <span className="text-xs text-amber-200">סורק ראשי</span> : selectedIds.includes(id) && (
              <button type="button" onClick={() => onChange([id, ...selectedIds.filter((selected) => selected !== id)])}
                className="rounded bg-white/10 px-2 py-1 text-xs text-white">קבע כראשי</button>
            )}
          </div>
        ))}
        {!loading && !result?.error && disconnectedIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
            <span>סורקים שמורים שאינם זמינים כרגע ({disconnectedIds.length})</span>
            <button type="button" onClick={() => onChange(selectedIds.filter((id) => !disconnectedIds.includes(id)))}
              className="rounded bg-white/10 px-2 py-1 text-xs text-white">הסר מהבחירה</button>
          </div>
        )}
      </div>
    </SectionCard>
  );
}
