import { PublicCacheStore } from "./publicCache"
import {
  createPublicPageResponse,
  parsePublicPageMarkers,
  publicPageCacheKey,
  renderPublicAppPage,
} from "./pageRenderer"
import type {
  AppCanvasSnapshot,
  BrowserPageObservation,
  BuildPublishReceipt,
  FailedPublishAttempt,
  FreezePublishCheckpointInput,
  PendingEditorChange,
  PublishAppResult,
  PublishBuilder,
  PublishCheckpoint,
  PublishRelease,
  PublicPageResponse,
} from "./types"

export * from "./types"
export { PublicCacheStore, createPublicPageCache } from "./publicCache"
export {
  createPublicPageResponse,
  escapeHtml,
  parsePublicPageMarkers,
  publicPageCacheKey,
  renderPublicAppPage,
} from "./pageRenderer"

/** Deterministic, dependency-free fingerprint used when no crypto hash is supplied. */
export function stableFingerprint(input: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let index = 0; index < input.length; index += 1) {
    const code = input.charCodeAt(index)
    h1 = Math.imul(h1 ^ code, 2654435761)
    h2 = Math.imul(h2 ^ code, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  const high = BigInt(h1 >>> 0) << 32n
  const low = BigInt(h2 >>> 0)
  return (high | low).toString(16).padStart(16, "0")
}

export function canonicalStringify(value: unknown): string {
  return JSON.stringify(normalizeJsonValue(value))
}

function normalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeJsonValue(item))
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(record).sort()) {
      const item = record[key]
      if (item !== undefined) {
        result[key] = normalizeJsonValue(item)
      }
    }
    return result
  }
  return value
}

export function deepFreeze<T>(value: T): Readonly<T> {
  if (Array.isArray(value)) {
    for (const item of value) {
      deepFreeze(item)
    }
    return Object.freeze(value) as Readonly<T>
  }
  if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) {
      deepFreeze(item)
    }
    return Object.freeze(value) as Readonly<T>
  }
  return value
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function assertValidSavedSnapshot(snapshot: AppCanvasSnapshot, appId: string): void {
  if (!appId) {
    throw new Error("PUBLISH_CHECKPOINT_INVALID_APP_ID")
  }
  if (snapshot?.appId !== appId) {
    throw new Error("PUBLISH_CHECKPOINT_SNAPSHOT_APP_MISMATCH")
  }
  if (!snapshot.appName || typeof snapshot.appName !== "string") {
    throw new Error("PUBLISH_CHECKPOINT_INVALID_APP_NAME")
  }
  if (!Number.isInteger(snapshot.savedRevision) || snapshot.savedRevision < 0) {
    throw new Error("PUBLISH_CHECKPOINT_INVALID_SAVED_REVISION")
  }
  if (!Array.isArray(snapshot.actions)) {
    throw new Error("PUBLISH_CHECKPOINT_INVALID_ACTIONS")
  }
  const actionIds = new Set<string>()
  for (const action of snapshot.actions) {
    if (!action?.actionId || !action.name || !action.savedAt) {
      throw new Error("PUBLISH_CHECKPOINT_INVALID_ACTION")
    }
    if (actionIds.has(action.actionId)) {
      throw new Error(`PUBLISH_CHECKPOINT_DUPLICATE_ACTION:${action.actionId}`)
    }
    actionIds.add(action.actionId)
  }
}

/**
 * Freezes the saved snapshot at the exact confirmation moment.
 *
 * `pendingChanges` describes unsaved editor work.  It is retained in the
 * checkpoint as an exclusion audit record but is never merged into
 * `snapshot` or the published action list.
 */
export function freezePublishCheckpoint(
  input: FreezePublishCheckpointInput,
): PublishCheckpoint {
  const {
    appId,
    confirmedAt,
    basePublicVersion,
    savedSnapshot,
    pendingChanges = [],
    fingerprint,
  } = input

  if (!confirmedAt) {
    throw new Error("PUBLISH_CHECKPOINT_MISSING_CONFIRMED_AT")
  }
  if (!Number.isInteger(basePublicVersion) || basePublicVersion < 0) {
    throw new Error("PUBLISH_CHECKPOINT_INVALID_BASE_VERSION")
  }
  assertValidSavedSnapshot(savedSnapshot, appId)

  const snapshot = cloneJson(savedSnapshot)
  const excludedPendingChanges = cloneJson(pendingChanges)
  const snapshotFingerprint =
    fingerprint ?? stableFingerprint(canonicalStringify(snapshot))
  const targetPublicVersion = basePublicVersion + 1
  const checkpointId = `cpk-${appId}-v${targetPublicVersion}-${snapshotFingerprint.slice(0, 12)}`

  deepFreeze(snapshot)
  deepFreeze(excludedPendingChanges)

  return deepFreeze({
    checkpointId,
    appId,
    basePublicVersion,
    targetPublicVersion,
    frozenAt: confirmedAt,
    snapshotFingerprint,
    snapshot,
    includedActionIds: snapshot.actions.map((action) => action.actionId),
    excludedPendingChanges,
    excludedPendingChangeIds: excludedPendingChanges.map(
      (change) => change.changeId,
    ),
    status: "frozen" as const,
  })
}

/** Version ledger.  Version numbers advance only through committed releases. */
export class PublicVersionStore {
  private readonly currentVersions = new Map<string, number>()
  private readonly releasesByApp = new Map<string, Map<number, PublishRelease>>()
  private readonly failedAttempts: FailedPublishAttempt[] = []

  constructor(initialReleases: readonly PublishRelease[] = []) {
    for (const release of initialReleases) {
      const byVersion = this.ensureApp(release.appId)
      byVersion.set(release.version, release)
      this.currentVersions.set(
        release.appId,
        Math.max(this.getCurrentVersion(release.appId), release.version),
      )
    }
  }

  private ensureApp(appId: string): Map<number, PublishRelease> {
    let releases = this.releasesByApp.get(appId)
    if (!releases) {
      releases = new Map<number, PublishRelease>()
      this.releasesByApp.set(appId, releases)
    }
    return releases
  }

  getCurrentVersion(appId: string): number {
    return this.currentVersions.get(appId) ?? 0
  }

  getRelease(appId: string, version: number): PublishRelease | undefined {
    return this.releasesByApp.get(appId)?.get(version)
  }

  getCurrentRelease(appId: string): PublishRelease | undefined {
    return this.getRelease(appId, this.getCurrentVersion(appId))
  }

  listReleases(appId: string): PublishRelease[] {
    return [...(this.releasesByApp.get(appId)?.values() ?? [])].sort(
      (a, b) => a.version - b.version,
    )
  }

  commitRelease(release: PublishRelease): void {
    const current = this.getCurrentVersion(release.appId)
    if (release.version !== current + 1) {
      throw new Error(
        `PUBLIC_VERSION_NOT_NEXT:app=${release.appId}:current=${current}:next=${release.version}`,
      )
    }
    const byVersion = this.ensureApp(release.appId)
    if (byVersion.has(release.version)) {
      throw new Error(`PUBLIC_VERSION_ALREADY_COMMITTED:${release.version}`)
    }
    byVersion.set(release.version, release)
    this.currentVersions.set(release.appId, release.version)
  }

  recordFailedAttempt(attempt: FailedPublishAttempt): void {
    this.failedAttempts.push(attempt)
  }

  getFailedAttempts(appId?: string): FailedPublishAttempt[] {
    return appId
      ? this.failedAttempts.filter((attempt) => attempt.appId === appId)
      : [...this.failedAttempts]
  }
}

/** Reads the current public page through the shared public cache. */
export class PublicPageGateway {
  private readonly store: PublicVersionStore
  private readonly cache: PublicCacheStore<PublicPageResponse>

  constructor(
    store: PublicVersionStore,
    cache: PublicCacheStore<PublicPageResponse>,
  ) {
    this.store = store
    this.cache = cache
  }

  async getLatestPage(
    appId: string,
    now: number = Date.now(),
  ): Promise<{ response: PublicPageResponse; servedFromCache: boolean }> {
    const key = publicPageCacheKey(appId)
    const cached = this.cache.get(key, now)
    if (cached) {
      return { response: cached, servedFromCache: true }
    }

    const release = this.store.getCurrentRelease(appId)
    if (!release) {
      throw new Error(`PUBLIC_APP_NOT_FOUND:${appId}`)
    }
    this.cache.set(key, release.response, {
      tags: release.cacheTags,
      now,
    })
    return { response: release.response, servedFromCache: false }
  }
}

/**
 * An isolated browser context.  In the verification flow this is the
 * "second browser": it has its own identity/UA and observes the same public
 * gateway/cache that real browsers and CDN edges use.
 */
export class IsolatedBrowserContext {
  readonly observations: BrowserPageObservation[] = []
  readonly browserId: string
  readonly browserName: string
  readonly userAgent: string
  private readonly gateway: PublicPageGateway

  constructor(
    browserId: string,
    browserName: string,
    gateway: PublicPageGateway,
    userAgent: string = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  ) {
    this.browserId = browserId
    this.browserName = browserName
    this.gateway = gateway
    this.userAgent = userAgent
  }

  async openPublicPage(
    appId: string,
    options: {
      requestedAt?: string
      now?: number
      newOperationActionId?: string
      unsavedLeakMarker?: string
    } = {},
  ): Promise<BrowserPageObservation> {
    const requestedAt =
      options.requestedAt ?? new Date(options.now ?? Date.now()).toISOString()
    const { response, servedFromCache } = await this.gateway.getLatestPage(
      appId,
      options.now,
    )
    const markers = parsePublicPageMarkers(response.body)
    const observation: BrowserPageObservation = {
      browserId: this.browserId,
      browserName: this.browserName,
      userAgent: this.userAgent,
      url: `https://public.illa.local/${appId}/deploy/app/${appId}`,
      requestedAt,
      httpStatus: response.status,
      servedFromCache,
      cacheKey: response.cacheKey,
      publicVersion: markers.publicVersion,
      checkpointId: markers.checkpointId,
      snapshotFingerprint: markers.snapshotFingerprint,
      actionIds: markers.actionIds,
      hasNewOperation: options.newOperationActionId
        ? markers.actionIds.includes(options.newOperationActionId)
        : false,
      hasUnsavedLeakMarker: options.unsavedLeakMarker
        ? response.body.includes(options.unsavedLeakMarker)
        : false,
      bodyLength: response.body.length,
      markers: markers.markers,
    }
    this.observations.push(observation)
    return observation
  }
}

export interface PublishAppWithCheckpointInput {
  appId: string
  confirmedAt?: string
  basePublicVersion?: number
  savedSnapshot: AppCanvasSnapshot
  pendingChanges?: PendingEditorChange[]
  fingerprint?: string
  store: PublicVersionStore
  cache: PublicCacheStore<PublicPageResponse>
  builder: PublishBuilder
  now?: () => number
}

function normalizeBuilderFailure(
  checkpoint: PublishCheckpoint,
  startedAt: string,
  error: unknown,
  now: number,
): BuildPublishReceipt {
  const message = error instanceof Error ? error.message : String(error)
  return {
    receiptId: `rcpt-${checkpoint.checkpointId}-failed`,
    builder: "illa-local-build-checkpoint",
    appId: checkpoint.appId,
    checkpointId: checkpoint.checkpointId,
    targetPublicVersion: checkpoint.targetPublicVersion,
    status: "failure",
    startedAt,
    finishedAt: new Date(now).toISOString(),
    durationMs: 0,
    artifactDigest: "",
    actionCount: checkpoint.includedActionIds.length,
    actionIds: [...checkpoint.includedActionIds],
    errorCode: "BUILDER_THREW",
    errorMessage: message,
  }
}

/**
 * Runs the transactional publish checkpoint:
 *
 * 1. freeze the confirmed saved snapshot;
 * 2. run the build;
 * 3. on failure record the attempt and leave the public version/cache untouched;
 * 4. on success commit `baseVersion + 1`;
 * 5. purge the canonical public cache key/tags before returning the receipt.
 */
export async function publishAppWithCheckpoint(
  input: PublishAppWithCheckpointInput,
): Promise<PublishAppResult> {
  const now = input.now ?? (() => Date.now())
  const currentTime = now()
  const confirmedAt =
    input.confirmedAt ?? new Date(currentTime).toISOString()
  const basePublicVersion =
    input.basePublicVersion ?? input.store.getCurrentVersion(input.appId)

  const checkpoint = freezePublishCheckpoint({
    appId: input.appId,
    confirmedAt,
    basePublicVersion,
    savedSnapshot: input.savedSnapshot,
    pendingChanges: input.pendingChanges,
    fingerprint: input.fingerprint,
  })

  const startedAt = new Date(now()).toISOString()
  let receipt: BuildPublishReceipt
  try {
    receipt = await input.builder(checkpoint, {
      targetPublicVersion: checkpoint.targetPublicVersion,
      startedAt,
    })
  } catch (error) {
    receipt = normalizeBuilderFailure(checkpoint, startedAt, error, now())
  }

  const receiptVersionMismatch =
    receipt.targetPublicVersion !== checkpoint.targetPublicVersion

  if (receipt.status === "failure" || receiptVersionMismatch) {
    const failedAttempt: FailedPublishAttempt = {
      attemptId: `attempt-${checkpoint.checkpointId}`,
      appId: checkpoint.appId,
      checkpointId: checkpoint.checkpointId,
      targetPublicVersion: checkpoint.targetPublicVersion,
      frozenAt: checkpoint.frozenAt,
      finishedAt: receipt.finishedAt ?? new Date(now()).toISOString(),
      errorCode:
        receipt.status === "failure"
          ? receipt.errorCode ?? "BUILD_FAILED"
          : "BUILD_RECEIPT_VERSION_MISMATCH",
      errorMessage:
        receipt.errorMessage ??
        `Receipt target ${receipt.targetPublicVersion} != checkpoint ${checkpoint.targetPublicVersion}`,
      receipt,
      versionAdvanced: false,
    }
    input.store.recordFailedAttempt(failedAttempt)
    return { outcome: "failed", checkpoint, receipt, failedAttempt }
  }

  const pageHtml = receipt.pageHtml ?? renderPublicAppPage(checkpoint)
  const publishedAt = receipt.finishedAt ?? new Date(now()).toISOString()
  const releaseBase = {
    appId: checkpoint.appId,
    version: checkpoint.targetPublicVersion,
    checkpointId: checkpoint.checkpointId,
    snapshotFingerprint: checkpoint.snapshotFingerprint,
    receiptId: receipt.receiptId,
    artifactDigest: receipt.artifactDigest,
    publishedAt,
    actionIds: [...checkpoint.includedActionIds],
    pageHtml,
  }
  const response = createPublicPageResponse(releaseBase, now())
  const release: PublishRelease = {
    ...releaseBase,
    status: "committed",
    cacheTags: [
      `app:${checkpoint.appId}`,
      `public-app:${checkpoint.appId}`,
      `version:${checkpoint.targetPublicVersion}`,
    ],
    response,
  }

  input.store.commitRelease(release)
  const cacheInvalidation = input.cache.invalidateApp(checkpoint.appId, {
    at: new Date(now()).toISOString(),
    now: now(),
  })

  return {
    outcome: "published",
    checkpoint,
    receipt,
    release,
    cacheInvalidation,
  }
}
