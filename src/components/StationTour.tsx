"use client";

import { useEffect, useRef, useState } from "react";
import { StudentScanPractice } from "./StudentScanPractice";
import { ChevronLeft, Compass, X } from "lucide-react";

const steps = [
  { target: "folders", title: "חזרה לתיקיות", text: "מכאן עוברים בין תיקיית כתבי היד לתיקיית התמלול הקולי." },
  { target: "handwriting", title: "תמלול כתבי יד", text: "פתח את תיקיית כתבי היד כדי לראות מסמכים, לסרוק ולהדפיס." },
  { target: "audio", title: "תמלול קולי", text: "כאן נמצאים מסמכי התמלול הקולי שהתקבלו בחשבון." },
  { target: "scan", title: "סרוק קבצים", text: "כאן מתחילים סריקה חדשה או סריקת הגהה. אחר כך אפשר לבדוק ולסדר את הדפים לפני השליחה." },
  { target: "phone", title: "העלה לתמלול טלפוני", text: "הכפתור הזה משמש לשליחת קובץ לתמלול קולי." },
  { target: "refresh", title: "רענן מסמכים", text: "משתמשים בכפתור כדי לבדוק אם הגיעו מסמכים חדשים." },
  { target: "instructions", title: "הדפס הוראות כתיבה", text: "אפשר להדפיס את דף ההוראות לפני הכנת הכתבים לסריקה." },
  { target: "print", title: "הדפסה", text: "מכפתור ההדפסה שבכרטיס שולחים את המסמך למדפסת." },
  { target: "usb", title: "הורדה לאונקי", text: "מכאן מעתיקים את המסמך לדיסק און קי." },
  { target: "feedback", title: "שלח משוב למערכת", text: "כאן אפשר לדווח על בעיה או לשלוח בקשה. מענה יופיע בכניסה הבאה." },
  { target: "exit", title: "סיום ויציאה", text: "בסיום העבודה לחץ כאן כדי לחזור למסך הכניסה." },
];
const topics = [
  { id: "scan", title: "הוראות שליחת כתבים", targets: ["scan"] },
  { id: "files", title: "מסמכים, הדפסה והעתקה", targets: ["folders", "handwriting", "audio", "refresh", "instructions", "print", "usb"] },
  { id: "help", title: "תמלול קולי, משוב ויציאה", targets: ["phone", "feedback", "exit"] },
];
const intro = { target: "tour", title: "סיור קצר במערכת", text: "בחר נושא כדי לראות איך משתמשים בו." };
const scanStep = { target: "scan", title: "הוראות שליחת כתבים", text: "לחץ על ״סרוק קבצים״ המודגש כדי לתרגל את התהליך עם דפי דוגמה." };
const scanWithoutTarget = { ...scanStep, target: "tour", text: "בחר ״סרוק קבצים״ כאן כדי לפתוח את הדמיית הסריקה." };
const ghost = "inline-flex min-h-10 items-center justify-center whitespace-normal rounded-lg border border-[#b99a70] px-3 py-2 text-sm font-bold leading-snug text-[#51351f] hover:bg-[#f1e1c5]";
const primary = ghost + " border-[#916429] bg-[#ddba76] text-[#36200e] hover:bg-[#eccd93]";
const margin = 14;

function findTarget(id: string) {
  return [...document.querySelectorAll<HTMLElement>(`[data-tour-target="${id}"]`)].find(node => node.getBoundingClientRect().width > 0);
}

export function StudentTour({ introduction, handwriting, onClose }: { introduction: boolean; handwriting: boolean; onClose: () => void }) {
  const [topic, setTopic] = useState("");
  const [practice, setPractice] = useState(false);
  const [step, setStep] = useState(0);
  const [visibleSteps, setVisibleSteps] = useState<typeof steps>([]);
  const [geometry, setGeometry] = useState<{ x: number; y: number; width: number; height: number; cardX: number; cardY: number }>();
  const dialog = useRef<HTMLDialogElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const currentTopic = topics.find(item => item.id === topic);
  const topicSteps = visibleSteps.filter(item => currentTopic?.targets.includes(item.target));
  const current = practice ? undefined : !topic ? intro : topic === "scan"
    ? visibleSteps.some(item => item.target === "scan") ? scanStep : scanWithoutTarget
    : topicSteps[step] ?? intro;
  const chooseTopics = () => { setPractice(false); setTopic(""); setStep(0); };

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = steps.filter(item => findTarget(item.target));
        setVisibleSteps(previous => previous.length === next.length && previous.every((item, index) => item === next[index]) ? previous : next);
      });
    };
    const observer = new MutationObserver(read);
    observer.observe(document.body, { childList: true, subtree: true });
    read();
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);

  useEffect(() => {
    if (!current) return;
    let frame = 0;
    let anchor: HTMLElement | undefined;
    const observer = new ResizeObserver(queue);
    if (card.current) observer.observe(card.current);
    function measure() {
      const next = findTarget(current!.target);
      if (next !== anchor) {
        if (anchor) observer.unobserve(anchor);
        anchor = next;
        if (anchor) {
          anchor.scrollIntoView({ block: "nearest", inline: "nearest" });
          observer.observe(anchor);
        }
      }
      if (!anchor || !card.current) return;
      const rect = anchor.getBoundingClientRect();
      const panel = card.current.getBoundingClientRect();
      const maxX = Math.max(margin, window.innerWidth - panel.width - margin);
      const maxY = Math.max(margin, window.innerHeight - panel.height - margin);
      let cardX = rect.right - panel.width;
      let cardY = rect.bottom + 14;
      if (cardY > maxY) {
        if (rect.top - panel.height - 14 >= margin) cardY = rect.top - panel.height - 14;
        else if (rect.left > panel.width + 2 * margin || window.innerWidth - rect.right > panel.width + 2 * margin) {
          cardX = rect.left > panel.width + 2 * margin ? rect.left - panel.width - margin : rect.right + margin;
          cardY = rect.top - 4;
        }
      }
      const nextGeometry = {
        x: rect.left - 5, y: rect.top - 5, width: rect.width + 10, height: rect.height + 10,
        cardX: Math.max(margin, Math.min(maxX, cardX)), cardY: Math.max(margin, Math.min(maxY, cardY)),
      };
      setGeometry(previous => previous && Object.entries(nextGeometry).every(([key, value]) =>
        previous[key as keyof typeof nextGeometry] === value) ? previous : nextGeometry);
    }
    function queue() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    const content = new MutationObserver(queue);
    content.observe(document.body, { childList: true, subtree: true });
    queue();
    window.addEventListener("resize", queue);
    window.addEventListener("scroll", queue, true);
    return () => {
      observer.disconnect();
      content.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", queue);
      window.removeEventListener("scroll", queue, true);
    };
  }, [current]);

  return (
    <dialog ref={dialog} dir="rtl" aria-label="סיור במערכת" onCancel={event => { event.preventDefault(); onClose(); }}
      className="fixed inset-0 m-0 size-full max-h-none max-w-none overflow-hidden border-0 bg-transparent p-0 backdrop:bg-transparent">
      {practice && (
        <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-[#302114]/60 p-3 sm:p-6">
          <div className="my-auto max-h-full w-full max-w-2xl overflow-auto rounded-2xl border border-[#aa8758] bg-[#fff8eb] p-4 shadow-2xl sm:p-6">
            <StudentScanPractice onBack={chooseTopics} onClose={onClose} />
          </div>
        </div>
      )}
      {geometry && current && (
        <div aria-hidden="true" className="pointer-events-none fixed rounded-xl border-2 border-[#ffe9ad]"
          style={{ left: geometry.x, top: geometry.y, width: geometry.width, height: geometry.height,
            boxShadow: "0 0 0 200vmax rgba(39, 25, 13, .53), 0 0 0 4px rgba(225, 175, 72, .55)" }} />
      )}
      {topic === "scan" && !practice && geometry && current?.target === "scan" && (
        <button type="button" tabIndex={-1} aria-label="התחל תרגול מכפתור סרוק קבצים" onClick={() => setPractice(true)}
          className="fixed cursor-pointer rounded-xl bg-transparent"
          style={{ left: geometry.x, top: geometry.y, width: geometry.width, height: geometry.height }} />
      )}
      <div ref={card} className="fixed z-10 w-[min(23rem,calc(100vw-28px))] max-h-[calc(100dvh-28px)] overflow-auto rounded-2xl border border-[#aa8758] bg-[#fff8eb] p-4 text-[#382717] shadow-2xl sm:p-5"
        style={{ top: geometry?.cardY ?? margin, left: geometry?.cardX ?? margin, visibility: geometry && current ? "visible" : "hidden" }}>
        <div className="mb-3 flex items-start gap-2">
          <Compass className="mt-1 size-5 shrink-0 text-[#856027]" aria-hidden="true" />
          <h2 className="min-w-0 flex-1 text-lg font-extrabold leading-snug" aria-live="polite">{current?.title}</h2>
          <button type="button" className="rounded-md p-1 hover:bg-[#f0e1c8]" onClick={onClose} aria-label="סגור את הסיור"><X className="size-5" /></button>
        </div>
        <p className="mb-4 text-sm leading-relaxed">{!topic && introduction ? "רוצה לראות הדרכה קצרה? בחר נושא, או דלג והתחל לעבוד." : current?.text}</p>
        {!topic ? (
          <div className="grid gap-2">
            {topics.filter(item => item.id === "scan" ? handwriting : visibleSteps.some(step => item.targets.includes(step.target))).map(item => (
              <button key={item.id} type="button" className={ghost + " justify-between text-right"} onClick={() => { setStep(0); setTopic(item.id); }}>
                {item.title}<ChevronLeft className="size-4 shrink-0" aria-hidden="true" />
              </button>
            ))}
            <button type="button" onClick={onClose} className={ghost + " justify-self-start"}>דלג</button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={primary} onClick={() => {
              if (topic === "scan") setPractice(true);
              else if (step + 1 >= topicSteps.length) chooseTopics();
              else setStep(step + 1);
            }}>{topic === "scan" ? "סרוק קבצים" : step + 1 >= topicSteps.length ? "סיום הנושא" : "הבא"}</button>
            {step > 0 && <button type="button" className={ghost} onClick={() => setStep(step - 1)}>הקודם</button>}
            <button type="button" onClick={chooseTopics} className={ghost}>לנושאי הסייר</button>
            {topic !== "scan" && <span className="ms-auto text-xs text-[#624b33]">{step + 1} מתוך {topicSteps.length}</span>}
          </div>
        )}
      </div>
    </dialog>
  );
}
