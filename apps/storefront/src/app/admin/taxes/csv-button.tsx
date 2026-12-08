"use client";

import type { ReportLine } from "@/lib/taxes";

/** Download the year's purchase lines as CSV, built client-side from the data
 *  already on the page (no extra endpoint). */
export function CsvButton({ year, lines }: { year: number; lines: ReportLine[] }) {
  const download = () => {
    const esc = (v: string | number) => {
      const s = String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ["Date", "Vendor", "Description", "Schedule F category", "Line", "Qty", "Amount USD"];
    const rows = lines.map((l) => [
      new Date(l.date).toISOString().slice(0, 10), l.vendor, l.description, l.category, l.line, l.quantity, (l.amountCents / 100).toFixed(2),
    ]);
    const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `wayland-schedule-f-${year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <button onClick={download} disabled={lines.length === 0}
      className="rounded-full border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-forest hover:text-cream disabled:opacity-40">
      Export CSV
    </button>
  );
}
