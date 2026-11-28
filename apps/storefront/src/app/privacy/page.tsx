import type { Metadata } from "next";
import { PolicyPage } from "@/components/policy-page";
import { POLICY_UPDATED, SITE_EMAIL, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${SITE_NAME} collects, uses, and protects your information.`,
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <PolicyPage title="Privacy Policy" updated={POLICY_UPDATED}>
      <p>
        {SITE_NAME} respects your privacy. This policy explains what information we collect when
        you shop with us, how we use it, and the choices you have.
      </p>

      <h2>Information we collect</h2>
      <ul>
        <li>
          <strong>Order information</strong> — your name, email, shipping and billing address, and
          the items you purchase.
        </li>
        <li>
          <strong>Payment information</strong> — card payments are processed securely by Stripe.
          We never see or store your full card number.
        </li>
        <li>
          <strong>Site usage</strong> — basic cookies keep your cart working and help us
          understand how the site is used.
        </li>
      </ul>

      <h2>How we use it</h2>
      <p>
        We use your information to process and ship your orders, send order and shipping
        confirmations, provide customer support, and improve our store. We do not sell your
        personal information.
      </p>

      <h2>Who we share it with</h2>
      <p>We share information only with the service providers needed to run the store:</p>
      <ul>
        <li><strong>Stripe</strong> — payment processing.</li>
        <li><strong>USPS, UPS &amp; EasyPost</strong> — to calculate rates and ship your order.</li>
        <li><strong>Our hosting and database providers</strong> — to operate the site securely.</li>
      </ul>

      <h2>Data retention &amp; your choices</h2>
      <p>
        We keep order records as needed for accounting, support, and legal requirements. You may
        request a copy of your information, or ask us to delete it, by emailing{" "}
        <a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a>. We&rsquo;ll respond promptly.
      </p>

      <h2>Contact</h2>
      <p>
        Questions about this policy? Reach us at <a href={`mailto:${SITE_EMAIL}`}>{SITE_EMAIL}</a>.
      </p>
    </PolicyPage>
  );
}
