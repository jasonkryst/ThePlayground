import { localDateString } from '../utils/localDate'

export function hashDate(str) {
  return str.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
}

export default function useFeaturedGame(manifests) {
  if (!manifests || manifests.length === 0) return null
  const today = localDateString() // rolls over at local midnight, not UTC
  return manifests[hashDate(today) % manifests.length]
}
