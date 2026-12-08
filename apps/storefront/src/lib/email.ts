/**
 * Transactional email via Resend. No-ops gracefully when RESEND_API_KEY isn't
 * set, so order flow never breaks if email is unconfigured.
 */
import { formatPrice } from "./format";
import { SITE_EMAIL, SITE_NAME, SITE_URL } from "./site";

const KEY = process.env.RESEND_API_KEY;
const FROM = process.env.EMAIL_FROM || `${SITE_NAME} <orders@waylandfarms.com>`;

export type EmailOrder = {
  orderNumber: string; // display number, e.g. "WF-261201-03"
  email: string;
  items: { name: string; quantity: number; unitPriceCents: number }[];
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  shippingName?: string | null;
  trackingNumber?: string | null;
  shippingMethod?: string | null;
};

export function emailConfigured(): boolean {
  return Boolean(KEY);
}

async function send(to: string | string[], subject: string, html: string) {
  if (!KEY) return; // unconfigured → skip silently
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to, subject, html }),
    });
    if (!res.ok) console.error("email send failed", res.status, (await res.text()).slice(0, 200));
  } catch (e) {
    console.error("email error", (e as Error).message);
  }
}

// ---- branded template ------------------------------------------------------

function layout(heading: string, intro: string, bodyHtml: string): string {
  return `<!doctype html><html><body style="margin:0;background:#efe8da;font-family:Helvetica,Arial,sans-serif;color:#1b231e;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efe8da;padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#faf8f2;border-radius:14px;overflow:hidden;border:1px solid #e7dcc6;">
        <tr><td style="background:#1e2e24;padding:22px 32px;">
          <span style="font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:600;color:#faf8f2;letter-spacing:.3px;">Wayland Farms</span>
        </td></tr>
        <tr><td style="padding:32px;">
          <h1 style="font-family:Georgia,serif;font-size:24px;color:#1e2e24;margin:0 0 10px;">${heading}</h1>
          <p style="font-size:15px;line-height:1.6;color:#3a4a40;margin:0 0 20px;">${intro}</p>
          ${bodyHtml}
        </td></tr>
        <tr><td style="padding:20px 32px;border-top:1px solid #e7dcc6;font-size:12px;color:#6d6c60;">
          Questions? <a href="mailto:${SITE_EMAIL}" style="color:#33563b;">${SITE_EMAIL}</a><br/>
          <a href="${SITE_URL}" style="color:#33563b;">waylandfarms.com</a> · Rare, heirloom &amp; organic seeds
        </td></tr>
      </table>
    </td></tr>
  </table></body></html>`;
}

function itemsTable(o: EmailOrder): string {
  const rows = o.items
    .map(
      (it) =>
        `<tr><td style="padding:8px 0;font-size:14px;color:#1b231e;">${escapeHtml(it.name)} <span style="color:#6d6c60;">× ${it.quantity}</span></td>
         <td style="padding:8px 0;font-size:14px;text-align:right;color:#1b231e;">${formatPrice(it.unitPriceCents * it.quantity)}</td></tr>`,
    )
    .join("");
  const line = (label: string, value: string, bold = false) =>
    `<tr><td style="padding:4px 0;font-size:14px;color:${bold ? "#1e2e24" : "#6d6c60"};${bold ? "font-weight:600;" : ""}">${label}</td>
     <td style="padding:4px 0;font-size:14px;text-align:right;color:#1b231e;${bold ? "font-weight:600;" : ""}">${value}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e7dcc6;border-bottom:1px solid #e7dcc6;margin-bottom:16px;">
    ${rows}
  </table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    ${line("Subtotal", formatPrice(o.subtotalCents))}
    ${o.shippingCents ? line("Shipping", formatPrice(o.shippingCents)) : ""}
    ${o.taxCents ? line("Tax", formatPrice(o.taxCents)) : ""}
    ${line("Total", formatPrice(o.totalCents), true)}
  </table>`;
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ---- public senders --------------------------------------------------------

export async function sendOrderConfirmation(o: EmailOrder) {
  const html = layout(
    `Thank you for your order!`,
    `We've received order <strong>${o.orderNumber}</strong> and we're getting it ready. You'll get another email with tracking once it ships.`,
    itemsTable(o),
  );
  await send(o.email, `Your Wayland Farms order ${o.orderNumber}`, html);
}

/** Alert the owner(s) the moment an order is placed. */
export async function sendNewOrderAlert(to: string[], o: EmailOrder) {
  const where = o.shippingName ? escapeHtml(o.shippingName) : escapeHtml(o.email);
  const html = layout(
    `New order ${o.orderNumber}`,
    `<strong>${where}</strong> just placed an order for <strong>${formatPrice(o.totalCents)}</strong>.`,
    itemsTable(o) + `<p style="margin-top:16px;"><a href="${SITE_URL}/admin/orders" style="color:#33563b;">Open in admin</a></p>`,
  );
  await send(to, `New order ${o.orderNumber} · ${formatPrice(o.totalCents)}`, html);
}

export async function sendWeeklyBriefing(args: {
  to: string[];
  revThisWeekCents: number;
  ordersThisWeek: number;
  actions: { category: string; title: string; detail: string; href: string }[];
}) {
  const kpis = `<p style="font-size:15px;color:#1b231e;margin:0 0 18px;">Last 7 days: <strong>${formatPrice(args.revThisWeekCents)}</strong> across <strong>${args.ordersThisWeek}</strong> order${args.ordersThisWeek === 1 ? "" : "s"}.</p>`;
  const list = args.actions.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e7dcc6;">${args.actions
        .map(
          (x) => `<tr><td style="padding:12px 0;border-bottom:1px solid #e7dcc6;">
          <span style="font-size:11px;font-weight:600;color:#6d6c60;text-transform:uppercase;letter-spacing:.4px;">${escapeHtml(x.category)}</span><br/>
          <a href="${SITE_URL}${x.href}" style="font-size:15px;font-weight:600;color:#1e2e24;text-decoration:none;">${escapeHtml(x.title)}</a><br/>
          <span style="font-size:14px;color:#3a4a40;">${escapeHtml(x.detail)}</span></td></tr>`,
        )
        .join("")}</table>`
    : `<p style="font-size:15px;color:#3a4a40;">Nothing needs your attention this week. The store is running clean.</p>`;
  const html = layout(
    "Your Wayland Farms week",
    "Here is what to look at, in priority order. Each item links straight to where you act.",
    kpis + list + `<p style="margin-top:20px;"><a href="${SITE_URL}/admin" style="color:#33563b;">Open the dashboard</a></p>`,
  );
  await send(args.to, `Wayland Farms: ${args.actions.length} thing${args.actions.length === 1 ? "" : "s"} to review this week`, html);
}

export async function sendCartRecovery(args: {
  email: string;
  recoveryUrl: string;
  itemsSummary?: string | null;
  totalCents: number;
}) {
  const summary = args.itemsSummary
    ? `<p style="font-size:14px;color:#3a4a40;margin:0 0 20px;">In your cart: <strong>${escapeHtml(args.itemsSummary)}</strong> · ${formatPrice(args.totalCents)}</p>`
    : "";
  const html = layout(
    `You left some seeds behind 🌱`,
    `Your cart is saved and ready whenever you are. Varieties can sell out between seasons, so we wanted to make it easy to pick up where you left off.`,
    `${summary}<a href="${args.recoveryUrl}" style="display:inline-block;background:#33563b;color:#faf8f2;text-decoration:none;font-size:15px;font-weight:600;padding:12px 28px;border-radius:999px;">Complete your order</a>`,
  );
  await send(args.email, `Your Wayland Farms cart is waiting`, html);
}

export async function sendBackInStock(args: { email: string; productName: string; url: string }) {
  const html = layout(
    `It's back in stock 🌱`,
    `Good news, <strong>${escapeHtml(args.productName)}</strong> is available again. Supplies can be limited, so grab yours while they last.`,
    `<a href="${args.url}" style="display:inline-block;background:#33563b;color:#faf8f2;text-decoration:none;font-size:15px;font-weight:600;padding:12px 28px;border-radius:999px;">Shop ${escapeHtml(args.productName)}</a>`,
  );
  await send(args.email, `Back in stock: ${args.productName}`, html);
}

export async function sendShippingNotification(o: EmailOrder) {
  const tracking = o.trackingNumber
    ? `<p style="font-size:15px;color:#1b231e;margin:0 0 20px;">Carrier: <strong>${escapeHtml(o.shippingMethod ?? "Shipped")}</strong><br/>Tracking: <strong>${escapeHtml(o.trackingNumber)}</strong></p>`
    : "";
  const html = layout(
    `Your order is on its way 🌱`,
    `Order <strong>${o.orderNumber}</strong> has shipped${o.shippingName ? ` to ${escapeHtml(o.shippingName)}` : ""}.`,
    tracking + itemsTable(o),
  );
  await send(o.email, `Your Wayland Farms order ${o.orderNumber} has shipped`, html);
}

/** Nudge the owner that a forwarded receipt was parsed into a draft to review. */
export async function sendReceiptParsed(to: string[], args: { vendorName: string; itemCount: number; totalCents: number }) {
  const html = layout(
    `Receipt ready to review`,
    `A forwarded receipt from <strong>${escapeHtml(args.vendorName)}</strong> was parsed into a draft purchase order (${args.itemCount} item${args.itemCount === 1 ? "" : "s"}, <strong>${formatPrice(args.totalCents)}</strong>).`,
    `<p style="margin-top:16px;"><a href="${SITE_URL}/admin/purchase-orders" style="color:#33563b;">Review and approve it</a></p>`,
  );
  await send(to, `Receipt to review: ${args.vendorName} · ${formatPrice(args.totalCents)}`, html);
}

// ---- marketing / campaigns -------------------------------------------------

const MARKETING_FROM = process.env.EMAIL_FROM_MARKETING || `${SITE_NAME} <seeds@waylandfarms.com>`;

/** Branded campaign HTML with a required unsubscribe footer (CAN-SPAM). */
export function campaignHtml(heading: string, intro: string, bodyHtml: string, unsubUrl: string): string {
  return `<!doctype html><html><body style="margin:0;background:#efe8da;font-family:Helvetica,Arial,sans-serif;color:#1b231e;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efe8da;padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#faf8f2;border-radius:14px;overflow:hidden;border:1px solid #e7dcc6;">
        <tr><td style="background:#1e2e24;padding:22px 32px;">
          <span style="font-family:Georgia,'Times New Roman',serif;font-size:22px;font-weight:600;color:#faf8f2;letter-spacing:.3px;">Wayland Farms</span>
        </td></tr>
        <tr><td style="padding:32px;">
          ${heading ? `<h1 style="font-family:Georgia,serif;font-size:24px;color:#1e2e24;margin:0 0 10px;">${heading}</h1>` : ""}
          ${intro ? `<p style="font-size:15px;line-height:1.6;color:#3a4a40;margin:0 0 20px;">${intro}</p>` : ""}
          ${bodyHtml}
        </td></tr>
        <tr><td style="padding:20px 32px;border-top:1px solid #e7dcc6;font-size:12px;color:#6d6c60;">
          Wayland Chiles LLC · 2624 Deer Run Trl, Loxahatchee, FL 33470<br/>
          <a href="${SITE_URL}" style="color:#33563b;">waylandfarms.com</a> ·
          <a href="${unsubUrl}" style="color:#6d6c60;text-decoration:underline;">Unsubscribe</a>
        </td></tr>
      </table>
    </td></tr>
  </table></body></html>`;
}

/** Send one campaign email with a List-Unsubscribe header. Returns true on success. */
export async function sendMarketingEmail(to: string, subject: string, html: string, unsubUrl: string): Promise<boolean> {
  if (!KEY) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: MARKETING_FROM, to, subject, html,
        headers: { "List-Unsubscribe": `<${unsubUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      }),
    });
    if (!res.ok) console.error("campaign send failed", res.status, (await res.text()).slice(0, 160));
    return res.ok;
  } catch (e) {
    console.error("campaign error", (e as Error).message);
    return false;
  }
}
