import Link from "next/link";
import { getCategoryTree } from "@/lib/catalog";
import { CartLink } from "@/components/cart-link";
import { GrowListLink } from "@/components/grow-list-link";

export async function SiteHeader() {
  const tree = await getCategoryTree();
  const topLevel = tree.map((t) => t.parent).filter((c) => c.productCount > 0);

  return (
    <header className="sticky top-0 z-40 border-b border-sand bg-cream/95 backdrop-blur print:hidden">
      {/* Announcement / trust bar */}
      <div className="bg-forest text-cream">
        <p className="mx-auto max-w-7xl px-4 py-2 text-center text-xs tracking-wide">
          Rare chiles · Heirloom vegetables · Flowers &amp; herbs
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

        <div className="ml-auto flex items-center gap-4 md:ml-0">
          <Link href="/account" className="hidden shrink-0 text-sm font-medium text-forest hover:text-moss sm:inline">Account</Link>
          <GrowListLink />
          <CartLink />
        </div>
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
          <li className="whitespace-nowrap">
            <Link href="/journal" className="font-semibold text-moss transition hover:text-forest">
              Journal
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  );
}
