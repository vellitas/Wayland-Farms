import "server-only";

/**
 * Amazon Selling Partner API (SP-API) client primitives.
 *
 * Auth is Login-with-Amazon only (current SP-API no longer requires AWS SigV4):
 * a long-lived refresh token is exchanged for a short-lived access token, sent as
 * x-amz-access-token.
 *
 * We deliberately use only the NON-PII Orders role: order id, items (SKU/qty/price),
 * totals, and status. We do NOT request the buyer's name/address (that needs the
 * restricted Direct-to-Consumer Shipping role + Amazon's security review). Amazon
 * prints the shipping label when you buy postage there, so we don't need the address
 * in-app, and buyer PII never enters our database.
 *
 * Everything no-ops with a clear error until these env vars are set:
 *   AMAZON_LWA_CLIENT_ID, AMAZON_LWA_CLIENT_SECRET, AMAZON_SP_REFRESH_TOKEN
 *   AMAZON_MARKETPLACE_IDS   e.g. "A2EUQ1WTGCTBG2" (Canada) or "ATVPDKIKX0DER,A2EUQ1WTGCTBG2"
 *   AMAZON_SP_ENDPOINT       optional; defaults to the North America endpoint
 */

const ENDPOINT = process.env.AMAZON_SP_ENDPOINT || "https://sellingpartnerapi-na.amazon.com";
const LWA_TOKEN_URL = "https://api.amazon.com/auth/o2/token";

// Common marketplace ids, for reference when building MarketplaceIds params.
export const MARKETPLACE = { US: "ATVPDKIKX0DER", CA: "A2EUQ1WTGCTBG2", MX: "A1AM78C64UM0Y8" } as const;

export function amazonConfigured(): boolean {
  return Boolean(process.env.AMAZON_LWA_CLIENT_ID && process.env.AMAZON_LWA_CLIENT_SECRET && process.env.AMAZON_SP_REFRESH_TOKEN);
}
function marketplaceIds(): string {
  return process.env.AMAZON_MARKETPLACE_IDS || MARKETPLACE.US;
}

// Cache the access token for its lifetime (LWA tokens last ~1h).
let cached: { token: string; expiresAt: number } | null = null;
async function getAccessToken(): Promise<string> {
  if (!amazonConfigured()) throw new Error("Amazon SP-API is not configured.");
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const res = await fetch(LWA_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: process.env.AMAZON_SP_REFRESH_TOKEN!,
      client_id: process.env.AMAZON_LWA_CLIENT_ID!,
      client_secret: process.env.AMAZON_LWA_CLIENT_SECRET!,
    }),
  });
  if (!res.ok) throw new Error(`LWA token exchange failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: j.access_token, expiresAt: Date.now() + j.expires_in * 1000 };
  return j.access_token;
}

/** Signed SP-API request. Pass an explicit accessToken (e.g. an RDT) for PII paths. */
async function spFetch<T>(path: string, opts: { method?: string; query?: Record<string, string | undefined>; body?: unknown; accessToken?: string } = {}): Promise<T> {
  const token = opts.accessToken ?? (await getAccessToken());
  const qs = opts.query
    ? "?" + new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v != null) as [string, string][]).toString()
    : "";
  const res = await fetch(`${ENDPOINT}${path}${qs}`, {
    method: opts.method ?? "GET",
    headers: { "x-amz-access-token": token, "content-type": "application/json" },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 429) throw new Error("SP-API rate limited (429); back off and retry.");
  if (!res.ok) throw new Error(`SP-API ${path} failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

// ---- Orders (non-PII) ------------------------------------------------------

export type AmazonOrderSummary = {
  AmazonOrderId: string;
  PurchaseDate: string;
  OrderStatus: string;
  FulfillmentChannel?: string; // "MFN" (merchant/FBM) or "AFN" (FBA)
  OrderTotal?: { CurrencyCode: string; Amount: string };
  ShipServiceLevel?: string;
  MarketplaceId?: string;
};

/** List orders created on/after an ISO timestamp. Paginates NextToken. */
export async function listOrders(createdAfterIso: string, orderStatuses?: string[]): Promise<AmazonOrderSummary[]> {
  const out: AmazonOrderSummary[] = [];
  let nextToken: string | undefined;
  do {
    const data = await spFetch<{ payload: { Orders?: AmazonOrderSummary[]; NextToken?: string } }>("/orders/v0/orders", {
      query: nextToken
        ? { MarketplaceIds: marketplaceIds(), NextToken: nextToken }
        : { MarketplaceIds: marketplaceIds(), CreatedAfter: createdAfterIso, OrderStatuses: orderStatuses?.join(",") },
    });
    out.push(...(data.payload.Orders ?? []));
    nextToken = data.payload.NextToken;
  } while (nextToken);
  return out;
}

export type AmazonOrderItem = { ASIN?: string; SellerSKU?: string; Title?: string; QuantityOrdered?: number; ItemPrice?: { CurrencyCode: string; Amount: string } };
export async function getOrderItems(orderId: string): Promise<AmazonOrderItem[]> {
  const data = await spFetch<{ payload: { OrderItems?: AmazonOrderItem[] } }>(`/orders/v0/orders/${orderId}/orderItems`);
  return data.payload.OrderItems ?? [];
}

// No shipping-address / buyer-info calls here on purpose: that is restricted PII we
// deliberately do not request. See the file header.

// ---- Listings management (Product Listing role; NO PII, no questionnaire) ---
//
// The Listings Items API (2021-08-01) lets us reprice, CLOSE (deactivate, keeps the
// listing so it is recoverable), reactivate, and (loudly) permanently delete. Close is
// patchListingsItem removing the sellable offer; delete is deleteListingsItem and forces
// a rebuild. Needs AMAZON_SELLER_ID (merchant token) in addition to the LWA vars.
// Every write supports dryRun (Amazon mode=VALIDATION_PREVIEW) so we validate before committing.

function sellerId(): string {
  const id = process.env.AMAZON_SELLER_ID;
  if (!id) throw new Error("AMAZON_SELLER_ID (merchant token) is required for listings calls.");
  return id;
}
const primaryMarketplace = () => marketplaceIds().split(",")[0]!;

export type ListingPatch = { op: "add" | "replace" | "delete"; path: string; value?: unknown };

/** Current attributes/offers for a SKU. Inspect this to confirm the product-type schema
 *  before any bulk write (schemas vary by product type, e.g. PLANT_SEED). */
export async function getListingsItem<T = unknown>(sku: string): Promise<T> {
  return spFetch<T>(`/listings/2021-08-01/items/${sellerId()}/${encodeURIComponent(sku)}`, {
    query: { marketplaceIds: marketplaceIds(), includedData: "summaries,attributes,offers,fulfillmentAvailability,issues" },
  });
}

/** Raw patch. dryRun uses VALIDATION_PREVIEW (validate, do not commit). */
export async function patchListingsItem<T = unknown>(sku: string, productType: string, patches: ListingPatch[], opts: { dryRun?: boolean } = {}): Promise<T> {
  return spFetch<T>(`/listings/2021-08-01/items/${sellerId()}/${encodeURIComponent(sku)}`, {
    method: "PATCH",
    query: { marketplaceIds: marketplaceIds(), mode: opts.dryRun ? "VALIDATION_PREVIEW" : undefined },
    body: { productType, patches },
  });
}

/** Set the listing price. */
export function repriceListing(sku: string, productType: string, price: number, opts?: { dryRun?: boolean }) {
  return patchListingsItem(sku, productType, [{
    op: "replace", path: "/attributes/purchasable_offer",
    value: [{ marketplace_id: primaryMarketplace(), currency: "USD", our_price: [{ schedule: [{ value_with_tax: price }] }] }],
  }], opts);
}

/** CLOSE (deactivate): skip_offer=true tells Amazon not to offer this SKU, which
 *  inactivates the listing while keeping it fully recoverable. Validated on FBM + FBA. */
export function closeListing(sku: string, productType: string, opts?: { dryRun?: boolean }) {
  return patchListingsItem(sku, productType, [{ op: "replace", path: "/attributes/skip_offer", value: [{ marketplace_id: primaryMarketplace(), value: true }] }], opts);
}

/** Reactivate a closed listing (skip_offer=false). Pass quantity to also restock FBM. */
export function reactivateListing(sku: string, productType: string, quantity?: number, opts?: { dryRun?: boolean }) {
  const patches: ListingPatch[] = [{ op: "replace", path: "/attributes/skip_offer", value: [{ marketplace_id: primaryMarketplace(), value: false }] }];
  if (quantity != null) patches.push({ op: "replace", path: "/attributes/fulfillment_availability", value: [{ fulfillment_channel_code: "DEFAULT", quantity }] });
  return patchListingsItem(sku, productType, patches, opts);
}

/** Permanent delete. Destructive: bringing it back needs a full rebuild. Named loudly. */
export async function deleteListingPermanently(sku: string): Promise<unknown> {
  return spFetch(`/listings/2021-08-01/items/${sellerId()}/${encodeURIComponent(sku)}`, {
    method: "DELETE", query: { marketplaceIds: marketplaceIds() },
  });
}
