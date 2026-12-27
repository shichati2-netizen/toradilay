"use client";

import { useEffect, useState, type FormEvent } from "react";
import { FileSpreadsheet, Loader2, UserPlus } from "lucide-react";
import type { KioskConfig, RegisteredStudent } from "@/lib/types";
import { addStudentMappingApi, deleteRegisteredStudentApi, fetchRegisteredStudents, updateRegisteredStudent } from "@/lib/client/api";
import { useBackgroundSettingsSave } from "./settings-save";
import { Field, SectionCard, ToggleRow, inputClass } from "./ui";

export function RegistrationTab({
  draft,
  update,
  pin,
  station = false,
}: {
  draft: KioskConfig;
  update: (patch: Partial<KioskConfig>) => void;
  pin: string;
  station?: boolean;
}) {
  const runSave = useBackgroundSettingsSave();
  const [idNumber, setIdNumber] = useState("");
  const [fullName, setFullName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [students, setStudents] = useState<RegisteredStudent[] | null>(null);
  const [listError, setListError] = useState("");
  const [query, setQuery] = useState("");
  const [deleting, setDeleting] = useState<RegisteredStudent | null>(null);
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<{ previous: RegisteredStudent; student: RegisteredStudent } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchRegisteredStudents(pin, station, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (!result.students) throw new Error(result.error || "טעינת רשימת התלמידים נכשלה.");
      setStudents(result.students);
      setListError("");
    }).catch((error) => {
      if (!controller.signal.aborted) setListError(error.message || "טעינת רשימת התלמידים נכשלה.");
    });
    return () => controller.abort();
  }, [pin, station, revision]);

  function refresh() {
    setListError("");
    setStudents(null);
    setRevision((value) => value + 1);
  }

  async function updateStudent(previous: RegisteredStudent, student: RegisteredStudent) {
    setError("");
    setMessage("");
    try {
      const message = previous.blocked === student.blocked ? "פרטי התלמיד עודכנו"
        : student.blocked ? "שליחת סריקות והגהות נחסמה לתלמיד" : "חסימת התלמיד הוסרה";
      await runSave(message, async () => {
        const result = await updateRegisteredStudent(pin, station, previous, student);
        if (!result.success) throw new Error(result.error || "עדכון התלמיד נכשל.");
      });
      setEditing(null);
      setMessage(message);
      refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "עדכון התלמיד נכשל.");
    }
  }

  async function removeStudent(student: RegisteredStudent) {
    setError("");
    setMessage("");
    try {
      await runSave("התלמיד הוסר מרשימת התלמידים", async () => {
        const result = await deleteRegisteredStudentApi(pin, station, student);
        if (!result.success) throw new Error(result.error || "מחיקת התלמיד נכשלה.");
      });
      setDeleting(null);
      setEditing(null);
      setMessage("התלמיד הוסר מרשימת התלמידים.");
      refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "מחיקת התלמיד נכשלה.");
    }
  }

  const search = query.trim().toLowerCase();
  const visibleStudents = students?.filter((student) =>
    student.id.includes(search) || student.fullName.toLowerCase().includes(search)) ?? [];

  async function addStudent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await runSave("מיפוי התלמיד אומת ב-Google Sheets", async () => {
        const result = await addStudentMappingApi(pin, idNumber, fullName, station);
        if (!result.success) throw new Error(result.error || "הוספת התלמיד נכשלה.");
        return result;
      });
      setMessage(result.alreadyExists ? "התלמיד כבר רשום עם אותו שם." : "התלמיד נוסף לגיליון המיפוי.");
      setIdNumber("");
      setFullName("");
      refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "הוספת התלמיד נכשלה.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {!station && <ToggleRow
        title="הגבלת הכניסה לעמדה לתעודות זהות מורשות"
        description='כשהמתג מופעל, הכניסה אפשרית רק לתלמידים ששמם ותעודת הזהות שלהם מופיעים בלשונית "מיפוי תמלול כתב יד". כשהוא כבוי, תלמיד יכול לשייך את שמו לתיקיית כתב היד. לחץ על שמירת ההגדרות כדי להחיל את השינוי.'
        checked={draft.studentLoginRestricted}
        onChange={(studentLoginRestricted) => update({ studentLoginRestricted })}
      />}

      <SectionCard
        title="הוספת תלמיד"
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
        </form>
      </SectionCard>
      <SectionCard title="רשימת התלמידים" icon={<FileSpreadsheet className="h-4 w-4 text-emerald-400" />}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input aria-label="חיפוש תלמיד" placeholder="חיפוש לפי שם או תעודת זהות" className={inputClass + " flex-1"}
            value={query} onChange={(event) => setQuery(event.target.value)} />
          <button type="button" onClick={refresh} className="rounded-lg border border-white/15 px-3 py-2 text-sm text-slate-200">
            רענן רשימה
          </button>
        </div>
        {listError && <p role="alert" className="text-sm text-red-200">{listError}</p>}
        {!students && !listError && <p role="status" className="text-sm text-slate-300">טוען תלמידים…</p>}
        {error && <p role="alert" className="mb-3 text-sm text-red-200">{error}</p>}
        {message && <p role="status" className="mb-3 text-sm text-emerald-200">{message}</p>}
        {students && (
          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full min-w-[28rem] text-right text-sm">
              <thead className="bg-white/[0.07] text-gold-200">
                <tr>{["שם מלא", "תעודת זהות", "שליחת סריקות והגהות", "היא שיחתי", "פעולות"].map((label) =>
                  <th scope="col" key={label} className="px-3 py-2.5">{label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-white/10 text-slate-100">
                {visibleStudents.map((student, index) => (
                  <tr key={student.id + ":" + index} className="even:bg-white/[0.025]">
                    <td className="px-3 py-2.5 font-medium">{student.fullName || "חסר שם"}</td>
                    <td className="px-3 py-2.5"><bdi className="font-mono">{student.id}</bdi></td>
                    <td className="px-3 py-2.5">
                      <span className={student.blocked ? "text-red-300" : "text-emerald-300"}>{student.blocked ? "השליחה חסומה" : "מותרת"}</span>
                    </td>
                    <td className="px-3 py-2.5">{student.hiSichosiAllowed ? "מאושר" : "כבוי"}</td>
                    <td className="space-x-3 space-x-reverse px-3 py-2.5">
                      <button type="button" className="font-bold text-sky-200 hover:underline"
                        onClick={() => { setEditing({ previous: student, student }); setDeleting(null); setError(""); setMessage(""); }}>עריכה</button>
                      <button type="button" className="font-bold text-amber-200 hover:underline"
                        onClick={() => void updateStudent(student, { ...student, blocked: !student.blocked })}>
                        {student.blocked ? "בטל חסימה" : "חסום שליחה"}
                      </button>
                      <button type="button" className="font-bold text-red-200 hover:underline"
                        onClick={() => { setDeleting(student); setEditing(null); setError(""); }}>מחיקה</button>
                    </td>
                  </tr>
                ))}
                {!visibleStudents.length && <tr><td colSpan={5} className="px-3 py-4 text-slate-400">אין תלמידים להצגה.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        {deleting && (
          <div role="alert" className="mt-4 space-y-3 rounded-xl border border-red-400/30 p-3 text-sm">
            <p>להסיר את {deleting.fullName || "התלמיד"} (<bdi>{deleting.id}</bdi>) מגיליון המיפוי?</p>
            <p className="text-slate-300">המחיקה מסירה את השיוך. היסטוריית השימוש והקבצים נשמרים.</p>
            <div className="flex gap-3">
              <button type="button" onClick={() => void removeStudent(deleting)}
                className="rounded-lg bg-red-500/20 px-3 py-2 font-bold text-red-100">אשר מחיקה</button>
              <button type="button" onClick={() => setDeleting(null)} className="px-3 py-2 text-slate-300">ביטול</button>
            </div>
          </div>
        )}
        {editing && (
          <form className="mt-4 space-y-3 rounded-xl border border-gold-400/25 p-3"
            onSubmit={(event) => { event.preventDefault(); void updateStudent(editing.previous, editing.student); }}>
            <h5 className="text-sm font-bold text-white">עריכת תלמיד</h5>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="שם מלא">
                <input className={inputClass} autoFocus required maxLength={120} value={editing.student.fullName}
                  onChange={(event) => setEditing({ ...editing, student: { ...editing.student, fullName: event.target.value } })} />
              </Field>
              <Field label="תעודת זהות">
                <input className={inputClass} required dir="ltr" inputMode="numeric" pattern="[0-9]{9}" maxLength={9}
                  value={editing.student.id}
                  onChange={(event) => setEditing({ ...editing, student: { ...editing.student, id: event.target.value.replace(/\D/g, "") } })} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={editing.student.hiSichosiAllowed === true}
                onChange={event => setEditing({ ...editing, student: { ...editing.student, hiSichosiAllowed: event.target.checked } })} />
              אפשר לבחור במודל היא שיחתי
            </label>
            <div className="flex gap-3 text-sm">
              <button type="submit" className="rounded-lg bg-gold-400/15 px-3 py-2 font-bold text-gold-100">שמור פרטים</button>
              <button type="button" className="px-3 py-2 text-slate-300" onClick={() => setEditing(null)}>ביטול</button>
            </div>
          </form>
        )}
      </SectionCard>
    </div>
  );
}
