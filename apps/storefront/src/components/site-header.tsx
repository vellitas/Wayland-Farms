import Link from "next/link";
import { getNavGroups } from "@/lib/catalog";
import { CartLink } from "@/components/cart-link";
import { GrowListLink } from "@/components/grow-list-link";
import { ShopNav } from "@/components/shop-nav";
import { MobileMenu } from "@/components/mobile-menu";

export async function SiteHeader() {
  const groups = await getNavGroups();

  return (
    <header className="sticky top-0 z-40 border-b border-sand bg-cream/95 backdrop-blur print:hidden">
      {/* Announcement / trust bar */}
      <div className="bg-forest text-cream">
        <p className="mx-auto max-w-7xl px-4 py-2 text-center text-xs tracking-wide">
          Rare chiles · Heirloom vegetables · Flowers &amp; herbs
        </p>
      </div>

      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-4">
        <MobileMenu groups={groups} />

        <Link href="/" className="shrink-0">
          <span className="font-display text-xl font-semibold text-forest sm:text-2xl">Wayland Farms</span>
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

      {/* Desktop nav: Shop mega-menu + Journal. Mobile uses the drawer above. */}
      <ShopNav groups={groups} />
    </header>
  );
}
