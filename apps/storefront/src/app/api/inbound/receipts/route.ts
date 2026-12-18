import { ingestReceiptEmail, type InboundEmail } from "@/lib/receipts";
import { ingestAmazonOrderEmail } from "@/lib/amazon-email";
import { sendReceiptParsed } from "@/lib/email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60; // AI parse + attachments can take a while

/**
 * Inbound receipt webhook. Whatever carries mail for receipts@waylandfarms.com
 * (a Cloudflare Email Worker, Amazon SES + Lambda, or an inbound-parse provider)
 * POSTs the message here as JSON. We authenticate with a shared secret, parse the
 * receipt with Claude, and store it as a DRAFT purchase order for the owner to
 * approve. Transport-agnostic: the body just needs from/subject/text/html and
 * optional base64 attachments.
 */

function authorized(req: Request): boolean {
  const secret = process.env.RECEIPTS_WEBHOOK_SECRET;
  if (!secret) return false;
  const auth = req.headers.get("authorization") ?? "";
  if (auth === `Bearer ${secret}`) return true;
  // Postmark (and most inbound providers) can send HTTP Basic Auth: accept the
  // secret as either the username or the password.
  if (auth.startsWith("Basic ")) {
    try {
      const [user, pass] = Buffer.from(auth.slice(6), "base64").toString("utf8").split(":");
      if (user === secret || pass === secret) return true;
    } catch { /* malformed header */ }
  }
  if (req.headers.get("x-receipts-secret") === secret) return true;
  return new URL(req.url).searchParams.get("token") === secret; // ?token= for simple setups
}

// Accept a few common inbound-parse shapes so we don't force one provider's schema.
function normalize(body: Record<string, unknown>): InboundEmail {
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const from = str(body.from) ?? str(body.sender) ?? str(body.From);
  const subject = str(body.subject) ?? str(body.Subject);
  const text = str(body.text) ?? str(body.plain) ?? str(body["text-plain"]) ?? str(body.TextBody);
  const html = str(body.html) ?? str(body.HtmlBody) ?? str(body["body-html"]);
  const rawAtt = (body.attachments ?? body.Attachments) as unknown;
  const attachments = Array.isArray(rawAtt)
    ? rawAtt.map((a: Record<string, unknown>) => ({
        filename: str(a.filename) ?? str(a.Name) ?? str(a.name),
        contentType: str(a.contentType) ?? str(a.ContentType) ?? str(a.type),
        content: str(a.content) ?? str(a.Content) ?? str(a.data) ?? "",
      })).filter((a) => a.content)
    : undefined;
  return { from, subject, text, html, attachments };
}

// The address the mail was sent to, used to route amazon@ (sales orders) vs
// receipts@ (purchases). Handles Postmark (To/ToFull/OriginalRecipient) and others.
function recipient(body: Record<string, unknown>): string {
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const toFull = (body.ToFull ?? body.to_full) as unknown;
  const fromFull = Array.isArray(toFull) ? toFull.map((t: Record<string, unknown>) => str(t.Email)).join(" ") : "";
  return `${str(body.To)} ${str(body.to)} ${str(body.recipient)} ${str(body.OriginalRecipient)} ${fromFull}`.toLowerCase();
}

export async function POST(req: Request) {
  if (!authorized(req)) return new Response("unauthorized", { status: 401 });

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; }
  catch { return new Response("bad request: expected JSON", { status: 400 }); }

  const email = normalize(body);
  if (!email.text && !email.html && !(email.attachments && email.attachments.length)) {
    return new Response("bad request: no email content", { status: 400 });
  }

  // amazon@ → Amazon sales order; everything else → vendor purchase receipt.
  if (recipient(body).includes("amazon@")) {
    try {
      const r = await ingestAmazonOrderEmail(email);
      if (!r.isAmazonOrder) return Response.json({ ok: true, ignored: true, reason: "not an Amazon order" });
      if (r.duplicate) return Response.json({ ok: true, duplicate: true, orderId: r.id, order: r.orderNumber });
      return Response.json({ ok: true, orderId: r.id, order: r.orderNumber, items: r.items });
    } catch (e) {
      console.error("amazon order ingest failed", (e as Error).message);
      return new Response("parse failed", { status: 500 });
    }
  }

  try {
    const result = await ingestReceiptEmail(email);
    if (result.kind === "ignored") {
      return Response.json({ ok: true, ignored: true, reason: "not a purchase document" });
    }
    if (result.kind === "duplicate_skipped") {
      // A re-forward of an order we already have; no new PO, no admin notification.
      return Response.json({ ok: true, duplicate: true, matchedPurchaseOrderId: result.id, reference: result.matchedReference, status: result.matchedStatus, vendor: result.vendorName, note: "already captured; duplicate forward ignored" });
    }
    const admins = (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (admins.length) {
      try { await sendReceiptParsed(admins, { vendorName: result.vendorName, itemCount: result.itemCount, totalCents: result.totalCents }); }
      catch { /* notification is best-effort */ }
    }
    if (result.kind === "packing_slip_matched") {
      return Response.json({ ok: true, packingSlip: true, matchedPurchaseOrderId: result.id, reference: result.matchedReference, status: result.matchedStatus, vendor: result.vendorName, items: result.itemCount, action: "ready to receive" });
    }
    if (result.kind === "packing_slip_unmatched") {
      return Response.json({ ok: true, packingSlip: true, purchaseOrderId: result.id, vendor: result.vendorName, items: result.itemCount, note: "no matching open PO; saved as draft" });
    }
    return Response.json({ ok: true, purchaseOrderId: result.id, vendor: result.vendorName, items: result.itemCount });
  } catch (e) {
    console.error("receipt ingest failed", (e as Error).message);
    return new Response("parse failed", { status: 500 });
  }
}
