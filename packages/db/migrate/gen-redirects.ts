/** Generate the legacy Ecwid URL → new slug map for 301 redirects. */
import "./env";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "../src/index";

async function main() {
  const prods = await db.query.products.findMany({
    columns: { ecwidId: true, slug: true, enabled: true },
  });
  const cats = await db.query.categories.findMany({
    columns: { ecwidId: true, slug: true },
  });

  const products: Record<string, string> = {};
  for (const p of prods) if (p.ecwidId && p.enabled) products[p.ecwidId] = p.slug;
  const categories: Record<string, string> = {};
  for (const c of cats) if (c.ecwidId) categories[c.ecwidId] = c.slug;

  const out = join(process.cwd(), "..", "..", "apps", "storefront", "src", "lib", "legacy-redirects.json");
  writeFileSync(out, JSON.stringify({ products, categories }));
  console.log(
    `wrote ${Object.keys(products).length} product + ${Object.keys(categories).length} category redirects → ${out}`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
