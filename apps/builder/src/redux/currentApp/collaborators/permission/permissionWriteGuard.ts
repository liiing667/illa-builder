import { Middleware, isAction } from "@reduxjs/toolkit"
import { REDUX_ACTION_FROM } from "@/middleware/undoRedo/interface"
import {
  getCurrentUserCanEditApp,
} from "@/redux/currentApp/collaborators/collaboratorsSelector"
import {
  PERMISSION_ROLLBACK_ACTION_FROM,
} from "@/redux/currentApp/collaborators/permission/permissionConstants"

/**
 * Redux slices whose actions mutate the editable app document.  Only local
 * actions on these slices need to be guarded; config / collaborators /
 * execution slices drive the editor shell or receive remote state and must
 * keep working for read-only members.
 */
const WRITABLE_DOCUMENT_SLICES = new Set(["components", "action"])

/**
 * Read-only initialization actions are still allowed for a viewer so that the
 * document can be loaded and re-rendered.
 */
const ALWAYS_ALLOWED_ACTIONS = new Set([
  "components/initComponentReducer",
  "action/initActionListReducer",
])

const isRemoteOrSystemAction = (action: { type: string; from?: unknown }) => {
  return (
    action.from === REDUX_ACTION_FROM.WS ||
    action.from === REDUX_ACTION_FROM.UNDO ||
    action.from === REDUX_ACTION_FROM.REDO ||
    action.from === PERMISSION_ROLLBACK_ACTION_FROM
  )
}

/**
 * Follow-up actions that listeners derive from an already accepted mutation
 * (layout reflow, display-name bookkeeping, ...).  These are internal
 * convergence steps rather than new user writes; blocking them would leave
 * the document inconsistent while reverting.
 */
const INTERNAL_CONVERGENCE_ACTIONS = new Set([
  "components/batchUpdateComponentLayoutInfoWhenReflowReducer",
  "components/updateComponentReflowReducer",
])

const isDocumentWriteAction = (type: string): boolean => {
  const [sliceName] = type.split("/")
  return WRITABLE_DOCUMENT_SLICES.has(sliceName)
}

/**
 * Pure decision extracted so the guard can be unit tested without a redux
 * store.
 */
export const shouldBlockDocumentWrite = (params: {
  canEditApp: boolean
  type: string
  from?: unknown
}): boolean => {
  const { canEditApp, type, from } = params
  if (canEditApp) {
    return false
  }
  if (ALWAYS_ALLOWED_ACTIONS.has(type)) {
    return false
  }
  if (INTERNAL_CONVERGENCE_ACTIONS.has(type)) {
    return false
  }
  if (isRemoteOrSystemAction({ type, from })) {
    return false
  }
  return isDocumentWriteAction(type)
}

/**
 * Write guard driven by the real-time permission version.
 *
 * As soon as the member snapshot revokes the current user's write
 * permission, every local document mutation is dropped before it reaches the
 * reducers and therefore can never be sent over the still-open collaboration
 * connection.  Remote updates, undo/redo and permission-rollback actions keep
 * flowing so the editor can converge on the last saved document.
 */
export const permissionWriteGuard: Middleware =
  (storeApi) => (next) => (action) => {
    if (!isAction(action) || !("type" in action)) {
      return next(action)
    }
    const canEditApp = getCurrentUserCanEditApp(storeApi.getState())
    const blocked = shouldBlockDocumentWrite({
      canEditApp,
      type: action.type,
      from: (action as { from?: unknown }).from,
    })
    if (blocked) {
      console.warn(
        `[permission] write blocked for read-only member, ` +
          `action="${action.type}"`,
      )
      return action
    }
    return next(action)
  }
