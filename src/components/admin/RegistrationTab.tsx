"use client";

import { useState, type FormEvent } from "react";
import { FileSpreadsheet, Loader2, UserPlus } from "lucide-react";
import type { KioskConfig } from "@/lib/types";
import { addStudentMappingApi } from "@/lib/client/api";
import { useBackgroundSettingsSave } from "./settings-save";
import { Field, SectionCard, ToggleRow, inputClass } from "./ui";

export function RegistrationTab({
  draft,
  update,
  pin,
}: {
  draft: KioskConfig;
  update: (patch: Partial<KioskConfig>) => void;
  pin: string;
}) {
  const runSave = useBackgroundSettingsSave();
  const [idNumber, setIdNumber] = useState("");
  const [fullName, setFullName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function addStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await runSave("מיפוי התלמיד אומת ב-Google Sheets", async () => {
        const result = await addStudentMappingApi(pin, idNumber, fullName);
        if (!result.success) throw new Error(result.error || "הוספת התלמיד נכשלה.");
        return result;
      });
      setMessage(result.alreadyExists ? "התלמיד כבר רשום עם אותו שם." : "התלמיד נוסף לגיליון המיפוי.");
      setIdNumber("");
      setFullName("");
    } catch (error) {
      setError(error instanceof Error ? error.message : "הוספת התלמיד נכשלה.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <ToggleRow
        title="הגבלת הכניסה לעמדה לתעודות זהות מורשות"
        description='כשהמתג מופעל, הכניסה אפשרית רק לתלמידים ששמם ותעודת הזהות שלהם מופיעים בלשונית "מיפוי תמלול כתב יד". כשהוא כבוי, תלמיד יכול לשייך את שמו לתיקיית כתב היד. לחץ על שמירת ההגדרות כדי להחיל את השינוי.'
        checked={draft.studentLoginRestricted}
        onChange={(studentLoginRestricted) => update({ studentLoginRestricted })}
      />

      <SectionCard
        title="הוספת תלמיד לגיליון המיפוי"
        icon={<FileSpreadsheet className="h-4 w-4 text-emerald-400" />}
        hint='התלמיד יתווסף ללשונית "מיפוי תמלול כתב יד" בגיליון Google Sheets שמוגדר בעמדה. הזן את השם המלא כפי שהוא מופיע בתיקיית התלמיד ב־Drive.'
      >
        <form className="space-y-3" onSubmit={addStudent}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="תעודת זהות">
              <input className={inputClass} dir="ltr" inputMode="numeric" pattern="[0-9]{9}" maxLength={9}
                autoComplete="off" required disabled={saving} value={idNumber}
                onChange={(event) => setIdNumber(event.target.value.replace(/\D/g, ""))} />
            </Field>
            <Field label="שם מלא">
              <input className={inputClass} maxLength={120} autoComplete="off" required disabled={saving}
                value={fullName} onChange={(event) => setFullName(event.target.value)} />
            </Field>
          </div>
          <button type="submit" disabled={saving || idNumber.length !== 9 || !fullName.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-400/15 px-4 py-2 text-sm font-bold text-emerald-100 hover:bg-emerald-400/25 disabled:opacity-50">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            {saving ? "שומר בגיליון" : "הוסף תלמיד"}
          </button>
          {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
          {message && <p role="status" className="text-sm text-emerald-200">{message}</p>}
        </form>
      </SectionCard>
    </div>
  );
}
