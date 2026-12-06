import { AnyAction } from "@reduxjs/toolkit"
import {
  PERMISSION_ROLLBACK_ACTION_FROM,
} from "@/redux/currentApp/collaborators/permission/permissionConstants"
import IllaUndoRedoManager from "@/utils/undoRedo/undo"
import store from "@/store"

/**
 * Replay one inverse action that was recorded for a local, unsynchronized
 * edit.  The `permission-rollback` marker makes sure that:
 *  - the write-guard middleware lets the inverse action through even though
 *    the current user has already lost write permission;
 *  - the websocket middleware never broadcasts the rollback to the remaining
 *    collaborators (their state already matches the last saved version);
 *  - the undo/redo middleware does not push new entries while reverting.
 */
const dispatchRollbackAction = (action: AnyAction) => {
  store.dispatch({
    ...action,
    from: PERMISSION_ROLLBACK_ACTION_FROM,
  })
}

/**
 * Revert every local edit that has not been persisted yet after a permission
 * downgrade.
 *
 * Local edits live on the undo stack as inverse actions.  Replaying the whole
 * stack (most recent edit first) restores the app to its last saved state
 * without reconnecting the socket and without touching other collaborators'
 * online state.  Both the undo and redo stacks are cleared afterwards because
 * the reverted history is no longer reachable for a read-only member.
 *
 * Returns the number of local edit groups that were rolled back.
 */
export const rollbackUnsynchronizedEdits = (): number => {
  let rolledBackGroups = 0

  // The undo stack is a circular stack exposing only pop()/peek(); drain it.
  while (true) {
    const inverseGroup =
      IllaUndoRedoManager.undoStack.pop() as AnyAction[] | undefined
    if (!inverseGroup) {
      break
    }
    inverseGroup.forEach(dispatchRollbackAction)
    rolledBackGroups += 1
  }

  // A read-only member must not be able to redo the reverted edits either.
  IllaUndoRedoManager.redoStack.clear()

  return rolledBackGroups
}
