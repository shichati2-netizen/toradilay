"use client";

import { useState } from "react";
import { FxButton } from "./FxButton";
import { ScanModal } from "./ScanModal";

const PRICE_AGOROT = 180;
const priceFormat = new Intl.NumberFormat("he-IL", { style: "currency", currency: "ILS" });

export function UnitTopUp({ onClose }: { onClose: () => void }) {
  const [quantity, setQuantity] = useState("10");
  const units = Number(quantity);
  const valid = /^\d+$/.test(quantity) && units >= 1 && units <= 100_000;
  const total = valid ? units * PRICE_AGOROT / 100 : 0;

  return (
    <ScanModal title="הטענת יחידות נוספות" onClose={onClose}>
      <form className="mt-5 space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        const url = new URL("https://www.matara.pro/nedarimplus/online/");
        url.search = new URLSearchParams({
          mosad: "7001004", OnlyNormal: "1", Amount: total.toFixed(2), AmountLock: "1",
          Payment: "1", PaymentLock: "1", groupelock: "1",
          groupe: "תשלום עבור סריקות - כתבי דעת (1.8 על כל 1000 תווים) התשלום בכפולות של 1.8",
        }).toString();
        window.open(url.href, "_blank", "noopener,noreferrer");
      }}>
        <label className="block space-y-2 text-sm font-bold">
          <span>מספר יחידות</span>
          <input type="number" min={1} max={100_000} step={1} required
            className="block w-full rounded-xl border border-white/15 bg-white/10 px-4 py-3"
            value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        </label>
        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/15 px-4 py-3 text-sm" aria-live="polite">
          <span>לתשלום לפי {priceFormat.format(PRICE_AGOROT / 100)} ליחידה</span>
          <strong dir="ltr">{valid ? priceFormat.format(total) : "—"}</strong>
        </div>
        <FxButton type="submit" variant="gold" disabled={!valid} className="px-4 py-2 text-sm">
          המשך לתשלום בנדרים פלוס
        </FxButton>
      </form>
    </ScanModal>
  );
}
