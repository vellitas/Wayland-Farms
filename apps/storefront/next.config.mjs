import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// In local dev/build the secrets live in the repo-root .env (Next only
// auto-loads env from the app dir). On Vercel these come from the dashboard,
// where this file simply finds no .env and does nothing.
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const envPath = join(repoRoot, ".env");
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && m[1] && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@wayland/db"],
  // Admin photo uploads go through a server action; phone photos exceed the 1 MB default.
  experimental: { serverActions: { bodySizeLimit: "12mb" } },
  images: {
    // Serve images directly from their source (Supabase/Ecwid CDN) instead of Vercel's
    // optimizer. The free-tier optimization quota was being exhausted, which made the
    // proxy return 402 and broke nearly every photo site-wide. Supabase already fronts
    // these with a CDN, so direct delivery is reliable; re-enable optimization only if
    // we move to a plan with headroom.
    unoptimized: true,
    remotePatterns: [
      // Ecwid CDN (legacy, being migrated off).
      { protocol: "https", hostname: "d2j6dbq0eux0bg.cloudfront.net" },
      // Supabase Storage (re-hosted product images).
      { protocol: "https", hostname: "bniyrghidaieoeuzzprv.supabase.co" },
    ],
  },
};

export default nextConfig;
