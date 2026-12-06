/**
 * Framework-independent types for the "publish checkpoint + public cache
 * invalidation" flow.
 *
 * The production editor and the standalone verification script both use these
 * shapes.  Keeping the checkpoint logic free of React/Redux/network code makes
 * the publish transaction deterministic and testable without a backend.
 */

export const PUBLISH_CHECKPOINT_FLOW = "app-publish-checkpoint-cache-invalidation" as const

export type PublishAttemptStatus =
  | "checkpoint-frozen"
  | "build-succeeded"
  | "build-failed"
  | "committed"

export interface PublishActionSnapshot {
  /** Stable action id from the saved application state. */
  actionId: string
  /** Human-readable action/query name shown on the public page. */
  name: string
  actionType?: string
  /** Optional deterministic hash of the action configuration. */
  fingerprint?: string
  config?: Record<string, unknown>
  savedAt: string
}

export interface PublishPageSnapshot {
  pageId?: string
  name: string
  path?: string
}

export interface PublishComponentSnapshot {
  id?: string
  displayName?: string
  type?: string
  props?: Record<string, unknown>
  [key: string]: unknown
}

/**
 * The last persisted/saved canvas.  Publish must freeze this object only.
 * Live editor mutations that have not been acknowledged/saved are represented
 * separately by `PendingEditorChange[]` and must never be copied into a
 * checkpoint.
 */
export interface AppCanvasSnapshot {
  appId: string
  appName: string
  /** Monotonic saved revision supplied by the persistence/collaboration layer. */
  savedRevision: number
  savedAt: string
  pages?: PublishPageSnapshot[]
  components?: Record<string, PublishComponentSnapshot> | PublishComponentSnapshot
  actions: PublishActionSnapshot[]
  metadata?: Record<string, unknown>
}

export interface PendingEditorChange {
  changeId: string
  kind: "action" | "component" | "property" | "other"
  targetId?: string
  summary: string
  createdAt: string
}

export interface FreezePublishCheckpointInput {
  appId: string
  confirmedAt: string
  /** Current public version.  The checkpoint targets `basePublicVersion + 1`. */
  basePublicVersion: number
  savedSnapshot: AppCanvasSnapshot
  /** Unsaved/live editor changes.  These are recorded as excluded, not published. */
  pendingChanges?: PendingEditorChange[]
  fingerprint?: string
}

export interface PublishCheckpoint {
  checkpointId: string
  appId: string
  basePublicVersion: number
  targetPublicVersion: number
  frozenAt: string
  snapshotFingerprint: string
  snapshot: Readonly<AppCanvasSnapshot>
  includedActionIds: readonly string[]
  excludedPendingChanges: readonly PendingEditorChange[]
  excludedPendingChangeIds: readonly string[]
  status: "frozen"
}

export interface BuildPublishReceipt {
  receiptId: string
  builder: string
  appId: string
  checkpointId: string
  targetPublicVersion: number
  status: "success" | "failure"
  startedAt: string
  finishedAt: string
  durationMs: number
  artifactDigest: string
  actionCount: number
  actionIds: string[]
  pageHtml?: string
  errorCode?: string
  errorMessage?: string
}

export type PublishBuilder = (
  checkpoint: PublishCheckpoint,
  context: { targetPublicVersion: number; startedAt: string },
) => BuildPublishReceipt | Promise<BuildPublishReceipt>

export interface PublicPageResponse {
  cacheKey: string
  appId: string
  version: number
  checkpointId: string
  snapshotFingerprint: string
  status: 200
  headers: Record<string, string>
  body: string
  storedAt: number
  ttlMs?: number
}

export interface PublishRelease {
  appId: string
  version: number
  checkpointId: string
  snapshotFingerprint: string
  receiptId: string
  artifactDigest: string
  status: "committed"
  publishedAt: string
  actionIds: string[]
  pageHtml: string
  cacheTags: string[]
  response: PublicPageResponse
}

export interface FailedPublishAttempt {
  attemptId: string
  appId: string
  checkpointId: string
  targetPublicVersion: number
  frozenAt: string
  finishedAt: string
  errorCode: string
  errorMessage: string
  receipt?: BuildPublishReceipt
  /** The version store must remain at `basePublicVersion`. */
  versionAdvanced: false
}

export interface CacheInvalidationReport {
  appId: string
  invalidatedAt: string
  cacheKeys: string[]
  cacheTags: string[]
  purgedKeyCount: number
  purgedTagCount: number
  remainingKeys: string[]
}

export interface PublishAppResult {
  outcome: "published" | "failed"
  checkpoint: PublishCheckpoint
  receipt: BuildPublishReceipt
  release?: PublishRelease
  failedAttempt?: FailedPublishAttempt
  cacheInvalidation?: CacheInvalidationReport
}

export interface BrowserPageObservation {
  browserId: string
  browserName: string
  userAgent: string
  url: string
  requestedAt: string
  httpStatus: number
  servedFromCache: boolean
  cacheKey: string
  publicVersion: number
  checkpointId: string
  snapshotFingerprint: string
  actionIds: string[]
  hasNewOperation: boolean
  hasUnsavedLeakMarker: boolean
  bodyLength: number
  markers: Record<string, string>
}
