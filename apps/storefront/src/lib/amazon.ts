import "server-only";

/**
 * Amazon Selling Partner API (SP-API) client primitives.
 *
 * Auth is Login-with-Amazon only (current SP-API no longer requires AWS SigV4):
 * a long-lived refresh token is exchanged for a short-lived access token, sent as
 * x-amz-access-token. Personal data (the buyer's shipping address) is NOT returned
 * by the normal access token; you first mint a Restricted Data Token (RDT) scoped
 * to the address path and use THAT as the access token for the address call.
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

// ---- Shipping address (PII, via Restricted Data Token) ---------------------

/** Mint an RDT scoped to one order's address + buyer-info paths. Requires the
 *  app to hold the approved PII role, or Amazon returns 403. */
async function restrictedToken(orderId: string): Promise<string> {
  const data = await spFetch<{ restrictedDataToken: string }>("/tokens/2021-03-01/restrictedDataToken", {
    method: "POST",
    body: {
      restrictedResources: [
        { method: "GET", path: `/orders/v0/orders/${orderId}/address`, dataElements: ["shippingAddress"] },
        { method: "GET", path: `/orders/v0/orders/${orderId}/buyerInfo`, dataElements: ["buyerInfo"] },
      ],
    },
  });
  return data.restrictedDataToken;
}

export type AmazonShipAddress = { Name?: string; AddressLine1?: string; AddressLine2?: string; City?: string; StateOrRegion?: string; PostalCode?: string; CountryCode?: string; Phone?: string };
export async function getOrderAddress(orderId: string): Promise<AmazonShipAddress | null> {
  const rdt = await restrictedToken(orderId);
  const data = await spFetch<{ payload: { ShippingAddress?: AmazonShipAddress } }>(`/orders/v0/orders/${orderId}/address`, { accessToken: rdt });
  return data.payload.ShippingAddress ?? null;
}
