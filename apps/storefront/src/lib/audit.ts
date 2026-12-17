import "server-only";
import { headers } from "next/headers";
import { db, sql } from "@wayland/db";
import { createClient } from "@/lib/supabase/server";

/**
 * Record an admin action in the audit trail (who, what, when, from where). Used to log
 * access to customer PII (orders carry shipping addresses). Best-effort: a logging
 * failure never blocks the request.
 */
export async function logAudit(action: string, opts: { target?: string; detail?: string } = {}): Promise<void> {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    const h = await headers();
    const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim() || null;
    await db.execute(sql`
      insert into audit_log (actor, action, target, detail, ip)
      values (${user?.email ?? null}, ${action}, ${opts.target ?? null}, ${opts.detail ?? null}, ${ip})`);
  } catch {
    /* audit logging is best-effort; never surface to the request */
  }
}
