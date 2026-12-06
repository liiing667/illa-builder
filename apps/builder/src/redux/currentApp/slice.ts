import { combineReducers } from "@reduxjs/toolkit"
import actionReducer from "./action/actionSlice"
import appInfoReducer from "./appInfo/appInfoSlice"
import collaboratorsReducer from "./collaborators/collaboratorsSlice"
import componentsReducer from "./components/componentsSlice"
import cursorSlice from "./cursor/cursorSlice"
import dragShadowReducer from "./dragShadow/dragShadowSlice"
import executionReducer from "./executionTree/executionSlice"
import layoutInfoReducer from "./layoutInfo/layoutInfoSlice"
import {
  applyPageBatchDeletePayload,
  applyPageBatchRestore,
} from "@/utils/pageBatchChange"
import {
  deletePageBatchReducer,
  restorePageBatchReducer,
} from "@/utils/pageBatchChangeAction"

const combinedReducer = combineReducers({
  components: componentsReducer,
  action: actionReducer,
  appInfo: appInfoReducer,
  collaborators: collaboratorsReducer,
  execution: executionReducer,
  cursor: cursorSlice,
  dragShadow: dragShadowReducer,
  layoutInfo: layoutInfoReducer,
})

export type CurrentAppState = ReturnType<typeof combinedReducer>

/**
 * Page batch changes touch components, actions and execution metadata at the
 * same time. Applying them at the app level keeps the commit (and its inverse)
 * atomic instead of leaving one slice at an intermediate version.
 */
export const appReducer = (
  state: CurrentAppState | undefined,
  action: Parameters<typeof combinedReducer>[1],
) => {
  if (state && deletePageBatchReducer.match(action)) {
    return applyPageBatchDeletePayload(state, action.payload)
  }

  if (state && restorePageBatchReducer.match(action)) {
    return applyPageBatchRestore(state, action.payload)
  }

  return combinedReducer(state, action)
}
