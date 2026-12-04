"use server";

import { createClient, isAllowedAdmin } from "@/lib/supabase/server";
import { sendCampaign, sendTest, type Audience } from "@/lib/marketing";

async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAllowedAdmin(user.email)) throw new Error("Unauthorized");
}

/** Plain text → paragraph HTML, unless the body already contains markup. */
function toHtml(body: string): string {
  if (/<\w+/.test(body)) return body;
  return body.trim().split(/\n{2,}/).map((p) => `<p style="font-size:15px;line-height:1.6;color:#3a4a40;margin:0 0 16px;">${p.replace(/\n/g, "<br/>")}</p>`).join("");
}

type Base = { subject: string; heading: string; intro: string; body: string };

export async function sendTestCampaign(input: Base & { to: string }): Promise<{ ok: boolean }> {
  await requireAdmin();
  if (!input.subject.trim() || !input.body.trim()) throw new Error("Subject and body are required.");
  if (!input.to.trim()) throw new Error("No test address.");
  const ok = await sendTest(input.to, input.subject, input.heading, input.intro, toHtml(input.body));
  return { ok };
}

export async function sendCampaignNow(input: Base & { audience: Audience }): Promise<{ sent: number; failed: number; total: number }> {
  await requireAdmin();
  if (!input.subject.trim() || !input.body.trim()) throw new Error("Subject and body are required.");
  return sendCampaign(input.audience, input.subject, input.heading, input.intro, toHtml(input.body));
}
