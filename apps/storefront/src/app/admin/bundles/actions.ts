"use server";

import { revalidatePath } from "next/cache";
import { db, eq, sql, schema } from "@wayland/db";
import { createClient, isAllowedAdmin } from "@/lib/supabase/server";
import { getCostMap } from "@/lib/bundles";

async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !isAllowedAdmin(user.email)) throw new Error("Unauthorized");
}

const slugify = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

type ComponentInput = { productId: string; quantity: number };
type BundleInput = { name: string; theme: string; priceCents: number; components: ComponentInput[] };

async function costOf(components: ComponentInput[]): Promise<number> {
  const cm = await getCostMap();
  return components.reduce((s, c) => s + (cm.get(c.productId) ?? 0) * Math.max(1, c.quantity), 0);
}

async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name) || "bundle";
  let slug = base, i = 1;
  while (((await db.execute(sql`select 1 from products where slug = ${slug} limit 1`)) as unknown[]).length) slug = `${base}-${++i}`;
  return slug;
}

export async function createBundle(input: BundleInput): Promise<{ id: string }> {
  await requireAdmin();
  if (!input.name.trim()) throw new Error("Name required");
  if (input.components.length < 2) throw new Error("A bundle needs at least 2 items");
  const slug = await uniqueSlug(input.name);
  const sku = "BUNDLE-" + slug.toUpperCase();
  const cost = await costOf(input.components);
  const names = (await db.execute(sql`select id, name from products where id in (${sql.join(input.components.map((c) => sql`${c.productId}`), sql`, `)})`)) as unknown as { id: string; name: string }[];
  const nameById = new Map(names.map((n) => [n.id, n.name]));
  const items = input.components.map((c) => `<li>${nameById.get(c.productId) ?? "item"}${c.quantity > 1 ? ` x${c.quantity}` : ""}</li>`).join("");
  const desc = `<p><strong>In this collection:</strong></p><ul>${items}</ul>`;
  const pid = ((await db.execute(sql`
    insert into products (sku, name, slug, kind, short_description, description, price_from_cents, enabled)
    values (${sku}, ${input.name.trim()}, ${slug}, 'seed', ${input.theme.trim() || null}, ${desc}, ${input.priceCents}, false)
    returning id`)) as unknown as { id: string }[])[0]!.id;
  await db.execute(sql`insert into variants (product_id, sku, name, price_cents, cost_cents, stock) values (${pid}, ${sku}, 'Default', ${input.priceCents}, ${cost}, 0)`);
  await db.execute(sql`insert into bundle_components (bundle_product_id, component_product_id, quantity, position) values ${sql.join(input.components.map((c, i) => sql`(${pid}, ${c.productId}, ${Math.max(1, c.quantity)}, ${i})`), sql`, `)}`);
  revalidatePath("/admin/bundles");
  return { id: pid };
}

export async function updateBundle(id: string, input: BundleInput): Promise<void> {
  await requireAdmin();
  if (input.components.length < 2) throw new Error("A bundle needs at least 2 items");
  const cost = await costOf(input.components);
  await db.execute(sql`update products set name = ${input.name.trim()}, short_description = ${input.theme.trim() || null}, price_from_cents = ${input.priceCents}, updated_at = now() where id = ${id}`);
  await db.execute(sql`update variants set price_cents = ${input.priceCents}, cost_cents = ${cost}, updated_at = now() where product_id = ${id}`);
  await db.execute(sql`delete from bundle_components where bundle_product_id = ${id}`);
  await db.execute(sql`insert into bundle_components (bundle_product_id, component_product_id, quantity, position) values ${sql.join(input.components.map((c, i) => sql`(${id}, ${c.productId}, ${Math.max(1, c.quantity)}, ${i})`), sql`, `)}`);
  revalidatePath("/admin/bundles");
}

/** Prepackage: pull component seed and add packed bundle units. */
export async function assembleBundle(id: string, qty: number): Promise<void> {
  await requireAdmin();
  if (!(qty > 0)) throw new Error("Quantity must be positive");
  const comps = (await db.execute(sql`
    select bc.component_product_id cid, bc.quantity q, cp.name,
      coalesce((select sum(stock) from variants v where v.product_id = cp.id), 0) stock
    from bundle_components bc join products cp on cp.id = bc.component_product_id where bc.bundle_product_id = ${id}`)) as unknown as
    { cid: string; q: number; name: string; stock: number }[];
  if (!comps.length) throw new Error("Bundle has no components");
  const short = comps.find((c) => Number(c.stock) < qty * c.q);
  if (short) throw new Error(`Not enough ${short.name}: need ${qty * short.q}, have ${short.stock}`);
  for (const c of comps) {
    await db.execute(sql`update variants set stock = greatest(stock - ${qty * c.q}, 0), updated_at = now() where product_id = ${c.cid}`);
  }
  await db.execute(sql`update variants set stock = stock + ${qty}, updated_at = now() where product_id = ${id}`);
  revalidatePath("/admin/bundles");
}

export async function setBundleEnabled(id: string, enabled: boolean): Promise<void> {
  await requireAdmin();
  await db.update(schema.products).set({ enabled }).where(eq(schema.products.id, id));
  revalidatePath("/admin/bundles");
}

export async function deleteBundle(id: string): Promise<void> {
  await requireAdmin();
  await db.execute(sql`delete from bundle_components where bundle_product_id = ${id}`);
  await db.execute(sql`delete from variants where product_id = ${id}`);
  await db.execute(sql`delete from products where id = ${id}`);
  revalidatePath("/admin/bundles");
}
