/**
 * Human-facing order numbers: WF-YYMMDD-NN, where YYMMDD is the order date in US
 * Eastern time and NN is that day's order count. Short, meaningful (you can read
 * the date off it), and sortable. The integer order_number stays as the internal
 * stable key; this is what customers and the packing slip see.
 */

/** YYMMDD in US Eastern time. Matches `to_char(created_at at time zone 'America/New_York','YYMMDD')`. */
export function displayStamp(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}${get("month")}${get("day")}`;
}

export function makeDisplayNumber(date: Date, dailySeq: number): string {
  return `WF-${displayStamp(date)}-${String(dailySeq).padStart(2, "0")}`;
}

/** What to show for an order: the friendly number, or a fallback to the integer. */
export function orderDisplay(o: { displayNumber?: string | null; orderNumber: number }): string {
  return o.displayNumber ?? `#${o.orderNumber}`;
}
