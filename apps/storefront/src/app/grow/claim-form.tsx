"use client";

import { useActionState } from "react";
import { claimWelcome, type ClaimState } from "./actions";

const initial: ClaimState = { ok: false };

export function ClaimForm({ src }: { src: string }) {
  const [state, action, pending] = useActionState(claimWelcome, initial);

  if (state.ok && state.code) {
    return (
      <div className="rounded-2xl border border-sand bg-white p-6 text-center">
        <p className="text-3xl" aria-hidden>🌱</p>
        <h2 className="mt-2 font-display text-2xl font-semibold text-forest">{state.already ? "Here's your code" : "You're in"}</h2>
        <p className="mt-1 text-sm text-stone">We also emailed it to {state.email}.</p>
        <div className="mt-4 inline-block rounded-xl border-2 border-dashed border-moss bg-cream px-6 py-4">
          <p className="text-xs uppercase tracking-wide text-stone">15% off your first order</p>
          <p className="mt-1 font-display text-3xl font-bold tracking-widest text-forest">{state.code}</p>
        </div>
        <div className="mt-5">
          <a href="/shop" className="inline-block rounded-full bg-forest px-6 py-2.5 text-sm font-medium text-cream hover:bg-forest/90">Shop the seed catalog</a>
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="rounded-2xl border border-sand bg-white p-6">
      <input type="hidden" name="source" value={src} />
      <label className="block text-sm font-medium text-forest" htmlFor="email">Email address</label>
      <input id="email" name="email" type="email" required autoComplete="email" placeholder="you@example.com"
        className="mt-1 w-full rounded-lg border border-sand px-3 py-2.5 text-sm focus:border-moss focus:outline-none" />
      <label className="mt-3 flex items-start gap-2 text-xs text-stone">
        <input type="checkbox" name="consent" value="yes" className="mt-0.5" />
        <span>Email me my code and occasional growing tips and seasonal offers from Wayland Chiles. Unsubscribe anytime.</span>
      </label>
      {state.error && <p className="mt-2 text-sm text-clay">{state.error}</p>}
      <button type="submit" disabled={pending}
        className="mt-4 w-full rounded-full bg-forest px-6 py-2.5 text-sm font-semibold text-cream hover:bg-forest/90 disabled:opacity-50">
        {pending ? "Getting your code…" : "Get my 15% off"}
      </button>
    </form>
  );
}
