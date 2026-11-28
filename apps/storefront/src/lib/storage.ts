import "server-only";

/**
 * Re-host a remote image into our public Supabase Storage bucket so the store
 * never depends on a supplier's CDN (and so next/image can optimize it).
 * Mirrors the one-off migrate/rehost-images.ts script, but runs at save time.
 */

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const BUCKET = "product-images";

/** True if the URL already lives in our Supabase Storage. */
export function isRehosted(url: string): boolean {
  return !!SUPABASE_URL && url.startsWith(`${SUPABASE_URL}/storage/`);
}

function extFromUrl(u: string): string {
  const path = (u.split("?")[0] ?? u).toLowerCase();
  const m = path.match(/\.(png|webp|gif|jpe?g)$/);
  return m?.[1] ? m[1].replace("jpeg", "jpg") : "jpg";
}

export function contentType(ext: string): string {
  return ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
}

/** Upload raw bytes to a path in the bucket; returns the public URL or null. */
export async function putImage(bytes: Buffer, objectPath: string, ct: string): Promise<string | null> {
  if (!SUPABASE_URL || !SERVICE_KEY) return null;
  const up = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${objectPath}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": ct, "x-upsert": "true" },
    body: bytes as unknown as BodyInit,
  });
  if (!up.ok) return null;
  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${objectPath}`;
}

/**
 * Download `remoteUrl` and store it under imports/<slug>/cover.<ext>.
 * Returns the public Supabase URL, or null on any failure (caller should fall
 * back to the original URL so nothing is lost).
 */
export async function rehostImage(remoteUrl: string, slug: string): Promise<string | null> {
  if (!SUPABASE_URL || !SERVICE_KEY) return null;
  if (isRehosted(remoteUrl)) return remoteUrl;
  try {
    const dl = await fetch(remoteUrl, {
      headers: {
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      },
    });
    if (!dl.ok) return null;
    const bytes = Buffer.from(await dl.arrayBuffer());
    if (bytes.byteLength < 500) return null; // not a real image

    const ext = extFromUrl(remoteUrl);
    const path = `imports/${(slug || "product").slice(0, 60)}/cover.${ext}`;
    return await putImage(bytes, path, contentType(ext));
  } catch {
    return null;
  }
}
