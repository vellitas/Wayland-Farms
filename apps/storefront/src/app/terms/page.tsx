import type { Metadata } from "next";
import { PolicyPage } from "@/components/policy-page";
import { POLICY_UPDATED, SITE_EMAIL, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `The terms that govern your use of ${SITE_NAME} and purchases from our store.`,
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <PolicyPage title="Terms of Service" updated={POLICY_UPDATED}>
      <p>
        These terms govern your use of {SITE_NAME} and any purchase you make from us. By browsing
        the site or placing an order, you agree to them. Please read them alongside our{" "}
        <a href="/privacy">Privacy Policy</a>, <a href="/shipping">Shipping</a> policy, and{" "}
        <a href="/returns">Returns &amp; Guarantee</a>.
      </p>

      <h2>Products, pricing, and availability</h2>
      <p>
        All prices are in U.S. dollars. We work to keep product descriptions, photos, and prices
        accurate, but we do not warrant that every detail is error-free. Prices and availability can
        change without notice, and we may limit quantities or decline an order. If we discover a
        pricing or description error on an item you ordered, we will contact you before charging or
        shipping and give you the choice to confirm at the correct price or cancel.
      </p>

      <h2>Orders and payment</h2>
      <p>
        Payment is processed securely by Stripe; we never see or store your full card number.
        Submitting an order is an offer to buy, which we accept when we charge your payment method
        and begin fulfillment. Any applicable sales tax is calculated at checkout based on your
        delivery address.
      </p>

      <h2>Shipping and risk of loss</h2>
      <p>
        We ship within the United States as described in our <a href="/shipping">Shipping</a>{" "}
        policy. Title and risk of loss pass to you when we hand your order to the carrier. For
        untracked First-Class Mail we cannot guarantee against loss; we recommend a tracked option
        for valuable or time-sensitive orders.
      </p>

      <h2>Returns and our seed guarantee</h2>
      <p>
        Our <a href="/returns">Returns &amp; Guarantee</a> policy is part of these terms. In short,
        we stand behind the freshness and viability of our seed and will make it right if seed fails
        to germinate under appropriate conditions within 30 days of delivery.
      </p>

      <h2>Growing results</h2>
      <p>
        Seeds are a living product. We guarantee that your seed leaves us fresh, true-to-type, and
        viable, but germination and harvest depend on soil, moisture, temperature, timing, and care
        that are outside our control. We therefore make no warranty as to final germination rates in
        your garden or the size, yield, or quality of any harvest.
      </p>

      <h2>Acceptable use</h2>
      <p>
        You agree not to misuse the site, including attempting to disrupt it, access it by automated
        means without permission, or infringe the rights of others. You are responsible for the
        accuracy of the shipping and contact details you provide.
      </p>

      <h2>Intellectual property</h2>
      <p>
        The content on this site, including text, photographs, graphics, and the {SITE_NAME} name
        and logo, is owned by us or our licensors and is protected by law. You may not copy,
        reproduce, or use it for commercial purposes without our written permission.
      </p>

      <h2>Disclaimers and limitation of liability</h2>
      <p>
        The site and our products are provided on an &ldquo;as is&rdquo; and &ldquo;as
        available&rdquo; basis. To the fullest extent permitted by law, our total liability for any
        claim arising from your purchase or use of the site is limited to the amount you paid for
        the product at issue. We are not liable for indirect, incidental, or consequential damages.
        Nothing in these terms limits any rights you have that cannot be limited under applicable
        law.
      </p>

      <h2>Governing law</h2>
      <p>
        These terms are governed by the laws of the State of Florida, without regard to its
        conflict-of-law rules. Any dispute will be handled in the state or federal courts located in
        Florida, and you consent to their jurisdiction.
      </p>

      <h2>Changes to these terms</h2>
      <p>
        We may update these terms from time to time. The &ldquo;last updated&rdquo; date above shows
        when they last changed, and continued use of the site after a change means you accept the
        revised terms.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about these terms? <a href={`mailto:${SITE_EMAIL}`}>Email us</a> and we are happy
        to help.
      </p>
    </PolicyPage>
  );
}
