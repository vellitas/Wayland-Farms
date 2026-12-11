import { db, schema, and, eq, sql } from "@wayland/db";
import { revalidatePath } from "next/cache";
import { pingIndexNow } from "@/lib/indexnow";
import { SITE_URL } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Publish scheduled Journal posts whose time has come. Triggered daily by Vercel
 * Cron (see vercel.json), which sends Authorization: Bearer $CRON_SECRET. This is
 * the release-cycle engine: queue approved posts with a publish date and they go
 * live on schedule, one at a time, instead of flooding all at once.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("unauthorized", { status: 401 });
  }

  const due = await db
    .select({ id: schema.journalPosts.id, slug: schema.journalPosts.slug, publishAt: schema.journalPosts.publishAt })
    .from(schema.journalPosts)
    .where(and(eq(schema.journalPosts.status, "scheduled"), sql`${schema.journalPosts.publishAt} <= now()`));

  for (const p of due) {
    await db
      .update(schema.journalPosts)
      .set({ status: "published", publishedAt: p.publishAt ?? new Date(), updatedAt: new Date() })
      .where(eq(schema.journalPosts.id, p.id));
    revalidatePath(`/journal/${p.slug}`);
  }
  let pinged: { ok: boolean; status?: number; reason?: string } | null = null;
  if (due.length > 0) {
    revalidatePath("/journal");
    revalidatePath("/sitemap.xml");
    // Tell IndexNow (Bing/Yandex) about the freshly published posts + the sitemap.
    pinged = await pingIndexNow([
      ...due.map((p) => `${SITE_URL}/journal/${p.slug}`),
      `${SITE_URL}/sitemap.xml`,
    ]);
  }

  return Response.json({ published: due.length, slugs: due.map((p) => p.slug), indexnow: pinged });
}
