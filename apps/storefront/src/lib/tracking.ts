/**
 * Turn raw tracking text (one or several numbers, comma/space/newline separated) into
 * carrier-identified, clickable parcels. Carrier is inferred from the number format:
 * UPS "1Z...", the universal postal format SXX#########CC (last two letters = origin
 * country, so CN = China Post, US = USPS international), long 9x USPS IMpb numbers,
 * FedEx 12/15-digit, DHL 10-digit. Anything unrecognized falls back to a universal
 * tracker so the link still works. Pure/client-safe, no server-only deps.
 */
export type TrackedParcel = { number: string; carrier: string; url: string };

function carrierFor(raw: string): { carrier: string; url: string } {
  const s = raw.replace(/\s+/g, "").toUpperCase();
  const uni = `https://t.17track.net/en#nums=${encodeURIComponent(s)}`;

  if (/^1Z[0-9A-Z]{16}$/.test(s)) return { carrier: "UPS", url: `https://www.ups.com/track?tracknum=${s}` };

  // Universal postal: 2 letters, 9 digits, 2-letter origin country.
  const postal = s.match(/^[A-Z]{2}\d{9}([A-Z]{2})$/);
  if (postal) {
    const cc = postal[1];
    if (cc === "CN") return { carrier: "China Post", url: uni };
    if (cc === "US") return { carrier: "USPS", url: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${s}` };
    return { carrier: `Intl (${cc})`, url: uni };
  }

  // USPS IMpb: 20-22 digits, typically starting 92/93/94/95.
  if (/^(9[2-5])\d{18,20}$/.test(s) || /^\d{20,22}$/.test(s)) return { carrier: "USPS", url: `https://tools.usps.com/go/TrackConfirmAction?tLabels=${s}` };
  // FedEx: 12 or 15 digits.
  if (/^\d{12}$/.test(s) || /^\d{15}$/.test(s)) return { carrier: "FedEx", url: `https://www.fedex.com/fedextrack/?trknbr=${s}` };
  // DHL: 10 digits.
  if (/^\d{10}$/.test(s)) return { carrier: "DHL", url: `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${s}` };

  return { carrier: "Track", url: uni };
}

export function parseTracking(raw: string | null | undefined): TrackedParcel[] {
  if (!raw) return [];
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((n) => ({ number: n, ...carrierFor(n) }));
}
