"use server";

import { claimWelcomeDiscount } from "@/lib/grow";
import { sendWelcomeDiscount } from "@/lib/marketing";

export type ClaimState = { ok: boolean; code?: string; already?: boolean; email?: string; error?: string };

export async function claimWelcome(_prev: ClaimState, formData: FormData): Promise<ClaimState> {
  const email = String(formData.get("email") ?? "");
  const consent = formData.get("consent");
  const rawSrc = String(formData.get("source") ?? "web").toLowerCase();
  if (!consent) return { ok: false, error: "Please check the box so we can email your code." };

  const source = rawSrc.startsWith("amazon") ? "amazon-insert" : `optin-${rawSrc.replace(/[^a-z0-9-]/g, "").slice(0, 24) || "web"}`;
  const r = await claimWelcomeDiscount(email, source);
  if (!r.ok) return { ok: false, error: r.error };

  // Best-effort email; the code is also shown on-screen so a mail hiccup never blocks it.
  try { await sendWelcomeDiscount(email.trim().toLowerCase(), r.code); } catch { /* shown on-screen regardless */ }
  return { ok: true, code: r.code, already: r.already, email: email.trim().toLowerCase() };
}
