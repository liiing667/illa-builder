import type {
  CacheInvalidationReport,
  PublicPageResponse,
} from "./types"

interface CacheEntry<T> {
  key: string
  value: T
  tags: readonly string[]
  storedAt: number
  expiresAt?: number
}

export interface PublicCacheSetOptions {
  tags?: readonly string[]
  ttlMs?: number
  now?: number
}

/**
 * Small deterministic cache standing in for the public CDN/edge cache.
 *
 * The production deployment maps to the same contract: a publish commits a new
 * public version, then purges the canonical page key and all app/version tags.
 * A successful build receipt must never be returned while the old public page
 * remains cacheable under the same key.
 */
export class PublicCacheStore<T = PublicPageResponse> {
  private readonly entries = new Map<string, CacheEntry<T>>()
  private readonly tagIndex = new Map<string, Set<string>>()

  set(key: string, value: T, options: PublicCacheSetOptions = {}): void {
    const now = options.now ?? Date.now()
    const tags = options.tags ?? []
    const entry: CacheEntry<T> = {
      key,
      value,
      tags,
      storedAt: now,
      expiresAt:
        options.ttlMs === undefined ? undefined : now + options.ttlMs,
    }
    this.entries.set(key, entry)
    for (const tag of tags) {
      let keys = this.tagIndex.get(tag)
      if (!keys) {
        keys = new Set<string>()
        this.tagIndex.set(tag, keys)
      }
      keys.add(key)
    }
  }

  get(key: string, now: number = Date.now()): T | undefined {
    const entry = this.entries.get(key)
    if (!entry) {
      return undefined
    }
    if (entry.expiresAt !== undefined && entry.expiresAt <= now) {
      this.delete(key)
      return undefined
    }
    return entry.value
  }

  has(key: string): boolean {
    return this.entries.has(key)
  }

  keys(): string[] {
    return [...this.entries.keys()].sort()
  }

  tags(): string[] {
    return [...this.tagIndex.keys()].sort()
  }

  private delete(key: string): boolean {
    const entry = this.entries.get(key)
    if (!entry) {
      return false
    }
    for (const tag of entry.tags) {
      this.tagIndex.get(tag)?.delete(key)
    }
    return this.entries.delete(key)
  }

  deleteMany(keys: readonly string[]): string[] {
    const deleted: string[] = []
    for (const key of keys) {
      if (this.delete(key)) {
        deleted.push(key)
      }
    }
    return deleted.sort()
  }

  invalidateApp(
    appId: string,
    options: { at?: string; now?: number; extraKeys?: readonly string[] } = {},
  ): CacheInvalidationReport {
    const at = options.at ?? new Date(options.now ?? Date.now()).toISOString()
    const canonicalKey = `public-page:${appId}`
    const versionlessPrefix = `public-page:${appId}:`
    const appTags = [`app:${appId}`, `public-app:${appId}`]

    const keysToPurge = new Set<string>([canonicalKey, ...(options.extraKeys ?? [])])
    for (const key of this.entries.keys()) {
      if (key === canonicalKey || key.startsWith(versionlessPrefix)) {
        keysToPurge.add(key)
      }
      const entry = this.entries.get(key)
      if (entry?.tags.some((tag) => appTags.includes(tag))) {
        keysToPurge.add(key)
      }
    }

    const cacheKeys = [...keysToPurge].sort()
    const purgedKeyCount = this.deleteMany(cacheKeys).length

    const purgedTags = appTags.filter((tag) => this.tagIndex.has(tag))
    for (const tag of purgedTags) {
      this.tagIndex.delete(tag)
    }

    return {
      appId,
      invalidatedAt: at,
      cacheKeys,
      cacheTags: appTags,
      purgedKeyCount,
      purgedTagCount: purgedTags.length,
      remainingKeys: this.keys(),
    }
  }

  clear(): void {
    this.entries.clear()
    this.tagIndex.clear()
  }
}

export function createPublicPageCache(): PublicCacheStore<PublicPageResponse> {
  return new PublicCacheStore<PublicPageResponse>()
}
