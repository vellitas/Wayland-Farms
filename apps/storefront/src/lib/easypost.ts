/**
 * EasyPost live shipping rates. Returns [] when not configured or on any error,
 * so callers fall back to flat tiers gracefully.
 */
const KEY = process.env.EASYPOST_API_KEY;
const FROM_ZIP = process.env.SHIP_FROM_ZIP;

export type RateOption = {
  label: string;
  amountCents: number;
  minDays: number;
  maxDays: number;
};

export function easypostConfigured(): boolean {
  return Boolean(KEY && FROM_ZIP);
}

// Don't offer premium air services for seed packets.
const EXCLUDE = /overnight|express|2_?day_?am|same_?day|next_?day|priority_mail_express/i;

function label(carrier: string, service: string): string {
  const c = carrier.replace(/Default$/, "");
  const s = service
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  return `${c} ${s}`;
}

export async function getLiveRates(toZip: string, weightOz: number): Promise<RateOption[]> {
  if (!KEY || !FROM_ZIP || !/^\d{5}$/.test(toZip)) return [];
  try {
    const res = await fetch("https://api.easypost.com/v2/shipments", {
      method: "POST",
      headers: {
        Authorization: "Basic " + Buffer.from(`${KEY}:`).toString("base64"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        shipment: {
          to_address: { zip: toZip, country: "US" },
          from_address: { zip: FROM_ZIP, country: "US" },
          parcel: { weight: Math.max(1, Math.round(weightOz)) }, // ounces
        },
      }),
    });
    if (!res.ok) {
      console.error("easypost", res.status, (await res.text()).slice(0, 200));
      return [];
    }
    const data = (await res.json()) as {
      rates?: { carrier: string; service: string; rate: string; delivery_days: number | null }[];
    };
    const mapped = (data.rates ?? [])
      .filter((r) => !EXCLUDE.test(r.service))
      .map((r) => ({
        label: label(r.carrier, r.service),
        amountCents: Math.round(parseFloat(r.rate) * 100),
        minDays: r.delivery_days ?? 2,
        maxDays: (r.delivery_days ?? 5) + 2,
      }))
      .filter((r) => r.amountCents > 0)
      .sort((a, b) => a.amountCents - b.amountCents);

    // De-dupe by label, keep the cheapest 4 (Stripe allows max 5 options).
    const seen = new Set<string>();
    const out: RateOption[] = [];
    for (const r of mapped) {
      if (seen.has(r.label)) continue;
      seen.add(r.label);
      out.push(r);
      if (out.length >= 4) break;
    }
    return out;
  } catch (e) {
    console.error("easypost error", (e as Error).message);
    return [];
  }
}
