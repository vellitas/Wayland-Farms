/** Canonical site constants. Override the URL via NEXT_PUBLIC_SITE_URL when the
 *  real domain (waylandfarms.com) is pointed at this deployment. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://wayland-farms.vercel.app").replace(
  /\/$/,
  "",
);
export const SITE_NAME = "Wayland Farms";
export const SITE_TAGLINE = "Rare, heirloom & organic seeds";

// Business contact details (shown on policy/contact pages). Confirm these.
export const SITE_EMAIL = "support@waylandfarms.com";
export const SITE_ADDRESS = "2624 Deer Run Trl, Loxahatchee, FL 33470";
export const POLICY_UPDATED = "November 2026";

// Packing-slip / legal business identity.
export const BUSINESS_NAME = "Wayland Chiles LLC";
export const BUSINESS_BRAND = "Wayland Chiles";
export const BUSINESS_PHONE = "+1 508-343-8160";
export const SUPPORT_EMAIL = "seeds@waylandfarms.com";
export const BUSINESS_ADDRESS_LINES = ["Wayland Chiles LLC", "2624 Deer Run Trl", "Loxahatchee, Florida 33470", "United States"];

// Interstate shipper identification required on seed labels (Federal Seed Act). Name,
// city, and state, the short form used where a full street address is not required.
export const SHIPPER_LINE = "Wayland Chiles LLC · Loxahatchee, FL";
