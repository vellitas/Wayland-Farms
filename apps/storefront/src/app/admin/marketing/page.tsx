import { audienceCounts } from "@/lib/marketing";
import { createClient } from "@/lib/supabase/server";
import { emailConfigured } from "@/lib/email";
import { MarketingForm } from "./marketing-form";

export const dynamic = "force-dynamic";

export default async function MarketingPage() {
  const [counts, supabase] = await Promise.all([audienceCounts(), createClient()]);
  const { data: { user } } = await supabase.auth.getUser();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-forest">Marketing email</h1>
        <p className="mt-1 max-w-prose text-sm text-stone">
          Compose a seasonal or win-back campaign and send it to an opted-in audience. Every email
          carries an unsubscribe link; transactional order/shipping emails are separate and unaffected.
          {!emailConfigured() && <strong className="text-clay"> Resend isn&apos;t configured — set RESEND_API_KEY to send.</strong>}
        </p>
      </div>
      <MarketingForm counts={counts} adminEmail={user?.email ?? ""} />
    </div>
  );
}
