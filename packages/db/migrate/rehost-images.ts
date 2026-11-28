/**
 * Re-host product images off Ecwid's CDN into Supabase Storage so the store no
 * longer depends on Ecwid. Downloads each cloudfront image, uploads to a public
 * Supabase bucket, and rewrites product_images.url. Idempotent: images already
 * moved (url not on cloudfront) are skipped. Safe to re-run.
 *
 *   pnpm --filter @wayland/db exec tsx migrate/rehost-images.ts
 */
import "./env";
import { db, schema } from "../src/index";
import { eq, sql } from "drizzle-orm";

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const BUCKET = "product-images";

if (!SUPABASE_URL || !SERVICE_KEY) throw new Error("NEXT_PUBLIC_SUPABASE_URL and a Supabase secret key are required");

const authH = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };

const contentType = (path: string) =>
  path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : path.endsWith(".gif") ? "image/gif" : "image/jpeg";

async function ensureBucket() {
  const res = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
    method: "POST",
    headers: { ...authH, "Content-Type": "application/json" },
    body: JSON.stringify({ id: BUCKET, name: BUCKET, public: true }),
  });
  if (res.ok) console.log(`bucket "${BUCKET}" created`);
  else {
    const t = await res.text();
    if (t.includes("already exists") || res.status === 409) console.log(`bucket "${BUCKET}" exists`);
    else throw new Error(`bucket create failed: ${res.status} ${t.slice(0, 120)}`);
  }
}

async function migrateOne(img: { id: string; url: string }): Promise<"ok" | "skip" | "fail"> {
  const objectPath = new URL(img.url).pathname.replace(/^\//, ""); // images/44871590/xxx.jpg
  const dl = await fetch(img.url);
  if (!dl.ok) return "fail";
  const bytes = Buffer.from(await dl.arrayBuffer());

  const up = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${objectPath}`, {
    method: "POST",
    headers: { ...authH, "Content-Type": contentType(objectPath), "x-upsert": "true" },
    body: bytes,
  });
  if (!up.ok) {
    console.warn(`  upload failed ${up.status}: ${(await up.text()).slice(0, 100)}`);
    return "fail";
  }
  const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${objectPath}`;
  await db.update(schema.productImages).set({ url: publicUrl }).where(eq(schema.productImages.id, img.id));
  return "ok";
}

async function main() {
  await ensureBucket();
  const images = (await db.execute(sql`
    select id, url from product_images where url ilike '%cloudfront%' order by id
  `)) as unknown as { id: string; url: string }[];
  console.log(`${images.length} images to re-host\n`);

  let ok = 0,
    fail = 0;
  const CONCURRENCY = 8;
  for (let i = 0; i < images.length; i += CONCURRENCY) {
    const chunk = images.slice(i, i + CONCURRENCY);
    const results = await Promise.all(chunk.map(migrateOne));
    ok += results.filter((r) => r === "ok").length;
    fail += results.filter((r) => r === "fail").length;
    process.stdout.write(`\r  migrated ${ok}/${images.length} (${fail} failed)   `);
  }
  console.log(`\n\nDone. ${ok} re-hosted, ${fail} failed.`);
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error("\nFailed:", e.message);
    process.exit(1);
  });
