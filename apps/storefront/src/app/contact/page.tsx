import type { Metadata } from "next";
import { PolicyPage } from "@/components/policy-page";
import { SITE_ADDRESS, SITE_EMAIL, SITE_NAME, BUSINESS_PHONE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Contact",
  description: `Get in touch with ${SITE_NAME}.`,
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <PolicyPage title="Contact us" eyebrow="Here to help">
      <p>
        Have a question about a variety, an order, or growing advice? We&rsquo;re a small team and
        we read every message.
      </p>

      <h2>Email</h2>
      <p>
        <a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a>
        <br />
        We aim to reply within 1–2 business days.
      </p>

      <h2>Phone</h2>
      <p>
        <a href={`tel:${BUSINESS_PHONE.replace(/[^\d+]/g, "")}`}>{BUSINESS_PHONE}</a>
      </p>

      <h2>Mailing address</h2>
      <p>
        {SITE_NAME}
        <br />
        {SITE_ADDRESS}
      </p>

      <h2>Order help</h2>
      <p>
        Include your order number and we&rsquo;ll get to it faster. For shipping and returns, see
        our <a href="/shipping">Shipping</a> and <a href="/returns">Returns &amp; Guarantee</a>{" "}
        pages.
      </p>

      <h2>Wholesale &amp; bulk</h2>
      <p>
        Interested in bulk quantities or wholesale? Email us and we&rsquo;ll be glad to talk.
      </p>
    </PolicyPage>
  );
}
