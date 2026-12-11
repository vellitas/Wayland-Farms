"use client";

import { useState } from "react";
import { createBrowserClient } from "@supabase/ssr";

export function AccountLogin() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const sb = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=/account` } });
    setBusy(false);
    if (error) setErr(error.message); else setSent(true);
  }

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <p className="eyebrow">Your account</p>
      <h1 className="mt-1 font-display text-4xl font-semibold text-forest">Sign in</h1>
      <p className="mt-2 text-sm text-stone">See your order history and reorder your favorite seeds in one tap. We&apos;ll email you a secure sign-in link, no password needed.</p>

      {sent ? (
        <div className="mt-6 rounded-card border border-moss/30 bg-moss/5 p-5 text-sm text-ink">
          <p className="font-medium">Check your email</p>
          <p className="mt-1 text-stone">We sent a sign-in link to <strong>{email}</strong>. Open it on this device to continue.</p>
          <button type="button" onClick={() => { setSent(false); setErr(""); }} className="mt-3 text-sm font-medium text-moss hover:underline">
            Use a different email
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-6 space-y-3">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" className="w-full rounded-lg border border-sand px-3 py-2.5 text-sm" />
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-forest px-4 py-2.5 text-sm font-medium text-cream hover:bg-moss disabled:opacity-50">
            {busy ? "Sending…" : "Email me a sign-in link"}
          </button>
          {err && <p className="text-sm text-clay">{err}</p>}
          <p className="text-xs text-stone">Use the same email you checked out with to see your past orders.</p>
        </form>
      )}
    </div>
  );
}
