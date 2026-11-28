import { getFeedProducts } from "@/lib/catalog";
import { excerpt } from "@/lib/format";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// Regenerated at most hourly.
export const revalidate = 3600;

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function GET() {
  const products = (await getFeedProducts()).filter((p) => p.imageUrl && p.priceCents > 0);

  const items = products
    .map((p) => {
      const desc = excerpt(p.description, 500) || p.name;
      return `
    <item>
      <g:id>${esc(p.sku)}</g:id>
      <g:title>${esc(p.name)}</g:title>
      <g:description>${esc(desc)}</g:description>
      <g:link>${SITE_URL}/product/${p.slug}</g:link>
      <g:image_link>${esc(p.imageUrl!)}</g:image_link>
      <g:availability>${p.inStock ? "in_stock" : "out_of_stock"}</g:availability>
      <g:price>${(p.priceCents / 100).toFixed(2)} USD</g:price>
      <g:brand>${esc(SITE_NAME)}</g:brand>
      <g:condition>new</g:condition>
      <g:mpn>${esc(p.sku)}</g:mpn>
      <g:shipping_weight>${p.shippingWeightOz.toFixed(1)} oz</g:shipping_weight>
      <g:google_product_category>Home &amp; Garden &gt; Plants &gt; Seeds &gt; Seeds &amp; Seed Tape</g:google_product_category>${
        p.categoryName ? `\n      <g:product_type>${esc(p.categoryName)}</g:product_type>` : ""
      }
    </item>`;
    })
    .join("");

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>${esc(SITE_NAME)}</title>
    <link>${SITE_URL}</link>
    <description>Rare, heirloom and organic seeds.</description>${items}
  </channel>
</rss>`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}
