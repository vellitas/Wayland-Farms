import Link from "next/link";
import type { Metadata } from "next";
import { getCategoryTree } from "@/lib/catalog";

export const metadata: Metadata = { title: "Shop all seeds" };
export const revalidate = 300;

export default async function ShopIndexPage() {
  const tree = await getCategoryTree();

  return (
    <div className="mx-auto max-w-7xl px-4 py-12">
      <p className="eyebrow">The catalog</p>
      <h1 className="mt-2 font-display text-5xl font-semibold">Shop all seeds</h1>
      <div className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {tree
          .filter((t) => t.parent.productCount > 0)
          .map(({ parent, children }) => (
            <div key={parent.id}>
              <Link
                href={`/shop/${parent.slug}`}
                className="font-display text-xl text-forest hover:text-moss"
              >
                {parent.name}{" "}
                <span className="text-sm font-normal text-stone">({parent.productCount})</span>
              </Link>
              {children.length > 0 && (
                <ul className="mt-2 space-y-1.5 text-sm text-stone">
                  {children.map((c) => (
                    <li key={c.id}>
                      <Link href={`/shop/${c.slug}`} className="hover:text-moss">
                        {c.name} ({c.productCount})
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
      </div>
    </div>
  );
}
