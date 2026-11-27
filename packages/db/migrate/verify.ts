import "./env";
import { db } from "../src/index";
import { sql } from "drizzle-orm";

async function main() {
  const counts = await db.execute(sql`
    select
      (select count(*) from categories)        as categories,
      (select count(*) from products)          as products,
      (select count(*) from products where enabled) as products_enabled,
      (select count(*) from variants)          as variants,
      (select count(*) from product_images)    as images,
      (select count(*) from product_categories) as cat_links,
      (select count(*) from products where days_to_maturity is not null) as with_dtm,
      (select count(*) from products where organic) as organic
  `);
  console.table(counts);

  const sample = await db.execute(sql`
    select p.name, p.slug, p.price_from_cents, p.days_to_maturity, p.organic,
           (select count(*) from product_images i where i.product_id = p.id) as imgs,
           (select count(*) from product_categories pc where pc.product_id = p.id) as cats,
           v.stock
    from products p
    join variants v on v.product_id = p.id
    where p.enabled and p.price_from_cents > 0
    order by p.name
    limit 5
  `);
  console.log("\nSample products:");
  console.table(sample);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
