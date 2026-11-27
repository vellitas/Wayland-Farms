/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      // Ecwid-hosted product images (temporary — re-hosted to R2/Cloudflare later).
      { protocol: "https", hostname: "d2j6dbq0eux0bg.cloudfront.net" },
    ],
  },
  experimental: {
    // Reading the migration snapshot from outside the app dir during dev.
    externalDir: true,
  },
};

export default nextConfig;
