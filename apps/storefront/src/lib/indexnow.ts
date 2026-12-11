import { SITE_URL } from "@/lib/site";

/**
 * IndexNow: instantly notify Bing and Yandex (and the engines behind them, which
 * includes the index ChatGPT search draws on) when a URL is published or changed.
 * Google does not participate in IndexNow and discovers pages via the sitemap.
 *
 * The key is public by design. It is served as a static file at /<key>.txt (see
 * apps/storefront/public/) so the engines can verify we own the host. If you rotate
 * the key, rename that file to match.
 */
const KEY = "32f0280ad955fbedcc4579853e68700f";

/** Fire-and-forget ping. Never throws, so a notification failure cannot break publishing. */
export async function pingIndexNow(urls: string[]): Promise<{ ok: boolean; status?: number; reason?: string }> {
  const list = urls.filter(Boolean);
  if (list.length === 0) return { ok: false, reason: "no urls" };

  let host: string;
  try {
    host = new URL(SITE_URL).host;
  } catch {
    return { ok: false, reason: "bad SITE_URL" };
  }
  // A preview/vercel.app host can't self-verify the key convincingly and just adds noise.
  if (host.endsWith(".vercel.app") || host === "localhost") {
    return { ok: false, reason: `skipped for non-production host ${host}` };
  }

  try {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host,
        key: KEY,
        keyLocation: `${SITE_URL}/${KEY}.txt`,
        urlList: list,
      }),
    });
    // 200 and 202 both mean accepted; 4xx means something is off with host/key.
    return { ok: res.ok, status: res.status };
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}
