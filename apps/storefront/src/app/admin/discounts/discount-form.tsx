"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createDiscountAction } from "../actions";

const input =
  "w-full rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss";
const lbl = "block text-xs font-medium uppercase tracking-wide text-stone mb-1";

export function DiscountForm() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"percent" | "fixed">("percent");
  const [value, setValue] = useState("");
  const [minSubtotal, setMinSubtotal] = useState("");
  const [maxRedemptions, setMaxRedemptions] = useState("");
  const [expires, setExpires] = useState("");

  const submit = () =>
    start(async () => {
      setErr(null);
      try {
        const num = parseFloat(value || "0");
        await createDiscountAction({
          code,
          kind,
          value: kind === "percent" ? Math.round(num) : Math.round(num * 100),
          minSubtotalCents: minSubtotal ? Math.round(parseFloat(minSubtotal) * 100) : null,
          maxRedemptions: maxRedemptions ? parseInt(maxRedemptions, 10) : null,
          expiresAt: expires ? Math.floor(new Date(`${expires}T23:59:59`).getTime() / 1000) : null,
        });
        router.push("/admin/discounts");
      } catch (e) {
        setErr((e as Error).message);
      }
    });

  return (
    <div className="max-w-xl space-y-6">
      <section className="rounded-xl border border-sand bg-white p-5">
        <div className="space-y-4">
          <div>
            <label className={lbl}>Code</label>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="SPRING20"
              className={`${input} font-mono`}
            />
            <p className="mt-1 text-xs text-stone">3–40 letters/numbers. Customers type this at checkout.</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={lbl}>Type</label>
              <select value={kind} onChange={(e) => setKind(e.target.value as "percent" | "fixed")} className={input}>
                <option value="percent">Percent off</option>
                <option value="fixed">Amount off ($)</option>
              </select>
            </div>
            <div>
              <label className={lbl}>{kind === "percent" ? "Percent (1–100)" : "Amount off ($)"}</label>
              <input
                type="number"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={kind === "percent" ? "20" : "5.00"}
                className={input}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className={lbl}>Min order ($)</label>
              <input
                type="number"
                value={minSubtotal}
                onChange={(e) => setMinSubtotal(e.target.value)}
                placeholder="optional"
                className={input}
              />
            </div>
            <div>
              <label className={lbl}>Max uses</label>
              <input
                type="number"
                value={maxRedemptions}
                onChange={(e) => setMaxRedemptions(e.target.value)}
                placeholder="unlimited"
                className={input}
              />
            </div>
            <div>
              <label className={lbl}>Expires</label>
              <input type="date" value={expires} onChange={(e) => setExpires(e.target.value)} className={input} />
            </div>
          </div>
        </div>
      </section>

      {err && <p className="text-sm text-clay">{err}</p>}
      <div className="flex items-center gap-3">
        <button
          onClick={submit}
          disabled={pending || !code || !value}
          className="rounded-full bg-moss px-7 py-2.5 font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
        >
          {pending ? "Creating…" : "Create code"}
        </button>
        <button onClick={() => router.push("/admin/discounts")} className="text-sm text-stone hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}
