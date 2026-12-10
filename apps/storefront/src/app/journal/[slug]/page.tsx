import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPostBySlug, JOURNAL } from "@/lib/journal";
import { SITE_URL, SITE_NAME } from "@/lib/site";
import { BotanicalRule } from "@/components/botanical";

export const revalidate = 300;

export function generateStaticParams() {
  return JOURNAL.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPostBySlug(slug);
  if (!post) return { title: "Journal" };
  return {
    title: post.title,
    description: post.dek,
    openGraph: { title: post.title, description: post.dek, type: "article" },
  };
}

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

export default async function JournalPost({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = await getPostBySlug(slug);
  if (!post) notFound();

  // Structured data: Article + Breadcrumb + FAQPage, enriched so answer engines and
  // search can parse and cite the post confidently.
  const url = `${SITE_URL}/journal/${post.slug}`;
  const wordCount = post.bodyHtml.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
  const org = { "@type": "Organization", name: SITE_NAME, url: SITE_URL };
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: post.title,
        description: post.dek,
        datePublished: post.date,
        dateModified: post.date,
        inLanguage: "en-US",
        articleSection: post.category,
        wordCount,
        mainEntityOfPage: { "@type": "WebPage", "@id": url },
        author: org,
        publisher: org,
        keywords: [post.category, "growing guide", "seed starting"].join(", "),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "Journal", item: `${SITE_URL}/journal` },
          { "@type": "ListItem", position: 3, name: post.title, item: url },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: post.faqs.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };

  return (
    <article className="mx-auto max-w-3xl px-4 py-16">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <nav className="text-sm text-stone">
        <Link href="/journal" className="hover:text-moss">The Journal</Link>
        <span className="px-1">/</span>
        <span>{post.category}</span>
      </nav>

      <header className="mt-4">
        <p className="eyebrow">{post.category}</p>
        <h1 className="mt-3 font-display text-4xl font-semibold leading-tight md:text-5xl">{post.title}</h1>
        <p className="mt-4 text-xl text-stone">{post.dek}</p>
        <p className="mt-4 text-sm text-stone">
          {fmtDate(post.date)} · {post.readingMinutes} min read
        </p>
      </header>

      <div className="prose mt-10" dangerouslySetInnerHTML={{ __html: post.bodyHtml }} />

      <BotanicalRule className="my-12" />

      <section>
        <h2 className="font-display text-2xl font-semibold">Frequently asked</h2>
        <dl className="mt-5 divide-y divide-sand border-y border-sand">
          {post.faqs.map((f) => (
            <div key={f.q} className="py-4">
              <dt className="font-medium text-forest">{f.q}</dt>
              <dd className="mt-1.5 text-stone">{f.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-12 rounded-card bg-parchment p-8 text-center">
        <p className="eyebrow">From our catalog</p>
        <p className="mt-2 font-display text-2xl text-forest">Ready to start growing?</p>
        <Link
          href="/shop"
          className="mt-5 inline-block rounded-full bg-moss px-7 py-3.5 font-medium text-cream transition hover:bg-moss-600"
        >
          Browse seeds
        </Link>
      </div>
    </article>
  );
}
