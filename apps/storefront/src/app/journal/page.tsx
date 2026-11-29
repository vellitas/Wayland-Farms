import Link from "next/link";
import type { Metadata } from "next";
import { getPublishedPosts } from "@/lib/journal";
import { BotanicalRule } from "@/components/botanical";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "The Journal, Growing Guides & Seed Knowledge",
  description:
    "Fact-based growing guides, seed-starting calendars, and plant knowledge from Wayland Farms. Practical gardening advice you can trust.",
};

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

export default async function JournalIndex() {
  const posts = await getPublishedPosts();
  return (
    <div className="mx-auto max-w-5xl px-4 py-16">
      <header className="text-center">
        <p className="eyebrow">The Journal</p>
        <h1 className="mt-3 font-display text-5xl font-semibold">Growing guides & seed knowledge</h1>
        <p className="mx-auto mt-4 max-w-xl text-lg text-stone">
          Practical, fact-based gardening guidance, from seed-starting calendars to the stories behind the varieties we grow.
        </p>
        <BotanicalRule className="mt-8" />
      </header>

      <div className="mt-14 grid gap-x-10 gap-y-12 sm:grid-cols-2">
        {posts.map((p) => (
          <article key={p.slug}>
            <p className="eyebrow">{p.category}</p>
            <h2 className="mt-2 font-display text-2xl font-semibold leading-snug">
              <Link href={`/journal/${p.slug}`} className="transition hover:text-moss">
                {p.title}
              </Link>
            </h2>
            <p className="mt-3 text-stone">{p.dek}</p>
            <p className="mt-4 text-sm text-stone">
              {fmtDate(p.date)} · {p.readingMinutes} min read
            </p>
            <Link
              href={`/journal/${p.slug}`}
              className="mt-3 inline-block text-sm font-medium text-moss hover:underline"
            >
              Read guide →
            </Link>
          </article>
        ))}
      </div>
    </div>
  );
}
