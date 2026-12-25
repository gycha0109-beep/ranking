import { defineConfig } from "vite";
import vinext from "vinext";
import { kvDataAdapter } from "@vinext/cloudflare/cache/kv-data-adapter";
import { cloudflare } from "@cloudflare/vite-plugin";

const canonicalPreviewHost = (() => { try { return new URL(process.env.NEXT_PUBLIC_SITE_URL || "").hostname } catch { return "" } })();
export default defineConfig({
  preview: { host: "127.0.0.1", allowedHosts: canonicalPreviewHost ? [canonicalPreviewHost] : [] },
  define: {"process.env.NEXT_PUBLIC_RW_CF_STATIC_NAV": JSON.stringify(process.env.RW_CF_SHELL_SNAPSHOTS === "1" && process.env.RW_CF_ARTICLE_SNAPSHOTS === "1" ? "1" : "0"),"process.env.NEXT_PUBLIC_RW_CF_MEMBER_SHELL_NAV": JSON.stringify(process.env.RW_CF_MEMBER_SHELL_SNAPSHOTS === "1" && process.env.RW_CF_FAST_AUTH === "1" && process.env.RW_CF_READ_ONLY_PREVIEW !== "1" ? "1" : "0")},
  plugins: [
    vinext({ cache: { data: kvDataAdapter({ appPrefix: "rankingwiki", ttlSeconds: 3600 }) } }),
    cloudflare({
      inspectorPort: false,
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
  ],
});
