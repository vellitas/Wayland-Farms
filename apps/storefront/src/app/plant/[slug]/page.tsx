import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPlantingInfo } from "@/lib/planting";
import { getAllProductSlugs } from "@/lib/catalog";
import { SITE_URL, SUPPORT_EMAIL } from "@/lib/site";

// Static QR landing pages (plant slug == product slug): prebuild + revalidate hourly
// instead of rendering on every scan.
export const revalidate = 3600;
export async function generateStaticParams() {
  return (await getAllProductSlugs()).map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const p = await getPlantingInfo(slug);
  if (!p) return { title: "Planting instructions" };
  return {
    title: `How to grow ${p.canonicalName} — Planting instructions`,
    description: `Sowing, spacing, and growing instructions for ${p.canonicalName} from Wayland Farms.`,
    alternates: { canonical: `/plant/${slug}` },
    robots: { index: false }, // packet landing page, not a storefront page to rank
  };
}

export default async function PlantPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await getPlantingInfo(slug);
  if (!p) notFound();

  const g = p.guide;
  const specs: { label: string; value: string }[] = [
    p.daysToMaturity != null ? { label: "Days to maturity", value: `${p.daysToMaturity} days` } : null,
    { label: "Sun", value: p.sun ?? g?.sun ?? "Full sun" },
    p.spacingInches != null ? { label: "Spacing", value: `${p.spacingInches} in` } : g?.spacing ? { label: "Spacing", value: g.spacing } : null,
    p.plantingDepthInches ? { label: "Sow depth", value: `${p.plantingDepthInches} in` } : g?.depth ? { label: "Sow depth", value: g.depth } : null,
    p.germinationDays ? { label: "Germination", value: `${p.germinationDays} days` } : g?.germDays ? { label: "Germination", value: g.germDays } : null,
    g?.germTemp ? { label: "Soil temp", value: g.germTemp } : null,
    g?.startIndoors ? { label: "Start", value: g.startIndoors } : null,
    p.hardinessZones ? { label: "Zones", value: p.hardinessZones } : null,
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <p className="eyebrow">Wayland Chiles · Planting instructions</p>
      <h1 className="mt-2 font-display text-4xl font-semibold leading-tight text-forest">
        How to grow {p.canonicalName}
      </h1>
      {p.latinName && <p className="mt-1 text-lg italic text-stone">{p.latinName}</p>}
      {p.shortDescription && <p className="mt-4 text-ink/85">{p.shortDescription}</p>}

      <div className="mt-8 rounded-card border border-sand bg-white p-5">
        <p className="eyebrow">At a glance</p>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
          {specs.map((s) => (
            <div key={s.label}>
              <dt className="text-xs font-medium uppercase tracking-wide text-stone">{s.label}</dt>
              <dd className="mt-0.5 font-medium text-ink">{s.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {g && (
        <section className="mt-8">
          <h2 className="font-display text-2xl font-semibold text-forest">Sowing &amp; care</h2>
          <ul className="mt-4 space-y-2.5 text-ink/85">
            {g.tips.map((t) => (
              <li key={t} className="flex gap-2">
                <span className="text-sage">•</span>
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm text-stone">
            General guidance for {g.crop.toLowerCase()}. Always check your local last-frost date and USDA zone.
          </p>
        </section>
      )}

      <div className="mt-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-sand pt-6 text-sm text-stone">
        <Link href={`/product/${p.slug}`} className="font-medium text-moss hover:text-forest">
          View {p.canonicalName} →
        </Link>
        <span className="hidden sm:inline">·</span>
        <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-forest">{SUPPORT_EMAIL}</a>
        <span className="hidden sm:inline">·</span>
        <a href={SITE_URL} className="hover:text-forest">waylandfarms.com</a>
      </div>
    </div>
  );
}
