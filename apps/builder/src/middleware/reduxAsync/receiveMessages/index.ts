import { getCurrentUser } from "@illa-public/user-data"
import { UnknownAction } from "@reduxjs/toolkit"
import { REDUX_ACTION_FROM } from "@/middleware/undoRedo/interface"
import {
  PERMISSION_VERSION_CHANGE_BROADCAST,
} from "@/redux/currentApp/collaborators/permission/permissionConstants"
import store from "@/store"

export const receiveMessage = (action: UnknownAction, currentAppID: string) => {
  const { type, payload } = action
  const typeList = type.split("/")
  const reduxType = typeList[0]
  const reduxAction = typeList[1]
  const newType = `${reduxType}/${reduxAction}`
  action.type = newType
  action.from = REDUX_ACTION_FROM.WS

  switch (newType) {
    case "enter/remote": {
      if (currentAppID !== "") {
        action.type = "collaborators/setInRoomUsers"
      }
      break
    }
    case "attachComponent/remote": {
      if (currentAppID !== "") {
        if (
          typeof payload === "object" &&
          payload !== null &&
          "componentAttachedUsers" in payload
        ) {
          action.type = "collaborators/updateComponentAttachedUsers"
          action.payload = payload.componentAttachedUsers
        }
      }
      break
    }
    case PERMISSION_VERSION_CHANGE_BROADCAST: {
      // Real-time role change: the server pushes a refreshed member snapshot
      // plus a bumped permission version.  The collaborators reducer derives
      // both the collaborators list and the current user's write permission
      // from this single snapshot.
      if (currentAppID !== "") {
        // Older servers may not echo the editor's own user id; fall back to
        // the logged-in user so write permission is always evaluated for the
        // local editor.
        if (
          typeof payload === "object" &&
          payload !== null &&
          !("currentUserID" in payload)
        ) {
          ;(payload as { currentUserID?: string }).currentUserID =
            getCurrentUser(store.getState())?.userID
        }
        action.type = "collaborators/updateMemberPermissionVersion"
      }
      break
    }
    default: {
      break
    }
  }
}
