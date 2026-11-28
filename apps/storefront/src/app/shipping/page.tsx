import type { Metadata } from "next";
import { PolicyPage } from "@/components/policy-page";
import { POLICY_UPDATED, SITE_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Shipping",
  description: "How Wayland Farms ships your seeds — carriers, rates, options, and timing.",
  alternates: { canonical: "/shipping" },
};

export default function ShippingPage() {
  return (
    <PolicyPage title="Shipping" updated={POLICY_UPDATED}>
      <p>
        We ship across the United States via <strong>USPS</strong> and <strong>UPS</strong>.
        Shipping is calculated at checkout from the weight of your order and your delivery
        address, so you only pay the actual rate — no inflated flat fees.
      </p>

      <h2>Shipping options</h2>
      <ul>
        <li>
          <strong>First-Class Mail (no tracking)</strong> — our most economical option for light
          orders. Typically arrives in 3–8 business days. Because this method is not tracked, we
          can&rsquo;t provide delivery confirmation.
        </li>
        <li>
          <strong>Tracked shipping (USPS Ground Advantage or UPS)</strong> — full tracking and
          delivery confirmation, typically 3–7 business days.
        </li>
      </ul>
      <p>
        Orders over $50 ship with tracking so both of us have proof of delivery. If you&rsquo;d
        like tracking on any order, simply choose a tracked option at checkout.
      </p>

      <h2>Processing time</h2>
      <p>
        Most orders are packed and shipped within 1–3 business days. During peak seed-starting
        season (January–April) processing may take slightly longer — we appreciate your patience.
      </p>

      <h2>Lost or delayed packages</h2>
      <p>
        For tracked shipments we&rsquo;ll help trace any package that goes astray. For untracked
        First-Class Mail we&rsquo;re unable to guarantee against loss, so we recommend a tracked
        option for valuable or time-sensitive orders.
      </p>

      <h2>International</h2>
      <p>
        We currently ship within the United States. If you&rsquo;re outside the U.S. and would
        like to order, <a href={`mailto:${SITE_EMAIL}`}>contact us</a> — we&rsquo;re expanding
        where we can ship.
      </p>
    </PolicyPage>
  );
}
