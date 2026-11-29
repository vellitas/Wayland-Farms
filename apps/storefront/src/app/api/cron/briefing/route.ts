import { getActionQueue, getDashboard } from "@/lib/admin";
import { sendWeeklyBriefing } from "@/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Weekly "business manager" briefing. Triggered by Vercel Cron (see vercel.json),
 * which sends Authorization: Bearer $CRON_SECRET. Emails the admin(s) a prioritized
 * action queue plus the week's numbers.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("unauthorized", { status: 401 });
  }

  const emails = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (emails.length === 0) return new Response("no admin recipients configured", { status: 200 });

  const [actions, d] = await Promise.all([getActionQueue(), getDashboard()]);
  await sendWeeklyBriefing({
    to: emails,
    revThisWeekCents: d.kpis.rev7,
    ordersThisWeek: d.kpis.n7,
    actions,
  });

  return new Response(`briefing sent to ${emails.length} recipient(s); ${actions.length} actions`);
}
