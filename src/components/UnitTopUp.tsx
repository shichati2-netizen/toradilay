"use client";

import { useState } from "react";
import { CHARACTERS_PER_UNIT } from "@/lib/usage-quotas";
import { FxButton } from "./FxButton";
import { ScanModal } from "./ScanModal";

const PRICE_AGOROT = 180;
const PRESET_QUANTITIES = [5, 10, 20, 30];
const characterFormat = new Intl.NumberFormat("he-IL");
const priceFormat = new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS" });

export function UnitTopUp({ studentName, onClose, onPaymentOpened }: {
  studentName: string;
  onClose: () => void;
  onPaymentOpened?: () => void;
}) {
  const [quantity, setQuantity] = useState("10");
  const units = Number(quantity);
  const paymentName = studentName.trim().replace(/\s+/g, " ");
  const hasPaymentName = /\p{L}/u.test(paymentName);
  const valid = /^\d+$/.test(quantity) && units >= 1 && units <= 100_000;
  const total = valid ? units * PRICE_AGOROT / 100 : 0;

  return (
    <ScanModal title="הטענת יחידות נוספות" onClose={onClose}>
      <ul className="mt-4 list-disc space-y-1.5 rounded-xl border border-white/15 px-4 py-3 ps-7 text-sm leading-relaxed">
        <li>אפשר להטעין <strong>יחידות שלמות בלבד</strong>.</li>
        <li>היתרה תתעדכן כעבור זמן מה, לאחר קליטת התשלום.</li>
        <li><strong>תשלום במזומן</strong> אפשרי בתיבת אוצר החכמה. הכניסו את הכסף יחד עם פתק ובו שם הבחור.</li>
      </ul>
      <form className="mt-4 space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (!valid || !hasPaymentName) return;
        const url = new URL("https://www.matara.pro/nedarimplus/online/");
        // Nedarim displays plus signs literally in the payment description.
        url.search = new URLSearchParams({
          mosad: "7001004", OnlyNormal: "1", Amount: total.toFixed(2), AmountLock: "1",
          Payment: "1", PaymentLock: "1", groupelock: "1",
          Avour: paymentName, AvourLock: "1",
          groupe: "תשלום עבור סריקות - כתבי דעת (1.8 על כל 1000 תווים) התשלום בכפולות של 1.8",
        }).toString().replaceAll("+", "%20");
        window.open(url.href, "_blank", "noopener,noreferrer");
        onPaymentOpened?.();
      }}>
        <label className="block space-y-2 text-sm font-bold">
          <span>מספר יחידות</span>
          <input type="number" min={1} max={100_000} step={1} required
            className="block w-full rounded-xl border border-white/15 bg-white/10 px-4 py-3"
            value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </label>
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="בחירה מהירה של מספר יחידות">
          {PRESET_QUANTITIES.map((preset) => (
            <FxButton key={preset} variant={units === preset && valid ? "gold" : "ghost"}
              aria-pressed={units === preset && valid} shimmer={false} type="button"
              onClick={() => setQuantity(String(preset))}
              className="aspect-square min-w-0 flex-col gap-0.5 px-1 text-sm">
              <span>{preset}</span>
              <span className="text-xs">יחידות</span>
            </FxButton>
          ))}
        </div>
        <dl className="space-y-2 rounded-xl border border-white/15 px-4 py-3 text-sm" aria-live="polite">
          <div className="flex justify-between gap-4">
            <dt>כמות תווים</dt>
            <dd dir="ltr">{valid ? characterFormat.format(units * CHARACTERS_PER_UNIT) : "—"}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt>לתשלום לפי {priceFormat.format(PRICE_AGOROT / 100)} ליחידה</dt>
            <dd dir="ltr" className="font-bold">{valid ? priceFormat.format(total) : "—"}</dd>
          </div>
        </dl>
        {hasPaymentName ? <p className="text-sm">שם התלמיד שיועבר בהערות: <strong>{paymentName}</strong></p>
          : <p role="alert" className="text-sm text-red-300">שם התלמיד אינו זמין. יש לפנות לאחראי לפני ביצוע התשלום.</p>}
        <FxButton type="submit" variant="gold" disabled={!valid || !hasPaymentName} className="px-4 py-2 text-sm">
          המשך לתשלום בנדרים פלוס
        </FxButton>
      </form>
    </ScanModal>
  );
}
