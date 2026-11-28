import map from "./legacy-redirects.json";

const products = map.products as Record<string, string>;
const categories = map.categories as Record<string, string>;

/**
 * Map an old Ecwid URL path to its new destination for a 301.
 *  - /Name-p<ecwidId>  → /product/<slug>   (or /shop if removed/disabled)
 *  - /Name-c<ecwidId>  → /shop/<slug>
 * Returns null if the path isn't a legacy product/category URL.
 */
export function resolveLegacyRedirect(pathname: string): string | null {
  const p = pathname.match(/^\/[^/]+-p(\d+)\/?$/);
  if (p) {
    const slug = products[p[1]!];
    return slug ? `/product/${slug}` : "/shop";
  }
  const c = pathname.match(/^\/[^/]+-c(\d+)\/?$/);
  if (c) {
    const slug = categories[c[1]!];
    return slug ? `/shop/${slug}` : "/shop";
  }
  return null;
}
