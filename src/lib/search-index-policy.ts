const STARTER_ID = /^rw[0-9]{3}$/i

// Vercel Preview also uses NODE_ENV=production. Never infer publication from it.
export function isProductionSearchDeployment(env: Record<string,string|undefined> = process.env) {
  return (env.RW_DEPLOYMENT_ENV ?? env.VERCEL_ENV) === 'production' && env.RW_V2_VISUAL_PREVIEW !== '1' && !env.RW_FIXTURE_KONG
}

export function isCanonicalSearchHost(requestHost: string | null, env: Record<string,string|undefined> = process.env) {
  if (!isProductionSearchDeployment(env) || !requestHost) return false
  try {
    const raw = env.NEXT_PUBLIC_SITE_URL || env.VERCEL_PROJECT_PRODUCTION_URL
    if (!raw) return false
    const canonical = new URL(/^https:\/\//i.test(raw) ? raw : 'https://' + raw)
    return canonical.protocol === 'https:' && canonical.host.toLowerCase() === requestHost.toLowerCase()
  } catch {
    return false
  }
}

export function isV2StarterIndexingEnabled(requestHost: string | null, env: Record<string,string|undefined> = process.env) {
  return env.RW_V2_SEARCH_INDEX_ENABLED === '1' &&
    env.RANKINGWIKI_V2_ENABLED === '1' &&
    env.RW_V2_STARTER_PREVIEW === '1' &&
    env.RW_V2_STARTER_DB_READS === '1' &&
    !!env.NEXT_PUBLIC_SITE_URL &&
    isCanonicalSearchHost(requestHost,env)
}

export function v2StarterPath(id: string) {
  if (!STARTER_ID.test(id)) throw new Error('Invalid starter article id')
  return '/v2/starter/' + id.toLowerCase()
}
