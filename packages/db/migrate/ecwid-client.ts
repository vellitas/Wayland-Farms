/**
 * Minimal Ecwid REST API v3 client for migration.
 * Handles bearer auth, offset/limit pagination, and 429 rate-limit backoff
 * (Ecwid allows 600 req/min/token).
 */

const BASE = "https://app.ecwid.com/api/v3";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set. See .env.example.`);
  return v;
}

export type EcwidPage<T> = {
  total: number;
  count: number;
  offset: number;
  limit: number;
  items: T[];
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class EcwidClient {
  private storeId = env("ECWID_STORE_ID");
  private token = env("ECWID_API_TOKEN");

  private async request<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
    const url = new URL(`${BASE}/${this.storeId}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));

    for (let attempt = 0; attempt < 6; attempt++) {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${this.token}`, Accept: "application/json" },
      });

      if (res.status === 429) {
        const retryAfter = Number(res.headers.get("Retry-After") ?? 2);
        console.warn(`  rate limited; waiting ${retryAfter}s…`);
        await sleep(retryAfter * 1000);
        continue;
      }
      if (!res.ok) {
        throw new Error(`Ecwid ${path} → ${res.status} ${res.statusText}: ${await res.text()}`);
      }
      return (await res.json()) as T;
    }
    throw new Error(`Ecwid ${path} — exhausted retries (rate limited).`);
  }

  /** Fetch every item from a paginated collection endpoint. */
  async paginate<T>(path: string, params: Record<string, string | number> = {}): Promise<T[]> {
    const limit = 100;
    const all: T[] = [];
    let offset = 0;
    for (;;) {
      const page = await this.request<EcwidPage<T>>(path, { ...params, offset, limit });
      all.push(...page.items);
      process.stdout.write(`\r  ${path}: ${all.length}/${page.total}   `);
      offset += page.limit;
      if (offset >= page.total || page.items.length === 0) break;
      await sleep(120); // stay well under 600/min
    }
    process.stdout.write("\n");
    return all;
  }

  async profile(): Promise<unknown> {
    return this.request("profile");
  }
}
