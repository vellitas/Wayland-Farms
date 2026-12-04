import type { Metadata } from "next";
import { Fraunces, Inter } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { CartProvider } from "@/lib/cart/cart-context";
import { GrowListProvider } from "@/lib/grow-list/grow-list-context";
import { CompareProvider } from "@/lib/compare/compare-context";
import { CompareBar } from "@/components/compare-bar";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  variable: "--font-fraunces",
  display: "swap",
  axes: ["opsz"],
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Wayland Farms, Heirloom & Organic Seeds",
    template: "%s · Wayland Farms",
  },
  description:
    "Rare, heirloom, and organic vegetable, chile, and flower seeds. Hand-selected for flavor, color, and the home garden.",
  alternates: { canonical: "/" },
  verification: { google: "_RPiMHAA7BrQSzaeCBoIR1eMXDFivuUC3pVjmgp489k" },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: "Wayland Farms, Heirloom & Organic Seeds",
    description: "Rare, heirloom, and organic seeds. Hand-selected for flavor, color, and the home garden.",
  },
};

const orgJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: SITE_NAME,
  url: SITE_URL,
  description: "Premium rare, heirloom, and organic seed retailer.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fraunces.variable} ${inter.variable}`}>
      <body className="flex min-h-screen flex-col">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }} />
        <CartProvider>
          <GrowListProvider>
            <CompareProvider>
              <SiteHeader />
              <main className="flex-1">{children}</main>
              <SiteFooter />
              <CompareBar />
            </CompareProvider>
          </GrowListProvider>
        </CartProvider>
      </body>
    </html>
  );
}
