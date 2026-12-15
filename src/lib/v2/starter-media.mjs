/**
 * Resolve a candidate to its public media record. Keep the registry key and
 * bucket so an import can reuse attribution rather than copy images by label.
 *
 * @template T
 * @param {{items: Record<string,T>, context: Record<string,T>}} registry
 * @param {string} category
 * @param {string} label
 * @returns {{bucket: 'items' | 'context', key: string, asset: T} | undefined}
 */
export function resolveStarterAsset(registry, category, label) {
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
