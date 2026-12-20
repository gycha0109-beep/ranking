import type { NextConfig } from "next";
import { isProductionSearchDeployment } from "./src/lib/search-index-policy";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/v2/starter-share/[id]": ["./public/v2-search/RankingWikiHangul-Bold.ttf"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: isProductionSearchDeployment() ? securityHeaders : [
          ...securityHeaders, { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
