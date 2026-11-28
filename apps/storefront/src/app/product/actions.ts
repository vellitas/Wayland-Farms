"use server";

import { db, schema } from "@wayland/db";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Public: join the back-in-stock waitlist for a sold-out product. */
export async function requestStockNotification(
  productId: string,
  email: string,
): Promise<{ ok: boolean; error?: string }> {
  const clean = email.trim().toLowerCase();
  if (!EMAIL_RE.test(clean)) return { ok: false, error: "Enter a valid email address." };
  if (!/^[0-9a-f-]{36}$/i.test(productId)) return { ok: false, error: "Unknown product." };

  try {
    await db
      .insert(schema.stockNotifications)
      .values({ productId, email: clean })
      .onConflictDoNothing(); // already on the list → silently fine
    return { ok: true };
  } catch {
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
