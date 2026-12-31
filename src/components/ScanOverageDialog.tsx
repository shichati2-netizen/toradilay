"use client";

import { useEffect, useRef, useState } from "react";
import { FxButton } from "./FxButton";
import { UnitTopUp } from "./UnitTopUp";
import { ScanModal } from "./ScanModal";

export function ScanOverageDialog({ studentId, studentName, blocked, month, onExit, onAccepted }: {
  studentId: string;
  studentName: string;
  blocked?: boolean;
  month: string;
  onExit: () => void;
  onAccepted: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [paymentNotFound, setPaymentNotFound] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function confirmPurchase() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/usage-quotas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studentId, confirmOverageMonth: month }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (result.paymentNotFound === true) {
        setPaymentNotFound(true);
        return;
      }
      if (!response.ok || result.accepted !== true) throw new Error(result.error || "האישור לא נשמר.");
      setAccepted(true);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "האישור לא נשמר.");
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (blocked) return (
    <ScanModal title="חשבונך נחסם" hideCloseButton onClose={onExit}>
      <p className="mt-4">בבדיקת הצהרת הרכישה לא נמצא תשלום על רכישת יחידות. לשחרור החסימה יש לפנות לאחראי.</p>
      <FxButton className="mt-4 px-4 py-2" variant="gold" onClick={onExit}>יציאה</FxButton>
    </ScanModal>
  );
  if (showPayment) return <UnitTopUp studentId={studentId} studentName={studentName} onClose={() => setShowPayment(false)} onPaymentOpened={() => setShowPayment(false)} />;
  if (paymentNotFound && !accepted) return (
    <ScanModal title="לא נמצא תשלום מאומת בנדרים פלוס" hideCloseButton onClose={onExit}>
      <p className="mt-4" role="status">באפשרותך לנסות שוב או לפנות לאחראי.</p>
      {error && <p role="alert" className="mt-2 text-red-300">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <FxButton variant="gold" disabled={busy} className="px-4 py-2" onClick={() => void confirmPurchase()}>
          {busy ? "בודק תשלום…" : "נסה שוב"}
        </FxButton>
        <FxButton variant="ghost" className="px-4 py-2" onClick={onExit}>יציאה</FxButton>
      </div>
    </ScanModal>
  );
  if (accepted) return (
    <ScanModal key="accepted" title="האישור התקבל בהצלחה!" onClose={onAccepted}>
      <p className="mt-4">אפשר לחזור למסך המסמכים ולהמשיך בסריקה.</p>
      <FxButton variant="gold" className="mt-4 px-4 py-2" onClick={onAccepted}>חזרה למסמכים</FxButton>
    </ScanModal>
  );
  return (
    <ScanModal key={confirming ? "purchase" : "limit"}
      title={confirming ? "אישור רכישת יחידות" : "הגעת למגבלת היחידות החודשית"}
      hideCloseButton
      onClose={() => { if (!request.current) onExit(); }}>
      <div className="mt-4 space-y-4">
        <p>{confirming
          ? "הינך מאשר כי קנית יחידות נוספות לשימוש במערכת מעבר למכסה החודשית. שים לב כי האחריות לעקוב שלא תחרוג מכמות היחידות שקנית מוטלת עליך."
          : "כדי להיכנס למסך המסמכים יש להצהיר על רכישת יחידות. אם שילמת בנדרים פלוס, לחץ על קניתי יחידות."}</p>
        {confirming && (
          <p className="text-xs leading-relaxed text-slate-300">
            <strong>שים לב!</strong> ההצהרה תיבדק מול התשלומים שהתקבלו בנדרים פלוס. אם יתברר שאישרת תשלום בלי לשלם בפועל, הכניסה לחשבון תיחסם עד לבירור מול האחראי.
          </p>
        )}
        {error && <p role="alert" className="text-red-300">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <FxButton variant="gold" shimmer={false} className="px-4 py-2" disabled={busy}
            onClick={confirming ? () => void confirmPurchase() : () => setConfirming(true)}>
            {confirming ? (busy ? "שומר אישור…" : "אני מאשר") : "קניתי יחידות"}
          </FxButton>
          <FxButton variant="navy" className="px-4 py-2" disabled={busy} onClick={() => {
            setConfirming(true);
            setShowPayment(true);
          }}>מעבר לתשלום</FxButton>
          <FxButton variant="ghost" className="px-4 py-2" disabled={busy} onClick={onExit}>יציאה</FxButton>
        </div>
      </div>
    </ScanModal>
  );
}
