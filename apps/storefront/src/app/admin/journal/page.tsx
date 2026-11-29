import { db, schema, desc } from "@wayland/db";
import { JournalManager, type AdminPost } from "./journal-manager";

export const dynamic = "force-dynamic";

export default async function AdminJournalPage() {
  const rows = await db.select().from(schema.journalPosts).orderBy(desc(schema.journalPosts.updatedAt));
  const posts: AdminPost[] = rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    dek: r.dek,
    category: r.category,
    bodyHtml: r.bodyHtml,
    faqs: r.faqs ?? [],
    readingMinutes: r.readingMinutes,
    status: r.status,
    publishAt: r.publishAt ? r.publishAt.toISOString() : null,
    updatedAt: r.updatedAt.toISOString(),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Journal</h1>
        <p className="mt-1 text-sm text-stone">
          Draft fact-based growing guides with AI, review, then publish. Published posts appear on
          the public Journal with FAQ schema for search and answer engines.
        </p>
      </div>
      <JournalManager initialPosts={posts} />
    </div>
  );
}
