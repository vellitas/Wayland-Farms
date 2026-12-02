import "../migrate/env";
import { db, schema, sql, eq } from "../src/index";
import Anthropic from "@anthropic-ai/sdk";

/**
 * Monthly sourcing refresh. For each vendor offering that has a URL, fetch the
 * page and ask Claude for the current price and stock of that specific variety
 * and pack size, then record a PROPOSAL (never auto-apply) when it differs or
 * cannot be read. The owner reviews proposals on /admin/sourcing.
 *
 * Runs as a GitHub Action (a thorough web pass exceeds a serverless limit).
 *   pnpm --filter @wayland/db exec tsx scripts/refresh-offerings.ts
 * Requires ANTHROPIC_API_KEY and DATABASE_URL (or DIRECT_URL).
 */

const client = new Anthropic();
const MODEL = "claude-opus-4-8";
const CONCURRENCY = 3;
const MAX_PER_RUN = 150;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    found: { type: "boolean" },
    price: { type: "string" },
    inStock: { type: "boolean" },
    note: { type: "string" },
  },
  required: ["found", "price", "inStock", "note"],
} as const;

function htmlToText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#\d+;/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 14000);
}

function proxied(url: string): string {
  const tpl = process.env.SCRAPER_PROXY_TEMPLATE;
  return tpl ? tpl.replace("{url}", encodeURIComponent(url)) : url;
}
async function fetchText(url: string): Promise<string> {
  const once = async (u: string) => {
    try {
      const res = await fetch(u, {
        headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", accept: "text/html" },
        redirect: "follow",
      });
      return { ok: res.ok, body: res.ok ? await res.text() : "" };
    } catch { return { ok: false, body: "" }; }
  };
  let res = await once(url);
  if ((!res.ok || res.body.length < 500) && process.env.SCRAPER_PROXY_TEMPLATE) res = await once(proxied(url));
  return res.body ? htmlToText(res.body) : "";
}

async function check(variety: string, pack: string, pageText: string): Promise<{ found: boolean; price: string; inStock: boolean; note: string }> {
  const resp = await client.messages.create({
    model: MODEL,
    max_tokens: 500,
    thinking: { type: "adaptive" },
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: [{ type: "text", text: `You read a vendor seed page and report the CURRENT price and stock for one specific variety and pack size. Facts only from the page. If the variety/size is not on the page, set found=false. price: USD digits and decimal only ("" if unknown). inStock: true unless the page says sold out/out of stock for that size. note: one short phrase, else "". Never invent a price.` }],
    messages: [{ role: "user", content: `Variety: ${variety}\nPack size: ${pack}\n\nPage:\n${pageText}` }],
  });
  const b = resp.content.find((x) => x.type === "text");
  if (!b || b.type !== "text") return { found: false, price: "", inStock: true, note: "no response" };
  return JSON.parse(b.text);
}

async function main() {
  const rows = (await db.execute(sql`
    select o.id, o.variety, o.pack_label, o.url, o.price_cents, o.in_stock
    from vendor_offerings o
    where o.url is not null and o.url <> ''
    order by o.last_checked_at asc nulls first
    limit ${MAX_PER_RUN}`)) as unknown as {
    id: string; variety: string; pack_label: string | null; url: string; price_cents: number; in_stock: boolean;
  }[];

  let changed = 0, flagged = 0, ok = 0;
  for (let i = 0; i < rows.length; i += CONCURRENCY) {
    const chunk = rows.slice(i, i + CONCURRENCY);
    await Promise.all(chunk.map(async (r) => {
      const text = await fetchText(r.url);
      const set: Record<string, unknown> = { lastCheckedAt: new Date(), proposedPriceCents: null, proposedInStock: null, checkNote: null };
      if (text.length < 150) {
        set.checkNote = "Could not fetch the page (site may block bots). Verify price and stock manually.";
        flagged++;
      } else {
        try {
          const res = await check(r.variety, r.pack_label ?? "", text);
          const notes: string[] = [];
          if (!res.found) {
            set.checkNote = "This size was not found on the page. It may be discontinued or renamed.";
            flagged++;
          } else {
            const newCents = Math.round((parseFloat(res.price) || 0) * 100);
            if (newCents > 0 && newCents !== r.price_cents) { set.proposedPriceCents = newCents; notes.push(`price $${(r.price_cents / 100).toFixed(2)} -> $${(newCents / 100).toFixed(2)}`); }
            if (res.inStock !== r.in_stock) { set.proposedInStock = res.inStock; notes.push(res.inStock ? "back in stock" : "now out of stock"); }
            if (notes.length) { set.checkNote = notes.join("; "); changed++; } else { ok++; }
          }
        } catch (e) {
          set.checkNote = `Check failed: ${(e as Error).message.slice(0, 60)}`;
          flagged++;
        }
      }
      await db.update(schema.vendorOfferings).set(set).where(eq(schema.vendorOfferings.id, r.id));
    }));
  }
  console.log(`Checked ${rows.length} offerings: ${changed} with proposed changes, ${flagged} flagged for manual review, ${ok} unchanged.`);
}

main().then(() => process.exit(0)).catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
