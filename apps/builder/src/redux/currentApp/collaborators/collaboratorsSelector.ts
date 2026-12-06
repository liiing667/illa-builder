import { RootState } from "@/store"
import {
  MemberSnapshotInfo,
  getActiveMemberSnapshot,
  getMemberWritePermission,
} from "@/redux/currentApp/collaborators/permission/permissionLogic"
import { CollaboratorsInfo } from "./collaboratorsState"

export const getComponentAttachUsers = (state: RootState) => {
  return state.currentApp.collaborators.components
}

export const getCurrentAppAttachUsers = (state: RootState) => {
  return state.currentApp.collaborators.inRoomUsers
}

export const getTargetCurrentUsersExpendMe = (
  attachUsers: Record<string, CollaboratorsInfo[]>,
  targetComponentDisplayName: string,
  currentUserId: string,
): CollaboratorsInfo[] => {
  const targetComponentAttachUsers = attachUsers[targetComponentDisplayName]
  if (!targetComponentAttachUsers) return []
  return targetComponentAttachUsers.filter((user) => user.id !== currentUserId)
}

/**
 * The unique member snapshot that drives every permission-sensitive UI
 * surface (collaborators list + publish entry).
 */
export const getMemberSnapshot = (state: RootState): MemberSnapshotInfo[] => {
  return state.currentApp.collaborators.memberSnapshot
}

/**
 * Active members only.  Used by the collaborators list so a removed member
 * disappears while all remaining members keep their online state.
 */
export const getActiveCollaboratorSnapshot = (
  state: RootState,
): MemberSnapshotInfo[] => {
  return getActiveMemberSnapshot(getMemberSnapshot(state))
}

export const getCurrentPermissionVersion = (state: RootState): number => {
  return state.currentApp.collaborators.currentPermissionVersion
}

/**
 * Write permission derived from the member snapshot for an arbitrary user.
 * The publish button and the write guard middleware both consume this.
 */
export const getCanUserEditAppFromSnapshot = (
  state: RootState,
  userID: string,
): boolean => {
  return getMemberWritePermission(getMemberSnapshot(state), userID)
}

/**
 * Write permission of the current user, maintained atomically with the
 * member snapshot when a permission version change is applied.
 */
export const getCurrentUserCanEditApp = (state: RootState): boolean => {
  return state.currentApp.collaborators.canEditApp
}
