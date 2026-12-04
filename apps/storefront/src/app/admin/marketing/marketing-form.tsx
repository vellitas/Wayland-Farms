"use client";

import { useState, useTransition } from "react";
import type { Audience } from "@/lib/marketing";
import { sendTestCampaign, sendCampaignNow } from "./actions";

const PRESETS: Record<string, { subject: string; heading: string; intro: string; body: string }> = {
  seasonal: {
    subject: "It's time to start your seeds 🌱",
    heading: "Your planting window is opening",
    intro: "A quick seasonal nudge from Wayland Farms.",
    body: "Warm-season crops like tomatoes, peppers, and chiles do best started indoors 6–8 weeks before your last frost. Now's the time to get trays going.\n\nShop this season's rare and heirloom varieties at waylandfarms.com.",
  },
  winback: {
    subject: "We saved your garden a spot 🌶",
    heading: "We miss you in the garden",
    intro: "It's been a while, and a new growing season is here.",
    body: "Your favorite rare chiles, heirloom tomatoes, and herbs are back in stock for the season.\n\nCome see what's new, hand-selected for flavor, color, and the home garden.",
  },
};

const AUDIENCES: { key: Audience; label: string; note: string }[] = [
  { key: "subscribers", label: "Opted-in subscribers", note: "Everyone who subscribed. Safest." },
  { key: "lapsed", label: "Lapsed subscribers (win-back)", note: "Subscribers with no order in 180 days." },
  { key: "past_customers", label: "All past customers", note: "Existing-relationship re-permission. Use sparingly; has unsubscribe." },
];

export function MarketingForm({ counts, adminEmail }: { counts: Record<Audience, number>; adminEmail: string }) {
  const [subject, setSubject] = useState("");
  const [heading, setHeading] = useState("");
  const [intro, setIntro] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<Audience>("subscribers");
  const [pending, start] = useTransition();
  const [status, setStatus] = useState("");

  const applyPreset = (k: string) => { const p = PRESETS[k]!; setSubject(p.subject); setHeading(p.heading); setIntro(p.intro); setBody(p.body); };
  const base = { subject, heading, intro, body };

  const sendTest = () => start(async () => {
    setStatus("");
    try { const r = await sendTestCampaign({ ...base, to: adminEmail }); setStatus(r.ok ? `Test sent to ${adminEmail}.` : "Test failed (is Resend configured?)."); }
    catch (e) { setStatus(e instanceof Error ? e.message : "Failed"); }
  });

  const sendReal = () => {
    if (!confirm(`Send "${subject}" to ${counts[audience]} recipients (${audience})? This cannot be undone.`)) return;
    start(async () => {
      setStatus("");
      try { const r = await sendCampaignNow({ ...base, audience }); setStatus(`Sent ${r.sent} of ${r.total} (${r.failed} failed).`); }
      catch (e) { setStatus(e instanceof Error ? e.message : "Failed"); }
    });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
      <div className="space-y-4 rounded-xl border border-sand bg-white p-5">
        <div className="flex gap-2 text-sm">
          <span className="text-stone">Start from:</span>
          <button onClick={() => applyPreset("seasonal")} className="font-medium text-moss hover:underline">Seasonal nudge</button>
          <button onClick={() => applyPreset("winback")} className="font-medium text-moss hover:underline">Win-back</button>
        </div>
        <Field label="Subject"><input value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full rounded-lg border border-sand px-3 py-2 text-sm" /></Field>
        <Field label="Heading (large, in the email)"><input value={heading} onChange={(e) => setHeading(e.target.value)} className="w-full rounded-lg border border-sand px-3 py-2 text-sm" /></Field>
        <Field label="Intro line"><input value={intro} onChange={(e) => setIntro(e.target.value)} className="w-full rounded-lg border border-sand px-3 py-2 text-sm" /></Field>
        <Field label="Body (plain text; blank line = new paragraph)"><textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} className="w-full rounded-lg border border-sand px-3 py-2 text-sm" /></Field>
        {status && <p className="text-sm font-medium text-forest">{status}</p>}
      </div>

      <div className="space-y-4 rounded-xl border border-sand bg-white p-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-stone">Audience</p>
          <div className="mt-2 space-y-2">
            {AUDIENCES.map((a) => (
              <label key={a.key} className={`block cursor-pointer rounded-lg border p-2.5 text-sm ${audience === a.key ? "border-moss bg-moss/5" : "border-sand"}`}>
                <span className="flex items-center justify-between font-medium text-ink">
                  <span><input type="radio" checked={audience === a.key} onChange={() => setAudience(a.key)} className="mr-2 accent-moss" />{a.label}</span>
                  <span className="text-xs text-stone">{counts[a.key]}</span>
                </span>
                <span className="mt-0.5 block pl-6 text-xs text-stone">{a.note}</span>
              </label>
            ))}
          </div>
        </div>
        <button onClick={sendTest} disabled={pending || !adminEmail} className="w-full rounded-lg border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-parchment disabled:opacity-50">Send test to me</button>
        <button onClick={sendReal} disabled={pending || counts[audience] === 0} className="w-full rounded-lg bg-forest px-4 py-2 text-sm font-medium text-cream hover:bg-moss disabled:opacity-50">
          {pending ? "Sending…" : `Send to ${counts[audience]} recipients`}
        </button>
        <p className="text-xs text-stone">Every email includes an unsubscribe link. Order/shipping emails are unaffected.</p>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="text-xs font-medium uppercase tracking-wide text-stone">{label}</span><div className="mt-1">{children}</div></label>;
}
