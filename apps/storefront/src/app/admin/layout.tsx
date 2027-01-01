import Link from "next/link";
import type { Metadata } from "next";
import { createClient, isAllowedAdmin } from "@/lib/supabase/server";
import { signOut } from "./actions";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const authed = !!user && isAllowedAdmin(user.email);

  // Login page renders without the chrome.
  if (!authed) return <div className="bg-cream">{children}</div>;

  return (
    <div className="min-h-screen bg-cream">
      <header className="border-b border-sand bg-white print:hidden">
        <div className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-3">
          <Link href="/admin" className="font-display text-lg font-semibold text-forest">
            Wayland Admin
          </Link>
          <nav className="flex gap-4 text-sm text-ink/80">
            <Link href="/admin" className="hover:text-moss">Dashboard</Link>
            <Link href="/admin/products" className="hover:text-moss">Products</Link>
            <Link href="/admin/orders" className="hover:text-moss">Orders</Link>
            <Link href="/admin/abandoned" className="hover:text-moss">Abandoned</Link>
            <Link href="/admin/discounts" className="hover:text-moss">Discounts</Link>
            <Link href="/admin/seo" className="hover:text-moss">SEO</Link>
            <Link href="/admin/journal" className="hover:text-moss">Journal</Link>
            <Link href="/admin/margins" className="hover:text-moss">Margins</Link>
            <Link href="/admin/pricing" className="hover:text-moss">Pricing</Link>
            <Link href="/admin/sourcing" className="hover:text-moss">Sourcing</Link>
            <Link href="/admin/purchase-orders" className="hover:text-moss">Orders out</Link>
            <Link href="/admin/taxes" className="hover:text-moss">Taxes</Link>
            <Link href="/admin/opportunities" className="hover:text-moss">Opportunities</Link>
            <Link href="/admin/bundles" className="hover:text-moss">Bundles</Link>
            <Link href="/admin/labels" className="hover:text-moss">Labels</Link>
            <Link href="/admin/ship" className="hover:text-moss">Ship</Link>
            <Link href="/admin/advertising" className="hover:text-moss">Advertising</Link>
            <Link href="/admin/marketing" className="hover:text-moss">Marketing</Link>
            <Link href="/admin/trends" className="hover:text-moss">Trends</Link>
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm text-stone">
            <span>{user.email}</span>
            <form action={signOut}>
              <button className="rounded-full border border-sand px-3 py-1.5 hover:border-forest">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8">{children}</main>
    </div>
  );
}
