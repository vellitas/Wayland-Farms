import Link from "next/link";
import { getCategoryTree } from "@/lib/catalog";

export async function SiteHeader() {
  const tree = await getCategoryTree();
  const topLevel = tree.map((t) => t.parent).filter((c) => c.productCount > 0);

  return (
    <header className="sticky top-0 z-40 border-b border-sand bg-cream/95 backdrop-blur">
      {/* Announcement / trust bar */}
      <div className="bg-forest text-cream">
        <p className="mx-auto max-w-7xl px-4 py-2 text-center text-xs tracking-wide">
          Non-GMO · Open-Pollinated & Heirloom · Flat-rate seed shipping
        </p>
      </div>

      <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-4">
        <Link href="/" className="shrink-0">
          <span className="font-display text-2xl font-semibold text-forest">Wayland Farms</span>
        </Link>

        <form action="/search" className="relative ml-auto hidden w-full max-w-sm md:block">
          <input
            type="search"
            name="q"
            placeholder="Search 1,000+ varieties…"
            className="w-full rounded-full border border-sand bg-white px-4 py-2 text-sm outline-none focus:border-moss"
          />
        </form>

        <Link
          href="/cart"
          className="ml-auto shrink-0 rounded-full border border-forest px-4 py-2 text-sm font-medium text-forest transition hover:bg-forest hover:text-cream md:ml-0"
        >
          Cart
        </Link>
      </div>

      {/* Category nav */}
      <nav className="border-t border-sand">
        <ul className="mx-auto flex max-w-7xl gap-5 overflow-x-auto px-4 py-2.5 text-sm font-medium text-ink/80">
          {topLevel.map((c) => (
            <li key={c.id} className="whitespace-nowrap">
              <Link href={`/shop/${c.slug}`} className="transition hover:text-moss">
                {c.name}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
