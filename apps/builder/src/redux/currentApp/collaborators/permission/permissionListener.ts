import { Unsubscribe } from "@reduxjs/toolkit"
import {
  collaboratorsActions,
} from "@/redux/currentApp/collaborators/collaboratorsSlice"
import {
  isWritePermissionRevoked,
} from "@/redux/currentApp/collaborators/permission/permissionLogic"
import {
  rollbackUnsynchronizedEdits,
} from "@/redux/currentApp/collaborators/permission/permissionRollback"
import { AppStartListening } from "@/store"

/**
 * React to a real-time permission version change.
 *
 * When the freshly applied member snapshot downgrades the current user from
 * an editable role to a read-only role, every local edit that has not been
 * persisted yet is reverted.  The websocket connection itself stays open so
 * that the other collaborators' online state is not affected.
 */
export const setupPermissionListeners = (
  startListening: AppStartListening,
): Unsubscribe => {
  return startListening(
    collaboratorsActions.updateMemberPermissionVersion,
    (_action, listenerApi) => {
      // Listener middleware runs the effect after the reducer, so the state
      // already contains the new member snapshot.  getOriginalState() gives
      // the state captured before the triggering action was dispatched.
      const previousCanWrite = listenerApi
        .getOriginalState()
        .currentApp.collaborators.canEditApp
      const nextCanWrite =
        listenerApi.getState().currentApp.collaborators.canEditApp

      const revoked = isWritePermissionRevoked(
        previousCanWrite,
        nextCanWrite,
      )

      if (revoked) {
        rollbackUnsynchronizedEdits()
      }
    },
  )
}
