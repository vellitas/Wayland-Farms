import { getVendors, getOfferings } from "@/lib/sourcing";
import { SourcingManager } from "./sourcing-manager";

export const dynamic = "force-dynamic";

export default async function SourcingPage() {
  const [vendors, offerings] = await Promise.all([getVendors(), getOfferings()]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Sourcing</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Every vendor offering, normalized to cost per 1,000 seeds so you can compare by the only
          number that matters. Enter what a vendor lists (by count or by weight) and it converts
          automatically. Bulk and untreated are what you want; packets are flagged.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Vendors" value={String(vendors.length)} />
        <Stat label="Offerings" value={String(offerings.length)} />
        <Stat label="Bulk offerings" value={String(offerings.filter((o) => !o.isPacket && o.seedCount).length)} />
        <Stat label="Untreated" value={String(offerings.filter((o) => o.untreated).length)} />
      </div>

      <SourcingManager
        vendors={vendors.map((v) => ({
          id: v.id,
          name: v.name,
          sellsByWeight: v.sellsByWeight,
          freeShipThresholdCents: v.freeShipThresholdCents,
          notes: v.notes,
        }))}
        offerings={offerings}
      />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-sand bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-stone">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-forest">{value}</p>
    </div>
  );
}
