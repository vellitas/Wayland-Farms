"use client";

import { useState } from "react";
import { subscribeToNewsletter } from "@/app/actions";

export function NewsletterSignup() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    const res = await subscribeToNewsletter(email);
    if (res.ok) { setState("done"); }
    else { setState("error"); setMsg(res.error ?? "Try again."); }
  }

  if (state === "done") {
    return <p className="mt-4 text-sm text-moss-600">Thanks! You&apos;re on the list for planting tips and seasonal offers. 🌱</p>;
  }

  return (
    <form onSubmit={submit} className="mt-4">
      <p className="text-sm text-stone">Planting tips &amp; seasonal offers, no spam.</p>
      <div className="mt-2 flex gap-2">
        <input
          type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          className="min-w-0 flex-1 rounded-lg border border-sand bg-white px-3 py-2 text-sm outline-none focus:border-moss"
        />
        <button disabled={state === "busy"} className="shrink-0 rounded-lg bg-forest px-4 py-2 text-sm font-medium text-cream hover:bg-moss disabled:opacity-50">
          {state === "busy" ? "…" : "Subscribe"}
        </button>
      </div>
      {state === "error" && <p className="mt-1 text-xs text-clay">{msg}</p>}
    </form>
  );
}
