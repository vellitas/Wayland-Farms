export function formatPrice(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

/**
 * Order-item display name. Amazon listing titles cram the description after a " | "
 * (or a line break), so an order line can carry the whole thing. We only want the
 * title. Our own clean names have no separator and pass through unchanged.
 */
export function itemTitle(name: string): string {
  return (name.split(/\s*\|\s*|\r?\n/)[0] ?? name).trim();
}

/** Strip HTML to a plain-text excerpt for cards/meta. */
export function excerpt(html: string, max = 160): string {
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}
