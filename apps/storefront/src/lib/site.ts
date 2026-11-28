/** Canonical site constants. Override the URL via NEXT_PUBLIC_SITE_URL when the
 *  real domain (waylandfarms.com) is pointed at this deployment. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://wayland-farms.vercel.app").replace(
  /\/$/,
  "",
);
export const SITE_NAME = "Wayland Farms";
export const SITE_TAGLINE = "Rare, heirloom & organic seeds";
