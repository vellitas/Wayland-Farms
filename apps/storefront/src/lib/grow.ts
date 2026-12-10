import "server-only";
import { randomBytes } from "crypto";
import { db, schema, eq } from "@wayland/db";
import { createDiscount } from "./discounts";

/**
 * Email opt-in with a one-time 15%-off welcome code. Used by the /grow landing page
 * (reached from the QR on Amazon order inserts). Captures consent on the customer
 * record, issues a single-use Stripe promotion code, and is idempotent: a repeat
 * opt-in from the same email returns the code already issued, never a second one.
 */

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no ambiguous O/0/1/I
function randomCode(): string {
  const b = randomBytes(6);
  let s = "WF15";
  for (let i = 0; i < 6; i++) s += ALPHABET[b[i]! % ALPHABET.length];
  return s;
}

export type ClaimResult = { ok: true; code: string; already: boolean } | { ok: false; error: string };

export async function claimWelcomeDiscount(rawEmail: string, source: string): Promise<ClaimResult> {
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Please enter a valid email." };

  const existing = await db.query.customers.findFirst({ where: eq(schema.customers.email, email) });
  if (existing?.welcomeCode) return { ok: true, code: existing.welcomeCode, already: true };

  // Single-use, 15% off, expires in 90 days. Stripe enforces one redemption at checkout.
  const expiresAt = Math.floor(Date.now() / 1000) + 90 * 24 * 3600;
  let code = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    code = randomCode();
    try {
      await createDiscount({ code, kind: "percent", value: 15, minSubtotalCents: null, maxRedemptions: 1, expiresAt });
      break;
    } catch (e) {
      if (attempt === 3) { console.error("welcome code create failed", (e as Error).message); return { ok: false, error: "Could not issue a code right now. Please try again." }; }
    }
  }

  if (existing) {
    await db.update(schema.customers).set({ acceptsMarketing: true, marketingSource: existing.marketingSource ?? source, welcomeCode: code, updatedAt: new Date() }).where(eq(schema.customers.id, existing.id));
  } else {
    await db.insert(schema.customers).values({ email, acceptsMarketing: true, marketingSource: source, welcomeCode: code } as typeof schema.customers.$inferInsert);
  }
  return { ok: true, code, already: false };
}
