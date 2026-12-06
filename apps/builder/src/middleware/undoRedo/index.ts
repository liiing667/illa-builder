import { Middleware, isAction } from "@reduxjs/toolkit"
import {
  PERMISSION_ROLLBACK_ACTION_FROM,
} from "@/redux/currentApp/collaborators/permission/permissionConstants"
import { REDUX_ACTION_FROM } from "./interface"
import { undoRedoMethod } from "./method"

export const UndoRedo: Middleware = (store) => (next) => (action) => {
  if (!isAction(action) || !("payload" in action)) {
    return next(action)
  }
  if (
    "from" in action &&
    action.from &&
    (action.from === REDUX_ACTION_FROM.WS ||
      action.from === PERMISSION_ROLLBACK_ACTION_FROM)
  ) {
    const resp = next(action)
    return resp
  }
  const prevRootState = store.getState()
  const resp = next(action)
  const nextRootState = store.getState()
  undoRedoMethod(prevRootState, nextRootState, action)
  return resp
}
