import type { Metadata } from "next";
import { PolicyPage } from "@/components/policy-page";
import { POLICY_UPDATED, SITE_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Returns & Guarantee",
  description: "Wayland Farms' seed guarantee, returns, and refund policy.",
  alternates: { canonical: "/returns" },
};

export default function ReturnsPage() {
  return (
    <PolicyPage title="Returns & Guarantee" updated={POLICY_UPDATED}>
      <p>
        We want you to succeed in the garden. If something isn&rsquo;t right with your order,
        we&rsquo;ll make it right.
      </p>

      <h2>Our seed guarantee</h2>
      <p>
        We stand behind the quality and freshness of our seed. If your seeds fail to germinate
        when sown under appropriate conditions, let us know within 30 days of receiving your order
        and we&rsquo;ll send a replacement or issue a refund. Because germination also depends on
        soil, moisture, temperature, and timing, we may ask a few questions to help troubleshoot.
      </p>

      <h2>Damaged, wrong, or missing items</h2>
      <p>
        If your order arrives damaged, incorrect, or incomplete, <a href={`mailto:${SITE_EMAIL}`}>
        email us</a> within 14 days with your order number and a photo if applicable. We&rsquo;ll
        replace the item or refund it promptly — no need to return it.
      </p>

      <h2>Changed your mind?</h2>
      <p>
        Unopened seed packets may be returned within 30 days of delivery for a refund of the
        product price. For the safety and integrity of our seed stock, we can&rsquo;t accept
        opened seed packets. Return shipping for change-of-mind returns is the customer&rsquo;s
        responsibility.
      </p>

      <h2>Growing results</h2>
      <p>
        We can guarantee that your seed leaves us fresh, true-to-type, and viable, but we
        can&rsquo;t control the weather, pests, or growing conditions in your garden, so final
        harvest results are beyond our guarantee.
      </p>

      <p>
        Questions? <a href={`mailto:${SITE_EMAIL}`}>Contact us</a> — we&rsquo;re happy to help.
      </p>
    </PolicyPage>
  );
}
