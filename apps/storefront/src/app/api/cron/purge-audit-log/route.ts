import { db, sql } from "@wayland/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Enforce the audit-log retention policy: delete entries older than 12 months (the
 * retention committed in Amazon's SP-API data-protection review, case 24429935771).
 * Triggered monthly by Vercel Cron (see vercel.json) with Authorization: Bearer $CRON_SECRET.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("unauthorized", { status: 401 });
  }
  const res = (await db.execute(sql`delete from audit_log where created_at < now() - interval '12 months' returning id`)) as unknown as unknown[];
  return Response.json({ ok: true, purged: res.length });
}
