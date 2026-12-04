import Link from "next/link";
import { getFeaturedCategories } from "@/lib/catalog";
import { NewsletterSignup } from "@/components/newsletter-signup";

export async function SiteFooter() {
  const cats = await getFeaturedCategories(6);
  return (
    <footer className="mt-20 border-t border-sand bg-parchment print:hidden">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <span className="font-display text-xl font-semibold text-forest">Wayland Farms</span>
          <p className="mt-3 max-w-xs text-sm text-stone">
            Rare, heirloom, and organic seeds, selected for flavor, color, and the home garden.
          </p>
          <NewsletterSignup />
        </div>
        <nav>
          <h4 className="text-sm font-semibold text-forest">Shop</h4>
          <ul className="mt-3 space-y-2 text-sm text-stone">
            {cats.map((c) => (
              <li key={c.id}>
                <Link href={`/shop/${c.slug}`} className="hover:text-moss">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav>
          <h4 className="text-sm font-semibold text-forest">Grow</h4>
          <ul className="mt-3 space-y-2 text-sm text-stone">
            <li><Link href="/journal" className="hover:text-moss">The Journal</Link></li>
            <li><Link href="/journal/when-to-start-seeds-indoors" className="hover:text-moss">Seed-Starting Guide</Link></li>
            <li><Link href="/journal/heirloom-hybrid-open-pollinated" className="hover:text-moss">Heirloom vs. Hybrid</Link></li>
          </ul>
        </nav>
        <nav>
          <h4 className="text-sm font-semibold text-forest">Help</h4>
          <ul className="mt-3 space-y-2 text-sm text-stone">
            <li><Link href="/shipping" className="hover:text-moss">Shipping</Link></li>
            <li><Link href="/returns" className="hover:text-moss">Returns &amp; Guarantee</Link></li>
            <li><Link href="/contact" className="hover:text-moss">Contact</Link></li>
            <li><Link href="/privacy" className="hover:text-moss">Privacy</Link></li>
            <li><Link href="/terms" className="hover:text-moss">Terms of Service</Link></li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-sand">
        <p className="mx-auto max-w-7xl px-4 py-5 text-xs text-stone">
          © {new Date().getFullYear()} Wayland Farms. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
