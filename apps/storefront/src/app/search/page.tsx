import type { Metadata } from "next";
import { searchProducts } from "@/lib/catalog";
import { ProductCard } from "@/components/product-card";

export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q = "" } = await searchParams;
  const results = await searchProducts(q, 48);

  return (
    <div className="mx-auto max-w-7xl px-4 py-12">
      <form action="/search" className="mx-auto max-w-xl">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search varieties…"
          className="w-full rounded-full border border-sand bg-white px-5 py-3 outline-none focus:border-moss"
        />
      </form>

      {q && (
        <p className="mt-8 text-sm text-stone">
          {results.length} result{results.length === 1 ? "" : "s"} for “{q}”
        </p>
      )}

      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {results.map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </div>
    </div>
  );
}
