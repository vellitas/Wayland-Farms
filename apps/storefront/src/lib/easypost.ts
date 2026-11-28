/**
 * EasyPost live shipping rates. Returns [] when not configured or on any error,
 * so callers fall back to flat tiers gracefully.
 */
import zipcodes from "zipcodes";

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

// Carriers we ship with (USPS primary, UPS for heavier orders).
const CARRIER_ALLOW = /^(USPS|UPS)/i;
// Don't offer premium air/express services for seed packets.
const EXCLUDE = /overnight|express|\bair\b|air$|same_?day|next_?day|priority_mail_express/i;

const allowed = (carrier: string, service: string) =>
  CARRIER_ALLOW.test(carrier) && !EXCLUDE.test(service);

const SERVICE_LABEL: Record<string, string> = {
  GroundAdvantage: "Ground Advantage",
  Priority: "Priority Mail",
  First: "First-Class",
  Ground: "Ground",
  "3DaySelect": "3 Day Select",
  UPSStandard: "Standard",
  UPSGroundsaverGreaterThan1lb: "Ground Saver",
  UPSGroundsaverLessThan1lb: "Ground Saver",
};

function label(carrier: string, service: string): string {
  const c = /^ups/i.test(carrier) ? "UPS" : /^usps/i.test(carrier) ? "USPS" : carrier.replace(/Default$/, "");
  const s =
    SERVICE_LABEL[service] ??
    service.replace(/^UPS/, "").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  return `${c} ${s}`;
}

/** Build a to_address rich enough for UPS (needs city+state, derivable from ZIP). */
function toAddressFromZip(toZip: string) {
  const loc = zipcodes.lookup(toZip) as { city?: string; state?: string } | undefined;
  return loc?.city && loc?.state
    ? { city: loc.city, state: loc.state, zip: toZip, country: "US" }
    : { zip: toZip, country: "US" };
}

function fromAddress() {
  const { SHIP_FROM_STREET1, SHIP_FROM_CITY, SHIP_FROM_STATE } = process.env;
  if (!FROM_ZIP || !SHIP_FROM_STREET1 || !SHIP_FROM_CITY || !SHIP_FROM_STATE) return null;
  return {
    name: process.env.SHIP_FROM_NAME || "Wayland Farms",
    street1: SHIP_FROM_STREET1,
    city: SHIP_FROM_CITY,
    state: SHIP_FROM_STATE,
    zip: FROM_ZIP,
    country: "US",
    phone: process.env.SHIP_FROM_PHONE || undefined,
  };
}

export type ToAddress = {
  name?: string;
  street1?: string;
  street2?: string;
  city?: string;
  state?: string;
  zip?: string;
  phone?: string;
  email?: string;
};

export type LabelResult = {
  trackingCode: string;
  labelUrl: string;
  carrier: string;
  service: string;
  rateCents: number;
};

/** Buy the cheapest tracked label for an order. Test key → free test label. */
export async function buyLabel(
  to: ToAddress,
  weightOz: number,
): Promise<LabelResult | { error: string }> {
  if (!KEY) return { error: "EasyPost is not configured." };
  const from = fromAddress();
  if (!from) return { error: "Ship-from address is not configured (SHIP_FROM_* in .env)." };
  if (!to.zip || !to.street1) return { error: "Order has no shipping address to ship to." };

  const auth = "Basic " + Buffer.from(`${KEY}:`).toString("base64");
  try {
    const createRes = await fetch("https://api.easypost.com/v2/shipments", {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        shipment: {
          to_address: { country: "US", ...to },
          from_address: from,
          parcel: { weight: Math.max(1, Math.round(weightOz)) },
        },
      }),
    });
    const shipment = await createRes.json();
    if (!createRes.ok) return { error: JSON.stringify(shipment).slice(0, 180) };

    const rates = ((shipment.rates ?? []) as { id: string; carrier: string; service: string; rate: string }[])
      .filter((r) => allowed(r.carrier, r.service))
      .map((r) => ({ ...r, cents: Math.round(parseFloat(r.rate) * 100) }))
      .filter((r) => r.cents > 0)
      .sort((a, b) => a.cents - b.cents);
    const chosen = rates[0];
    if (!chosen) return { error: "No purchasable rate found for this order." };

    const buyRes = await fetch(`https://api.easypost.com/v2/shipments/${shipment.id}/buy`, {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ rate: { id: chosen.id } }),
    });
    const bought = await buyRes.json();
    if (!buyRes.ok) return { error: JSON.stringify(bought).slice(0, 180) };

    return {
      trackingCode: bought.tracking_code,
      labelUrl: bought.postage_label?.label_url,
      carrier: chosen.carrier.replace(/Default$/, ""),
      service: chosen.service,
      rateCents: chosen.cents,
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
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
          to_address: toAddressFromZip(toZip),
          from_address: fromAddress() ?? { zip: FROM_ZIP, country: "US" },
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
      .filter((r) => allowed(r.carrier, r.service))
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
