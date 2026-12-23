"use client";

import { useState } from "react";
import { CheckCircle2, FileText, Plus, ScanLine, X } from "lucide-react";

const button = "min-h-11 rounded-lg border border-[#ba996a] px-4 py-2 text-sm font-semibold leading-snug text-[#432e19] hover:bg-[#f2e2c4]";
const primary = button + " bg-[#ebc786] ring-2 ring-[#99703a] ring-offset-2 ring-offset-[#fff7e9] disabled:opacity-50";
const stages = [
  { title: "אפשרויות סריקה", hint: "בחר סריקה חדשה כדי לשלוח כתבים לתמלול." },
  { title: "הגדרות סריקה", hint: "בחר את צדדי הדף, ואז לחץ על ״סרוק כעת״. בתרגול יופיעו דפי דוגמה." },
  { title: "בדיקת עמודי הסריקה", hint: "בדוק את סדר הדפים. אפשר להזיז דף, להסיר אותו או לסרוק דפים נוספים." },
  { title: "בחירת שם המסמך", hint: "תן למסמך שם שקל לזהות אחר כך בתיקייה." },
  { title: "התרגול הושלם", hint: "כך נראה סוף התהליך. אפשר לחזור למסך המסמכים או לבחור נושא נוסף בסייר." },
];

export function StudentScanPractice({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const [stage, setStage] = useState(0);
  const [duplex, setDuplex] = useState(false);
  const [pages, setPages] = useState<number[]>([]);
  const [nextPage, setNextPage] = useState(1);
  const [name, setName] = useState("מסמך לתרגול");
  const info = stages[stage];

  function scanDemo() {
    const count = duplex ? 2 : 1;
    setPages(current => [...current, ...Array.from({ length: count }, (_, index) => nextPage + index)]);
    setNextPage(nextPage + count);
    setStage(2);
  }

  return <section dir="rtl" className="mx-auto flex min-h-[25rem] w-full max-w-2xl flex-col text-[#382717]">
    <header className="flex flex-wrap items-start gap-3 border-b border-[#dbc6a2] pb-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#f0d9ab]"><ScanLine className="size-5" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold text-[#735126]">תרגול שליחת כתבים · שלב {stage + 1} מתוך {stages.length}</p>
        <h2 className="mt-1 text-xl font-extrabold" aria-live="polite">{info.title}</h2>
      </div>
      <button aria-label="סגור את הסייר" type="button" className="rounded-md p-2 hover:bg-[#f2e2c4]" onClick={onClose}><X className="size-5" /></button>
    </header>
    <p className="my-4 text-sm leading-relaxed">{info.hint}</p>
    <div className="flex flex-1 flex-col gap-4">
      {stage === 0 && <button type="button" className={primary + " self-start"} onClick={() => setStage(1)}>סריקה חדשה</button>}
      {stage === 1 && <>
        <fieldset className="grid gap-2 rounded-lg border border-[#dbc6a2] p-3">
          <legend className="px-1 text-sm font-bold">צדדי הסריקה</legend>
          <label className="flex items-center gap-2"><input type="radio" name="demo-sides" checked={!duplex} onChange={() => setDuplex(false)} /> צד אחד</label>
          <label className="flex items-center gap-2"><input type="radio" name="demo-sides" checked={duplex} onChange={() => setDuplex(true)} /> דו־צדדי</label>
        </fieldset>
        <button type="button" className={primary + " self-start"} onClick={scanDemo}>סרוק כעת</button>
      </>}
      {stage === 2 && <>
        <ul className="grid max-h-72 grid-cols-2 gap-3 overflow-auto sm:grid-cols-3" aria-label="עמודי הדוגמה">
          {pages.map((page, index) => <li key={page} className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-lg border border-[#dbc6a2] bg-[#fffdf8] p-2 text-sm">
            <FileText className="size-7 text-[#8d642e]" aria-hidden="true" />
            <span>דף דוגמה {page}</span>
            <div className="flex flex-wrap justify-center gap-2 text-xs">
              {index > 0 && <button type="button" className="underline" onClick={() => setPages(current => {
                const ordered = [...current];
                [ordered[index - 1], ordered[index]] = [ordered[index], ordered[index - 1]];
                return ordered;
              })}>הזז קדימה</button>}
              <button type="button" className="underline" onClick={() => setPages(current => current.filter(item => item !== page))}>הסר</button>
            </div>
          </li>)}
        </ul>
        {!pages.length && <p role="status">אין עמודים. אפשר להוסיף דפי דוגמה.</p>}
        <div className="flex flex-wrap gap-3">
          <button type="button" className={button + " inline-flex items-center gap-2"} onClick={() => setStage(1)}><Plus className="size-4" /> סרוק דפים נוספים</button>
          <button type="button" className={primary} disabled={!pages.length} onClick={() => setStage(3)}>שלח</button>
        </div>
      </>}
      {stage === 3 && <form className="space-y-4" onSubmit={event => {
        event.preventDefault();
        if (name.trim().length >= 2) setStage(4);
      }}>
        <label className="block text-sm font-bold">שם המסמך
          <input className="mt-2 block w-full rounded-lg border border-[#ba996a] bg-white px-3 py-2" value={name} maxLength={100}
            onChange={event => setName(event.target.value)} />
        </label>
        <div className="flex flex-wrap gap-3">
          <button type="button" className={button} onClick={() => setStage(2)}>חזרה למיון</button>
          <button type="submit" className={primary} disabled={name.trim().length < 2}>שלח לתמלול (תרגול)</button>
        </div>
      </form>}
      {stage === 4 && <div className="rounded-xl border border-[#a8ba94] bg-[#f0f5e8] p-4 text-[#30532a]" role="status">
        <CheckCircle2 className="mb-2 size-6" aria-hidden="true" />
        <p className="font-bold">הדגמת השליחה הסתיימה בהצלחה.</p>
        <p className="mt-1 text-sm">הסורק לא הופעל ושום מסמך לא נשלח.</p>
      </div>}
    </div>
    <footer className="mt-5 flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={button} onClick={onBack}>לנושאי הסייר</button>
      <p className="text-xs text-[#6d4f31]">כל הפעולות במסך הזה הן להדגמה.</p>
    </footer>
  </section>;
}
