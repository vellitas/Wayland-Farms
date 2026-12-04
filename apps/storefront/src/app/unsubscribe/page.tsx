import Link from "next/link";
import type { Metadata } from "next";
import { verifyUnsub, unsubscribeEmail } from "@/lib/marketing";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Unsubscribe", robots: { index: false } };

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ e?: string; t?: string }> }) {
  const { e, t } = await searchParams;
  const ok = !!e && !!t && verifyUnsub(e, t);
  if (ok) await unsubscribeEmail(e!);

  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center">
      {ok ? (
        <>
          <p className="text-4xl" aria-hidden>🌾</p>
          <h1 className="mt-3 font-display text-3xl font-semibold text-forest">You&apos;re unsubscribed</h1>
          <p className="mt-2 text-sm text-stone"><strong>{e}</strong> won&apos;t receive marketing emails from us. You&apos;ll still get order and shipping confirmations.</p>
        </>
      ) : (
        <>
          <h1 className="font-display text-3xl font-semibold text-forest">Link not valid</h1>
          <p className="mt-2 text-sm text-stone">This unsubscribe link is missing or expired. Email us and we&apos;ll remove you right away.</p>
        </>
      )}
      <Link href="/" className="mt-6 inline-block rounded-full border border-forest px-5 py-2 text-sm font-medium text-forest hover:bg-forest hover:text-cream">Back to Wayland Farms</Link>
    </div>
  );
}
