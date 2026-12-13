import "../migrate/env";
import { db, sql } from "../src/index";

const AJI = "eec1b874-59b8-43b7-9658-00f874c3f994";
const SFG = "87927f47-4574-4a4b-aa51-5d2e93f04ef8";

// PO #11846486 received lines. `stock` is the ABSOLUTE target (baseline + packets) so
// re-running is idempotent even after the earlier partial run bumped one variety.
const RECEIVE: Record<string, { packets: number; stock: number; seedsPerPacket: number; supplier: string; sku: string | null; lot: string | null; germ: number; germDate: string }> = {
  "Fish Pepper Seeds":           { packets: 57,  stock: 65,  seedsPerPacket: 23, supplier: "True Leaf Market", sku: "80956", lot: "200739", germ: 93, germDate: "2026-09-16" }, // 8 + 57
  "Shishito Sweet Pepper Seeds": { packets: 58,  stock: 96,  seedsPerPacket: 23, supplier: "True Leaf Market", sku: "42074", lot: "228518", germ: 80, germDate: "2026-06-01" }, // 38 + 58 (already applied)
  "Santa Fe Grande Chile Seeds": { packets: 340, stock: 419, seedsPerPacket: 25, supplier: "True Leaf Market", sku: "33813", lot: "216375", germ: 90, germDate: "2026-08-06" }, // 79 + 340 (170 x 2 packets)
};

async function main() {
  await db.execute(sql`
    create table if not exists seed_lots (
      id uuid primary key default gen_random_uuid(),
      variant_id uuid references variants(id) on delete set null,
      product_id uuid references products(id) on delete set null,
      purchase_order_item_id uuid references purchase_order_items(id) on delete set null,
      supplier text, vendor_sku text, lot_code text,
      germination_pct integer, germ_test_date date,
      seeds_per_packet integer, packets_added integer,
      received_at timestamptz not null default now(),
      notes text,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`);

  // Vault swap (idempotent: no-op if already swapped).
  const v = (await db.execute(sql`select id from products where name='Heat & Sustenance Survival Vault' limit 1`)) as unknown as { id: string }[];
  if (v[0]) {
    const swapped = (await db.execute(sql`update bundle_components set component_product_id=${SFG} where bundle_product_id=${v[0].id} and component_product_id=${AJI} returning id`)) as unknown as unknown[];
    await db.execute(sql`update products set description = replace(description, 'Aji Amarillo Chile Seeds', 'Santa Fe Grande Chile Seeds'), updated_at=now() where id=${v[0].id}`);
    console.log(`vault swap: ${swapped.length ? "Aji -> Santa Fe Grande" : "already swapped"}`);
  }

  const po = (await db.execute(sql`select id from purchase_orders where reference='11846486' and status in ('on_order','received') order by created_at desc limit 1`)) as unknown as { id: string }[];
  if (!po[0]) { console.log("no PO #11846486 found"); process.exit(0); }
  const poId = po[0].id;

  const items = (await db.execute(sql`
    select i.id item_id, i.product_id, p.name prod,
      (select v.id from variants v where v.product_id=p.id order by v.price_cents limit 1) variant_id
    from purchase_order_items i join products p on p.id=i.product_id where i.purchase_order_id=${poId}`)) as unknown as
    { item_id: string; product_id: string; prod: string; variant_id: string }[];

  for (const it of items) {
    const cfg = RECEIVE[it.prod];
    if (!cfg || !it.variant_id) { console.log(`  skip ${it.prod}`); continue; }
    await db.execute(sql`update variants set stock=${cfg.stock}, seed_count=${cfg.seedsPerPacket}, updated_at=now() where id=${it.variant_id}`);
    await db.execute(sql`update purchase_order_items set stocked_variant_id=${it.variant_id}, packets_added=${cfg.packets}, received_at=now() where id=${it.item_id}`);
    await db.execute(sql`delete from seed_lots where purchase_order_item_id=${it.item_id}`); // idempotent re-run
    await db.execute(sql`
      insert into seed_lots (variant_id, product_id, purchase_order_item_id, supplier, vendor_sku, lot_code, germination_pct, germ_test_date, seeds_per_packet, packets_added)
      values (${it.variant_id}, ${it.product_id}, ${it.item_id}, ${cfg.supplier}, ${cfg.sku}, ${cfg.lot}, ${cfg.germ}, ${cfg.germDate}, ${cfg.seedsPerPacket}, ${cfg.packets})`);
    console.log(`  ${it.prod}: stock=${cfg.stock}, ${cfg.seedsPerPacket} seeds/pkt, +${cfg.packets} | lot ${cfg.lot ?? "(none)"} germ ${cfg.germ}% ${cfg.germDate}`);
  }
  await db.execute(sql`update purchase_orders set status='received', received_at=now(), updated_at=now() where id=${poId}`);
  console.log("PO #11846486 received.");
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
