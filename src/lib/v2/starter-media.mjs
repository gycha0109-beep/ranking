/**
 * Resolve a candidate to its public media record. Keep the registry key and
 * bucket so an import can reuse attribution rather than copy images by label.
 *
 * @template T
 * @param {{items: Record<string,T>, context: Record<string,T>}} registry
 * @param {string} category
 * @param {string} label
 * @param {string} [topicId] A stable starter article ID, for topic-specific meanings.
 * @returns {{bucket: 'items' | 'context', key: string, asset: T} | undefined}
 */
export function resolveStarterAsset(registry, category, label, topicId) {
  if (topicId && /^RW\d{3}$/.test(topicId)) {
    const topicKey = topicId + ':' + label
    if (Object.hasOwn(registry.items,topicKey)) return {bucket:'items', key:topicKey, asset:registry.items[topicKey]}
  }
  const key = category + ':' + label
  if (Object.hasOwn(registry.items,key)) return {bucket:'items', key, asset:registry.items[key]}
  if (category === '과학' && Object.hasOwn(registry.items,label)) {
    return {bucket:'items', key:label, asset:registry.items[label]}
  }
  if (category === '영화' && Object.hasOwn(registry.context,label)) {
    return {bucket:'context', key:label, asset:registry.context[label]}
  }
  return undefined
}

/**
 * Catalog photos and original illustrations are stored separately, but use
 * the same identity and fallback rules. Never silently overwrite a photo.
 * @template T
 * @template U
 * @param {{categories:Record<string,T>;items:Record<string,T>;context:Record<string,T>}} media
 * @param {Record<string,U>} illustrations
 */
export function combineStarterMedia(media, illustrations) {
  for (const key of Object.keys(illustrations)) {
    if (Object.hasOwn(media.items,key)) throw new Error('duplicate starter media key: '+key)
  }
  return {...media,items:{...media.items,...illustrations}}
}
