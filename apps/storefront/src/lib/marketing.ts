import { createHmac } from "crypto";
import { db, sql } from "@wayland/db";
import { SITE_URL } from "./site";
import { campaignHtml, sendMarketingEmail } from "./email";

/**
 * Marketing list + campaigns. Consent lives on customers.accepts_marketing; every
 * campaign email carries a signed, no-login unsubscribe link. Three audiences:
 * opted-in subscribers, lapsed subscribers (win-back), and all past customers
 * (existing-relationship re-permission; excludes anyone who unsubscribed).
 */

const SECRET = process.env.MARKETING_SECRET || process.env.RESEND_API_KEY || "wayland-marketing-fallback";
export function unsubToken(email: string): string {
  return createHmac("sha256", SECRET).update(email.trim().toLowerCase()).digest("hex").slice(0, 24);
}
export function unsubUrl(email: string): string {
  const e = email.trim().toLowerCase();
  return `${SITE_URL}/unsubscribe?e=${encodeURIComponent(e)}&t=${unsubToken(e)}`;
}
export function verifyUnsub(email: string, token: string): boolean {
  return !!token && token === unsubToken(email);
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function subscribeEmail(email: string): Promise<void> {
  const e = email.trim().toLowerCase();
  if (!EMAIL_RE.test(e)) throw new Error("Please enter a valid email address.");
  await db.execute(sql`
    insert into customers (email, accepts_marketing) values (${e}, true)
    on conflict (email) do update set accepts_marketing = true, updated_at = now()`);
}

export async function unsubscribeEmail(email: string): Promise<void> {
  await db.execute(sql`update customers set accepts_marketing = false, updated_at = now() where lower(email) = ${email.trim().toLowerCase()}`);
}

export type Audience = "subscribers" | "lapsed" | "past_customers";

export async function audienceEmails(a: Audience): Promise<string[]> {
  let rows: { e: string }[];
  if (a === "subscribers") {
    rows = (await db.execute(sql`select distinct lower(email) e from customers where accepts_marketing = true`)) as unknown as { e: string }[];
  } else if (a === "lapsed") {
    rows = (await db.execute(sql`
      select distinct lower(c.email) e from customers c
      where c.accepts_marketing = true
        and not exists (select 1 from orders o where lower(o.email) = lower(c.email) and o.created_at >= now() - interval '180 days')`)) as unknown as { e: string }[];
  } else {
    rows = (await db.execute(sql`
      select distinct lower(o.email) e from orders o
      where not exists (select 1 from customers c where lower(c.email) = lower(o.email) and c.accepts_marketing = false)`)) as unknown as { e: string }[];
  }
  return rows.map((r) => r.e).filter((e) => EMAIL_RE.test(e));
}

export async function audienceCounts(): Promise<Record<Audience, number>> {
  const [s, l, p] = await Promise.all([audienceEmails("subscribers"), audienceEmails("lapsed"), audienceEmails("past_customers")]);
  return { subscribers: s.length, lapsed: l.length, past_customers: p.length };
}

export async function sendTest(to: string, subject: string, heading: string, intro: string, bodyHtml: string): Promise<boolean> {
  return sendMarketingEmail(to, `[TEST] ${subject}`, campaignHtml(heading, intro, bodyHtml, unsubUrl(to)), unsubUrl(to));
}

export async function sendCampaign(a: Audience, subject: string, heading: string, intro: string, bodyHtml: string): Promise<{ sent: number; failed: number; total: number }> {
  const emails = await audienceEmails(a);
  let sent = 0, failed = 0;
  for (const e of emails) {
    const ok = await sendMarketingEmail(e, subject, campaignHtml(heading, intro, bodyHtml, unsubUrl(e)), unsubUrl(e));
    ok ? sent++ : failed++;
  }
  return { sent, failed, total: emails.length };
}
