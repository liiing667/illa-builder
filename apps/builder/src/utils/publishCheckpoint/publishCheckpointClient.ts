import { freezePublishCheckpoint } from "./index"
import type {
  AppCanvasSnapshot,
  PendingEditorChange,
  PublishCheckpoint,
  PublishActionSnapshot,
} from "./types"

/**
 * Structural view of an Illa action.  The real `ActionItem` type comes from
 * `@illa-public/public-types`; this minimal shape keeps the checkpoint mapper
 * decoupled from the large editor type graph.
 */
export interface EditorActionLike {
  actionID?: string
  actionId?: string
  displayName?: string
  name?: string
  actionType?: string
  updatedAt?: string
  createdAt?: string
  config?: Record<string, unknown>
  content?: Record<string, unknown>
}

export interface PrepareEditorPublishCheckpointInput {
  appId: string
  appName: string
  updatedAt?: string
  savedRevision?: number
  actions?: readonly EditorActionLike[]
  componentMap?: Record<string, unknown> | null
  basePublicVersion?: number
  /**
   * Live editor changes that are not part of the last persisted/synchronized
   * canvas.  They are excluded from the frozen snapshot and shown in the
   * confirmation audit record.
   */
  pendingChanges?: PendingEditorChange[]
  now?: () => Date
}

function toPublishAction(
  action: EditorActionLike,
  index: number,
  fallbackSavedAt: string,
): PublishActionSnapshot {
  const actionId = String(action.actionID ?? action.actionId ?? `action-${index + 1}`)
  const name = String(
    action.displayName ?? action.name ?? action.actionID ?? actionId,
  )
  const config =
    action.config ??
    (action.content && typeof action.content === "object"
      ? action.content
      : undefined)
  return {
    actionId,
    name,
    actionType: action.actionType,
    savedAt: action.updatedAt ?? action.createdAt ?? fallbackSavedAt,
    ...(config ? { config } : {}),
  }
}

/**
 * Builds the persisted/saved canvas snapshot used by the publish checkpoint.
 * The caller must pass the synchronized Redux slices (or an explicit saved
 * snapshot); never pass a mutable live draft plus pending edits as the saved
 * snapshot.
 */
export function buildSavedAppSnapshot(
  input: PrepareEditorPublishCheckpointInput,
): AppCanvasSnapshot {
  const savedAt = input.updatedAt ?? input.now?.().toISOString() ?? new Date().toISOString()
  return {
    appId: input.appId,
    appName: input.appName || input.appId,
    savedRevision: Number.isFinite(input.savedRevision)
      ? Number(input.savedRevision)
      : 0,
    savedAt,
    components: (input.componentMap ?? {}) as AppCanvasSnapshot["components"],
    actions: (input.actions ?? []).map((action, index) =>
      toPublishAction(action, index, savedAt),
    ),
  }
}

/** Creates the immutable checkpoint shown in the publish confirmation. */
export function prepareEditorPublishCheckpoint(
  input: PrepareEditorPublishCheckpointInput,
): PublishCheckpoint {
  const savedSnapshot = buildSavedAppSnapshot(input)
  return freezePublishCheckpoint({
    appId: input.appId,
    confirmedAt: input.now?.().toISOString() ?? new Date().toISOString(),
    basePublicVersion: input.basePublicVersion ?? 0,
    savedSnapshot,
    pendingChanges: input.pendingChanges ?? [],
  })
}
