"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { buyOrderLabel } from "../../actions";

export function LabelPanel({
  orderId,
  labelUrl,
  tracking,
}: {
  orderId: string;
  labelUrl: string | null;
  tracking: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const buy = () =>
    startTransition(async () => {
      setError(null);
      const res = await buyOrderLabel(orderId);
      if (!res.ok) setError(res.error ?? "Could not buy label.");
      else router.refresh();
    });

  return (
    <section className="rounded-xl border border-sand bg-white p-5">
      <h2 className="font-medium text-forest">Shipping label</h2>

      {labelUrl ? (
        <div className="mt-3 space-y-2 text-sm">
          <p className="text-stone">Tracking: <span className="font-medium text-ink">{tracking}</span></p>
          <a
            href={labelUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-block rounded-full bg-forest px-5 py-2 font-medium text-cream hover:bg-ink"
          >
            View / print label
          </a>
        </div>
      ) : (
        <div className="mt-3">
          <p className="text-sm text-stone">
            Buys the cheapest tracked rate for this order&rsquo;s address &amp; weight, saves the
            tracking number, and marks it shipped.
          </p>
          <button
            onClick={buy}
            disabled={pending}
            className="mt-3 rounded-full bg-moss px-5 py-2 font-medium text-cream transition hover:bg-moss-600 disabled:opacity-50"
          >
            {pending ? "Buying…" : "Buy shipping label"}
          </button>
          {error && <p className="mt-2 text-sm text-clay">{error}</p>}
        </div>
      )}
    </section>
  );
}
