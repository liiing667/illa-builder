import { getCurrentUser } from "@illa-public/user-data"
import {
  collaboratorsActions,
} from "@/redux/currentApp/collaborators/collaboratorsSlice"
import {
  MEMBER_ROLE,
  PERMISSION_VERSION_CHANGE_BROADCAST,
} from "@/redux/currentApp/collaborators/permission/permissionConstants"
import {
  MemberSnapshotInfo,
  PermissionVersionChangePayload,
  isNewerPermissionVersion,
  normalizeMemberSnapshot,
} from "@/redux/currentApp/collaborators/permission/permissionLogic"
import store from "@/store"

/**
 * Entry point for "apply collaborator's real-time permission version".
 *
 * In production this payload is pushed by the collaboration server over the
 * app text websocket and mapped to
 * `collaborators/updateMemberPermissionVersion` in `receiveMessage`. The same
 * dispatcher is exported so that the flow can be driven deterministically from
 * tests / debug tooling without a live backend.
 */
export interface ApplyPermissionVersionParams {
  /** ID of the member whose role just changed. */
  userID: string
  /** New role of that member. */
  userRole: MEMBER_ROLE | number
  /** Monotonically increasing permission version assigned by the server. */
  permissionVersion: number
  /** Full refreshed member snapshot (all collaborators in the room). */
  inRoomUsers: Array<
    Partial<MemberSnapshotInfo> &
      Pick<MemberSnapshotInfo, "id">
  >
  /**
   * The user running this editor.  Defaults to the logged-in user so callers
   * only need to pass it when simulating another window's perspective.
   */
  currentUserID?: string
}

export const buildPermissionVersionAction = (
  params: ApplyPermissionVersionParams,
): {
  type: string
  payload: PermissionVersionChangePayload
} => {
  const inRoomUsers = normalizeMemberSnapshot(
    params.inRoomUsers,
    params.permissionVersion,
  ).map((member) =>
    member.id === params.userID
      ? {
          ...member,
          userRole: params.userRole as MEMBER_ROLE,
          permissionVersion: params.permissionVersion,
          isActive: true,
        }
      : member,
  )
  return {
    type: PERMISSION_VERSION_CHANGE_BROADCAST,
    payload: {
      userID: params.userID,
      userRole: params.userRole as MEMBER_ROLE,
      permissionVersion: params.permissionVersion,
      currentUserID:
        params.currentUserID ??
        getCurrentUser(store.getState())?.userID ??
        params.userID,
      inRoomUsers,
    },
  }
}

/**
 * Apply a permission version change directly on the local store.  Stale /
 * duplicated versions are ignored inside the reducer, so callers do not need
 * to version-check themselves.
 */
export const applyCollaboratorPermissionVersion = (
  params: ApplyPermissionVersionParams,
) => {
  const state = store.getState()
  const currentVersion =
    state.currentApp.collaborators.currentPermissionVersion
  if (
    !isNewerPermissionVersion(params.permissionVersion, currentVersion)
  ) {
    return
  }
  const action = buildPermissionVersionAction(params)
  store.dispatch(
    collaboratorsActions.updateMemberPermissionVersion(action.payload),
  )
}
