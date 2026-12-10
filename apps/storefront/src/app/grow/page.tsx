import type { Metadata } from "next";
import { ClaimForm } from "./claim-form";

export const metadata: Metadata = {
  title: "15% off your first order · Wayland Chiles",
  description: "Join the Wayland Chiles list for 15% off your first order of untreated, non-GMO chile and vegetable seed grown and shipped in the USA.",
};

export default async function GrowPage({ searchParams }: { searchParams: Promise<{ src?: string }> }) {
  const { src } = await searchParams;

  return (
    <div className="mx-auto max-w-2xl px-4 py-16">
      <div className="text-center">
        <p className="text-sm font-medium uppercase tracking-wide text-moss">Wayland Chiles</p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-forest">15% off your first order</h1>
        <p className="mx-auto mt-3 max-w-lg text-stone">
          Thanks for growing our seed. Join our list and we'll send a one-time code for 15% off your first order
          on waylandfarms.com, plus the occasional growing tip and seasonal offer.
        </p>
      </div>

      <div className="mt-8">
        <ClaimForm src={src ?? "web"} />
      </div>

      <ul className="mx-auto mt-8 flex max-w-lg flex-wrap justify-center gap-x-6 gap-y-2 text-xs text-stone">
        <li>Untreated, non-GMO seed</li>
        <li>·</li>
        <li>Grown &amp; shipped in the USA</li>
        <li>·</li>
        <li>Rare &amp; heirloom chile varieties</li>
      </ul>
    </div>
  );
}
