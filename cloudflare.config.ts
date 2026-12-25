import { bindings, defineConfig, defineWorker } from "cf/config";

// Explicit release settings; a plain build never enables live traffic or analytics.
const text = (name: string, fallback = "") => bindings.text(process.env[name] ?? fallback);
export default defineConfig({
  worker: defineWorker({
    name: "rankingwiki",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-24",
    observability: {
      enabled: true,
      headSamplingRate: 0.05,
      redactQueryString: true,
      traces: { enabled: true, headSamplingRate: 0.01 },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*", "!/v2-content/*", "!/v2-search/*", "!/rankingwiki-v2-mark.svg"],
    },
    env: {
      ASSETS: bindings.assets(),
      VINEXT_KV_CACHE: bindings.kv(process.env.RW_CF_KV_CACHE_ID ? { id: process.env.RW_CF_KV_CACHE_ID } : {}),
      NEXT_PUBLIC_SUPABASE_URL: text("NEXT_PUBLIC_SUPABASE_URL"),
      NEXT_PUBLIC_SUPABASE_ANON_KEY: text("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
      NEXT_PUBLIC_SITE_URL: text("NEXT_PUBLIC_SITE_URL"),
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
      RW_DEPLOYMENT_ENV: text("RW_DEPLOYMENT_ENV", "preview"),
      RW_V2_ONLY: text("RW_V2_ONLY", "1"),
      RANKINGWIKI_V2_ENABLED: text("RANKINGWIKI_V2_ENABLED", "0"),
      RW_V2_STARTER_PREVIEW: text("RW_V2_STARTER_PREVIEW", "0"),
      RW_V2_STARTER_DB_READS: text("RW_V2_STARTER_DB_READS", "0"),
      RW_V2_VISUAL_PREVIEW: text("RW_V2_VISUAL_PREVIEW", "0"),
      RW_V2_SEARCH_INDEX_ENABLED: text("RW_V2_SEARCH_INDEX_ENABLED", "0"),
      RW_V2_ANALYTICS_ENABLED: text("RW_V2_ANALYTICS_ENABLED", "0"),
      RW_V2_ANALYTICS_ORIGIN: text("RW_V2_ANALYTICS_ORIGIN"),
      ...(process.env.RW_V2_ANALYTICS_ENABLED === "1" ? { RW_V2_ANALYTICS_SECRET: bindings.secret() } : {}),
      RW_V2_TOPIC_SCHEDULE_ENABLED: bindings.text("0"),
      RANKINGWIKI_V2_RF1_ENABLED: text("RANKINGWIKI_V2_RF1_ENABLED", "0"),
      RANKINGWIKI_V2_SEMANTIC_SEARCH_ENABLED: bindings.text("0"),
      RW_ADSENSE_PUBLISHER_ID: text("RW_ADSENSE_PUBLISHER_ID"),
      RW_ADSENSE_ARTICLE_SLOT: text("RW_ADSENSE_ARTICLE_SLOT"),
      RW_ADSENSE_REVIEWED_ARTICLE_IDS: text("RW_ADSENSE_REVIEWED_ARTICLE_IDS"),
      RW_ADSENSE_SERVING_ENABLED: text("RW_ADSENSE_SERVING_ENABLED", "0"),
      RW_ADSENSE_CONSENT_READY: text("RW_ADSENSE_CONSENT_READY", "0"),
      RW_COUPANG_AFFILIATE_ENABLED: text("RW_COUPANG_AFFILIATE_ENABLED", "0"),
      GOOGLE_SITE_VERIFICATION: text("GOOGLE_SITE_VERIFICATION"),
      BING_SITE_VERIFICATION: text("BING_SITE_VERIFICATION"),
      NAVER_SITE_VERIFICATION: text("NAVER_SITE_VERIFICATION"),
    },
  }),
});
