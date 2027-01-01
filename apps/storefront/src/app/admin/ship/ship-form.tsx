"use client";

import { useState, useTransition } from "react";
import type { ServiceRate } from "@/lib/easypost";
import { formatPrice } from "@/lib/format";
import { getShipmentRates, buyShipmentLabel, type ShipTo } from "../actions";

const input = "w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss";
const lbl = "block text-xs font-medium uppercase tracking-wide text-stone mb-1";

type Bought = { labelUrl?: string | null; tracking?: string; carrier?: string; service?: string; rateCents?: number };

export function ShipForm() {
  const [to, setTo] = useState<ShipTo>({ name: "", street1: "", street2: "", city: "", state: "", zip: "", phone: "" });
  const [weight, setWeight] = useState("3");
  const [envelope, setEnvelope] = useState<"Flat" | "Letter">("Flat");
  const [record, setRecord] = useState(true);
  const [rates, setRates] = useState<ServiceRate[] | null>(null);
  const [bought, setBought] = useState<Bought | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const working = pending || busy !== null;
  const weightOz = parseFloat(weight) || 1;
  const set = (k: keyof ShipTo, v: string) => setTo((t) => ({ ...t, [k]: v }));

  const getRates = () =>
    start(async () => {
      setErr(null); setBought(null); setBusy("rates");
      try {
        const r = await getShipmentRates(to, weightOz, envelope);
        if (!r.ok) setErr(r.error ?? "Could not load rates.");
        else setRates(r.services ?? []);
      } finally { setBusy(null); }
    });

  const buy = (service: string) =>
    start(async () => {
      setErr(null); setBusy(service);
      try {
        const r = await buyShipmentLabel(to, weightOz, service, envelope, record);
        if (!r.ok) setErr(r.error ?? "Could not buy the label.");
        else { setBought(r); setRates(null); }
      } finally { setBusy(null); }
    });

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-xl border border-sand bg-white p-5">
        <h2 className="font-medium text-forest">Ship to</h2>
        <div><label className={lbl}>Name</label><input className={input} value={to.name ?? ""} onChange={(e) => set("name", e.target.value)} placeholder="Recipient name" /></div>
        <div><label className={lbl}>Street</label><input className={input} value={to.street1 ?? ""} onChange={(e) => set("street1", e.target.value)} placeholder="123 Main St" /></div>
        <div><label className={lbl}>Street 2 (optional)</label><input className={input} value={to.street2 ?? ""} onChange={(e) => set("street2", e.target.value)} placeholder="Apt, unit, etc." /></div>
        <div className="grid grid-cols-6 gap-3">
          <div className="col-span-3"><label className={lbl}>City</label><input className={input} value={to.city ?? ""} onChange={(e) => set("city", e.target.value)} /></div>
          <div className="col-span-1"><label className={lbl}>State</label><input className={input} value={to.state ?? ""} onChange={(e) => set("state", e.target.value.toUpperCase())} maxLength={2} placeholder="MA" /></div>
          <div className="col-span-2"><label className={lbl}>ZIP</label><input className={input} value={to.zip ?? ""} onChange={(e) => set("zip", e.target.value)} placeholder="01778" /></div>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-sand bg-white p-5">
        <h2 className="font-medium text-forest">Package</h2>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={lbl}>Weight (oz)</label><input type="number" min={0.1} step={0.1} className={`${input} w-28`} value={weight} onChange={(e) => setWeight(e.target.value)} /></div>
          <div>
            <label className={lbl}>Type</label>
            <select className={`${input} w-64`} value={envelope} onChange={(e) => setEnvelope(e.target.value as "Flat" | "Letter")}>
              <option value="Flat">Large envelope / flat (First-Class)</option>
              <option value="Letter">Letter (thin, under 3.5 oz)</option>
            </select>
          </div>
          <button onClick={getRates} disabled={working} className="rounded-full bg-moss px-5 py-2 text-sm font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
            {busy === "rates" ? "Pricing…" : "Get rates"}
          </button>
        </div>
        <label className="flex items-center gap-2 text-sm text-ink/80">
          <input type="checkbox" checked={record} onChange={(e) => setRecord(e.target.checked)} className="h-4 w-4 accent-moss" />
          Record the postage as a business expense (Schedule F, freight line 18)
        </label>
        <p className="text-xs text-stone">First-Class Mail needs a flat no thicker than 3/4&quot; (up to 13 oz). Anything thicker rates as a parcel (Ground Advantage).</p>
      </section>

      {rates && (
        <section className="rounded-xl border border-sand bg-white p-5">
          <h2 className="font-medium text-forest">Rates</h2>
          {rates.length === 0 ? (
            <p className="mt-2 text-sm text-stone">No rates were returned for this address and weight.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {rates.map((r) => (
                <li key={r.service} className="flex items-center justify-between gap-3 rounded-lg border border-sand px-3 py-2 text-sm">
                  <span>
                    <span className="font-medium text-ink">{r.label}</span>
                    <span className="text-stone"> · {formatPrice(r.cents)} · {r.minDays}-{r.maxDays} days</span>
                  </span>
                  <button onClick={() => buy(r.service)} disabled={working} className="shrink-0 rounded-full bg-moss px-4 py-1.5 text-xs font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50">
                    {busy === r.service ? "Buying…" : "Buy & print"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {bought && (
        <section className="rounded-xl border-2 border-moss/40 bg-moss/5 p-5">
          <h2 className="font-medium text-forest">Label purchased</h2>
          <p className="mt-2 text-sm text-ink/80">
            {bought.carrier} {bought.service}
            {bought.rateCents != null ? ` · ${formatPrice(bought.rateCents)}` : ""}
            {bought.tracking ? ` · tracking ${bought.tracking}` : " · no tracking"}
            {record ? " · booked to Schedule F (freight)" : ""}
          </p>
          {bought.labelUrl && (
            <a href={bought.labelUrl} target="_blank" rel="noreferrer" className="mt-3 inline-block rounded-full bg-forest px-5 py-2 text-sm font-medium text-cream transition hover:bg-ink">
              View / print label
            </a>
          )}
        </section>
      )}

      {err && <p className="text-sm text-clay">{err}</p>}
    </div>
  );
}
